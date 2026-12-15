"""Shared web-API helpers for the #101, #102, #120, #121 and #122 local runs.

Session is the one in doc/testing/fixtures/compile-scratch-163/drive.py, plus the calls these runs
need: upload a project, replace a file, compile, stop, clear cached files, SyncTeX, fetch outputs.
"""
import hashlib
import http.cookiejar
import io
import json
import os
import re
import secrets
import subprocess
import time
import urllib.error
import urllib.request
import zipfile


class Session:
    def __init__(self, base, email, password):
        self.base = base.rstrip('/')
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        self.csrf = None
        self.csrf = self._csrf('/login')
        for _ in range(6):
            code, body = self.call('POST', '/login', {'email': email, 'password': password})
            if code != 429:
                break
            time.sleep(65)
        assert code == 200 and b'redir' in body, f'login failed: HTTP {code}'
        self.csrf = self._csrf('/project')

    def _csrf(self, path):
        code, page = self.call('GET', path)
        return re.search(rb'name="ol-csrfToken" content="([^"]+)"', page).group(1).decode()

    def call(self, method, path, body=None, timeout=60, files=None):
        headers = {'Accept': 'application/json'}
        data = None
        if files is not None:
            boundary = secrets.token_hex(16)
            parts = [f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
                     for k, v in (body or {}).items()]
            for k, (fname, content) in files.items():
                parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"; filename="{fname}"\r\n'
                             f'Content-Type: application/octet-stream\r\n\r\n'.encode() + content + b'\r\n')
            data = b''.join(parts) + f'--{boundary}--\r\n'.encode()
            headers.update({'Content-Type': f'multipart/form-data; boundary={boundary}', 'X-Csrf-Token': self.csrf})
        elif body is not None:
            data = json.dumps({**body, '_csrf': self.csrf}).encode()
            headers.update({'Content-Type': 'application/json', 'X-Csrf-Token': self.csrf})
        elif method in ('DELETE', 'POST'):
            headers['X-Csrf-Token'] = self.csrf
        url = path if path.startswith('http') else self.base + path
        req = urllib.request.Request(url, data=data, method=method, headers=headers)
        try:
            with self.opener.open(req, timeout=timeout) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.read()

    def upload_project(self, name, files):
        """files: {path: str or bytes}. Returns the project id."""
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, 'w') as z:
            for path, content in files.items():
                z.writestr(path, content)
        code, body = self.call('POST', '/project/new/upload', {'name': name + '.zip'},
                               files={'qqfile': (name + '.zip', buf.getvalue())}, timeout=120)
        assert code == 200, f'upload failed: HTTP {code} {body[:200]!r}'
        return json.loads(body)['project_id']

    def entities(self, pid):
        code, body = self.call('GET', f'/project/{pid}/entities')
        return json.loads(body)['entities']

    def replace_file(self, pid, root_folder, path, content):
        """Upload over an existing path; a text file keeps its doc and gets the new content."""
        folder, _, name = path.rpartition('/')
        body = {'name': name}
        if folder:
            body['relativePath'] = path
        data = content.encode() if isinstance(content, str) else content
        code, out = self.call('POST', f'/project/{pid}/upload?folder_id={root_folder}', body,
                              files={'qqfile': (name, data)}, timeout=120)
        assert code == 200, f'replace {path} failed: HTTP {code} {out[:200]!r}'

    def settings(self, pid, **values):
        return self.call('POST', f'/project/{pid}/settings', values)[0]

    def compile(self, pid, timeout=900, **extra):
        for _ in range(10):
            result = self._compile(pid, timeout, **extra)
            if result.get('status') != 'too-recently-compiled':
                return result
            time.sleep(3)
        return result

    def _compile(self, pid, timeout, **extra):
        t0 = time.time()
        code, body = self.call('POST', f'/project/{pid}/compile?auto_compile=false',
                               {'check': 'silent', 'draft': False, 'incrementalCompilesEnabled': True,
                                'stopOnFirstError': False, **extra}, timeout=timeout)
        try:
            result = json.loads(body)
        except ValueError:
            result = {}
        result['_http'], result['_seconds'] = code, round(time.time() - t0, 2)
        return result

    def stop(self, pid):
        return self.call('POST', f'/project/{pid}/compile/stop', {})[0]

    def clear_cache(self, pid):
        return self.call('DELETE', f'/project/{pid}/output')[0]

    def output(self, result, path):
        f = next((f for f in result.get('outputFiles', []) if f.get('path') == path), None)
        if not f:
            return None
        code, data = self.call('GET', f['url'], timeout=300)
        return data if code == 200 else None


LIVE_MONGO = 'iitmandi-latex-mongo'


def mongo_container():
    """The throwaway stack's database container from MONGO_CONTAINER. Never the live one."""
    name = os.environ.get('MONGO_CONTAINER', '').strip()
    if not name:
        raise SystemExit('MONGO_CONTAINER is not set: name the database container of the throwaway stack.')
    if name == LIVE_MONGO:
        raise SystemExit(f'MONGO_CONTAINER={LIVE_MONGO} is the live database. Use the throwaway stack\'s container.')
    return name


def root_folder(pid):
    """Local only: the root folder id, which the upload route needs and no JSON route returns."""
    js = f'print(db.projects.findOne({{_id: ObjectId("{pid}")}}).rootFolder[0]._id.toString())'
    return subprocess.check_output(['docker', 'exec', mongo_container(), 'mongosh', '--quiet', 'sharelatex', '--eval', js],
                                   text=True).strip()


def doc_ids(pid):
    """Local only: {path: doc id} for every doc, for the rootDocId setting."""
    js = ('const out = {}; const walk = (f, p) => { for (const d of f.docs) out[p + d.name] = d._id.toString();'
          ' for (const c of f.folders) walk(c, p + c.name + "/") };'
          f' walk(db.projects.findOne({{_id: ObjectId("{pid}")}}).rootFolder[0], ""); print(JSON.stringify(out))')
    return json.loads(subprocess.check_output(['docker', 'exec', mongo_container(), 'mongosh', '--quiet', 'sharelatex', '--eval', js],
                                              text=True))


def pdf_facts(data):
    """sha256, size and page count of PDF bytes, using pdfinfo and pdftotext from poppler."""
    if not data:
        return {'sha256': None, 'bytes': 0, 'pages': None, 'text': ''}
    pages = None
    info = subprocess.run(['pdfinfo', '-'], input=data, capture_output=True)
    m = re.search(rb'Pages:\s+(\d+)', info.stdout)
    if m:
        pages = int(m.group(1))
    text = subprocess.run(['pdftotext', '-layout', '-', '-'], input=data, capture_output=True).stdout.decode('utf-8', 'replace')
    return {'sha256': hashlib.sha256(data).hexdigest()[:16], 'bytes': len(data), 'pages': pages, 'text': text}


def creds(path):
    """A file with the email on line 1 and the password on line 2."""
    return open(path).read().split('\n')[:2]
