#!/usr/bin/env python3
"""Bounded disposable compiles through the web app, for compile scratch growth.

    python3 drive.py BASE CREDS RESULTS

One signed-in session per test user (the queue runs one compile per user).
Phases: completion (8 concurrent), repeat (2 more rounds of the same 8),
overflow (16 concurrent against 8 slots), cancellation (2 stopped after
20 s, 1 left to the 120 s timeout), cleanup (Clear cached files on all).
Every event is appended to RESULTS/events.jsonl with a timestamp. The
passwords are read from CREDS (one 'email password' per line) and never printed.
"""
import http.cookiejar
import io
import json
import os
import random
import re
import secrets
import struct
import sys
import threading
import time
import urllib.error
import urllib.request
import zipfile
import zlib

BASE, CREDS, RESULTS = sys.argv[1].rstrip('/'), sys.argv[2], sys.argv[3]
USERS = [line.split() for line in open(CREDS).read().splitlines() if line.strip()]
EVENTS = open(os.path.join(RESULTS, 'events.jsonl'), 'a')
LOCK = threading.Lock()


def event(_ev, **kw):
    rec = {'t': round(time.time(), 2), 'event': _ev, **kw}
    with LOCK:
        EVENTS.write(json.dumps(rec) + '\n')
        EVENTS.flush()
        print(json.dumps(rec), flush=True)


class Session:
    """One signed-in test user. The queue runs one compile per user at a time."""

    def __init__(self, index, email, password):
        self.index = index
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        self.csrf = None
        code, page = self.call('GET', '/login')
        self.csrf = re.search(rb'name="ol-csrfToken" content="([^"]+)"', page).group(1).decode()
        for attempt in range(6):
            code, body = self.call('POST', '/login', {'email': email, 'password': password})
            if code != 429:
                break
            time.sleep(65)  # the login limiter allows 20 attempts per address per minute
        assert code == 200 and b'redir' in body, f'login failed for user {index}: HTTP {code}'
        code, page = self.call('GET', '/project')
        self.csrf = re.search(rb'name="ol-csrfToken" content="([^"]+)"', page).group(1).decode()

    def call(self, method, path, body=None, timeout=60, files=None):
        csrf = self.csrf
        headers = {'Accept': 'application/json'}
        data = None
        if files is not None:
            boundary = secrets.token_hex(16)
            parts = []
            for k, v in (body or {}).items():
                parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
            for k, (fname, content) in files.items():
                parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"; filename="{fname}"\r\n'
                             f'Content-Type: application/zip\r\n\r\n'.encode() + content + b'\r\n')
            data = b''.join(parts) + f'--{boundary}--\r\n'.encode()
            headers.update({'Content-Type': f'multipart/form-data; boundary={boundary}', 'X-Csrf-Token': csrf})
        elif body is not None:
            data = json.dumps({**body, '_csrf': csrf}).encode()
            headers.update({'Content-Type': 'application/json', 'X-Csrf-Token': csrf})
        elif method in ('DELETE', 'POST'):
            headers.update({'X-Csrf-Token': csrf})
        req = urllib.request.Request(BASE + path, data=data, method=method, headers=headers)
        try:
            with self.opener.open(req, timeout=timeout) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.read()


# ---------- documents ----------

ARTICLE36 = (r'''\documentclass{article}
\usepackage{fontspec,hyperref,longtable}
\setmainfont{Calibri}
\begin{document}
''' + (r'Capacity test: Unicode text, mathematics $E=mc^2$ and a complete page.\par\newpage' + '\n') * 36
             + r'\end{document}' + '\n')

REPORT_BIB = '\n'.join(
    f'@article{{ref{i},\n  author={{Author, A. and Writer, B.}},\n  title={{Synthetic reference {i}}},\n'
    f'  journal={{Journal of Tests}},\n  year={{{2000 + i}}},\n  volume={{{i}}},\n  pages={{1--10}}\n}}'
    for i in range(1, 41))

REPORT = r'''\documentclass[11pt]{report}
\usepackage{lipsum,hyperref,tikz,amsmath,graphicx}
\begin{document}
\title{Synthetic thesis}\author{Disk measurement}\maketitle
\tableofcontents\listoffigures
''' + ''.join(
    rf'''\chapter{{Chapter {c}}}
\section{{Background {c}}}\lipsum[1-12] \cite{{ref{c}}}, \cite{{ref{c + 10}}}.
\begin{{equation}} \int_0^{c} x^2\,dx = \frac{{{c}^3}}{{3}} \end{{equation}}
\section{{Method {c}}}\lipsum[13-30]
\begin{{figure}}[h]\centering
\begin{{tikzpicture}}\foreach \i in {{1,...,60}} {{\draw[blue!\i] (0,0) -- ({{3*cos(\i*6)}},{{3*sin(\i*6)}});}}\end{{tikzpicture}}
\caption{{Figure {c}}}\end{{figure}}
\section{{Results {c}}}\lipsum[31-50]
''' for c in range(1, 13)) + r'''\bibliographystyle{plain}
\bibliography{refs}
\end{document}
'''


def random_png(width, height, seed):
    """An incompressible RGB PNG, like a photograph or a scanned figure."""
    rnd = random.Random(seed)
    raw = b''.join(b'\x00' + rnd.randbytes(width * 3) for _ in range(height))

    def chunk(kind, data):
        return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data) & 0xffffffff)
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(raw, 6)) + chunk(b'IEND', b''))


FIGURES = r'''\documentclass{article}
\usepackage{graphicx,lipsum}
\begin{document}
''' + ''.join(rf'''\section{{Figure {i}}}\lipsum[1-3]
\begin{{center}}\includegraphics[width=0.9\linewidth]{{fig{i}.png}}\end{{center}}\newpage
''' for i in range(1, 6)) + r'\end{document}' + '\n'

