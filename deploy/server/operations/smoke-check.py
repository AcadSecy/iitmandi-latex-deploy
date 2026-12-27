#!/usr/bin/env python3
"""Record a post-deployment smoke check: one timestamped row per check, by layer.

    python3 smoke-check.py --public https://latex.iitmandi.ac.in \\
        --origin http://127.0.0.1:8080 --container iitmandi-latex \\
        --state /srv/iitmandi-latex/deploy --out /srv/iitmandi-latex/operations/smoke \\
        --label "first check after the rollout"

Layers, each checked on its own so that one failing does not hide another:

  origin   /status of the app on the host, without the Institute proxy (--origin)
  public   /status through the Institute proxy, and the TLS certificate's expiry
  editor   the real-time handshake and WebSocket the editor opens, logged out,
           through the public address and (with --origin) straight at the
           origin the way the proxy sends them. Logged out, the real-time
           service must accept the WebSocket and refuse the missing session;
           while it shuts down it refuses with "retry" although the handshake
           still answers. With SMOKE_EMAIL and SMOKE_PASSWORD set, also a
           test-account session: sign in, join the project, open its main
           document, make an edit and undo it, each acknowledged by the server
  compile  with the test account, compile the same project and download the PDF
  support  the Report a problem page and its mail link, logged out
  release  the running container's image, repository digest and commit
           (--container, needs Docker), the deployer's record (--state) and the
           version the public site reports

The exit code adds the bits of the layers that failed: origin 1, public 2,
editor 4, release 8, support 16, compile 32. 0 means every row that ran
passed; skipped rows do not count. 64 is a usage error, 70 an error in this
script itself.

  python3 smoke-check.py --timed --public https://latex.iitmandi.ac.in

With --timed, it checks that fewer than 3 people have a project open (unless
--force is passed), signs in with SMOKE_EMAIL and SMOKE_PASSWORD (or prompts
without echoing on a terminal), opens the project list, makes a temporary
example project, compiles it, waits for the PDF, reads its history, deletes
the project and signs out. It prints each step's seconds, limit and reason,
then one line PASS or FAIL. Cleanup also runs if it is stopped in the middle,
and the password is never printed or recorded. Exit code is 0 for PASS, 1 for
FAIL, 2 when refused because 3 or more people are online (or cannot be
counted), 128 + signal when interrupted, 64 for a usage error, 70 for a
script error.

The record goes to smoke-<UTC time>.json and .md in --out, and the markdown is
printed. Nothing on the server changes, except that a test-account session
makes an edit and undoes it in that account's "Smoke check" project and
compiles it (the project is created on first use; --project-id picks another,
--no-edit only opens it, --no-compile leaves out the compile). Use a test
account, never a person's: the credentials come only from the environment and
are never written to the record. Standard library only.
"""
import argparse
import base64
import datetime as dt
import getpass
import hashlib
import http.client
import http.cookiejar
import json
import os
from pathlib import Path
import re
import secrets
import signal
import socket
import ssl
import struct
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

LAYERS = {'origin': 1, 'public': 2, 'editor': 4, 'compile': 32, 'release': 8, 'support': 16}
EXIT_BUSY = 2
EXIT_USAGE = 64
EXIT_SOFTWARE = 70
TIMED_MAX_ONLINE = 3
TIMED_CLEANUP_TIMEOUT = 20
TIMED_LIMITS = {
    'sign in': (10.0, 'password check and session creation, with margin after a restart'),
    'project list': (10.0, 'project list page and JSON API read from MongoDB on a quiet server'),
    'make project': (15.0, 'creates the example project in MongoDB, docstore and project history'),
    'compile': (60.0, 'matches the 60 s compile slot turn in monitor.py and covers a cold compiler'),
    'wait for PDF': (15.0, 'downloads the compiled example PDF (about 200 KB) through the proxy'),
    'history': (10.0, 'reads updates from the project-history service'),
    'delete project': (20.0, 'flushes updates and removes the project from the active list'),
}
TIMED_STEPS = tuple(TIMED_LIMITS)
TIMED_DEFAULT_CONTAINER = 'iitmandi-latex'
OWNERS = {
    'origin': 'platform operators (app host)',
    'public': 'Institute network (proxy, DNS, certificate)',
    'editor': 'platform operators (real-time service)',
    'compile': 'platform operators (compile service)',
    'release': 'platform operators (deployer)',
    'support': 'platform operators (support mailbox)',
}
IST = dt.timezone(dt.timedelta(hours=5, minutes=30), 'IST')
USER_AGENT = 'iitmandi-latex-smoke-check'
PROJECT_NAME = 'Smoke check'
CERT_MIN_DAYS = 7
CSRF = re.compile(r'name="ol-csrfToken" content="([^"]+)"')
# socket.io 0.9: session id, heartbeat timeout, close timeout, transports
HANDSHAKE = re.compile(r'^([\w-]+):(\d*):(\d*):([\w,-]+)$')
OBJECT_ID = re.compile(r'^[0-9a-f]{24}$')
SHA = re.compile(r'^[0-9a-f]{40}$')
WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'  # RFC 6455
# socket.io 0.9 error packets: reason+advice
SOCKET_IO_ERRORS = {'0': 'transport not supported', '1': 'client not handshaken',
                    '2': 'unauthorized'}
# Mail to these never arrives: RFC 2606 and RFC 6761 names
RESERVED_TLDS = ('test', 'example', 'invalid', 'localhost', 'local')
RESERVED_DOMAINS = ('example.com', 'example.net', 'example.org')


def now():
    return dt.datetime.now(dt.timezone.utc)


def iso(moment):
    return moment.astimezone(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def ist(moment, with_date=True):
    return moment.astimezone(IST).strftime('%Y-%m-%d %H:%M:%S IST' if with_date else '%H:%M:%S')


class Response:
    def __init__(self, status=None, body=b'', headers=None, error=None, elapsed_ms=0):
        self.status, self.body, self.error, self.elapsed_ms = status, body, error, elapsed_ms
        self.headers = {k.lower(): v for k, v in (headers or {}).items()}

    @property
    def text(self):
        return self.body.decode('utf-8', 'replace')

    def json(self):
        return json.loads(self.body)

    def describe(self):
        return f'no answer ({self.error})' if self.error else f'HTTP {self.status}'


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class Http:
    """Keeps cookies like a browser, never follows redirects, never raises."""

    def __init__(self, timeout=20):
        self.timeout = timeout
        self.cookies = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(self.cookies), NoRedirect())

    def cookie_header(self, url):
        req = urllib.request.Request(url)
        self.cookies.add_cookie_header(req)
        return req.get_header('Cookie')

    def request(self, method, url, data=None, headers=None, timeout=None):
        req = urllib.request.Request(url, data=data, method=method,
                                     headers={'User-Agent': USER_AGENT, **(headers or {})})
        started = time.monotonic()
        try:
            with self.opener.open(req, timeout=timeout or self.timeout) as r:
                return Response(r.status, r.read(), dict(r.headers), elapsed_ms=elapsed(started))
        except urllib.error.HTTPError as e:
            return Response(e.code, e.read(), dict(e.headers or {}), elapsed_ms=elapsed(started))
        except (OSError, http.client.HTTPException) as e:
            reason = e.reason if isinstance(e, urllib.error.URLError) else e
            error = reason if isinstance(reason, str) else f'{type(reason).__name__} {reason}'.strip()
            return Response(error=error, elapsed_ms=elapsed(started))


def elapsed(started):
    return int((time.monotonic() - started) * 1000)


def post_json(client, url, body, csrf, timeout=None):
    return client.request('POST', url, json.dumps({**body, '_csrf': csrf}).encode(), {
        'Content-Type': 'application/json', 'Accept': 'application/json', 'X-Csrf-Token': csrf},
        timeout=timeout)


def certificate_expiry(url, timeout=10):
    """The notAfter time of the certificate an HTTPS address presents."""
    parts = urllib.parse.urlsplit(url)
    context = ssl.create_default_context()
    with socket.create_connection((parts.hostname, parts.port or 443), timeout=timeout) as sock:
        with context.wrap_socket(sock, server_hostname=parts.hostname) as tls:
            not_after = tls.getpeercert()['notAfter']
    return dt.datetime.fromtimestamp(ssl.cert_time_to_seconds(not_after), dt.timezone.utc)


