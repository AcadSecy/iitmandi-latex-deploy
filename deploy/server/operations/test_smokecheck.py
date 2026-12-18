import base64
import datetime as dt
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import socket
import struct
import subprocess
import tempfile
import threading
import unittest
from unittest.mock import patch
import urllib.parse

spec = importlib.util.spec_from_file_location('smokecheck', Path(__file__).with_name('smoke-check.py'))
s = importlib.util.module_from_spec(spec)
spec.loader.exec_module(s)

PUBLIC = 'https://latex.iitmandi.ac.in'
ORIGIN = 'http://127.0.0.1:8080'
SHA = '013c3b7d01d6b4353c2b1f3ac967c5a3564f3003'
DIGEST = 'sha256:' + 'c1' * 32
PROJECT = '0123456789abcdef01234567'
DOC = 'fedcba9876543210fedcba98'
HANDSHAKE = b'm-ws9yskqPrHnEGhUvQM:60:60:websocket'
NGINX_502 = b'<html><head><title>502 Bad Gateway</title></head></html>'
SID = 'm-ws9yskqPrHnEGhUvQM'


def rejected(message):
    return '5:::' + json.dumps({'name': 'connectionRejected', 'args': [{'message': message}]})


LOGGED_OUT = ('1::', rejected('invalid session'), '0::')
DRAINING = ('1::', rejected('retry'), '0::')


def page(mailbox='latex-support@iitmandi.ac.in', version='013c3b7d01d6'):
    link = f'<a href="mailto:{mailbox}">{mailbox}</a>' if mailbox else (
        '<p class="alert">Support email is not available yet.</p>')
    return (f'<h1>Report a problem</h1><dd><code>{version}</code></dd>'
            f'<dd><code>iitmandi-latex-smoke-check</code></dd>{link}').encode()


def frame(*packets):
    return ''.join(f'\ufffd{len(p.encode("utf-16-le")) // 2}\ufffd{p}' for p in packets).encode()


class FakeHttp:
    """Answers by method and address prefix; the first matching route wins."""

    def __init__(self, routes):
        self.routes, self.calls, self.cookies = routes, [], {}

    def request(self, method, url, data=None, headers=None, timeout=None):
        self.calls.append((method, url, data, headers or {}))
        for m, prefix, answer in self.routes:
            if m == method and url.startswith(prefix):
                r = answer(url, data, headers or {}) if callable(answer) else answer
                set_cookie = r.headers.get('set-cookie')
                if set_cookie:
                    name, _, rest = set_cookie.partition('=')
                    self.cookies[name.strip()] = rest.partition(';')[0].strip()
                return r
        return s.Response(404, b'not found')

    def cookie_header(self, url):
        if not self.cookies:
            return None
        return '; '.join(f'{k}={v}' for k, v in self.cookies.items())


class FakeWebSocket:
    def __init__(self, status=101, messages=LOGGED_OUT, error=None, on_send=None):
        self.status, self.open = status, status == 101
        self.messages, self.error, self.closed = list(messages), error, False
        self.on_send, self.sent = on_send, []

    def send(self, opcode, payload=b''):
        self.sent.append((opcode, payload))
        if self.on_send:
            self.on_send(opcode, payload, self)

    def receive(self):
        if self.messages:
            return self.messages.pop(0)
        if self.error:
            raise self.error
        return None

    def close(self):
        self.closed = True


class FakeSockets:
    """Opens a WebSocket by address prefix, or raises what it is given."""

    def __init__(self, **by_prefix):
        self.by_prefix, self.opened = by_prefix, []

    def __call__(self, url, headers=None, timeout=10):
        self.opened.append((url, headers or {}))
        answer = next((v for k, v in self.by_prefix.items() if url.startswith(k)), None)
        if isinstance(answer, Exception):
            raise answer
        return answer() if callable(answer) else FakeWebSocket()


def healthy(**changes):
    routes = {
        'origin status': ('GET', ORIGIN + '/status', s.Response(200, b'web is alive (web)', elapsed_ms=3)),
        'public status': ('GET', PUBLIC + '/status', s.Response(200, b'web is alive (web)', elapsed_ms=20)),
        'public handshake': ('GET', PUBLIC + '/socket.io/1/?', s.Response(200, HANDSHAKE, elapsed_ms=18)),
        'origin handshake': ('GET', ORIGIN + '/socket.io/1/?', proxied_handshake),
        'mail link': ('GET', PUBLIC + '/report-problem/email',
                      s.Response(302, b'', {'Location': 'mailto:latex-support@iitmandi.ac.in?subject=x'})),
        'report page': ('GET', PUBLIC + '/report-problem', s.Response(200, page(), elapsed_ms=40)),
    }
    routes.update(changes)
    return FakeHttp([r for r in routes.values() if r])


def proxied_handshake(url, data, headers):
    # the origin's own vhost redirects anything that did not come through the proxy
    if headers.get('Host') == 'latex.iitmandi.ac.in' and headers.get('X-Forwarded-Proto') == 'https':
        return s.Response(200, HANDSHAKE, elapsed_ms=2)
    return s.Response(308, b'', {'Location': PUBLIC + '/socket.io/1/'})


def container(commit=SHA, running=True, tag=None):
    return [{
        'Image': 'sha256:running-image',
        'State': {'Running': running, 'StartedAt': '2026-12-02T05:55:00Z'},
        'Config': {
            'Image': tag or f'ghcr.io/acadsecy/iitmandi-latex-server:{SHA}',
            'Labels': {'com.overleaf.ce.revision': commit,
                       'org.iitmandi.compile-image': 'ghcr.io/acadsecy/iitmandi-latex-server-base@sha256:187c'},
            'Env': ['OVERLEAF_SESSION_SECRET=never-record-this',
                    'TEX_LIVE_DOCKER_IMAGE=iitmandi/texlive-pi:2026.1'],
        },
    }]