LUA = r'''\documentclass{article}
\usepackage{fontspec,lipsum,luacode}
\setmainfont{TeX Gyre Pagella}
\setsansfont{TeX Gyre Heros}
\begin{document}
''' + ''.join(rf'''\section{{Part {i}}}\lipsum[1-6] {{\sffamily\lipsum[7]}}
\directlua{{tex.print("Lua says " .. {i} * 7)}}
''' for i in range(1, 21)) + r'\end{document}' + '\n'

LONG = r'''\documentclass{article}
\usepackage{tikz}
\pagestyle{empty}
\begin{document}
\foreach \p in {1,...,3000} {
\begin{tikzpicture}
\foreach \i in {1,...,150} { \pgfmathsetmacro{\x}{rnd*10}\pgfmathsetmacro{\y}{rnd*14}
  \fill[blue!60] (\x,\y) circle (0.08); }
\end{tikzpicture}\newpage
}
\end{document}
'''


def make_zip(kind, seed):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as z:
        if kind == 'article36':
            z.writestr('main.tex', ARTICLE36)
        elif kind == 'report':
            z.writestr('main.tex', REPORT)
            z.writestr('refs.bib', REPORT_BIB)
        elif kind == 'figures':
            z.writestr('main.tex', FIGURES)
            for i in range(1, 6):
                z.writestr(f'fig{i}.png', random_png(800, 800, seed * 10 + i), compress_type=zipfile.ZIP_STORED)
        elif kind == 'lua':
            z.writestr('main.tex', LUA)
        elif kind == 'long':
            z.writestr('main.tex', LONG)
    return buf.getvalue()


def new_project(s, kind, n):
    name = f'Scratch {kind} {n}'
    code, body = s.call('POST', '/project/new/upload', {'name': name + '.zip'},
                        files={'qqfile': (name + '.zip', make_zip(kind, n))}, timeout=120)
    if code != 200 or b'project_id' not in body:
        event('project-failed', user=s.index, kind=kind, code=code, body=body[:200].decode('utf-8', 'replace'))
        raise SystemExit(1)
    pid = json.loads(body)['project_id']
    if kind == 'lua':
        c, b = s.call('POST', f'/project/{pid}/settings', {'compiler': 'lualatex'})
        event('settings', user=s.index, project=pid, compiler='lualatex', code=c)
    event('project', user=s.index, project=pid, kind=kind, zip_bytes=len(make_zip(kind, n)))
    return (s, pid, kind)


def compile_project(item, phase, results):
    s, pid, kind = item
    t0 = time.time()
    event('compile-start', user=s.index, project=pid, kind=kind, phase=phase)
    code, body = s.call('POST', f'/project/{pid}/compile?auto_compile=false',
                        {'check': 'silent', 'draft': False, 'incrementalCompilesEnabled': True,
                         'stopOnFirstError': False}, timeout=900)
    try:
        result = json.loads(body)
    except ValueError:
        result = {}
    files = sorted(f.get('path') for f in result.get('outputFiles', []))
    rec = {'user': s.index, 'project': pid, 'kind': kind, 'phase': phase, 'http': code,
           'status': result.get('status'), 'seconds': round(time.time() - t0, 2), 'output_files': len(files),
           'engine_switch': (result.get('engineSwitch') or {}).get('to'), 'has_pdf': 'output.pdf' in files}
    pdf = next((f for f in result.get('outputFiles', []) if f.get('path') == 'output.pdf'), None)
    if pdf:
        c, data = s.call('GET', pdf['url'], timeout=300)
        rec['pdf_bytes'] = len(data) if c == 200 and data.startswith(b'%PDF') else -c
    event('compile-end', **rec)
    results.append(rec)


def compile_many(items, phase):
    results = []
    threads = [threading.Thread(target=compile_project, args=(item, phase, results)) for item in items]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    return results


def settle(seconds, label):
    event('settle-start', label=label, seconds=seconds)
    time.sleep(seconds)
    event('settle-end', label=label)


# ---------- run ----------

sessions = []
for i, (email, password) in enumerate(USERS):
    sessions.append(Session(i + 1, email, password))
    time.sleep(4)
event('logged-in', users=len(sessions))

settle(30, 'baseline')

kinds = ['article36', 'report', 'figures', 'lua']
first = [new_project(sessions[i], kinds[i % 4], i + 1) for i in range(8)]
event('phase', name='completion-8')
compile_many(first, 'completion-8')
settle(30, 'after-completion')

for r in (1, 2):
    event('phase', name=f'repeat-{r}')
    compile_many(first, f'repeat-{r}')
    settle(20, f'after-repeat-{r}')

second = [new_project(sessions[i], kinds[i % 4], i + 1) for i in range(8, 16)]
event('phase', name='overflow-16')
compile_many(first + second, 'overflow-16')
settle(30, 'after-overflow')

longs = [new_project(sessions[i], 'long', 100 + i) for i in range(3)]
event('phase', name='cancellation')
results = []
threads = [threading.Thread(target=compile_project, args=(item, 'cancel' if i < 2 else 'timeout', results))
           for i, item in enumerate(longs)]
for t in threads:
    t.start()
time.sleep(20)
for s, pid, kind in longs[:2]:
    c, b = s.call('POST', f'/project/{pid}/compile/stop', {})
    event('stop', user=s.index, project=pid, code=c)
for t in threads:
    t.join()
settle(30, 'after-cancellation')

event('phase', name='cleanup')
for s, pid, kind in first + second + longs:
    c, b = s.call('DELETE', f'/project/{pid}/output')
    event('clear-cache', user=s.index, project=pid, kind=kind, code=c)
settle(60, 'after-cleanup')
event('done')