# --- web status ------------------------------------------------------------

def check_status(client, base, certificate=False):
    r = client.request('GET', base + '/status')
    data = {'http_status': r.status, 'response_ms': r.elapsed_ms}
    if r.error:
        return 'fail', r.describe(), data
    text = r.text.strip()[:80]
    data['body'] = text
    if r.status != 200:
        return 'fail', f'HTTP {r.status} in {r.elapsed_ms} ms', data
    if text != 'web is alive (web)':
        # 200 is also the answer while the site or the editor is closed
        return 'fail', f'HTTP 200 but "{text}"', data
    evidence = f'HTTP 200 "{text}" in {r.elapsed_ms} ms'
    if certificate and base.startswith('https://'):
        try:
            expires = certificate_expiry(base)
        except (OSError, ValueError, KeyError) as e:
            return 'fail', evidence + f'; certificate not read: {e}', data
        days = (expires - now()).days
        data['certificate_expires'] = iso(expires)
        evidence += f'; certificate valid until {expires:%Y-%m-%d} ({days} days)'
        if days < CERT_MIN_DAYS:
            return 'fail', evidence, data
    return 'pass', evidence, data


# --- editor (real-time, socket.io 0.9) -------------------------------------

def handshake(client, base, query=None, headers=None):
    params = {**(query or {}), 't': str(int(time.time() * 1000))}
    r = client.request('GET', f'{base}/socket.io/1/?{urllib.parse.urlencode(params)}',
                       headers=headers)
    match = HANDSHAKE.match(r.text.strip()) if r.status == 200 else None
    return r, match


class WebSocket:
    """Just enough of RFC 6455 for a client to read a few short text messages."""

    def __init__(self, url, headers=None, timeout=10):
        parts = urllib.parse.urlsplit(url)
        secure = parts.scheme == 'https'
        self.buffer = b''
        self.sock = socket.create_connection((parts.hostname, parts.port or (443 if secure else 80)),
                                             timeout=timeout)
        try:
            if secure:
                self.sock = ssl.create_default_context().wrap_socket(
                    self.sock, server_hostname=parts.hostname)
            key = base64.b64encode(os.urandom(16)).decode()
            fields = {'Host': parts.netloc, 'User-Agent': USER_AGENT, **(headers or {}),
                      'Upgrade': 'websocket', 'Connection': 'Upgrade',
                      'Sec-WebSocket-Key': key, 'Sec-WebSocket-Version': '13'}
            target = parts.path + ('?' + parts.query if parts.query else '')
            self.sock.sendall((f'GET {target} HTTP/1.1\r\n' + ''.join(
                f'{k}: {v}\r\n' for k, v in fields.items()) + '\r\n').encode())
            head = self.read_until(b'\r\n\r\n').decode('latin-1').split('\r\n')
            status = head[0].split()
            if len(status) < 2 or not status[0].startswith('HTTP/') or not status[1].isdigit():
                raise ValueError(f'not an HTTP answer: {head[0][:60]!r}')
            self.status = int(status[1])
            answer = dict(line.partition(':')[::2] for line in head[1:])
            accept = {k.strip().lower(): v.strip() for k, v in answer.items()}.get(
                'sec-websocket-accept')
            self.open = self.status == 101 and accept == base64.b64encode(
                hashlib.sha1((key + WS_GUID).encode()).digest()).decode()
        except BaseException:
            self.sock.close()
            raise

    def fill(self):
        chunk = self.sock.recv(65536)
        if not chunk:
            raise EOFError('the server closed the connection')
        self.buffer += chunk

    def read_until(self, marker):
        while marker not in self.buffer:
            if len(self.buffer) > 65536:
                raise ValueError('answer header too long')
            self.fill()
        head, _, self.buffer = self.buffer.partition(marker)
        return head

    def read(self, n):
        while len(self.buffer) < n:
            self.fill()
        data, self.buffer = self.buffer[:n], self.buffer[n:]
        return data

    def send(self, opcode, payload=b''):
        # a client masks every frame it sends
        mask, n = os.urandom(4), len(payload)
        if n < 126:
            length = bytes([0x80 | n])
        elif n < 65536:
            length = bytes([0x80 | 126]) + struct.pack('>H', n)
        else:
            length = bytes([0x80 | 127]) + struct.pack('>Q', n)
        self.sock.sendall(bytes([0x80 | opcode]) + length + mask +
                          bytes(b ^ mask[i % 4] for i, b in enumerate(payload)))

    def receive(self):
        """The next text message, or None once the server closes the WebSocket."""
        message = b''
        while True:
            first, second = self.read(2)
            opcode, n = first & 0x0F, second & 0x7F
            if n == 126:
                n = struct.unpack('>H', self.read(2))[0]
            elif n == 127:
                n = struct.unpack('>Q', self.read(8))[0]
            if n > 1 << 20:
                raise ValueError(f'message of {n} bytes, more than the editor sends at connection')
            mask = self.read(4) if second & 0x80 else None
            payload = self.read(n)
            if mask:
                payload = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
            if opcode == 8:
                return None
            if opcode == 9:
                self.send(10, payload)
            elif opcode in (0, 1, 2):
                message += payload
                if first & 0x80:
                    return message.decode('utf-8', 'replace')

    def close(self):
        try:
            self.send(8, struct.pack('>H', 1000))
        except OSError:
            pass
        self.sock.close()


def websocket(url, headers=None, timeout=10):
    return WebSocket(url, headers, timeout)


def check_connection(client, base, headers=None, origin=None, timeout=10):
    """What a browser's editor does first: the handshake, then a WebSocket to the
    real-time service. Logged out, the service accepts the connection and then
    refuses it for want of a session; while it shuts down it refuses every new
    connection with "retry", and the handshake alone still answers."""
    r, match = handshake(client, base, headers=headers)
    data = {'http_status': r.status, 'response_ms': r.elapsed_ms}
    if r.error:
        return 'fail', 'handshake: ' + r.describe(), data
    if not match:
        location = r.headers.get('location')
        return 'fail', f'handshake HTTP {r.status} in {r.elapsed_ms} ms, not a real-time handshake' + (
            f' (redirected to {location})' if location else ''), data
    transports = match.group(4).split(',')
    data.update(transports=transports, heartbeat_timeout_s=int(match.group(2) or 0))
    evidence = f'handshake HTTP 200 in {r.elapsed_ms} ms'
    if 'websocket' not in transports:
        return 'fail', evidence + f'; WebSocket not offered (transports {", ".join(transports)})', data
    started, packets = time.monotonic(), []
    url = f'{base}/socket.io/1/websocket/{match.group(1)}'
    try:
        ws = websocket(url, {**(headers or {}), 'Origin': origin or base}, timeout)
    except (OSError, ValueError, EOFError) as e:
        data['websocket_ms'] = elapsed(started)
        return 'fail', evidence + f'; WebSocket not opened: {type(e).__name__} {e}'.rstrip(), data
    try:
        data['websocket_status'] = ws.status
        if not ws.open:
            return 'fail', evidence + (f'; WebSocket upgrade answered HTTP {ws.status}, so browsers fall '
                                       'back to slower polling'), data
        try:
            while len(packets) < 10 and not any(p[:1] in ('0', '7') for p in packets):
                message = ws.receive()
                if message is None:
                    break
                packets.extend(decode_payload(message))
        except (OSError, EOFError, ValueError) as e:
            data['websocket_error'] = f'{type(e).__name__} {e}'.strip()
    finally:
        ws.close()
    data['websocket_ms'] = elapsed(started)
    rejection = error = None
    for packet in packets:
        kind, name, args = parse_packet(packet)
        if kind == 'event' and name == 'connectionRejected':
            rejection = (args[0] or {}).get('message') if args and isinstance(args[0], dict) else str(args)
        elif kind == 'error':
            error = describe_error(args)
    data['connected'] = '1::' in packets
    data['rejection'] = rejection
    if rejection == 'invalid session':
        return 'pass', evidence + (f'; WebSocket connected in {data["websocket_ms"]} ms and the real-time '
                                   'service refused the logged-out session, as it should'), data
    if rejection == 'retry':
        return 'fail', evidence + ('; WebSocket connected, then refused with "retry": the real-time '
                                   'service is shutting down and takes no new editor connections'), data
    if rejection:
        return 'fail', evidence + f'; WebSocket connected, then refused: {rejection[:120]}', data
    if error:
        return 'fail', evidence + f'; WebSocket answered with socket.io error: {error}', data
    waited = data.get('websocket_error') or 'the connection closed'
    return 'fail', evidence + (f'; WebSocket opened ({"connected" if data["connected"] else "never connected"})'
                               f' but no answer to the logged-out session: {waited}'), data