def docker(inspect=None, digests=None):
    def fake(*args):
        if args[0] == 'inspect':
            return inspect or container()
        return [{'RepoDigests': digests if digests is not None else
                 [f'ghcr.io/acadsecy/iitmandi-latex-server@{DIGEST}']}]
    return fake


class SmokeTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.state = Path(self.tmp.name) / 'deploy'
        self.state.mkdir()
        (self.state / 'deployed-commit').write_text(SHA + '\n')
        (self.state / 'last-success.json').write_text(json.dumps({'commit': SHA, 'at': 1764654900}))
        expiry = s.now() + dt.timedelta(days=120)
        self.sockets = FakeSockets()
        self.patches = [
            patch.dict(os.environ, {}, clear=True),
            patch.object(s, 'certificate_expiry', return_value=expiry),
            patch.object(s, 'docker_json', side_effect=docker()),
            patch.object(s, 'image_id', return_value='sha256:compile-image'),
            patch.object(s, 'websocket', side_effect=lambda *a: self.sockets(*a)),
        ]
        for p in self.patches:
            p.start()

    def tearDown(self):
        for p in reversed(self.patches):
            p.stop()
        self.tmp.cleanup()

    def run_smoke(self, client, *extra, env=None):
        argv = ['--public', PUBLIC, '--origin', ORIGIN, '--container', 'iitmandi-latex',
                '--state', str(self.state), '--label', 'unit test', *extra]
        with patch.dict(os.environ, env or {}):
            return s.smoke(s.parse(argv), client, environ=os.environ)

    def rows(self, result):
        return {(r['layer'], r['check']): r for r in result['rows']}

    def test_every_layer_passes_and_exit_code_is_zero(self):
        result = self.run_smoke(healthy())
        statuses = [(r['layer'], r['status']) for r in result['rows']]
        self.assertEqual(statuses, [
            ('origin', 'pass'), ('public', 'pass'), ('editor', 'pass'), ('editor', 'pass'),
            ('editor', 'skip'), ('compile', 'skip'), ('support', 'pass'), ('release', 'pass')])
        self.assertEqual(result['exit_code'], 0)
        self.assertEqual(result['failed_layers'], [])
        release = result['rows'][-1]
        self.assertEqual(release['data']['digest'], DIGEST)
        self.assertEqual(release['data']['commit'], SHA)
        self.assertTrue(release['data']['compile_alias_matches'])
        self.assertIn('certificate valid until', result['rows'][1]['evidence'])
        logged_out = self.rows(result)['editor', 'real-time handshake and WebSocket, logged out']
        self.assertIn('refused the logged-out session, as it should', logged_out['evidence'])
        self.assertEqual(logged_out['data']['rejection'], 'invalid session')
        self.assertTrue(logged_out['data']['connected'])
        for r in result['rows']:
            self.assertRegex(r['checked_at'], r'^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$')
            self.assertTrue(r['owner'])

    def test_real_time_stopped_fails_only_the_editor_layer(self):
        # the real-time service stopped: nginx answers 502 for /socket.io, web /status stays 200
        down = s.Response(502, NGINX_502, elapsed_ms=1)
        result = self.run_smoke(healthy(**{'public handshake': ('GET', PUBLIC + '/socket.io/1/?', down),
                                           'origin handshake': ('GET', ORIGIN + '/socket.io/1/?', down)}))
        self.assertEqual(result['failed_layers'], ['editor'])
        self.assertEqual(result['exit_code'], 4)
        rows = self.rows(result)
        self.assertEqual(rows['origin', 'web status']['status'], 'pass')
        self.assertEqual(rows['public', 'web status']['status'], 'pass')
        evidence = rows['editor', 'real-time handshake and WebSocket, logged out']['evidence']
        self.assertIn('handshake HTTP 502', evidence)
        self.assertIn('not a real-time handshake', evidence)
        self.assertEqual(self.sockets.opened, [])

    def test_real_time_shutting_down_fails_the_editor_layer_while_the_handshake_answers(self):
        # after SIGTERM the service drains: it still hands out sessions but
        # refuses every new connection until its last editor has left
        self.sockets.by_prefix = {PUBLIC: lambda: FakeWebSocket(messages=DRAINING),
                                  ORIGIN: lambda: FakeWebSocket(messages=DRAINING)}
        result = self.run_smoke(healthy())
        self.assertEqual(result['failed_layers'], ['editor'])
        self.assertEqual(result['exit_code'], 4)
        for check in ('real-time handshake and WebSocket, logged out',
                      'real-time handshake and WebSocket at the origin, as the proxy sends them'):
            row = self.rows(result)['editor', check]
            self.assertEqual(row['status'], 'fail')
            self.assertIn('handshake HTTP 200', row['evidence'])
            self.assertIn('refused with "retry"', row['evidence'])
            self.assertIn('shutting down', row['evidence'])
            self.assertEqual(row['data']['rejection'], 'retry')

    def test_websocket_refused_by_the_proxy_fails_the_public_editor_row_only(self):
        self.sockets.by_prefix = {PUBLIC: lambda: FakeWebSocket(status=400, messages=())}
        result = self.run_smoke(healthy())
        rows = self.rows(result)
        public = rows['editor', 'real-time handshake and WebSocket, logged out']
        self.assertEqual(public['status'], 'fail')
        self.assertIn('WebSocket upgrade answered HTTP 400', public['evidence'])
        self.assertIn('fall back to slower polling', public['evidence'])
        self.assertEqual(rows['editor', 'real-time handshake and WebSocket at the origin, '
                                    'as the proxy sends them']['status'], 'pass')
        self.assertEqual(result['exit_code'], 4)

    def test_websocket_errors_and_silence_fail(self):
        cases = (
            (ConnectionResetError(104, 'Connection reset by peer'), 'WebSocket not opened: ConnectionResetError'),
            (lambda: FakeWebSocket(messages=('1::',), error=TimeoutError('timed out')),
             'connected) but no answer to the logged-out session: TimeoutError timed out'),
            (lambda: FakeWebSocket(messages=()), 'never connected) but no answer'),
            (lambda: FakeWebSocket(messages=('7:::1+0',)), 'socket.io error: client not handshaken (reconnect)'),
            (lambda: FakeWebSocket(messages=('1::', rejected('error'), '0::')), 'then refused: error'),
        )
        for answer, expected in cases:
            self.sockets.by_prefix = {PUBLIC: answer}
            result = self.run_smoke(healthy())
            row = self.rows(result)['editor', 'real-time handshake and WebSocket, logged out']
            self.assertEqual(row['status'], 'fail', expected)
            self.assertIn(expected, row['evidence'])
            self.assertEqual(result['exit_code'], 4)

    def test_handshake_without_websocket_fails(self):
        polling = s.Response(200, SID.encode() + b':60:60:xhr-polling')
        result = self.run_smoke(healthy(**{'public handshake': ('GET', PUBLIC + '/socket.io/1/?', polling)}))
        row = self.rows(result)['editor', 'real-time handshake and WebSocket, logged out']
        self.assertIn('WebSocket not offered (transports xhr-polling)', row['evidence'])

    def test_origin_checks_send_the_proxy_headers(self):
        client = healthy()
        self.run_smoke(client)
        origin_calls = [c for c in client.calls if c[1].startswith(ORIGIN + '/socket.io/')]
        self.assertEqual(len(origin_calls), 1)
        self.assertEqual(origin_calls[0][3]['Host'], 'latex.iitmandi.ac.in')
        self.assertEqual(origin_calls[0][3]['X-Forwarded-Proto'], 'https')
        (public_url, public_headers), (origin_url, origin_headers) = self.sockets.opened
        self.assertEqual(public_url, f'{PUBLIC}/socket.io/1/websocket/{SID}')
        self.assertEqual(public_headers, {'Origin': PUBLIC})
        self.assertEqual(origin_url, f'{ORIGIN}/socket.io/1/websocket/{SID}')
        self.assertEqual(origin_headers['Host'], 'latex.iitmandi.ac.in')
        self.assertEqual(origin_headers['X-Forwarded-Proto'], 'https')
        self.assertEqual(origin_headers['Origin'], PUBLIC)

    def test_origin_unreachable_while_public_answers(self):
        refused = s.Response(error='ConnectionRefusedError [Errno 111] Connection refused')
        result = self.run_smoke(healthy(**{'origin status': ('GET', ORIGIN + '/status', refused),
                                           'origin handshake': ('GET', ORIGIN + '/socket.io/1/?', refused)}))
        self.assertEqual(result['failed_layers'], ['origin', 'editor'])
        self.assertEqual(result['exit_code'], 1 + 4)
        rows = self.rows(result)
        self.assertIn('no answer', rows['origin', 'web status']['evidence'])
        self.assertEqual(rows['public', 'web status']['status'], 'pass')
        self.assertEqual(rows['editor', 'real-time handshake and WebSocket, logged out']['status'], 'pass')

    def test_public_down_is_its_own_layer(self):
        timeout = s.Response(error='TimeoutError timed out')
        result = self.run_smoke(healthy(**{'public status': ('GET', PUBLIC + '/status', timeout)}))
        self.assertEqual(result['failed_layers'], ['public'])
        self.assertEqual(result['exit_code'], 2)

    def test_a_closed_editor_answers_200_but_fails(self):
        closed = s.Response(200, b'web editor is closed (web)')
        result = self.run_smoke(healthy(**{'public status': ('GET', PUBLIC + '/status', closed)}))
        self.assertEqual(result['failed_layers'], ['public'])
        self.assertIn('web editor is closed', result['rows'][1]['evidence'])

    def test_certificate_close_to_expiry_fails_public(self):
        with patch.object(s, 'certificate_expiry', return_value=s.now() + dt.timedelta(days=3)):
            result = self.run_smoke(healthy())
        self.assertEqual(result['failed_layers'], ['public'])

    def test_support_mailbox_on_a_reserved_domain_fails(self):
        reserved = s.Response(200, page('admin@iitmandi-latex.test'))
        result = self.run_smoke(healthy(**{'report page': ('GET', PUBLIC + '/report-problem', reserved)}))
        self.assertEqual(result['failed_layers'], ['support'])
        self.assertEqual(result['exit_code'], 16)
        support = self.rows(result)['support', 'Report a problem page and mail link']
        self.assertIn('reserved test domain', support['evidence'])
        self.assertEqual(support['data']['mailbox_domain'], 'iitmandi-latex.test')
        self.assertNotIn('admin@', json.dumps(result))

    def test_support_without_a_mailbox_fails(self):
        none = s.Response(200, page(None))
        result = self.run_smoke(healthy(**{'report page': ('GET', PUBLIC + '/report-problem', none)}))
        self.assertEqual(result['failed_layers'], ['support'])
        self.assertIn('no support mailbox', result['rows'][-2]['evidence'])

    def test_reserved_domains(self):
        for domain in ('iitmandi-latex.test', 'example.com', 'mail.example.org', 'x.invalid', 'LOCALHOST'):
            self.assertTrue(s.reserved(domain), domain)
        for domain in ('iitmandi.ac.in', 'students.iitmandi.ac.in', 'example.company.in'):
            self.assertFalse(s.reserved(domain), domain)

    def test_release_differences_fail_the_release_layer(self):
        (self.state / 'deployed-commit').write_text('a' * 40 + '\n')
        result = self.run_smoke(healthy())
        self.assertEqual(result['failed_layers'], ['release'])
        self.assertIn('deployer record names another commit', result['rows'][-1]['evidence'])
        (self.state / 'deployed-commit').write_text(SHA + '\n')
        old = s.Response(200, page(version='4319813bd8aa'))
        result = self.run_smoke(healthy(**{'report page': ('GET', PUBLIC + '/report-problem', old)}))
        self.assertEqual(result['exit_code'], 8)
        self.assertIn('public site reports version 4319813bd8aa', result['rows'][-1]['evidence'])

    def test_release_expectations(self):
        result = self.run_smoke(healthy(), '--expect-commit', SHA, '--expect-digest', DIGEST)
        self.assertEqual(result['exit_code'], 0)
        result = self.run_smoke(healthy(), '--expect-digest', 'sha256:' + 'ab' * 32)
        self.assertEqual(result['failed_layers'], ['release'])
        result = self.run_smoke(healthy(), '--expect-commit', '4319813bd8')
        self.assertIn('expected commit 4319813bd8', result['rows'][-1]['evidence'])

    def test_release_image_problems(self):
        with patch.object(s, 'docker_json', side_effect=docker(container(running=False), digests=[])):
            result = self.run_smoke(healthy())
        evidence = result['rows'][-1]['evidence']
        self.assertIn('not running', evidence)
        self.assertIn('no repository digest', evidence)
        with patch.object(s, 'image_id', side_effect=['sha256:pinned', 'sha256:other']):
            result = self.run_smoke(healthy())
        self.assertIn('compile image alias', result['rows'][-1]['evidence'])
        with patch.object(s, 'docker_json', side_effect=docker(container(commit='b' * 40))):
            result = self.run_smoke(healthy())
        self.assertIn('image tag and source revision differ', result['rows'][-1]['evidence'])

    def test_release_never_records_the_container_environment(self):
        result = self.run_smoke(healthy())
        self.assertNotIn('never-record-this', json.dumps(result))
        self.assertNotIn('never-record-this', s.markdown(result))

    def test_docker_failure_leaves_a_failed_row(self):
        error = subprocess.CalledProcessError(1, ['docker', 'inspect'])
        with patch.object(s, 'docker_json', side_effect=error):
            result = self.run_smoke(healthy())
        self.assertEqual(result['failed_layers'], ['release'])
        self.assertIn('check stopped: CalledProcessError', result['rows'][-1]['evidence'])

    def test_release_is_skipped_without_host_access(self):
        argv = ['--public', PUBLIC]
        result = s.smoke(s.parse(argv), healthy(), environ={})
        rows = self.rows(result)
        self.assertEqual(rows['origin', 'web status']['status'], 'skip')
        self.assertEqual(rows['release', 'running image, digest and commit']['status'], 'skip')
        self.assertIn('reports version 013c3b7d01d6', rows['release', 'running image, digest and commit']['evidence'])
        self.assertNotIn(('editor', 'real-time handshake and WebSocket at the origin, as the proxy sends them'), rows)
        self.assertEqual(result['exit_code'], 0)

    def test_record_files_and_markdown(self):
        result = self.run_smoke(healthy(**{'public handshake': ('GET', PUBLIC + '/socket.io/1/?',
                                                                 s.Response(502, NGINX_502))}))
        paths = s.write(result, Path(self.tmp.name) / 'records')
        self.assertEqual([p.suffix for p in paths], ['.json', '.md'])
        for p in paths:
            self.assertRegex(p.name, r'^smoke-\d{8}T\d{6}Z\.(json|md)$')
        self.assertEqual(json.loads(paths[0].read_text())['exit_code'], 4)
        text = paths[1].read_text()
        self.assertIn('| Layer | Check | Endpoint | Owner | Result | Checked (IST) | Evidence |', text)
        self.assertIn('failed: editor (exit 4)', text)
        self.assertEqual(text.count('\n| '), len(result['rows']) + 2)  # header, separator, rows
        self.assertIn('IST', text)
        # a second run started in the same second does not overwrite the first
        again = s.write(result, Path(self.tmp.name) / 'records')
        self.assertEqual([p.name for p in again], [paths[0].stem + '-2.json', paths[0].stem + '-2.md'])
        self.assertTrue(all(p.exists() for p in paths + again))

    def test_usage_errors_exit_64(self):
        for argv, env in ((['--origin', 'ftp://x'], {}), (['--owner', 'nobody=x'], {}),
                          (['--expect-commit', 'main'], {}), ([], {'SMOKE_EMAIL': 'a@b.test'})):
            with patch.dict(os.environ, env), self.assertRaises(SystemExit) as stop, \
                    patch('sys.stderr'):
                s.parse(argv)
            self.assertEqual(stop.exception.code, 64, argv)

    def test_owner_names_can_be_set(self):
        result = self.run_smoke(healthy(), '--owner', 'public=DCS network team')
        self.assertEqual(result['rows'][1]['owner'], 'DCS network team')


