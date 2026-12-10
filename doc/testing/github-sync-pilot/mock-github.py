#!/usr/bin/env python3
"""Stand-in for the github.com and api.github.com calls made by the
github-sync module, for disposable test stacks only.

Repositories are real bare Git repositories, so blob, tree and commit IDs
match what Overleaf history computes. Users, tokens and repositories are
synthetic. Port 443 serves the GitHub endpoints over TLS; port 8081 serves a
plain-HTTP control API for the test driver. Never expose either port.
"""
import base64
import json
import os
import re
import secrets
import shutil
import ssl
import subprocess
import threading
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

DATA = os.environ.get('MOCK_DATA', '/data')
REPOS = os.path.join(DATA, 'repos')
CLIENT_ID = os.environ['MOCK_CLIENT_ID']
CLIENT_SECRET = os.environ['MOCK_CLIENT_SECRET']
CERT = os.environ.get('MOCK_CERT', '/certs/server.pem')
KEY = os.environ.get('MOCK_KEY', '/certs/server.key')

LOCK = threading.RLock()
STATE = {
    # GitHub answers the OAuth token exchange in JSON only when the Accept
    # header asks for application/json; otherwise it is form encoded.
    'strict_accept': True,
    'revoke_status': 204,
    # 'pilot' answers like a GitHub App with only Contents and Metadata:
    # creating a repository needs Administration, so it is refused.
    'app_permissions': 'full',
    'users': {'alice': 1001, 'bob': 1002, 'carol': 1003, 'dave': 1004},
    'perms': {},  # 'owner/repo' -> {login: 'admin' | 'push' | 'pull'}
    'orgs': {},  # login -> [org login]
    'browser_user': 'alice',  # who is "signed in" to the mock github.com
}
CODES = {}  # code -> {login, redirect_uri, used}
TOKENS = {}  # token -> {login, revoked}
LOG = []


class HttpError(Exception):
    def __init__(self, status, body=None):
        super().__init__(status)
        self.status = status
        self.body = body if body is not None else {'message': 'Error'}


def now():
    return time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())


# ------------------------------------------------------------------ git
GIT_ENV = {
    'GIT_AUTHOR_NAME': 'Mock GitHub',
    'GIT_AUTHOR_EMAIL': 'mock@example.test',
    'GIT_COMMITTER_NAME': 'Mock GitHub',
    'GIT_COMMITTER_EMAIL': 'mock@example.test',
}


def git(repo, *args, data=None, env=None, check=True):
    e = dict(os.environ, **GIT_ENV)
    if env:
        e.update(env)
    r = subprocess.run(['git', '--git-dir', repo, *args], input=data,
                       capture_output=True, env=e)
    if check and r.returncode != 0:
        raise HttpError(422, {'message': 'git failed', 'detail': r.stderr.decode()[-300:]})
    return r


def out(repo, *args, **kw):
    return git(repo, *args, **kw).stdout.decode().strip()


def repo_path(full):
    if not re.fullmatch(r'[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+', full) or '..' in full:
        raise HttpError(404, {'message': 'Not Found'})
    return os.path.join(REPOS, full + '.git')


def resolve(repo, ref):
    for cand in (ref, 'refs/heads/' + ref):
        r = git(repo, 'rev-parse', '--verify', '--quiet', cand + '^{commit}', check=False)
        if r.returncode == 0:
            return r.stdout.decode().strip()
    raise HttpError(404, {'message': 'Not Found'})


def branch_head(repo, branch):
    r = git(repo, 'rev-parse', '--verify', '--quiet', 'refs/heads/' + branch, check=False)
    return r.stdout.decode().strip() if r.returncode == 0 else None


def is_ancestor(repo, a, b):
    return git(repo, 'merge-base', '--is-ancestor', a, b, check=False).returncode == 0


def make_tree(repo, entries, base_tree=None):
    idx = os.path.join(DATA, 'index-' + secrets.token_hex(8))
    env = {'GIT_INDEX_FILE': idx}
    try:
        if base_tree:
            git(repo, 'read-tree', base_tree, env=env)
        else:
            git(repo, 'read-tree', '--empty', env=env)
        for e in entries:
            if e.get('sha') is None:
                git(repo, 'update-index', '--force-remove', '--', e['path'], env=env)
            else:
                git(repo, 'update-index', '--add', '--cacheinfo',
                    f"{e.get('mode', '100644')},{e['sha']},{e['path']}", env=env)
        return out(repo, 'write-tree', env=env)
    finally:
        if os.path.exists(idx):
            os.remove(idx)