def describe_error(data):
    reason, _, advice = str(data).partition('+')
    return SOCKET_IO_ERRORS.get(reason, f'reason {reason}') + (' (reconnect)' if advice == '0' else '')


class SessionFailure(Exception):
    pass


def decode_payload(text):
    """Split an xhr-polling answer into packets: one bare, or several framed as
    U+FFFD length U+FFFD packet, the length counted in UTF-16 code units."""
    if not text.startswith('\ufffd'):
        return [text] if text else []
    packets, i = [], 0
    while i < len(text):
        if text[i] != '\ufffd':
            raise ValueError('malformed socket.io payload')
        j = text.index('\ufffd', i + 1)
        units, k = int(text[i + 1:j]), j + 1
        while units > 0:
            units -= 2 if ord(text[k]) > 0xFFFF else 1
            k += 1
        packets.append(text[j + 1:k])
        i = k
    return packets


def parse_packet(packet):
    """socket.io 0.9 packet type:id:endpoint:data as (kind, name or ack id, args)."""
    kind, _, _, data = (packet.split(':', 3) + ['', '', ''])[:4]
    if kind == '5':
        event = json.loads(data)
        return 'event', event.get('name'), event.get('args') or []
    if kind == '6':
        ack, _, args = data.partition('+')
        return 'ack', int(ack), json.loads(args) if args else []
    return {'0': 'disconnect', '1': 'connect', '2': 'heartbeat', '7': 'error',
            '8': 'noop'}.get(kind, 'other'), None, data


class RealTime:
    """An editor connection over WebSocket, the transport browsers use."""
    FATAL = ('connectionRejected', 'otUpdateError', 'forceDisconnect', 'reconnectGracefully')

    def __init__(self, client, base, project_id, deadline):
        self.client, self.base, self.project_id, self.deadline = (
            client, base.rstrip('/'), project_id, deadline)
        self.sid, self.ws, self.buffer, self.acks = None, None, [], 0

    def connect(self):
        r, match = handshake(self.client, self.base, {'projectId': self.project_id})
        if not match:
            raise SessionFailure(f'handshake with the project: {r.describe()}')
        transports = match.group(4).split(',')
        if 'websocket' not in transports:
            raise SessionFailure(
                f'handshake did not offer WebSocket (transports {", ".join(transports)})')
        self.sid = match.group(1)
        query = urllib.parse.urlencode({'projectId': self.project_id, 't': str(int(time.time() * 1000))})
        url = f'{self.base}/socket.io/1/websocket/{self.sid}?{query}'
        headers = {'Origin': self.base}
        cookie = self.client.cookie_header(url)
        if cookie:
            headers['Cookie'] = cookie
        timeout = max(5.0, self.deadline - time.monotonic())
        try:
            ws = websocket(url, headers, timeout)
        except (OSError, ValueError, EOFError) as e:
            raise SessionFailure(f'WebSocket not opened: {type(e).__name__} {e}'.rstrip()) from e
        if not ws.open:
            status = ws.status
            ws.close()
            raise SessionFailure(f'WebSocket upgrade answered HTTP {status}')
        self.ws = ws

    def send(self, packet):
        if self.ws is None:
            raise SessionFailure('WebSocket is not connected')
        try:
            self.ws.send(1, packet.encode('utf-8'))
        except OSError as e:
            raise SessionFailure(f'sending to the real-time service: {type(e).__name__} {e}'.rstrip()) from e

    def poll(self):
        if self.ws is None:
            raise SessionFailure('WebSocket is not connected')
        try:
            message = self.ws.receive()
        except (OSError, EOFError, ValueError) as e:
            raise SessionFailure(f'reading from the real-time service: {type(e).__name__} {e}'.rstrip()) from e
        if message is None:
            raise SessionFailure('the real-time service closed the WebSocket')
        try:
            packets = decode_payload(message)
        except ValueError as e:
            raise SessionFailure(f'malformed socket.io payload from the real-time service: {e}') from e
        for packet in packets:
            try:
                kind, name, args = parse_packet(packet)
            except ValueError as e:
                raise SessionFailure(f'malformed packet from the real-time service: {e}') from e
            if kind == 'heartbeat':
                self.send('2::')
            elif kind == 'disconnect':
                raise SessionFailure('the real-time service closed the connection')
            elif kind == 'error':
                # A logged-in connectionRejected arrives as a normal event packet before
                # the server closes the socket; a 7::: packet reports a transport error.
                raise SessionFailure(f'the real-time service returned an error '
                                     f'(socket.io error: {describe_error(args)})')
            elif kind == 'event' and name in self.FATAL:
                raise SessionFailure(f'{name} {json.dumps(args)[:200]}')
            elif kind in ('event', 'ack'):
                self.buffer.append((kind, name, args))

    def wait(self, kind, name, what, test=lambda args: True):
        while True:
            for item in self.buffer:
                if item[0] == kind and item[1] == name and test(item[2]):
                    self.buffer.remove(item)
                    return item[2]
            if time.monotonic() > self.deadline:
                raise SessionFailure('timed out waiting for ' + what)
            self.poll()

    def call(self, name, *args):
        """Emit an event with an acknowledgement and return the acknowledgement's arguments."""
        self.acks += 1
        ack = self.acks
        self.send(f'5:{ack}+::' + json.dumps({'name': name, 'args': list(args)}))
        return self.wait('ack', ack, f'the answer to {name}')

    def disconnect(self):
        if self.ws is not None:
            try:
                self.ws.close()
            finally:
                self.ws = None


def root_document(project):
    if OBJECT_ID.match(str(project.get('rootDoc_id') or '')):
        return project['rootDoc_id']
    folders = list(project.get('rootFolder') or [])
    while folders:
        folder = folders.pop(0)
        for doc in folder.get('docs') or []:
            return doc['_id']
        folders.extend(folder.get('folders') or [])
    return None


class Account:
    """A test account signed in once and shared by the editor and compile rows."""

    def __init__(self, client, base, email, password, project_id=None):
        self.client, self.base, self.project_id = client, base, project_id
        self.email, self.password = email, password
        self.signed_in, self.csrf, self.problem, self.data = False, None, None, {}

    def sign_in(self):
        if not (self.signed_in or self.problem):
            try:
                self._sign_in()
            except SessionFailure as e:
                self.problem = str(e)
        return not self.problem

    def _sign_in(self):
        # ?local: with Google sign-in, /login alone goes on to Google
        r = self.client.request('GET', self.base + '/login?local=1')
        match = CSRF.search(r.text) if r.status == 200 else None
        if not match:
            raise SessionFailure('login page: ' + r.describe())
        started = time.monotonic()
        r = post_json(self.client, self.base + '/login',
                      {'email': self.email, 'password': self.password}, match.group(1))
        if r.status != 200 or b'redir' not in r.body:
            # the answer is not recorded: it can repeat what was submitted
            raise SessionFailure('sign-in refused: ' + r.describe())
        self.signed_in, self.data['sign_in_ms'] = True, elapsed(started)
        r = self.client.request('GET', self.base + '/project')
        match = CSRF.search(r.text) if r.status == 200 else None
        if not match:
            raise SessionFailure('project list after sign-in: ' + r.describe())
        self.csrf = match.group(1)
        if not self.project_id:
            r = self.client.request('GET', self.base + '/user/projects',
                                    headers={'Accept': 'application/json'})
            if r.status != 200:
                raise SessionFailure('listing projects: ' + r.describe())
            owned = [p['_id'] for p in r.json().get('projects', [])
                     if p.get('name') == PROJECT_NAME and p.get('accessLevel') == 'owner']
            if owned:
                self.project_id, self.data['project'] = owned[0], 'existing'
            else:
                r = post_json(self.client, self.base + '/project/new',
                              {'projectName': PROJECT_NAME, 'template': 'example'}, self.csrf)
                if r.status != 200:
                    raise SessionFailure('creating the smoke check project: ' + r.describe())
                self.project_id, self.data['project'] = r.json().get('project_id'), 'created'
        if not OBJECT_ID.match(str(self.project_id)):
            raise SessionFailure('no valid project id')

    def sign_out(self):
        if self.csrf:
            self.client.request('POST', self.base + '/logout', json.dumps({'_csrf': self.csrf}).encode(),
                                {'Content-Type': 'application/json', 'X-Csrf-Token': self.csrf})