class FakeEditor:
    """The web and real-time answers a browser gets while it opens and edits a document."""

    PDF_URL = f'/project/{PROJECT}/user/{"a" * 24}/build/19a1-2b3c/output/output.pdf'
    SESSION_COOKIE = 'overleaf_session2=smoke-session'

    def __init__(self, reject=None, projects=(), drop=False, compiled='success',
                 pdf=b'%PDF-1.5\n' + b'x' * 4096, handshake=HANDSHAKE,
                 ws_status=101, ws_error=None, drop_error=None):
        self.version, self.reject, self.drop = 7, reject, drop
        self.projects, self.created, self.applied = list(projects), 0, []
        self.handshakes, self.logged_out = [], 0
        self.posted_logins, self.compiles, self.compiled, self.pdf = [], [], compiled, pdf
        self.handshake_body, self.ws_status, self.ws_error, self.drop_error = (
            handshake, ws_status, ws_error, drop_error)
        self.ws_connections, self.sent_packets, self.ws = [], [], None

    def client(self):
        return FakeHttp([
            ('GET', PUBLIC + '/login', s.Response(200, b'<meta name="ol-csrfToken" content="token-1">')),
            ('POST', PUBLIC + '/login', self.login),
            ('POST', PUBLIC + '/logout', self.logout),
            ('GET', PUBLIC + '/user/projects', lambda *a: s.Response(200, json.dumps(
                {'projects': self.projects}).encode())),
            ('POST', PUBLIC + '/project/new', self.new_project),
            ('POST', PUBLIC + f'/project/{PROJECT}/compile', self.compile),
            ('GET', PUBLIC + self.PDF_URL, lambda *a: s.Response(200, self.pdf)),
            ('GET', PUBLIC + '/project', s.Response(200, b'<meta name="ol-csrfToken" content="token-2">')),
            ('GET', PUBLIC + '/socket.io/1/?', self.handshake),
            ('GET', PUBLIC + '/status', s.Response(200, b'web is alive (web)')),
            ('GET', PUBLIC + '/report-problem/email', s.Response(302, b'', {'Location': 'mailto:x'})),
            ('GET', PUBLIC + '/report-problem', s.Response(200, page())),
        ])

    def login(self, url, data, headers):
        self.posted_logins.append(json.loads(data))
        return s.Response(200, b'{"redir":"/project"}',
                          {'Set-Cookie': f'{self.SESSION_COOKIE}; Path=/; HttpOnly'})

    def logout(self, url, data, headers):
        self.logged_out += 1
        return s.Response(302, b'')

    def compile(self, url, data, headers):
        self.compiles.append((url, json.loads(data), headers))
        outputs = [{'path': 'output.log', 'url': self.PDF_URL.replace('.pdf', '.log'), 'type': 'log'}]
        if self.compiled == 'success':
            outputs.append({'path': 'output.pdf', 'url': self.PDF_URL, 'type': 'pdf'})
        return s.Response(200, json.dumps({'status': self.compiled, 'outputFiles': outputs}).encode())

    def new_project(self, url, data, headers):
        self.created += 1
        self.assertion = json.loads(data)
        return s.Response(200, json.dumps({'project_id': PROJECT}).encode())

    def handshake(self, url, data, headers):
        query = urllib.parse.parse_qs(urllib.parse.urlsplit(url).query)
        self.handshakes.append(query)
        if 'projectId' in query:
            return s.Response(200, self.handshake_body)
        return s.Response(200, HANDSHAKE)

    def open_socket(self, url, headers=None, timeout=10):
        if 'projectId=' not in url:
            return FakeWebSocket()
        if self.ws_error is not None:
            raise self.ws_error
        self.ws_connections.append((url, headers or {}, timeout))
        if self.ws_status != 101:
            self.ws = FakeWebSocket(status=self.ws_status, messages=())
            return self.ws
        if self.drop:
            messages = ['1::']
        elif self.reject:
            messages = ['1::', rejected(self.reject), '0::']
        else:
            project = {'_id': PROJECT, 'rootDoc_id': DOC, 'name': 'Smoke check'}
            event = {'name': 'joinProjectResponse',
                     'args': [{'publicId': 'P.x', 'project': project, 'permissionsLevel': 'owner',
                               'protocolVersion': 2}]}
            messages = ['1::', '5:::' + json.dumps(event)]
        self.ws = FakeWebSocket(status=101, messages=messages, error=self.drop_error, on_send=self.on_send)
        return self.ws

    def on_send(self, opcode, payload, ws):
        assert opcode == 1, f'expected text WebSocket frame (opcode 1), got {opcode}'
        packet = payload.decode('utf-8')
        self.sent_packets.append(packet)
        if packet == '2::':
            return
        head, _, body = packet.partition('::')
        ack = head.split(':')[1].rstrip('+')
        event = json.loads(body)
        if event['name'] == 'joinDoc':
            ws.messages.append(f'6:::{ack}+' + json.dumps(
                [None, ['\\documentclass{article}', 'Ünïcode ✓ 😀'], self.version, [], {},
                 'sharejs-text-ot', {'canSkipLeaveDoc': True}]))
        elif event['name'] == 'applyOtUpdate':
            doc, update = event['args']
            assert update['v'] == self.version, (update, self.version)
            self.applied.append(update['op'][0])
            ws.messages.append('2::')  # a heartbeat in between
            ws.messages.append('5:::' + json.dumps({'name': 'otUpdateApplied',
                                                    'args': [{'v': self.version, 'doc': doc}]}))
            ws.messages.append(f'6:::{ack}+[]')
            self.version += 1