def write_blob(repo, data):
    return out(repo, 'hash-object', '-w', '--stdin', data=data)


def commit_tree(repo, tree, parents, message):
    args = ['commit-tree', tree]
    for p in parents:
        args += ['-p', p]
    return out(repo, *args, data=message.encode())


def commit_files(repo, parent, files, message):
    """files: {path: str | None}; None deletes."""
    entries = []
    for path, content in files.items():
        if content is None:
            entries.append({'path': path, 'sha': None})
        else:
            entries.append({'path': path, 'sha': write_blob(repo, content.encode())})
    base = out(repo, 'rev-parse', parent + '^{tree}') if parent else None
    tree = make_tree(repo, entries, base)
    return commit_tree(repo, tree, [parent] if parent else [], message)


def commit_json(repo, sha):
    fmt = '%H%n%T%n%P%n%an%n%ae%n%aI%n%B'
    lines = out(repo, 'show', '-s', '--format=' + fmt, sha).split('\n')
    return {
        'sha': lines[0],
        'tree': {'sha': lines[1]},
        'parents': [{'sha': p} for p in lines[2].split()],
        'author': {'name': lines[3], 'email': lines[4], 'date': lines[5]},
        'message': '\n'.join(lines[6:]).strip(),
    }


def create_repo(owner, name, files, private=True, admin=None):
    full = f'{owner}/{name}'
    path = repo_path(full)
    if os.path.exists(path):
        raise HttpError(422, {'message': 'Repository creation failed.', 'errors': [
            {'resource': 'Repository', 'code': 'custom', 'field': 'name',
             'message': 'name already exists on this account'}]})
    os.makedirs(os.path.dirname(path), exist_ok=True)
    subprocess.run(['git', 'init', '--bare', '-q', '-b', 'main', path], check=True)
    head = commit_files(path, None, files, 'Initial commit')
    git(path, 'update-ref', 'refs/heads/main', head)
    with LOCK:
        STATE['perms'].setdefault(full, {})
        if admin:
            STATE['perms'][full][admin] = 'admin'
    return {'full_name': full, 'name': name, 'default_branch': 'main', 'private': private,
            'html_url': f'https://github.com/{full}'}