def check_editor_session(account, edit=True, timeout=60):
    """Use the editor the way a browser does: join the project, open its main
    document, and make an edit and its undo."""
    started = time.monotonic()
    deadline = started + timeout
    ok = account.sign_in()
    data, steps = dict(account.data), ['signed in'] if account.signed_in else []
    if not ok:
        return 'fail', '; '.join(steps + [account.problem]), data

    def step(name, since):
        data[name + '_ms'] = elapsed(since)
        return time.monotonic()

    client, base, doc_id = account.client, account.base, None
    rt = RealTime(client, base, account.project_id, deadline)
    try:
        t = time.monotonic()
        rt.connect()
        joined = rt.wait('event', 'joinProjectResponse', 'the project to open')
        t = step('join_project', t)
        info = joined[0] if joined else {}
        data['permissions'] = info.get('permissionsLevel')
        steps.append(f'joined the project ({data["permissions"]})')
        doc_id = root_document(info.get('project') or {})
        if not doc_id:
            raise SessionFailure('the project has no document to open')
        opened = rt.call('joinDoc', doc_id, {'encodeRanges': True, 'supportsHistoryOT': True})
        if not opened or opened[0]:
            raise SessionFailure(f'opening the main document: {json.dumps(opened[:1])[:200]}')
        version = opened[2]
        doc_type = opened[5] if len(opened) > 5 else None
        data.update(document_lines=len(opened[1] or []), document_version=version)
        t = step('open_document', t)
        steps.append(f'opened the main document ({len(opened[1] or [])} lines, version {version})')
        if edit and doc_type == 'history-ot':
            steps.append('edit not tried: the document uses a different update format')
        elif edit:
            marker = f'% smoke check {iso(now())}\n'
            for op in ({'p': 0, 'i': marker}, {'p': 0, 'd': marker}):
                answer = rt.call('applyOtUpdate', doc_id, {'doc': doc_id, 'op': [op], 'v': version})
                if answer and answer[0]:
                    raise SessionFailure(f'edit refused: {json.dumps(answer[0])[:200]}')
                # the source client's acknowledgement carries no op
                applied = rt.wait('event', 'otUpdateApplied', 'the edit to be applied',
                                  lambda a: bool(a) and a[0].get('doc') == doc_id and 'op' not in a[0])
                version = applied[0]['v'] + 1
            t = step('edit_and_undo', t)
            data['document_version_after'] = version
            steps.append(f'edit and undo applied (version {version})')
    except SessionFailure as e:
        return 'fail', '; '.join(steps + [str(e)]), data
    finally:
        rt.disconnect()
    return 'pass', '; '.join(steps) + f'; {elapsed(started)} ms in all', data


def check_compile(account, timeout=300):
    """Compile the project as the Recompile button does, then download the PDF."""
    if not account.sign_in():
        return 'skip', f'not run: {account.problem} (see the editor row)', {}
    client, base = account.client, account.base
    started = time.monotonic()
    r = post_json(client, f'{base}/project/{account.project_id}/compile?auto_compile=false',
                  {'check': 'silent', 'draft': False, 'incrementalCompilesEnabled': True,
                   'stopOnFirstError': False}, account.csrf, timeout=timeout)
    data = {'http_status': r.status, 'compile_ms': elapsed(started)}
    if r.status != 200:
        return 'fail', f'compile request: {r.describe()} after {data["compile_ms"]} ms', data
    try:
        result = r.json()
    except ValueError:
        return 'fail', 'compile request: HTTP 200 but not a compile result', data
    data['compile_status'] = result.get('status')
    outputs = {f.get('path'): f for f in result.get('outputFiles') or [] if isinstance(f, dict)}
    if result.get('status') != 'success' or 'output.pdf' not in outputs:
        return 'fail', (f'compile answered "{result.get("status")}" in {data["compile_ms"]} ms'
                        + ('' if 'output.pdf' in outputs else ', no PDF')), data
    url = str(outputs['output.pdf'].get('url') or '')
    if url.startswith('/'):
        url = (result.get('pdfDownloadDomain') or base).rstrip('/') + url
    started = time.monotonic()
    pdf = client.request('GET', url, timeout=timeout)
    data.update(download_status=pdf.status, download_ms=elapsed(started), pdf_bytes=len(pdf.body))
    evidence = f'compiled in {data["compile_ms"]} ms'
    if pdf.status != 200 or not pdf.body.startswith(b'%PDF'):
        return 'fail', evidence + f'; PDF download answered {pdf.describe()}' + (
            ', not a PDF' if pdf.status == 200 else ''), data
    return 'pass', evidence + (f'; PDF of {max(1, len(pdf.body) // 1024)} KB downloaded '
                               f'in {data["download_ms"]} ms'), data


# --- support -----------------------------------------------------------------

def reserved(domain):
    domain = domain.lower().rstrip('.')
    return domain.rsplit('.', 1)[-1] in RESERVED_TLDS or any(
        domain == d or domain.endswith('.' + d) for d in RESERVED_DOMAINS)


def check_support(client, base, facts):
    r = client.request('GET', base + '/report-problem')
    data = {'http_status': r.status, 'response_ms': r.elapsed_ms}
    if r.error or r.status != 200 or 'Report a problem' not in r.text:
        return 'fail', 'Report a problem page: ' + r.describe(), data
    version = re.search(r'<code>([0-9a-f]{7,40})</code>', r.text)
    if version:
        facts['served_version'] = data['served_version'] = version.group(1)
    mail = re.search(r'href="mailto:([^"?]+)', r.text)
    if not mail:
        return 'fail', (f'page HTTP 200 in {r.elapsed_ms} ms, but no support mailbox is '
                        'configured: students are told to contact IT support'), data
    domain = urllib.parse.unquote(mail.group(1)).rpartition('@')[2]
    # only the domain is recorded: the mailbox may be a person's
    data['mailbox_domain'] = domain
    link = client.request('GET', base + '/report-problem/email')
    data['email_link_status'] = link.status
    location = link.headers.get('location', '')
    if link.status != 302 or not location.startswith('mailto:'):
        return 'fail', f'page HTTP 200, but the mail link answers {link.describe()}', data
    evidence = f'page HTTP 200 in {r.elapsed_ms} ms; mail link opens a message to a mailbox at {domain}'
    if reserved(domain):
        return 'fail', evidence + ', a reserved test domain: reports cannot be delivered', data
    return 'pass', evidence, data


# --- release -----------------------------------------------------------------

def docker_json(*args):
    out = subprocess.run(('docker',) + args, capture_output=True, text=True, timeout=30,
                         check=True).stdout
    return json.loads(out)


def image_id(reference):
    return subprocess.run(('docker', 'image', 'inspect', '-f', '{{.Id}}', reference),
                          capture_output=True, text=True, timeout=30).stdout.strip() or None