class EditorSessionTest(unittest.TestCase):
    ENV = {'SMOKE_EMAIL': 'smoke@iitmandi-latex.test', 'SMOKE_PASSWORD': 'generated-secret'}

    def setUp(self):
        self.editor = None
        # no network in unit tests
        for p in (patch.object(s, 'certificate_expiry', return_value=s.now() + dt.timedelta(days=120)),
                  patch.object(s, 'websocket', side_effect=self.open_socket)):
            p.start()
            self.addCleanup(p.stop)

    def open_socket(self, url, headers=None, timeout=10):
        if self.editor is None:
            return FakeWebSocket()
        return self.editor.open_socket(url, headers, timeout)

    def run_session(self, editor, *extra):
        self.editor = editor
        with patch.dict(os.environ, self.ENV, clear=True):
            args = s.parse(['--public', PUBLIC, *extra])
            return s.smoke(args, editor.client(), environ=os.environ)

    def session_row(self, result):
        return next(r for r in result['rows'] if r['check'].startswith('test-account session'))

    def compile_row(self, result):
        return next(r for r in result['rows'] if r['layer'] == 'compile')

    def test_sign_in_open_edit_and_undo(self):
        editor = FakeEditor()
        result = self.run_session(editor)
        row = self.session_row(result)
        self.assertEqual(row['status'], 'pass', row['evidence'])
        self.assertEqual(result['failed_layers'], [])
        self.assertEqual(result['editor_session'], 'test account')
        self.assertEqual(editor.created, 1)
        self.assertEqual(editor.assertion['projectName'], 'Smoke check')
        self.assertEqual(editor.handshakes[-1]['projectId'], [PROJECT])
        ws_url, ws_headers, ws_timeout = editor.ws_connections[-1]
        parsed = urllib.parse.urlsplit(ws_url)
        self.assertEqual(parsed.path, f'/socket.io/1/websocket/{SID}')
        self.assertEqual(urllib.parse.parse_qs(parsed.query)['projectId'], [PROJECT])
        self.assertEqual(ws_headers, {'Origin': PUBLIC, 'Cookie': FakeEditor.SESSION_COOKIE})
        self.assertGreaterEqual(ws_timeout, 5.0)
        inserted, deleted = editor.applied
        self.assertEqual(inserted['p'], 0)
        self.assertEqual(inserted['i'], deleted['d'])
        self.assertEqual(row['data']['document_version'], 7)
        self.assertEqual(row['data']['document_version_after'], 9)
        self.assertEqual(row['data']['permissions'], 'owner')
        self.assertIn('edit and undo applied', row['evidence'])
        self.assertIn('2::', editor.sent_packets)
        self.assertTrue(all(op == 1 for op, _ in editor.ws.sent))
        self.assertTrue(editor.ws.closed)
        self.assertEqual(editor.posted_logins[0]['_csrf'], 'token-1')
        # one sign-in and one sign-out serve both rows
        self.assertEqual(len(editor.posted_logins), 1)
        self.assertEqual(editor.logged_out, 1)
        compiled = self.compile_row(result)
        self.assertEqual(compiled['status'], 'pass', compiled['evidence'])
        self.assertRegex(compiled['evidence'], r'^compiled in \d+ ms; PDF of 4 KB downloaded in \d+ ms$')
        self.assertEqual(compiled['data']['compile_status'], 'success')
        self.assertEqual(compiled['data']['pdf_bytes'], len(editor.pdf))
        url, body, headers = editor.compiles[0]
        self.assertTrue(url.endswith(f'/project/{PROJECT}/compile?auto_compile=false'))
        self.assertEqual((body['_csrf'], headers['X-Csrf-Token']), ('token-2', 'token-2'))
        self.assertFalse(body['draft'])
        recorded = json.dumps(result) + s.markdown(result)
        self.assertNotIn('generated-secret', recorded)
        self.assertNotIn('smoke@', recorded)

    def test_compile_failure_is_its_own_layer(self):
        editor = FakeEditor(compiled='failure')
        result = self.run_session(editor)
        self.assertEqual(self.session_row(result)['status'], 'pass')
        self.assertEqual(result['failed_layers'], ['compile'])
        self.assertEqual(result['exit_code'], 32)
        self.assertIn('compile answered "failure"', self.compile_row(result)['evidence'])
        self.assertIn('no PDF', self.compile_row(result)['evidence'])

    def test_a_download_that_is_not_a_pdf_fails(self):
        editor = FakeEditor(pdf=b'<html>Please log in</html>')
        result = self.run_session(editor)
        row = self.compile_row(result)
        self.assertEqual(row['status'], 'fail')
        self.assertIn('PDF download answered HTTP 200, not a PDF', row['evidence'])
        self.assertEqual(result['exit_code'], 32)

    def test_compile_can_be_left_out(self):
        editor = FakeEditor()
        result = self.run_session(editor, '--no-compile')
        self.assertEqual(self.compile_row(result)['status'], 'skip')
        self.assertEqual(editor.compiles, [])
        self.assertEqual(result['exit_code'], 0)

    def test_reuses_the_smoke_check_project_and_can_skip_the_edit(self):
        editor = FakeEditor(projects=[{'_id': 'a' * 24, 'name': 'Thesis', 'accessLevel': 'owner'},
                                      {'_id': PROJECT, 'name': 'Smoke check', 'accessLevel': 'owner'}])
        row = self.session_row(self.run_session(editor, '--no-edit'))
        self.assertEqual(row['status'], 'pass', row['evidence'])
        self.assertEqual(editor.created, 0)
        self.assertEqual(row['data']['project'], 'existing')
        self.assertEqual(editor.applied, [])

    def test_rejected_connection_fails_the_editor_layer(self):
        editor = FakeEditor(reject='invalid session')
        result = self.run_session(editor)
        row = self.session_row(result)
        self.assertEqual(row['status'], 'fail')
        self.assertIn('connectionRejected', row['evidence'])
        self.assertIn('invalid session', row['evidence'])
        self.assertEqual(result['exit_code'], 4)
        self.assertTrue(editor.ws.closed)
        self.assertEqual(editor.logged_out, 1)
        self.assertEqual(self.compile_row(result)['status'], 'pass')

    def test_connection_dropped_while_shutting_down(self):
        editor = FakeEditor(drop=True)
        result = self.run_session(editor)
        row = self.session_row(result)
        self.assertEqual(row['status'], 'fail')
        self.assertIn('closed the WebSocket', row['evidence'])
        self.assertEqual(result['exit_code'], 4)
        self.assertTrue(editor.ws.closed)
        self.assertEqual(editor.logged_out, 1)
        # compiling does not go through the real-time service
        self.assertEqual(self.compile_row(result)['status'], 'pass')

    def test_websocket_socket_errors_fail_with_underlying_error(self):
        for err, expected in ((TimeoutError('timed out'), 'TimeoutError timed out'),
                              (EOFError('the server closed the connection'),
                               'EOFError the server closed the connection'),
                              (ConnectionResetError(104, 'Connection reset by peer'),
                               'ConnectionResetError')):
            editor = FakeEditor(drop=True, drop_error=err)
            result = self.run_session(editor)
            row = self.session_row(result)
            self.assertEqual(row['status'], 'fail')
            self.assertIn(expected, row['evidence'])
            self.assertTrue(editor.ws.closed)
            self.assertEqual(editor.logged_out, 1)
            self.assertEqual(self.compile_row(result)['status'], 'pass')

    def test_handshake_without_websocket_fails(self):
        editor = FakeEditor(handshake=f'{SID}:60:60:xhr-polling'.encode())
        result = self.run_session(editor)
        row = self.session_row(result)
        self.assertEqual(row['status'], 'fail')
        self.assertIn('did not offer WebSocket', row['evidence'])
        self.assertIn('xhr-polling', row['evidence'])
        self.assertEqual(editor.ws_connections, [])
        self.assertEqual(editor.logged_out, 1)
        self.assertEqual(result['exit_code'], 4)

    def test_non_101_upgrade_fails_and_closes_socket(self):
        editor = FakeEditor(ws_status=403)
        result = self.run_session(editor)
        row = self.session_row(result)
        self.assertEqual(row['status'], 'fail')
        self.assertIn('HTTP 403', row['evidence'])
        self.assertTrue(editor.ws.closed)
        self.assertEqual(editor.logged_out, 1)
        self.assertEqual(result['exit_code'], 4)

    def test_refused_sign_in_records_only_the_status(self):
        editor = FakeEditor()
        self.editor = editor
        client = editor.client()
        client.routes.insert(0, ('POST', PUBLIC + '/login', s.Response(
            401, b'{"message":{"text":"Wrong password for smoke@iitmandi-latex.test"}}')))
        with patch.dict(os.environ, self.ENV, clear=True):
            result = s.smoke(s.parse(['--public', PUBLIC]), client, environ=os.environ)
        row = self.session_row(result)
        self.assertEqual(row['evidence'], 'sign-in refused: HTTP 401')
        self.assertNotIn('smoke@', json.dumps(result))
        compiled = self.compile_row(result)
        self.assertEqual(compiled['status'], 'skip')
        self.assertEqual(compiled['evidence'], 'not run: sign-in refused: HTTP 401 (see the editor row)')
        self.assertEqual(result['failed_layers'], ['editor'])
        self.assertEqual(result['exit_code'], 4)


