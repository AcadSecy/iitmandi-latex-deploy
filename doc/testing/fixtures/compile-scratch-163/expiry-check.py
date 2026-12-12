#!/usr/bin/env python3
"""Watch the compile service remove compile directories that are a day old.

    python3 expiry-check.py [APP_CONTAINER] [RESULTS_DIR]

Runs on the Docker host. APP_CONTAINER defaults to iitmandi-latex. Nothing
goes through the web app, so no account, project or database record is made:
the script sends compiles for three made-up project ids straight to the
compile service inside the app container (127.0.0.1:3013), as the web app
does, and works only on the three compile directories they create.

The compile service removes a compile directory whose modification time is
older than its expiry (24 hours, shortened while the disk has under 10% free),
in a sweep every 10 minutes. To see that without waiting a day, the script
sets the modification time of directory A to 25 hours ago and of directory B
to 23 hours ago, leaves C alone, and polls every 2 seconds until A is gone
(at most 22 minutes, two sweeps). Then it compiles A and B again, and finally
clears all three through the compile service's own clear request.

Every step is appended to RESULTS_DIR/expiry-events.jsonl with a UTC time.
"""
import json
import os
import secrets
import subprocess
import sys
import time

APP = sys.argv[1] if len(sys.argv) > 1 else 'iitmandi-latex'
RESULTS = sys.argv[2] if len(sys.argv) > 2 else '.'
CLSI = 'http://127.0.0.1:3013'
COMPILES = '/var/lib/overleaf/data/compiles'
OUTPUT = '/var/lib/overleaf/data/output'
HOUR = 3600
os.makedirs(RESULTS, exist_ok=True)
EVENTS = open(os.path.join(RESULTS, 'expiry-events.jsonl'), 'a')
TEX = ('\\documentclass{article}\\begin{document}'
       'Compile directory expiry check.\\end{document}\n')


def utc(t):
    return time.strftime('%Y-%m-%d %H:%M:%S', time.gmtime(t)) + ' UTC'


def event(name, **kw):
    now = time.time()
    rec = {'t': round(now, 2), 'utc': utc(now), 'event': name, **kw}
    EVENTS.write(json.dumps(rec) + '\n')
    EVENTS.flush()
    print(json.dumps(rec), flush=True)
    return rec


def app(*cmd, stdin=None):
    r = subprocess.run(['docker', 'exec', '-i', APP, *cmd], input=stdin,
                       capture_output=True, text=True, timeout=180)
    return r.returncode, r.stdout, r.stderr


def compile_project(project, user):
    body = json.dumps({'compile': {
        'options': {'compiler': 'pdflatex', 'timeout': 60},
        'rootResourcePath': 'main.tex',
        'resources': [{'path': 'main.tex', 'content': TEX}],
    }})
    start = time.time()
    code, out, err = app('curl', '-sS', '-X', 'POST', '-H', 'Content-Type: application/json',
                         '--data-binary', '@-', '%s/project/%s/user/%s/compile' % (CLSI, project, user),
                         stdin=body)
    try:
        status = json.loads(out)['compile']['status']
    except (ValueError, KeyError, TypeError):
        status = 'unreadable answer: ' + (out or err)[-200:]
    return status, round(time.time() - start, 2)


def dir_state(project, user):
    """(exists, mtime, on-disk KiB) of the compile directory."""
    path = '%s/%s-%s' % (COMPILES, project, user)
    code, out, _ = app('sh', '-c', 'stat -c %Y "$1" && du -sk "$1" | cut -f1', 'sh', path)
    if code:
        return False, None, None
    mtime, kib = out.split()
    return True, int(mtime), int(kib)


def clsi_reading():
    """The expiry the compile service uses now, and its disk reading."""
    _, out, _ = app('curl', '-sS', CLSI + '/metrics')
    reading = {}
    for line in out.splitlines():
        if line.startswith('project_persistence_expiry_timeout'):
            reading['expiry_hours'] = round(float(line.split()[-1]) / 3600000, 3)
        elif line.startswith('disk_available_percent') and 'data/compiles' in line:
            reading['disk_available_percent'] = round(float(line.split()[-1]), 2)
    return reading


def main():
    user = secrets.token_hex(12)
    projects = {name: secrets.token_hex(12) for name in 'ABC'}
    _, started, _ = app('sh', '-c', "ps -eo lstart=,args= | grep '[c]lsi/app.js' | cut -c1-24")
    event('start', app=APP, compile_service_started=started.strip(), **clsi_reading())

    for name, project in projects.items():
        status, seconds = compile_project(project, user)
        exists, mtime, kib = dir_state(project, user)
        event('compile', project=name, status=status, seconds=seconds,
              dir_exists=exists, dir_mtime=utc(mtime) if mtime else None, dir_kib=kib)
        if status != 'success' or not exists:
            event('abort', reason='first compile did not leave a directory')
            return 1

    now = time.time()
    for name, age in (('A', 25), ('B', 23)):
        target = int(now - age * HOUR)
        path = '%s/%s-%s' % (COMPILES, projects[name], user)
        code, _, err = app('touch', '-m', '-d', '@%d' % target, path)
        exists, mtime, _ = dir_state(projects[name], user)
        event('backdate', project=name, hours=age, ok=code == 0 and mtime == target,
              dir_mtime=utc(mtime) if mtime else None, error=err.strip() or None)

    deadline = time.time() + 22 * 60
    seen = {name: True for name in projects}
    removed_at = None
    while time.time() < deadline:
        for name, project in projects.items():
            exists = dir_state(project, user)[0]
            if seen[name] and not exists:
                event('removed', project=name, **clsi_reading())
                if name == 'A':
                    removed_at = time.time()
            seen[name] = exists
        if removed_at:
            break
        time.sleep(2)
    if not removed_at:
        event('not-removed', project='A', waited_minutes=22, **clsi_reading())

    for name, project in projects.items():
        exists, mtime, kib = dir_state(project, user)
        event('after-sweep', project=name, dir_exists=exists,
              dir_mtime=utc(mtime) if mtime else None, dir_kib=kib)

    for name in ('A', 'B'):
        status, seconds = compile_project(projects[name], user)
        exists, mtime, kib = dir_state(projects[name], user)
        event('recompile', project=name, status=status, seconds=seconds, dir_exists=exists,
              dir_mtime=utc(mtime) if mtime else None, dir_kib=kib)

    for name, project in projects.items():
        code, out, err = app('curl', '-sS', '-o', '/dev/null', '-w', '%{http_code}', '-X', 'DELETE',
                             '%s/project/%s/user/%s' % (CLSI, project, user))
        left = app('sh', '-c', 'ls -d "$1" "$2" 2>/dev/null | wc -l', 'sh',
                   '%s/%s-%s' % (COMPILES, project, user), '%s/%s-%s' % (OUTPUT, project, user))[1]
        event('clear', project=name, http=out.strip(), directories_left=int(left.strip() or 0))
    event('end', **clsi_reading())
    return 0


if __name__ == '__main__':
    sys.exit(main())