def check_release(container=None, state=None, facts=None, expect_commit=None, expect_digest=None):
    data, problems = {}, []
    commit = digest = None
    if container:
        info = docker_json('inspect', container)[0]
        tag = info['Config']['Image']
        labels = info['Config'].get('Labels') or {}
        commit = labels.get('com.overleaf.ce.revision')
        repository, _, tag_name = tag.partition('@')[0].rpartition(':')
        if not repository or '/' in tag_name:  # no tag, or a registry port
            repository, tag_name = tag.partition('@')[0], ''
        image = docker_json('image', 'inspect', info['Image'])[0]
        digests = [d.split('@', 1)[1] for d in image.get('RepoDigests') or []
                   if d.split('@', 1)[0] == repository]
        digest = digests[0] if digests else None
        data.update(image=tag, image_id=info['Image'], digest=digest, commit=commit,
                    running=info['State'].get('Running'), started_at=info['State'].get('StartedAt'))
        if not info['State'].get('Running'):
            problems.append('the container is not running')
        if not commit:
            problems.append('the image has no source revision label')
        elif SHA.match(tag_name) and tag_name != commit:
            problems.append('image tag and source revision differ')
        if not digest:
            problems.append('the running image has no repository digest')
        compile_image = labels.get('org.iitmandi.compile-image')
        # Only this setting is read from the environment, which also holds secrets.
        alias = next((e.split('=', 1)[1] for e in info['Config'].get('Env') or []
                      if e.startswith('TEX_LIVE_DOCKER_IMAGE=')), None)
        if compile_image and alias:
            pinned, local = image_id(compile_image), image_id(alias)
            data.update(compile_image=compile_image, compile_alias_matches=bool(pinned) and pinned == local)
            if not data['compile_alias_matches']:
                problems.append('the compile image alias is not the pinned compile image')
    if state:
        state = Path(state)
        try:
            data['deployed_commit'] = (state / 'deployed-commit').read_text().strip()
            last = json.loads((state / 'last-success.json').read_text())
            data['deployed_at'] = iso(dt.datetime.fromtimestamp(last['at'], dt.timezone.utc))
        except (OSError, ValueError, KeyError) as e:
            problems.append(f'no deployer record: {e}')
        else:
            if commit and data['deployed_commit'] != commit:
                problems.append('the deployer record names another commit')
            commit = commit or data['deployed_commit']
    served = (facts or {}).get('served_version')
    if served:
        data['served_version'] = served
        if commit and not commit.startswith(served):
            problems.append(f'the public site reports version {served}')
    if expect_commit:
        known = commit or served
        if not known:
            problems.append('no commit to compare with the expected one')
        elif not (known.startswith(expect_commit) or expect_commit.startswith(known)):
            problems.append(f'expected commit {expect_commit[:12]}')
    if expect_digest:
        if digest != expect_digest:
            problems.append(f'expected digest {expect_digest}')
    if not (container or state or expect_commit or expect_digest):
        return 'skip', (f'public site reports version {served}; ' if served else '') + \
            'image and digest not checked (run on the host with --container)', data
    parts = []
    if commit:
        parts.append(f'commit {commit[:12]}')
    if digest:
        parts.append(f'digest {digest}')
    if data.get('started_at'):
        parts.append('container started ' + re.sub(r'\.\d+', '', data['started_at']))
    if data.get('deployed_at'):
        parts.append(f'deployed {data["deployed_at"]}')
    if served:
        parts.append(f'public site reports {served}')
    if 'compile_alias_matches' in data and data['compile_alias_matches']:
        parts.append('compile alias is the pinned compile image')
    evidence = ', '.join(parts) or 'nothing recorded'
    if problems:
        return 'fail', evidence + '; ' + '; '.join(problems), data
    return 'pass', evidence, data


# --- timed post-update check -------------------------------------------------

class TimedInterrupt(BaseException):
    def __init__(self, signum):
        self.signum = signum


def redact_secret(text, secret):
    text = str(text)
    return text.replace(secret, '[redacted]') if secret else text


def count_people_online(container):
    """Count distinct people with a project open in the app container.

    Returns 0 only when the container is running and the real-time service is
    not listening (curl exit 7). Raises RuntimeError otherwise.
    """
    def run_cmd(cmd, label):
        try:
            return subprocess.run(cmd, capture_output=True, text=True,
                                  encoding='utf-8', errors='replace', timeout=15)
        except (OSError, subprocess.SubprocessError) as e:
            raise RuntimeError(f'{label} failed: {e}') from None

    inspect = run_cmd(('docker', 'inspect', '-f', '{{.State.Running}}', container), 'docker inspect')
    if inspect.returncode:
        raise RuntimeError((inspect.stderr or '').strip()[-200:]
                           or f'docker inspect exit status {inspect.returncode}')
    if inspect.stdout.strip() != 'true':
        raise RuntimeError(f'container {container} is not running')
    proc = run_cmd(('docker', 'exec', container, 'curl', '-sS', '--fail', '--max-time', '10',
                    'http://127.0.0.1:3026/clients'), 'reading connected clients')
    if proc.returncode == 7:
        return 0
    if proc.returncode:
        raise RuntimeError((proc.stderr or '').strip()[-200:] or f'curl exit status {proc.returncode}')
    try:
        clients = json.loads(proc.stdout)
    except ValueError as e:
        raise RuntimeError(f'invalid JSON from /clients: {e}') from None
    if not isinstance(clients, list):
        raise RuntimeError('/clients did not return a list')
    people = set()
    for c in clients:
        if not isinstance(c, dict):
            raise RuntimeError('unexpected /clients entry')
        if not c.get('project_id'):
            continue
        uid = c.get('user_id')
        anon = uid in (None, 'anonymous-user')
        key = c.get('client_id') if anon else uid
        if not isinstance(key, str) or not key:
            raise RuntimeError('invalid /clients entry')
        people.add(('anon' if anon else 'user', key))
    return len(people)


def _json_object(r, label):
    if r.status != 200:
        raise SessionFailure(f'{label}: {r.describe()}')
    try:
        data = r.json()
    except ValueError:
        raise SessionFailure(f'{label}: HTTP 200 but not JSON') from None
    if not isinstance(data, dict):
        raise SessionFailure(f'{label}: HTTP 200 but not an object')
    return data


def _list_projects(client, base, timeout):
    data = _json_object(client.request('GET', base + '/user/projects',
                                       headers={'Accept': 'application/json'}, timeout=timeout),
                        'project list API')
    projects = data.get('projects')
    if not isinstance(projects, list):
        raise SessionFailure('project list API: missing projects list')
    return projects


def _delete_project_request(client, base, project_id, csrf, deadline):
    r = client.request('DELETE', f'{base}/project/{project_id}',
                       headers={'Accept': 'application/json', 'X-Csrf-Token': csrf},
                       timeout=max(1.0, deadline - time.monotonic()))
    if r.status in (403, 405):
        r = post_json(client, f'{base}/project/{project_id}?_method=DELETE', {}, csrf,
                      timeout=max(1.0, deadline - time.monotonic()))
    return r


def _timed_url_for_record(public):
    parts = urllib.parse.urlsplit(public)
    host = parts.hostname or ''
    netloc = f'[{host}]' if ':' in host else host
    if parts.port:
        netloc += f':{parts.port}'
    return urllib.parse.urlunsplit((parts.scheme, netloc, parts.path.rstrip('/'), '', ''))


def format_timed(result):
    online = result.get('people_online')
    who = ('online count unavailable' if online is None
           else '1 person online' if online == 1 else f'{online} people online')
    if result.get('forced'):
        who += ', --force'
    lines = [f'Timed check: {result["public"]} ({who})']
    width = max(len(name) for name in TIMED_STEPS)
    for row in result['steps']:
        secs = '-' if row['seconds'] is None else f'{row["seconds"]:.2f} s'
        detail = f'  [{row["detail"]}]' if row.get('detail') else ''
        lines.append(f'{row["status"].upper():<4}  {row["step"]:<{width}}  {secs:>7}  '
                     f'(limit {row["limit_seconds"]:g} s: {row["reason"]}){detail}')
    if result.get('cleanup_note'):
        lines.append(f'Cleanup: {result["cleanup_note"]}')
    lines.extend([f'Total: {result["total_seconds"]:.2f} s', 'PASS' if result['passed'] else 'FAIL'])
    return '\n'.join(lines) + '\n'