def server_frame(opcode, payload, fin=True):
    n = len(payload)
    length = bytes([n]) if n < 126 else bytes([126]) + struct.pack('>H', n)
    return bytes([(0x80 if fin else 0) | opcode]) + length + payload


def read_client_frame(conn):
    head = conn.recv(2)
    assert head[1] & 0x80, 'a client frame must be masked'
    n = head[1] & 0x7F
    if n == 126:
        n = struct.unpack('>H', conn.recv(2))[0]
    elif n == 127:
        n = struct.unpack('>Q', conn.recv(8))[0]
    mask = conn.recv(4)
    payload = b''
    while len(payload) < n:
        chunk = conn.recv(n - len(payload))
        if not chunk:
            break
        payload += chunk
    return head[0] & 0x0F, bytes(b ^ mask[i % 4] for i, b in enumerate(payload))


class WebSocketTest(unittest.TestCase):
    """The WebSocket client against a small server on the loopback address."""

    def serve(self, respond):
        server = socket.socket()
        server.bind(('127.0.0.1', 0))
        server.listen(1)
        server.settimeout(5)
        self.addCleanup(server.close)
        seen = {}

        def run():
            conn, _ = server.accept()
            with conn:
                conn.settimeout(5)
                request = b''
                while b'\r\n\r\n' not in request:
                    request += conn.recv(4096)
                seen['request'] = request.decode()
                key = next(line.split(': ', 1)[1] for line in seen['request'].split('\r\n')
                           if line.startswith('Sec-WebSocket-Key: '))
                respond(conn, key, seen)

        thread = threading.Thread(target=run, daemon=True)
        thread.start()
        self.addCleanup(thread.join, 5)
        return f'http://127.0.0.1:{server.getsockname()[1]}/socket.io/1/websocket/{SID}', seen, thread

    @staticmethod
    def accept(key):
        return base64.b64encode(hashlib.sha1((key + s.WS_GUID).encode()).digest()).decode()

    def test_reads_messages_answers_pings_and_closes(self):
        long = rejected('x' * 300)

        def respond(conn, key, seen):
            conn.sendall(
                b'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n'
                + f'Sec-WebSocket-Accept: {self.accept(key)}\r\n\r\n'.encode()
                + server_frame(1, b'1::')  # in the same packet as the answer
                + server_frame(9, b'are you there')
                + server_frame(1, '5:::{"name":"ü'.encode(), fin=False)
                + server_frame(0, b'"}')
                + server_frame(1, long.encode())
                + server_frame(8, struct.pack('>H', 1000)))
            seen['pong'] = read_client_frame(conn)
            seen['close'] = read_client_frame(conn)

        url, seen, server = self.serve(respond)
        ws = s.WebSocket(url, {'Host': 'latex.iitmandi.ac.in', 'Origin': PUBLIC}, timeout=5)
        self.assertEqual((ws.status, ws.open), (101, True))
        self.assertEqual(ws.receive(), '1::')
        self.assertEqual(ws.receive(), '5:::{"name":"ü"}')
        self.assertEqual(ws.receive(), long)
        self.assertIsNone(ws.receive())
        ws.close()
        server.join(5)
        self.assertEqual(seen['pong'], (10, b'are you there'))
        self.assertEqual(seen['close'], (8, struct.pack('>H', 1000)))
        request = seen['request'].split('\r\n')
        self.assertEqual(request[0], f'GET /socket.io/1/websocket/{SID} HTTP/1.1')
        self.assertEqual([line for line in request if line.startswith('Host:')],
                         ['Host: latex.iitmandi.ac.in'])
        self.assertIn(f'Origin: {PUBLIC}', request)
        self.assertIn('Sec-WebSocket-Version: 13', request)

    def test_refused_upgrade_and_a_wrong_accept_key_are_not_open(self):
        for status, answer in ((400, b'HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\n\r\n'),
                               (101, b'HTTP/1.1 101 Switching Protocols\r\n'
                                     b'Sec-WebSocket-Accept: bm90IHRoZSBrZXk=\r\n\r\n')):
            url, _, _ = self.serve(lambda conn, key, seen: conn.sendall(answer))
            ws = s.WebSocket(url, timeout=5)
            self.assertEqual((ws.status, ws.open), (status, False))
            ws.close()

    def test_server_closing_before_answering_raises(self):
        url, _, _ = self.serve(lambda conn, key, seen: None)
        with self.assertRaises(EOFError):
            s.WebSocket(url, timeout=5)

    def test_an_answer_that_is_not_http_raises(self):
        url, _, _ = self.serve(lambda conn, key, seen: conn.sendall(b'SSH-2.0-OpenSSH_9.6\r\n\r\n'))
        with self.assertRaisesRegex(ValueError, 'not an HTTP answer'):
            s.WebSocket(url, timeout=5)

    def test_http_cookie_header_and_realtime_over_loopback(self):
        # Verify real Http.cookie_header() and RealTime wire framing together.
        server = socket.socket()
        server.bind(('127.0.0.1', 0))
        server.listen(1)
        server.settimeout(5)
        self.addCleanup(server.close)
        port = server.getsockname()[1]
        base = f'http://127.0.0.1:{port}'
        seen = {}

        def serve():
            for _ in range(3):
                conn, _ = server.accept()
                with conn:
                    conn.settimeout(5)
                    req = b''
                    while b'\r\n\r\n' not in req:
                        req += conn.recv(4096)
                    req_text = req.decode()
                    first_line = req_text.split('\r\n')[0]
                    if first_line.startswith('GET /login '):
                        conn.sendall(
                            b'HTTP/1.1 200 OK\r\nSet-Cookie: sid=real-cookie; Path=/; HttpOnly\r\n'
                            b'Content-Length: 2\r\n\r\nok')
                    elif first_line.startswith('GET /socket.io/1/?'):
                        seen['handshake_cookie'] = next(
                            (l.split(': ', 1)[1] for l in req_text.split('\r\n')
                             if l.lower().startswith('cookie: ')), None)
                        body = f'{SID}:60:60:websocket'.encode()
                        conn.sendall(
                            b'HTTP/1.1 200 OK\r\nContent-Length: ' + str(len(body)).encode()
                            + b'\r\n\r\n' + body)
                    elif f'/socket.io/1/websocket/{SID}' in first_line:
                        seen['ws_request'] = req_text
                        key = next(l.split(': ', 1)[1] for l in req_text.split('\r\n')
                                   if l.startswith('Sec-WebSocket-Key: '))
                        conn.sendall(
                            b'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\n'
                            b'Connection: Upgrade\r\n'
                            + f'Sec-WebSocket-Accept: {self.accept(key)}\r\n\r\n'.encode()
                            + server_frame(1, b'1::')
                            + server_frame(1, b'2::'))
                        seen['heartbeat'] = read_client_frame(conn)
                        conn.sendall(server_frame(1, ('5:::{"name":"joinProjectResponse","args":[{"ok":true}]}').encode()))
                        seen['call'] = read_client_frame(conn)
                        conn.sendall(server_frame(1, b'6:::1+[null]'))
                        seen['close'] = read_client_frame(conn)

        thread = threading.Thread(target=serve, daemon=True)
        thread.start()
        self.addCleanup(thread.join, 5)

        client = s.Http(timeout=5)
        self.assertEqual(client.request('GET', base + '/login').status, 200)
        self.assertEqual(client.cookie_header(base + '/socket.io/1/websocket/x'), 'sid=real-cookie')
        self.assertIsNone(client.cookie_header('http://other.example/socket.io/1/websocket/x'))

        rt = s.RealTime(client, base, PROJECT, s.time.monotonic() + 5)
        rt.connect()
        try:
            self.assertEqual(rt.wait('event', 'joinProjectResponse', 'join'), [{'ok': True}])
            self.assertEqual(rt.call('joinDoc', 'a' * 140), [None])
        finally:
            rt.disconnect()
        thread.join(5)
        self.assertEqual(seen['handshake_cookie'], 'sid=real-cookie')
        self.assertIn('Cookie: sid=real-cookie', seen['ws_request'].split('\r\n'))
        self.assertIn(f'Origin: {base}', seen['ws_request'].split('\r\n'))
        self.assertIn(f'projectId={PROJECT}', seen['ws_request'].split('\r\n')[0])
        self.assertEqual(seen['heartbeat'], (1, b'2::'))
        self.assertEqual(seen['call'][0], 1)
        self.assertGreater(len(seen['call'][1]), 126)
        self.assertIn('a' * 140, seen['call'][1].decode())
        self.assertEqual(seen['close'], (8, struct.pack('>H', 1000)))