# ------------------------------------------------------------- handler
class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    admin = False

    def log_message(self, *args):
        pass

    # helpers
    def body(self):
        n = int(self.headers.get('Content-Length') or 0)
        raw = self.rfile.read(n) if n else b''
        if not raw:
            return {}
        try:
            return json.loads(raw)
        except ValueError:
            return dict(urllib.parse.parse_qsl(raw.decode()))

    def send(self, status, payload=None, ctype='application/json; charset=utf-8', headers=None):
        if payload is None:
            data = b''
        elif isinstance(payload, (bytes, bytearray)):
            data = bytes(payload)
        elif isinstance(payload, str):
            data = payload.encode()
        else:
            data = json.dumps(payload).encode()
        self.send_response(status)
        if data or status not in (204, 302):
            self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(data)))
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if data:
            self.wfile.write(data)
        return status

    def token_login(self, required=True):
        auth = self.headers.get('Authorization') or ''
        m = re.match(r'(?:Bearer|token)\s+(\S+)', auth)
        tok = TOKENS.get(m.group(1)) if m else None
        if not tok or tok['revoked']:
            if required:
                raise HttpError(401, {'message': 'Bad credentials'})
            return None
        return tok['login']

    def perm(self, login, full, write=False):
        p = STATE['perms'].get(full, {}).get(login)
        if not p or not os.path.exists(repo_path(full)):
            raise HttpError(404, {'message': 'Not Found'})
        if write and p not in ('push', 'admin'):
            raise HttpError(403, {'message': 'Resource not accessible by integration'})
        return p

    def handle_any(self, method):
        entry = {'t': now(), 'method': method, 'path': self.path.split('?')[0]}
        status = 500
        try:
            with LOCK:
                status = (self.route_admin if self.admin else self.route)(method, entry)
        except HttpError as e:
            status = self.send(e.status, e.body)
        except Exception as e:  # keep the mock alive and visible in the log
            entry['error'] = repr(e)[:300]
            status = self.send(500, {'message': 'mock error'})
        entry['status'] = status
        if not self.admin:
            LOG.append(entry)

    def do_GET(self):
        self.handle_any('GET')

    def do_POST(self):
        self.handle_any('POST')

    def do_PATCH(self):
        self.handle_any('PATCH')

    def do_DELETE(self):
        self.handle_any('DELETE')

    # GitHub routes
    def route(self, method, entry):
        u = urllib.parse.urlsplit(self.path)
        q = dict(urllib.parse.parse_qsl(u.query))
        path = urllib.parse.unquote(u.path)
        entry['accept'] = self.headers.get('Accept')

        if method == 'GET' and path == '/login/oauth/authorize':
            entry.update(client_id_ok=q.get('client_id') == CLIENT_ID,
                         redirect_uri=q.get('redirect_uri'), scope=q.get('scope'),
                         state_present=bool(q.get('state')))
            if q.get('client_id') != CLIENT_ID:
                return self.send(404, 'Not Found', 'text/plain')
            code = secrets.token_hex(10)
            login = STATE['browser_user']
            CODES[code] = {'login': login, 'redirect_uri': q.get('redirect_uri'), 'used': False}
            entry['login'] = login
            target = q['redirect_uri'] + '?' + urllib.parse.urlencode(
                {'code': code, 'state': q.get('state', '')})
            return self.send(302, None, headers={'Location': target})

        if method == 'POST' and path == '/login/oauth/access_token':
            b = self.body()
            accept = [p.split(';')[0].strip() for p in (self.headers.get('Accept') or '').split(',')]
            as_json = 'application/json' in accept or not STATE['strict_accept']
            entry.update(client_ok=b.get('client_id') == CLIENT_ID and b.get('client_secret') == CLIENT_SECRET,
                         redirect_uri=b.get('redirect_uri'), json_reply=as_json)
            c = CODES.get(b.get('code'))
            if not entry['client_ok']:
                result = {'error': 'incorrect_client_credentials'}
            elif not c or c['used'] or c['redirect_uri'] != b.get('redirect_uri'):
                result = {'error': 'bad_verification_code',
                          'error_description': 'The code passed is incorrect or expired.'}
            else:
                c['used'] = True
                tok = 'ghu_mock' + secrets.token_hex(16)
                TOKENS[tok] = {'login': c['login'], 'revoked': False}
                entry['login'] = c['login']
                result = {'access_token': tok, 'token_type': 'bearer', 'scope': '',
                          'expires_in': 28800, 'refresh_token': 'ghr_mock' + secrets.token_hex(16),
                          'refresh_token_expires_in': 15897600}
            if as_json:
                return self.send(200, result)
            return self.send(200, urllib.parse.urlencode(result), 'application/x-www-form-urlencoded; charset=utf-8')

        m = re.fullmatch(r'/applications/([^/]+)/token', path)
        if method == 'DELETE' and m:
            auth = self.headers.get('Authorization') or ''
            basic_ok = auth == 'Basic ' + base64.b64encode(f'{CLIENT_ID}:{CLIENT_SECRET}'.encode()).decode()
            b = self.body()
            tok = TOKENS.get(b.get('access_token'))
            entry.update(basic_ok=basic_ok, path_client_ok=m.group(1) == CLIENT_ID,
                         token_known=bool(tok), login=tok and tok['login'])
            if not basic_ok:
                raise HttpError(404, {'message': 'Not Found'})
            if STATE['revoke_status'] != 204:
                raise HttpError(STATE['revoke_status'], {'message': 'Server Error'})
            if tok:
                tok['revoked'] = True
            return self.send(204)

        login = self.token_login()
        entry['login'] = login

        if method == 'GET' and path == '/user':
            return self.send(200, {'id': STATE['users'].get(login, 0), 'login': login, 'name': login.title()})

        if method == 'POST' and path == '/graphql':
            return self.send(200, {'data': {'viewer': {'login': login, 'organizations': {'nodes': [
                {'login': o, 'viewerCanCreateRepositories': True} for o in STATE['orgs'].get(login, [])]}}}})

        if method == 'GET' and path == '/user/repos':
            repos = []
            for full, perms in sorted(STATE['perms'].items()):
                if login in perms and os.path.exists(repo_path(full)):
                    repos.append({'name': full.split('/')[1], 'full_name': full, 'default_branch': 'main'})
            return self.send(200, repos)

        m = re.fullmatch(r'/(?:user|orgs/([^/]+))/repos', path)
        if method == 'POST' and m:
            b = self.body()
            if STATE['app_permissions'] == 'pilot':
                raise HttpError(403, {'message': 'Resource not accessible by integration'})
            owner = m.group(1) or login
            if m.group(1) and m.group(1) not in STATE['orgs'].get(login, []):
                raise HttpError(404, {'message': 'Not Found'})
            files = {'README.md': f"# {b.get('name')}\n"} if b.get('auto_init') else {}
            return self.send(201, create_repo(owner, b.get('name', ''), files, b.get('private', True), login))

        m = re.fullmatch(r'/repos/([^/]+/[^/]+)(/.*)?', path)
        if not m:
            raise HttpError(404, {'message': 'Not Found'})
        full, rest = m.group(1), m.group(2) or ''
        entry['repo'] = full
        write = method != 'GET'
        p = self.perm(login, full, write)
        repo = repo_path(full)

        if method == 'GET' and rest == '':
            return self.send(200, {'full_name': full, 'name': full.split('/')[1], 'default_branch': 'main',
                                   'private': True, 'permissions': {
                                       'admin': p == 'admin', 'push': p in ('push', 'admin'), 'pull': True}})

        m = re.fullmatch(r'/git/ref/heads/(.+)', rest)
        if method == 'GET' and m:
            sha = branch_head(repo, m.group(1))
            if not sha:
                raise HttpError(404, {'message': 'Not Found'})
            return self.send(200, {'ref': 'refs/heads/' + m.group(1), 'object': {'sha': sha, 'type': 'commit'}})

        if method == 'POST' and rest == '/git/refs':
            b = self.body()
            ref = b.get('ref', '')
            if git(repo, 'rev-parse', '--verify', '--quiet', ref, check=False).returncode == 0:
                raise HttpError(422, {'message': 'Reference already exists'})
            git(repo, 'update-ref', ref, b['sha'], '')
            entry['ref'] = ref
            return self.send(201, {'ref': ref, 'object': {'sha': b['sha'], 'type': 'commit'}})

        m = re.fullmatch(r'/git/refs/heads/(.+)', rest)
        if method == 'PATCH' and m:
            b = self.body()
            branch, new = m.group(1), b.get('sha')
            old = branch_head(repo, branch)
            ff = bool(old) and is_ancestor(repo, old, new)
            entry.update(branch=branch, force=b.get('force'), fast_forward=ff, old=old, new=new)
            if not old:
                raise HttpError(422, {'message': 'Reference does not exist'})
            if not ff and not b.get('force'):
                raise HttpError(422, {'message': 'Update is not a fast forward'})
            git(repo, 'update-ref', 'refs/heads/' + branch, new, old)
            return self.send(200, {'ref': 'refs/heads/' + branch, 'object': {'sha': new, 'type': 'commit'}})
        if method == 'DELETE' and m:
            if not branch_head(repo, m.group(1)):
                raise HttpError(422, {'message': 'Reference does not exist'})
            git(repo, 'update-ref', '-d', 'refs/heads/' + m.group(1))
            entry['branch'] = m.group(1)
            return self.send(204)

        if method == 'POST' and rest == '/git/blobs':
            b = self.body()
            data = base64.b64decode(b['content']) if b.get('encoding') == 'base64' else b['content'].encode()
            return self.send(201, {'sha': write_blob(repo, data)})

        if method == 'POST' and rest == '/git/trees':
            b = self.body()
            return self.send(201, {'sha': make_tree(repo, b.get('tree', []), b.get('base_tree'))})

        m = re.fullmatch(r'/git/trees/([0-9a-f]{40})', rest)
        if method == 'GET' and m:
            listing = out(repo, 'ls-tree', '-r', '-t', m.group(1))
            tree = []
            for line in filter(None, listing.split('\n')):
                meta, p_ = line.split('\t', 1)
                mode, typ, sha = meta.split()
                tree.append({'path': p_, 'mode': mode, 'type': typ, 'sha': sha})
            return self.send(200, {'sha': m.group(1), 'tree': tree, 'truncated': False})

        if method == 'POST' and rest == '/git/commits':
            b = self.body()
            sha = commit_tree(repo, b['tree'], b.get('parents', []), b.get('message', ''))
            return self.send(201, {'sha': sha})

        m = re.fullmatch(r'/git/commits/([0-9a-f]{40})', rest)
        if method == 'GET' and m:
            return self.send(200, commit_json(repo, resolve(repo, m.group(1))))

        if method == 'POST' and rest == '/merges':
            b = self.body()
            base_sha = branch_head(repo, b['base'])
            head_sha = resolve(repo, b['head'])
            entry.update(base=b['base'], head=b['head'])
            if is_ancestor(repo, head_sha, base_sha):
                entry['result'] = 'nothing'
                return self.send(204)
            r = git(repo, 'merge-tree', '--write-tree', '--no-messages', base_sha, head_sha, check=False)
            if r.returncode == 1:
                entry['result'] = 'conflict'
                raise HttpError(409, {'message': 'Merge conflict'})
            tree = r.stdout.decode().split('\n')[0].strip()
            sha = commit_tree(repo, tree, [base_sha, head_sha], f"Merge {b['head']} into {b['base']}")
            git(repo, 'update-ref', 'refs/heads/' + b['base'], sha, base_sha)
            entry['result'] = 'merged'
            return self.send(201, {'sha': sha, 'commit': commit_json(repo, sha)})

        m = re.fullmatch(r'/compare/(.+)\.\.\.(.+)', rest)
        if method == 'GET' and m:
            base_sha, head_sha = resolve(repo, m.group(1)), resolve(repo, m.group(2))
            ahead = int(out(repo, 'rev-list', '--count', f'{base_sha}..{head_sha}'))
            behind = int(out(repo, 'rev-list', '--count', f'{head_sha}..{base_sha}'))
            status = ('identical' if not ahead and not behind else 'ahead' if not behind
                      else 'behind' if not ahead else 'diverged')
            shas = out(repo, 'rev-list', '--reverse', f'{base_sha}..{head_sha}').split()
            commits = [{'sha': s, 'commit': {k: v for k, v in commit_json(repo, s).items()
                                             if k in ('message', 'author')}} for s in shas]
            entry['compare_status'] = status
            return self.send(200, {'status': status, 'ahead_by': ahead, 'behind_by': behind,
                                   'commits': commits, 'files': []})

        m = re.fullmatch(r'/zipball/(.+)', rest)
        if method == 'GET' and m:
            sha = resolve(repo, m.group(1))
            prefix = f"{full.replace('/', '-')}-{sha[:7]}/"
            data = git(repo, 'archive', '--format=zip', '--prefix=' + prefix, sha).stdout
            return self.send(200, data, 'application/zip')

        m = re.fullmatch(r'/contents/(.+)', rest)
        if method == 'GET' and m:
            sha = resolve(repo, q.get('ref', 'main'))
            r = git(repo, 'cat-file', 'blob', f'{sha}:{m.group(1)}', check=False)
            if r.returncode != 0:
                raise HttpError(404, {'message': 'Not Found'})
            return self.send(200, r.stdout, 'application/vnd.github.raw')

        raise HttpError(404, {'message': 'Not Found'})

    # control API for the test driver
    def route_admin(self, method, entry):
        u = urllib.parse.urlsplit(self.path)
        q = dict(urllib.parse.parse_qsl(u.query))
        b = self.body() if method != 'GET' else {}
        if u.path == '/admin/config' and method == 'POST':
            for k, v in b.items():
                if k == 'perms':
                    for full, pm in v.items():
                        STATE['perms'].setdefault(full, {}).update(pm)
                        STATE['perms'][full] = {k2: v2 for k2, v2 in STATE['perms'][full].items() if v2}
                else:
                    STATE[k] = v
            return self.send(200, {k: STATE[k] for k in ('strict_accept', 'revoke_status', 'app_permissions', 'browser_user', 'perms')})
        if u.path == '/admin/repo' and method == 'POST':
            owner, name = b['full_name'].split('/')
            res = create_repo(owner, name, b.get('files', {}), True, None)
            STATE['perms'][b['full_name']].update(b.get('perms', {}))
            return self.send(201, res)
        if u.path == '/admin/commit' and method == 'POST':
            repo = repo_path(b['full_name'])
            branch = b.get('branch', 'main')
            head = branch_head(repo, branch)
            parent = b.get('parent') or head
            sha = commit_files(repo, parent, b.get('files', {}), b.get('message', 'Remote edit'))
            if b.get('parents_extra'):
                tree = out(repo, 'rev-parse', sha + '^{tree}')
                sha = commit_tree(repo, tree, [parent] + b['parents_extra'], b.get('message', 'Merge'))
            git(repo, 'update-ref', 'refs/heads/' + branch, sha)
            return self.send(200, {'sha': sha, 'previous': head})
        if u.path == '/admin/delete-branch' and method == 'POST':
            repo = repo_path(b['full_name'])
            if b['branch'] == 'main' or not branch_head(repo, b['branch']):
                raise HttpError(422, {'message': 'Reference does not exist or is the default branch'})
            git(repo, 'update-ref', '-d', 'refs/heads/' + b['branch'])
            return self.send(204)
        if u.path == '/admin/ref':
            return self.send(200, {'sha': branch_head(repo_path(q['full_name']), q.get('branch', 'main'))})
        if u.path == '/admin/branches':
            refs = out(repo_path(q['full_name']), 'for-each-ref', '--format=%(refname:short) %(objectname)', 'refs/heads')
            return self.send(200, dict(line.split() for line in refs.split('\n') if line))
        if u.path == '/admin/file':
            repo = repo_path(q['full_name'])
            r = git(repo, 'cat-file', 'blob', f"{resolve(repo, q.get('ref', 'main'))}:{q['path']}", check=False)
            return self.send(200, {'exists': r.returncode == 0, 'content': r.stdout.decode(errors='replace')})
        if u.path == '/admin/history':
            repo = repo_path(q['full_name'])
            shas = out(repo, 'rev-list', '--topo-order', q.get('ref', 'main')).split()
            return self.send(200, [commit_json(repo, s) for s in shas])
        if u.path == '/admin/is-ancestor':
            repo = repo_path(q['full_name'])
            return self.send(200, {'result': is_ancestor(repo, q['a'], q['b'])})
        if u.path == '/admin/revoke' and method == 'POST':
            n = 0
            for t in TOKENS.values():
                if t['login'] == b['login'] and not t['revoked']:
                    t['revoked'] = True
                    n += 1
            return self.send(200, {'revoked': n})
        if u.path == '/admin/tokens':
            return self.send(200, [{'token': k, **v} for k, v in TOKENS.items()])
        if u.path == '/admin/log':
            since = int(q.get('since', 0))
            return self.send(200, {'next': len(LOG), 'entries': LOG[since:]})
        if u.path == '/admin/reset' and method == 'POST':
            shutil.rmtree(REPOS, ignore_errors=True)
            os.makedirs(REPOS, exist_ok=True)
            CODES.clear()
            TOKENS.clear()
            LOG.clear()
            STATE.update(strict_accept=True, revoke_status=204, app_permissions='full', perms={}, orgs={},
                         browser_user='alice')
            return self.send(200, {'ok': True})
        raise HttpError(404, {'message': 'unknown admin path'})


class AdminHandler(Handler):
    admin = True


def main():
    os.makedirs(REPOS, exist_ok=True)
    admin = ThreadingHTTPServer(('0.0.0.0', 8081), AdminHandler)
    threading.Thread(target=admin.serve_forever, daemon=True).start()
    srv = ThreadingHTTPServer(('0.0.0.0', 443), Handler)
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain(CERT, KEY)
    srv.socket = ctx.wrap_socket(srv.socket, server_side=True)
    print('mock GitHub listening on 443 (TLS) and 8081 (control)', flush=True)
    srv.serve_forever()


if __name__ == '__main__':
    main()
