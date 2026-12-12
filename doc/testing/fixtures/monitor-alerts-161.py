#!/usr/bin/env python3
"""Alert, reminder and recovery drill for deploy/server/operations/monitor.py (#161).

    python3 monitor-alerts-161.py MONITOR_PY APP_CONTAINER STATUS_URL WORKDIR

Runs on a Docker host as the owner of WORKDIR. It never touches the app
container: the app is only asked for /status and inspected. The failures are
made on a stand-in dependency, a throwaway `redis:7.4-alpine` container with
no network (`tracke-161-redis`), which the script starts and removes.

WORKDIR gets a disposable LATEX_ROOT (a recent backup record and restore
check, so only the drill's failures show) and alert.env with a JSON webhook
to a receiver on 127.0.0.1 that records each POST with its arrival time.
ALERT_REPEAT_HOURS is 0.02 (72 s) so a reminder fits in the drill. Checks run
10 s apart instead of 5 min. Writes WORKDIR/drill.jsonl (every check and
action) and WORKDIR/received.jsonl (every webhook POST).
"""
import http.server
import json
import os
import subprocess
import sys
import threading
import time

MONITOR, APP, STATUS_URL, WORK = sys.argv[1:5]
DEP = 'tracke-161-redis'
ROOT = os.path.join(WORK, 'root')
LOG = open(os.path.join(WORK, 'drill.jsonl'), 'a')
RECEIVED = open(os.path.join(WORK, 'received.jsonl'), 'a')
GAP = 10


def utc(t=None):
    return time.strftime('%H:%M:%S', time.gmtime(t or time.time()))


def log(rec):
    rec = {'utc': utc(), **rec}
    LOG.write(json.dumps(rec) + '\n')
    LOG.flush()
    print(json.dumps(rec), flush=True)


class Hook(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        body = self.rfile.read(int(self.headers.get('Content-Length', 0)))
        text = json.loads(body).get('text', '')
        RECEIVED.write(json.dumps({'utc': utc(), 'subject': text.split('\n', 1)[0],
                                   'text': text}) + '\n')
        RECEIVED.flush()
        self.send_response(204)
        self.end_headers()

    def log_message(self, *args):
        pass


def docker(*args):
    r = subprocess.run(['docker', *args], capture_output=True, text=True, timeout=60)
    log({'action': 'docker ' + ' '.join(args), 'exit': r.returncode})


def check(label, *extra):
    env = dict(os.environ, LATEX_ROOT=ROOT, MONITOR_STATUS_URL=STATUS_URL,
               MONITOR_CONTAINERS='%s,%s' % (APP, DEP))
    r = subprocess.run([sys.executable, MONITOR, *extra], capture_output=True, text=True,
                       env=env, timeout=120)
    lines = r.stdout.splitlines()
    health = {}
    if not extra:
        with open(os.path.join(ROOT, 'operations', 'health.json')) as f:
            health = json.load(f)
    log({'check': label, 'exit': r.returncode,
         'notice': [l[len('NOTICE '):] for l in lines if l.startswith('NOTICE ')],
         'delivered': [l for l in lines if l.startswith(('Alert delivered', 'Test alert'))],
         'other': [l for l in lines if l.startswith(('Cleared before', 'Alert delivery'))],
         'http': health.get('http_status'), 'dep': (health.get('containers') or {}).get(DEP),
         'healthy': health.get('healthy'), 'alerts': health.get('alerts')})


def setup(port):
    now = time.time()
    ops = os.path.join(ROOT, 'operations')
    snap = os.path.join(ROOT, 'backups', 'scheduled',
                        time.strftime('%Y%m%dT%H%M%SZ', time.gmtime(now - 3600)))
    os.makedirs(ops, mode=0o700, exist_ok=True)
    os.makedirs(snap, exist_ok=True)
    with open(os.path.join(snap, 'manifest.json'), 'w') as f:
        json.dump({'drill': True}, f)
    with open(os.path.join(ROOT, 'backups', 'scheduled', 'last-success.json'), 'w') as f:
        json.dump({'created_at': now - 3600, 'snapshot': snap}, f)
    with open(os.path.join(ops, 'last-restore-test.json'), 'w') as f:
        json.dump({'at': now, 'ok': True}, f)
    env_path = os.path.join(ops, 'alert.env')
    with open(env_path, 'w') as f:
        f.write('ALERT_ENVIRONMENT=disposable drill\n'
                'ALERT_WEBHOOK_URL=http://127.0.0.1:%d/hook\n'
                'ALERT_WEBHOOK_FORMAT=json\n'
                'ALERT_REPEAT_HOURS=0.02\n' % port)
    os.chmod(env_path, 0o600)


def main():
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Hook)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    setup(server.server_address[1])
    docker('run', '-d', '--name', DEP, '--network', 'none', 'redis:7.4-alpine')
    time.sleep(3)
    try:
        # (action before the check, label, action after it, seconds to the next check)
        steps = [
            (None, '1 baseline', None, GAP),
            (None, '2 baseline', ['pause', DEP], GAP),
            (None, '3 paused, 1st failing', None, GAP),
            (None, '4 paused, 2nd failing', None, GAP),
            (None, '5 paused, 3rd failing', None, 80),
            (None, '6 paused, past the repeat interval', ['unpause', DEP], GAP),
            (None, '7 1st passing', None, GAP),
            (None, '8 2nd passing', None, GAP),
            # like the backup's own pause of a few seconds: seen by one check only
            (['pause', DEP], '9 short pause', ['unpause', DEP], GAP),
            (None, '10 1st passing', None, GAP),
            (None, '11 2nd passing', ['stop', DEP], GAP),
            (None, '12 stopped, 1st failing', None, GAP),
            (None, '13 stopped, 2nd failing', ['start', DEP], GAP),
            (None, '14 1st passing', None, GAP),
            (None, '15 2nd passing', None, GAP),
        ]
        for before, label, after, wait in steps:
            if before:
                docker(*before)
            check(label)
            if after:
                docker(*after)
            time.sleep(wait)
        check('16 test alert', '--test-alert')
        time.sleep(1)
    finally:
        docker('rm', '-f', DEP)
        server.shutdown()


if __name__ == '__main__':
    main()