class SocketIoPayloadTest(unittest.TestCase):
    def test_framed_payload_counts_utf16_units(self):
        packets = ['1::', '5:::{"name":"x","args":["😀 ✓"]}', '8::']
        self.assertEqual(s.decode_payload(frame(*packets).decode()), packets)
        self.assertEqual(s.decode_payload('1::'), ['1::'])
        self.assertEqual(s.decode_payload(''), [])

    def test_packets(self):
        self.assertEqual(s.parse_packet('6:::3+[null,["a"],5]'), ('ack', 3, [None, ['a'], 5]))
        self.assertEqual(s.parse_packet('6:::4'), ('ack', 4, []))
        self.assertEqual(s.parse_packet('5:::{"name":"joinProjectResponse","args":[{"a":"b:c"}]}'),
                         ('event', 'joinProjectResponse', [{'a': 'b:c'}]))
        self.assertEqual(s.parse_packet('2::')[0], 'heartbeat')
        self.assertEqual(s.parse_packet('7:::1+0')[0], 'error')

    def test_root_document_falls_back_to_the_first_document(self):
        project = {'rootFolder': [{'docs': [], 'folders': [{'docs': [{'_id': DOC}]}]}]}
        self.assertEqual(s.root_document(project), DOC)
        self.assertIsNone(s.root_document({'rootFolder': [{'docs': [], 'folders': []}]}))


if __name__ == '__main__':
    unittest.main()