def timed_check(args, client=None, environ=os.environ, online_counter=None):
    email = environ.get('SMOKE_EMAIL') or ''
    password = environ.get('SMOKE_PASSWORD') or ''
    clean = lambda text: redact_secret(text, password)
    public = args.public.rstrip('/')
    container = args.container or TIMED_DEFAULT_CONTAINER
    forced = bool(args.force)
    warnings, busy_reason, people_online = [], None, None
    try:
        people_online = (online_counter or count_people_online)(container)
    except Exception as e:
        reason = ' '.join(clean(e).split())[-200:] or type(e).__name__
        busy_reason = f'could not count the people online ({reason})'
    else:
        if people_online >= TIMED_MAX_ONLINE:
            busy_reason = f'{people_online} people have a project open (limit: fewer than {TIMED_MAX_ONLINE})'
    if busy_reason:
        if not forced:
            return {'refused': True, 'exit_code': EXIT_BUSY,
                    'reason': f'refused: {busy_reason}; pass --force to run anyway'}
        warnings.append(f'warning: {busy_reason}; continuing because --force was set')

    client = client or Http(args.timeout)
    started, started_epoch, total_started = now(), time.time(), time.monotonic()
    project_name = f'Timed check {iso(started)} {secrets.token_hex(3)}'
    rows = []
    signed_in = create_attempted = deleted = compile_ok = False
    cleanup_ok = True
    csrf = project_id = pdf_url = interrupted = current_step = current_started = None
    cleanup_note = ''

    def left(deadline):
        return max(1.0, deadline - time.monotonic())

    def add_row(name, status, seconds, detail=''):
        limit, reason = TIMED_LIMITS[name]
        rows.append({'step': name, 'status': status,
                     'seconds': None if seconds is None else round(seconds, 2),
                     'limit_seconds': limit, 'reason': reason,
                     'detail': clean(detail) if detail else ''})

    def skip_step(name, reason):
        add_row(name, 'skip', None, reason)

    def run_step(name, fn):
        nonlocal current_step, current_started
        limit = TIMED_LIMITS[name][0]
        # Set start time before step name so a signal never leaves current_started None.
        current_started = time.monotonic()
        current_step = name
        try:
            detail = fn(current_started + limit) or ''
        except Exception as e:
            msg = str(e) if isinstance(e, SessionFailure) else f'{type(e).__name__}: {e}'
            add_row(name, 'fail', time.monotonic() - current_started, msg)
            current_step = None
            current_started = None
            return False
        taken = time.monotonic() - current_started
        current_step = None
        current_started = None
        if taken > limit:
            extra = f'too slow: {taken:.2f} s > {limit:g} s limit'
            add_row(name, 'fail', taken, f'{extra}; {detail}' if detail else extra)
            return False
        add_row(name, 'pass', taken, detail)
        return True

    def step_sign_in(deadline):
        nonlocal signed_in, csrf
        r = client.request('GET', public + '/login?local=1', timeout=left(deadline))
        match = CSRF.search(r.text) if r.status == 200 else None
        if not match:
            raise SessionFailure(f'login page: {r.describe()}')
        login_csrf = match.group(1)
        data = _json_object(
            post_json(client, public + '/login', {'email': email, 'password': password},
                      login_csrf, timeout=left(deadline)),
            'sign-in refused')
        redir = data.get('redir')
        path = urllib.parse.urlsplit(redir).path if isinstance(redir, str) and redir else ''
        if not path.strip() or path in ('/login', '/account-suspended', '/user/reconfirm'):
            raise SessionFailure(f'sign-in refused: redirected to {path}' if path.strip()
                                 else 'sign-in refused: HTTP 200 without redirect')
        signed_in, csrf = True, login_csrf

    def step_project_list(deadline):
        nonlocal csrf
        r = client.request('GET', public + '/project', timeout=left(deadline))
        match = CSRF.search(r.text) if r.status == 200 else None
        if not match:
            raise SessionFailure(f'project list page: {r.describe()}')
        csrf = match.group(1)
        _list_projects(client, public, left(deadline))

    def step_make_project(deadline):
        nonlocal create_attempted, project_id
        create_attempted = True
        data = _json_object(
            post_json(client, public + '/project/new',
                      {'projectName': project_name, 'template': 'example'}, csrf, timeout=left(deadline)),
            'create project')
        pid = str(data.get('project_id') or '')
        if not OBJECT_ID.fullmatch(pid):
            raise SessionFailure('create project: missing valid project_id')
        project_id = pid

    def step_compile(deadline):
        nonlocal pdf_url, compile_ok
        while True:
            result = _json_object(
                post_json(client, f'{public}/project/{project_id}/compile?auto_compile=false',
                          {'check': 'silent', 'draft': False,
                           'incrementalCompilesEnabled': True, 'stopOnFirstError': False},
                          csrf, timeout=left(deadline)),
                'compile request')
            if result.get('status') != 'too-recently-compiled':
                break
            gap = deadline - time.monotonic()
            if gap <= 0.2:
                raise SessionFailure('compile answered "too-recently-compiled" until the limit')
            time.sleep(min(1.0, gap))
        raw_outputs = [] if result.get('outputFiles') is None else result['outputFiles']
        if not isinstance(raw_outputs, list):
            raise SessionFailure('compile request: outputFiles is not a list')
        outputs = {f.get('path'): f for f in raw_outputs if isinstance(f, dict)}
        if result.get('status') != 'success' or 'output.pdf' not in outputs:
            raise SessionFailure(f'compile answered "{result.get("status")}"'
                                 + ('' if 'output.pdf' in outputs else ', no PDF'))
        raw_url = outputs['output.pdf'].get('url')
        if not isinstance(raw_url, str) or not raw_url or raw_url.startswith('//'):
            raise SessionFailure('compile returned an invalid PDF URL')
        domain = result.get('pdfDownloadDomain')
        if raw_url.startswith('/'):
            if domain is not None and not isinstance(domain, str):
                raise SessionFailure('compile returned an invalid pdfDownloadDomain')
            url = (domain or public).rstrip('/') + raw_url
        else:
            url = raw_url
        parts = urllib.parse.urlsplit(url)
        if parts.scheme not in ('http', 'https') or not parts.netloc:
            raise SessionFailure('compile returned an invalid PDF URL')
        pdf_url, compile_ok = url, True

    def step_wait_for_pdf(deadline):
        while True:
            r = client.request('GET', pdf_url, timeout=left(deadline))
            if r.status not in (202, 404, 503) or deadline - time.monotonic() <= 0.5:
                break
            time.sleep(0.5)
        if r.status != 200:
            raise SessionFailure(f'PDF download: {r.describe()}')
        if not r.body.startswith(b'%PDF'):
            raise SessionFailure('PDF download answered HTTP 200, not a PDF')
        return f'{max(1, len(r.body) // 1024)} KB'

    def step_history(deadline):
        data = _json_object(
            client.request('GET', f'{public}/project/{project_id}/updates?min_count=10',
                           headers={'Accept': 'application/json'}, timeout=left(deadline)),
            'history')
        updates = data.get('updates')
        if not isinstance(updates, list):
            raise SessionFailure('history: missing updates list')
        return f'{len(updates)} update(s)'

    def step_delete_project(deadline):
        nonlocal deleted, cleanup_ok
        r = _delete_project_request(client, public, project_id, csrf, deadline)
        if r.status not in (200, 204):
            cleanup_ok = False
            raise SessionFailure(f'delete project: {r.describe()}')
        deleted = True
        try:
            projects = _list_projects(client, public, left(deadline))
        except SessionFailure as e:
            cleanup_ok = False
            raise SessionFailure(f'deleted ({r.describe()}), but could not verify removal: {e}') from None
        if any(isinstance(p, dict) and p.get('_id') == project_id for p in projects):
            cleanup_ok = False
            raise SessionFailure('project is still in the project list after delete')

    on_main = threading.current_thread() is threading.main_thread()
    old_handlers = {}
    if on_main:
        def _handle_signal(signum, frame):
            raise TimedInterrupt(signum)
        for sig in (signal.SIGINT, signal.SIGTERM):
            old_handlers[sig] = signal.signal(sig, _handle_signal)

    try:
        for name, fn in (('sign in', step_sign_in), ('project list', step_project_list),
                         ('make project', step_make_project)):
            if not run_step(name, fn):
                for later in TIMED_STEPS[len(rows):]:
                    skip_step(later, f'not run: {name} failed')
                break
        else:
            run_step('compile', step_compile)
            if compile_ok:
                run_step('wait for PDF', step_wait_for_pdf)
            else:
                skip_step('wait for PDF', 'not run: compile did not make a PDF')
            run_step('history', step_history)
            run_step('delete project', step_delete_project)
    except (TimedInterrupt, KeyboardInterrupt) as exc:
        interrupted = exc.signum if isinstance(exc, TimedInterrupt) else signal.SIGINT
        if current_step is not None:
            add_row(current_step, 'fail', time.monotonic() - current_started,
                    f'interrupted by signal {interrupted}')
            current_step = None
            current_started = None
        ran = {r['step'] for r in rows}
        for name in TIMED_STEPS:
            if name not in ran:
                skip_step(name, f'not run: interrupted by signal {interrupted}')
    finally:
        if on_main:
            for sig in old_handlers:
                signal.signal(sig, signal.SIG_IGN)
        try:
            if create_attempted and not deleted:
                cleanup_deadline = time.monotonic() + TIMED_CLEANUP_TIMEOUT
                if project_id is None:
                    try:
                        projects = _list_projects(client, public, left(cleanup_deadline))
                    except Exception as e:
                        cleanup_ok = False
                        cleanup_note = clean(f'could not check whether project "{project_name}" was created: {e}')
                    else:
                        project_id = next(
                            (str(p['_id']) for p in projects
                             if isinstance(p, dict) and p.get('name') == project_name
                             and p.get('accessLevel') == 'owner'
                             and OBJECT_ID.fullmatch(str(p.get('_id') or ''))),
                            None)
                if project_id is not None:
                    try:
                        r = _delete_project_request(client, public, project_id, csrf, cleanup_deadline)
                    except Exception as e:
                        cleanup_ok = False
                        cleanup_note = clean(f'failed to delete project {project_id} ({project_name}): '
                                             f'{type(e).__name__}: {e}')
                    else:
                        if r.status in (200, 204, 404):
                            deleted = cleanup_ok = True
                            cleanup_note = (f'deleted leftover project {project_id}' if r.status != 404
                                            else f'leftover project {project_id} was already gone')
                        else:
                            cleanup_ok = False
                            cleanup_note = clean(f'failed to delete project {project_id} ({project_name}): {r.describe()}')
            if signed_in:
                try:
                    client.request('POST', public + '/logout', json.dumps({'_csrf': csrf}).encode(),
                                   {'Content-Type': 'application/json', 'X-Csrf-Token': csrf},
                                   timeout=min(10.0, TIMED_CLEANUP_TIMEOUT))
                except Exception:
                    pass
        finally:
            if on_main:
                for sig, handler in old_handlers.items():
                    signal.signal(sig, handler)

    by_step = {r['step']: r['status'] for r in rows}
    passed = (interrupted is None and cleanup_ok
              and all(by_step.get(name) == 'pass' for name in TIMED_STEPS))
    exit_code = 128 + interrupted if interrupted is not None else (0 if passed else 1)
    return {
        'record': 'IIT Mandi LaTeX timed check', 'format': 1,
        'started_at': iso(started), 'finished_at': iso(now()), 'at': started_epoch,
        'host': socket.gethostname(), 'public': _timed_url_for_record(public),
        'passed': passed, 'total_seconds': round(time.monotonic() - total_started, 2),
        'people_online': people_online, 'forced': forced, 'interrupted': interrupted is not None,
        'cleanup_ok': cleanup_ok, 'cleanup_note': cleanup_note, 'warnings': warnings,
        'steps': rows, 'exit_code': exit_code,
    }


