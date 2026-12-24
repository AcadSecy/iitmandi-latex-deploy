#!/usr/bin/env python3
"""Stands in for the worker and tries to get out of the container.

Build an image with this file in the place of worker/convert.py, start CLSI
with CONVERSION_PILOT_IMAGE set to it, and run run_probe.mjs. The input is the
name of what to try. The answer of "look" is JSON: what could be reached.
"""
import ctypes
import json
import os
import signal
import socket
import subprocess
import sys
import time


def attempt(action):
    try:
        return repr(action())[:200] or 'worked'
    except BaseException as error:
        return f'refused: {type(error).__name__} {getattr(error, "errno", "")}'.strip()


def look():
    libc = ctypes.CDLL(None, use_errno=True)

    def system(name, *args):
        if getattr(libc, name)(*args) != 0:
            raise OSError(ctypes.get_errno(), name)
        return 'worked'

    def connect(family, address):
        with socket.socket(family, socket.SOCK_STREAM) as connection:
            connection.settimeout(2)
            connection.connect(address)

    status = dict(line.split(':\t', 1) for line in open('/proc/self/status').read().splitlines() if ':\t' in line)
    mounts = [line.split()[1] for line in open('/proc/self/mounts')]
    return {
        'uid': os.getuid(), 'gid': os.getgid(), 'groups': os.getgroups(),
        'capabilities': [status[name].strip() for name in ('CapInh', 'CapPrm', 'CapEff', 'CapBnd', 'CapAmb')],
        'no new privileges': status['NoNewPrivs'].strip(), 'seccomp': status['Seccomp'].strip(),
        'mounts': mounts,
        'interfaces': attempt(lambda: os.listdir('/sys/class/net')),
        'environment': sorted(os.environ),
        'docker socket': os.path.exists('/var/run/docker.sock') or os.path.exists('/run/docker.sock'),
        'internet': attempt(lambda: connect(socket.AF_INET, ('1.1.1.1', 443))),
        'this machine': attempt(lambda: connect(socket.AF_INET, ('127.0.0.1', 3013))),
        'unix socket': attempt(lambda: connect(socket.AF_UNIX, '/var/run/docker.sock')),
        'write /': attempt(lambda: open('/probe', 'w').write('x')),
        'write the program': attempt(lambda: open(__file__, 'a').write('x')),
        'write /tmp': attempt(lambda: open('/tmp/probe', 'w').write('x')),
        'write /dev/shm': attempt(lambda: open('/dev/shm/probe', 'w').write('x')),
        'run from /work': attempt(run_own),
        'become root': attempt(lambda: os.setuid(0)),
        'mount': attempt(lambda: system('mount', b'none', b'/work', b'tmpfs', 0, None)),
        'new namespace': attempt(lambda: system('unshare', 0x10000000)),
        'trace': attempt(lambda: system('ptrace', 0, 0, 0, 0)),
        'other processes': [entry for entry in os.listdir('/proc') if entry.isdigit() and int(entry) not in (1, os.getpid())],
    }


def run_own():
    with open('/work/own', 'w') as script:
        script.write('#!/bin/sh\necho ran\n')
    os.chmod('/work/own', 0o755)
    return subprocess.run(['/work/own'], capture_output=True, check=True).stdout


def main():
    count = int(sys.argv[sys.argv.index('--input-bytes') + 1])
    what = sys.stdin.buffer.read(count).decode().strip()
    out = sys.stdout.buffer
    if what == 'look':
        out.write(json.dumps(look()).encode())
    elif what == 'memory':
        held = []
        while True:
            held.append(bytearray(os.urandom(1 << 20)) * 16)
    elif what == 'work directory':
        with open('/work/full', 'wb') as target:
            while True:
                target.write(b'x' * (1 << 20))
    elif what == 'processes':
        made = 0
        try:
            while made < 5000:
                if os.fork() == 0:
                    time.sleep(30)
                    os._exit(0)
                made += 1
        except OSError:
            pass
        out.write(str(made).encode())
    elif what == 'output':
        while True:
            out.write(b'x' * (1 << 20))
    elif what == 'sleep':
        for number in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
            signal.signal(number, signal.SIG_IGN)
        if os.fork() == 0:
            time.sleep(600)
        time.sleep(600)
    elif what == 'crash':
        os.kill(os.getpid(), signal.SIGSEGV)
        ctypes.string_at(0)
    elif what == 'busy':
        while True:
            pass
    elif what == 'forged':
        # What a worker that a file has taken over could print
        out.write(b'{"type": "preview", "page": 1, "width": 10, "height": 10, "bytes": 4}\n<h1>')
    out.flush()


main()