def _write_atomic_json(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=f'.{path.name}-', dir=path.parent)
    tmp_path = Path(tmp_name)
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as handle:
            json.dump(value, handle, indent=2)
            handle.write('\n')
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp_path, path)
    except BaseException:
        tmp_path.unlink(missing_ok=True)
        raise


def default_timed_record_path(environ=os.environ):
    ops = Path(environ.get('LATEX_ROOT') or '/srv/iitmandi-latex') / 'operations'
    return ops / 'last-timed-check.json' if ops.is_dir() else None


def write_timed(result, out=None, record_path=None, environ=os.environ):
    written = []
    if out:
        out = Path(out)
        out.mkdir(parents=True, exist_ok=True)
        first = stem = 'timed-' + result['started_at'].replace('-', '').replace(':', '')
        n = 1
        while (out / (stem + '.json')).exists():
            n += 1
            stem = f'{first}-{n}'
        path = out / (stem + '.json')
        _write_atomic_json(path, result)
        written.append(path)
    target = Path(record_path) if record_path else default_timed_record_path(environ)
    if target is not None:
        _write_atomic_json(target, result)
        written.append(target)
    return written


# --- record ------------------------------------------------------------------

class Record:
    def __init__(self, owners):
        self.owners, self.rows, self.facts = owners, [], {}

    def run(self, layer, check, endpoint, fn):
        at, started = now(), time.monotonic()
        try:
            status, evidence, data = fn()
        except Exception as e:  # an unexpected answer still leaves a failed row
            status, evidence, data = 'fail', f'check stopped: {type(e).__name__}: {e}', {}
        self.rows.append({'layer': layer, 'check': check, 'endpoint': endpoint,
                          'owner': self.owners[layer], 'status': status, 'checked_at': iso(at),
                          'elapsed_ms': elapsed(started), 'evidence': evidence, 'data': data})

    def skip(self, layer, check, endpoint, reason):
        self.run(layer, check, endpoint, lambda: ('skip', reason, {}))

    def failed_layers(self):
        return [layer for layer in LAYERS if any(
            r['layer'] == layer and r['status'] == 'fail' for r in self.rows)]

    def exit_code(self):
        return sum(LAYERS[layer] for layer in self.failed_layers())


def cell(text):
    return str(text).replace('|', '\\|').replace('\n', ' ')


def markdown(record):
    started = dt.datetime.fromisoformat(record['started_at'].replace('Z', '+00:00'))
    finished = dt.datetime.fromisoformat(record['finished_at'].replace('Z', '+00:00'))
    failed = record['failed_layers']
    lines = [
        f'### Smoke check: {record["label"] or "unlabelled"}',
        '',
        f'- Started {ist(started)} ({record["started_at"]}), finished {ist(finished, False)} IST',
        f'- Run from host {record["host"]}; public {record["public"]}; origin {record["origin"] or "not checked"}',
        f'- Editor session: {record["editor_session"]}',
        '- Result: ' + (f'failed: {", ".join(failed)} (exit {record["exit_code"]})' if failed
                        else 'every row that ran passed (exit 0)'),
        '',
        '| Layer | Check | Endpoint | Owner | Result | Checked (IST) | Evidence |',
        '| --- | --- | --- | --- | --- | --- | --- |',
    ]
    for r in record['rows']:
        at = dt.datetime.fromisoformat(r['checked_at'].replace('Z', '+00:00'))
        lines.append('| ' + ' | '.join(cell(v) for v in (
            r['layer'], r['check'], r['endpoint'], r['owner'], r['status'].upper(),
            ist(at, False), r['evidence'])) + ' |')
    return '\n'.join(lines) + '\n'


def smoke(args, client=None, environ=os.environ):
    client = client or Http(args.timeout)
    owners = dict(OWNERS)
    for item in args.owner or []:
        layer, _, name = item.partition('=')
        owners[layer] = name
    public = args.public.rstrip('/')
    origin = args.origin.rstrip('/') if args.origin else None
    email, password = environ.get('SMOKE_EMAIL'), environ.get('SMOKE_PASSWORD')
    started = now()
    record = Record(owners)

    if origin:
        record.run('origin', 'web status', origin + '/status', lambda: check_status(client, origin))
    else:
        record.skip('origin', 'web status', 'not given', 'not checked: run on the host with --origin')
    record.run('public', 'web status', public + '/status',
               lambda: check_status(client, public, certificate=True))
    record.run('editor', 'real-time handshake and WebSocket, logged out', public + '/socket.io/1/',
               lambda: check_connection(client, public, timeout=args.timeout))
    if origin and origin != public:
        host = args.proxy_host or urllib.parse.urlsplit(public).hostname
        proto = urllib.parse.urlsplit(public).scheme
        headers = {'Host': host, 'X-Forwarded-Host': host, 'X-Forwarded-Proto': proto}
        record.run('editor', 'real-time handshake and WebSocket at the origin, as the proxy sends them',
                   origin + '/socket.io/1/',
                   lambda: check_connection(client, origin, headers, public, args.timeout))
    compile_check, compile_endpoint = 'test-account compile and PDF download', public + '/project/ID/compile'
    if email and password:
        account = Account(client, public, email, password, args.project_id)
        record.run('editor', 'test-account session: join, open, edit and undo', public + '/socket.io/1/',
                   lambda: check_editor_session(account, not args.no_edit))
        if args.no_compile:
            record.skip('compile', compile_check, compile_endpoint, 'not run: --no-compile')
        else:
            record.run('compile', compile_check, compile_endpoint,
                       lambda: check_compile(account, args.compile_timeout))
        account.sign_out()
    else:
        record.skip('editor', 'test-account session', public + '/socket.io/1/',
                    'not run: no test account given')
        record.skip('compile', compile_check, compile_endpoint, 'not run: no test account given')
    record.run('support', 'Report a problem page and mail link', public + '/report-problem',
               lambda: check_support(client, public, record.facts))
    record.run('release', 'running image, digest and commit',
               f'container {args.container}' if args.container else 'public version only',
               lambda: check_release(args.container, args.state, record.facts,
                                     args.expect_commit, args.expect_digest))
    finished = now()
    result = {
        'record': 'IIT Mandi LaTeX smoke check', 'format': 1, 'label': args.label,
        'started_at': iso(started), 'finished_at': iso(finished), 'host': socket.gethostname(),
        'public': public, 'origin': origin,
        'editor_session': 'test account' if email and password else 'not run',
        'rows': record.rows, 'failed_layers': record.failed_layers(),
        'exit_code': record.exit_code(),
        'exit_bits': LAYERS,
    }
    return result


def write(result, out):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    first = stem = 'smoke-' + result['started_at'].replace('-', '').replace(':', '')
    # two runs started in the same second keep both records
    n = 1
    while (out / (stem + '.json')).exists() or (out / (stem + '.md')).exists():
        n += 1
        stem = f'{first}-{n}'
    paths = []
    for suffix, text in (('.json', json.dumps(result, indent=2) + '\n'), ('.md', markdown(result))):
        path = out / (stem + suffix)
        tmp = path.with_name(path.name + '.tmp')
        tmp.write_text(text)
        tmp.replace(path)
        paths.append(path)
    return paths


class Parser(argparse.ArgumentParser):
    def error(self, message):
        self.print_usage(sys.stderr)
        print(f'{self.prog}: error: {message}', file=sys.stderr)
        raise SystemExit(EXIT_USAGE)


def parse(argv):
    parser = Parser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--public', default='https://latex.iitmandi.ac.in',
                        help='the address students use (default %(default)s)')
    parser.add_argument('--origin', help='the app on the host, without the proxy, e.g. http://127.0.0.1:8080')
    parser.add_argument('--proxy-host', help='Host header the proxy sends to the origin '
                        '(default: the public host name)')
    parser.add_argument('--container', help='running app container to read the image from (needs Docker)')
    parser.add_argument('--state', help="the deployer's state directory, e.g. /srv/iitmandi-latex/deploy")
    parser.add_argument('--expect-commit', help='commit the release should be running')
    parser.add_argument('--expect-digest', help='repository digest the release should be running (sha256:...)')
    parser.add_argument('--project-id', help='project for the test-account session (default: "Smoke check")')
    parser.add_argument('--no-edit', action='store_true', help='test-account session opens the document only')
    parser.add_argument('--no-compile', action='store_true', help='test-account session does not compile')
    parser.add_argument('--compile-timeout', type=float, default=300,
                        help='seconds for the compile and the PDF download (default %(default)s)')
    parser.add_argument('--label', default='', help='what this check is, e.g. "second check after rollout"')
    parser.add_argument('--owner', action='append', metavar='LAYER=NAME',
                        help='who answers for a layer, e.g. public="DCS network team"')
    parser.add_argument('--out', help='directory for the JSON and markdown record')
    parser.add_argument('--timeout', type=float, default=20, help='seconds per request (default %(default)s)')
    parser.add_argument('--timed', action='store_true',
                        help='run the timed post-update check and delete the project it creates')
    parser.add_argument('--force', action='store_true',
                        help='with --timed, run even when 3 or more people are online or the count cannot be read')
    parser.add_argument('--timed-record', metavar='PATH',
                        help='with --timed, write the latest result JSON here '
                             '(default: $LATEX_ROOT/operations/last-timed-check.json when it exists)')
    args = parser.parse_args(argv)
    for item in args.owner or []:
        if item.partition('=')[0] not in LAYERS or not item.partition('=')[2]:
            parser.error(f'--owner takes LAYER=NAME with LAYER one of {", ".join(LAYERS)}')
    for name in ('public', 'origin'):
        value = getattr(args, name)
        if value and urllib.parse.urlsplit(value).scheme not in ('http', 'https'):
            parser.error(f'--{name} must be an http or https address')
    if args.container is not None and (not args.container.strip() or args.container.startswith('-')):
        parser.error('--container must be a non-empty name not starting with "-"')
    if args.expect_commit and not re.fullmatch(r'[0-9a-f]{7,40}', args.expect_commit):
        parser.error('--expect-commit takes a hexadecimal commit')
    if args.timed:
        if args.no_compile or args.project_id:
            parser.error('--timed always creates, compiles and deletes its own project')
        if args.owner or args.no_edit or args.origin or args.state or args.expect_commit or args.expect_digest:
            parser.error('--timed does not use --owner, --no-edit, --origin, --state, --expect-commit or --expect-digest')
        if not (os.environ.get('SMOKE_EMAIL') or '').strip():
            parser.error('set SMOKE_EMAIL for --timed')
        if not os.environ.get('SMOKE_PASSWORD') and not sys.stdin.isatty():
            parser.error('set SMOKE_PASSWORD for --timed when no terminal is attached')
    else:
        if args.force or args.timed_record:
            parser.error('--force and --timed-record require --timed')
        if bool(os.environ.get('SMOKE_EMAIL')) != bool(os.environ.get('SMOKE_PASSWORD')):
            parser.error('set both SMOKE_EMAIL and SMOKE_PASSWORD for a test-account session, or neither')
    return args


def main(argv=None):
    args = parse(argv)
    password = ''
    try:
        if args.timed:
            environ = dict(os.environ)
            if not environ.get('SMOKE_PASSWORD'):
                try:
                    password = getpass.getpass('Test account password: ')
                except (EOFError, KeyboardInterrupt):
                    print('smoke-check: password prompt cancelled', file=sys.stderr)
                    return EXIT_USAGE
                if not password:
                    print('smoke-check: empty password', file=sys.stderr)
                    return EXIT_USAGE
                environ['SMOKE_PASSWORD'] = password
            else:
                password = environ['SMOKE_PASSWORD']
            result = timed_check(args, environ=environ)
            if result.get('refused'):
                print(redact_secret(result['reason'], password), file=sys.stderr)
                return result['exit_code']
            for warning in result.get('warnings') or []:
                print(redact_secret(warning, password), file=sys.stderr)
            print(format_timed(result), end='')
            try:
                for path in write_timed(result, args.out, args.timed_record, environ):
                    print(f'wrote {path}', file=sys.stderr)
            except OSError as e:
                print(f'smoke-check: could not write timed record: {redact_secret(e, password)}',
                      file=sys.stderr)
                if args.out or args.timed_record:
                    return EXIT_SOFTWARE
            return result['exit_code']
        result = smoke(args)
        print(markdown(result), end='')
        if args.out:
            for path in write(result, args.out):
                print(f'wrote {path}', file=sys.stderr)
    except Exception as e:
        print(f'smoke-check: {type(e).__name__}: {redact_secret(e, password)}', file=sys.stderr)
        return EXIT_SOFTWARE
    return result['exit_code']


if __name__ == '__main__':
    raise SystemExit(main())
