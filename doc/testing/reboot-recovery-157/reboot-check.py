#!/usr/bin/env python3
"""Record what a host reboot does to the server profile (#157).

    reboot-check.py before --out DIR [--project ID]
    reboot-check.py after  --out DIR [--project ID] [--compile] [--wait 900]

Run `before` just before the reboot and `after` as soon as you can log in
again, as the deploy user or root (it needs Docker). It reads only: it never
starts, stops or restarts anything, and prints counts, hashes, times and
states, never document text, settings values or credentials.

before  saves DIR/before.json: the containers of the Compose project, MongoDB
        counts (users, projects, documents), the Redis key and session counts,
        and with --project the SHA-256 of each document of that synthetic
        project, read from Redis (doclines:<id>) if present or otherwise from
        MongoDB, without loading it into Redis.
after   waits until the app's /status answers 200 and MongoDB is healthy (at
        most --wait seconds), then rebuilds the boot sequence from systemd,
        `docker events` and the containers' own logs since boot, takes the same
        readings, compares them with before.json, and writes DIR/after.json and
        DIR/reboot-check.md. With --compile it also sends one compile of a
        made-up project straight to the compile service (no account, nothing
        in the database), times it, and clears it.

The sequence comes from systemd, the containers' own logs (which survive) and
`docker events`. Docker keeps only its most recent events in memory; on the
server, MongoDB's health check alone fills that in about a quarter of an hour,
so run `after` within ten minutes of the reboot to get the container start,
exit and health events as well. Defaults match deploy/server; for a
disposable stack set --compose-project, --app, --mongo, --redis and
--status-url.
"""
import argparse
import datetime
import hashlib
import json
import os
import re
import secrets
import subprocess
import sys
import time
import urllib.request

# (service, text in a line of its container log, what it means). Container logs
# survive; Docker's event buffer does not (see the module docstring).
MARKERS = (
    ('sharelatex', '*** Running /etc/my_init.d/000_check_for_old_bind_mounts', 'app start attempt'),
    ('sharelatex', 'Mongodb is up.', 'app reached MongoDB'),
    ('sharelatex', 'Redis is up.', 'app reached Redis'),
    ('sharelatex', 'All checks passed', 'app database checks passed'),
    ('sharelatex', 'Finished migrations', 'app migrations finished'),
    ('sharelatex', '*** Booting runit daemon', 'app services starting'),
    ('mongo', '"Waiting for connections"', 'MongoDB accepting connections'),
    ('mongo', '"Transition to primary complete', 'MongoDB became primary'),
    ('redis', 'DB loaded from', 'Redis loaded its data'),
    ('redis', 'Ready to accept connections', 'Redis ready'),
    ('ldap', 'LDAP server listening', 'LDAP listening'),
    ('ldap', 'Starting LDAP server', 'LDAP starting'),
)
UNITS = ('network-online.target', 'containerd.service', 'docker.service', 'cron.service',
         'iitmandi-latex-deploy.timer', 'iitmandi-latex-deploy.service')


def run(cmd, timeout=60, stdin=None):
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, input=stdin)
    except (OSError, subprocess.TimeoutExpired) as e:
        return 1, '', str(e)
    return r.returncode, r.stdout, r.stderr


def iso(t):
    return datetime.datetime.fromtimestamp(t, datetime.timezone.utc).strftime('%Y-%m-%d %H:%M:%S UTC')


def parse_time(text):
    """Docker or systemd time text to a Unix time, or None."""
    text = (text or '').strip()
    if not text or text.startswith('0001-') or text in ('n/a', '0'):
        return None
    m = re.match(r'(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(\.\d+)?(Z|[+-]\d\d:\d\d)?$', text)
    if m:
        base = datetime.datetime.fromisoformat(m.group(1) + (m.group(3) or 'Z').replace('Z', '+00:00'))
        return base.timestamp() + float(m.group(2) or 0)
    code, out, _ = run(['date', '-d', text, '+%s.%N'])
    return float(out) if code == 0 and out.strip() else None


def boot_time():
    """When userspace started: systemd's record (right inside an LXC guest too), else btime."""
    code, out, _ = run(['systemctl', 'show', '-p', 'UserspaceTimestamp', '--value'])
    t = parse_time(out) if code == 0 else None
    if t:
        return t, 'systemd UserspaceTimestamp'
    for line in open('/proc/stat'):
        if line.startswith('btime'):
            return float(line.split()[1]), 'kernel btime (no systemd)'
    return None, 'unknown'


def containers(project):
    code, out, _ = run(['docker', 'ps', '-aq', '--filter', 'label=com.docker.compose.project=' + project])
    ids = out.split()
    if not ids:
        return {}
    code, out, _ = run(['docker', 'inspect', *ids])
    found = {}
    for c in json.loads(out or '[]'):
        state = c['State']
        found[c['Name'].lstrip('/')] = {
            'service': c['Config']['Labels'].get('com.docker.compose.service'),
            'image_id': c['Image'], 'status': state['Status'],
            'started_at': parse_time(state.get('StartedAt')),
            'restart_count': c.get('RestartCount', 0),
            'health': (state.get('Health') or {}).get('Status'),
            'restart_policy': c['HostConfig']['RestartPolicy']['Name'],
        }
    return found


def mongo_counts(mongo):
    script = ('const d = db.getSiblingDB("sharelatex"); print(JSON.stringify({'
              'users: d.users.countDocuments(), projects: d.projects.countDocuments(), '
              'docs: d.docs.countDocuments({deleted: {$ne: true}})}))')
    code, out, err = run(['docker', 'exec', mongo, 'mongosh', '--quiet', '--eval', script])
    try:
        return json.loads(out.strip().splitlines()[-1])
    except (ValueError, IndexError):
        return {'error': (err or out).strip()[-200:]}


def redis_counts(redis):
    code, keys, _ = run(['docker', 'exec', redis, 'redis-cli', 'DBSIZE'])
    code2, sess, _ = run(['docker', 'exec', redis, 'sh', '-c', "redis-cli --scan --pattern 'sess:*' | wc -l"])
    if code or code2:
        return {'error': 'redis-cli failed'}
    return {'keys': int(keys.strip() or 0), 'sessions': int(sess.strip() or 0)}


def hash_lines(lines):
    if not isinstance(lines, list) or not all(isinstance(line, str) for line in lines):
        return 'unreadable'
    return hashlib.sha256('\n'.join(lines).encode()).hexdigest()[:12]


def project_hashes(mongo, redis, project):
    """SHA-256 (first 12 hex digits) of each live document, without loading Redis."""
    if not re.fullmatch(r'[0-9a-f]{24}', project or ''):
        return None
    script = ('print(JSON.stringify(db.getSiblingDB("sharelatex").docs.find('
              '{project_id: ObjectId("%s"), deleted: {$ne: true}}, {_id: 1}).toArray()'
              '.map(d => d._id.toString()).sort()))' % project)
    code, out, err = run(['docker', 'exec', mongo, 'mongosh', '--quiet', '--eval', script])
    try:
        doc_ids = json.loads(out.strip().splitlines()[-1])
    except (ValueError, IndexError):
        return {'error': (err or out).strip()[-200:]}
    hashes = {}
    for doc in doc_ids:
        if not isinstance(doc, str) or not re.fullmatch(r'[0-9a-f]{24}', doc):
            hashes[str(doc)] = 'unreadable'
            continue
        key = 'doclines:' + doc
        code, out, _ = run(['docker', 'exec', redis, 'redis-cli', '--raw', 'GET', key])
        if code != 0:
            hashes[doc] = 'unreadable'
            continue
        if out.strip():
            try:
                hashes[doc] = hash_lines(json.loads(out))
            except ValueError:
                hashes[doc] = 'unreadable'
            continue
        code, exists, _ = run(['docker', 'exec', redis, 'redis-cli', '--raw', 'EXISTS', key])
        if code != 0 or exists.strip() != '0':
            hashes[doc] = 'unreadable'
            continue
        doc_script = ('const d = db.getSiblingDB("sharelatex").docs.findOne('
                      '{_id: ObjectId("%s"), project_id: ObjectId("%s"), deleted: {$ne: true}}, '
                      '{lines: 1}); '
                      'print(JSON.stringify(d && Array.isArray(d.lines) ? {lines: d.lines} : null))'
                      % (doc, project))
        code, out, _ = run(['docker', 'exec', mongo, 'mongosh', '--quiet', '--eval', doc_script])
        if code != 0:
            hashes[doc] = 'unreadable'
            continue
        try:
            record = json.loads(out.strip().splitlines()[-1])
            hashes[doc] = hash_lines(record['lines']) if isinstance(record, dict) else 'unreadable'
        except (ValueError, IndexError, KeyError, TypeError):
            hashes[doc] = 'unreadable'
    return hashes


def readings(args):
    return {
        'at': time.time(),
        'boot_id': open('/proc/sys/kernel/random/boot_id').read().strip(),
        'containers': containers(args.compose_project),
        'mongo': mongo_counts(args.mongo),
        'redis': redis_counts(args.redis),
        'project': project_hashes(args.mongo, args.redis, args.project),
        'deployed_commit': read_text('/srv/iitmandi-latex/deploy/deployed-commit'),
        'deploy_hold': os.path.exists('/srv/iitmandi-latex/deploy/hold'),
    }


def read_text(path):
    try:
        return open(path).read().strip()
    except OSError:
        return None


def status_ok(url):
    try:
        with urllib.request.urlopen(url, timeout=5) as r:
            return r.status == 200
    except OSError:
        return False


def mongo_healthy(mongo):
    code, out, _ = run(['docker', 'inspect', '-f', '{{.State.Health.Status}}', mongo])
    return out.strip() == 'healthy'


def unit_times():
    found = {}
    for unit in UNITS:
        code, out, _ = run(['systemctl', 'show', unit, '-p', 'ActiveEnterTimestamp', '-p',
                            'ExecMainStartTimestamp', '-p', 'LastTriggerUSec', '-p', 'Result',
                            '-p', 'ConditionResult', '-p', 'ActiveState'])
        if code:
            continue
        props = dict(line.split('=', 1) for line in out.splitlines() if '=' in line)
        found[unit] = props
    return found


def compile_probe(app):
    project, user = secrets.token_hex(12), secrets.token_hex(12)
    body = json.dumps({'compile': {'options': {'compiler': 'pdflatex', 'timeout': 120},
                                   'rootResourcePath': 'main.tex',
                                   'resources': [{'path': 'main.tex', 'content':
                                                  '\\documentclass{article}\\begin{document}'
                                                  'Reboot check.\\end{document}\n'}]}})
    start = time.time()
    code, out, err = run(['docker', 'exec', '-i', app, 'curl', '-sS', '-m', '180', '-X', 'POST',
                          '-H', 'Content-Type: application/json', '--data-binary', '@-',
                          'http://127.0.0.1:3013/project/%s/user/%s/compile' % (project, user)],
                         timeout=200, stdin=body)
    seconds = round(time.time() - start, 1)
    try:
        status = json.loads(out)['compile']['status']
    except (ValueError, KeyError, TypeError):
        status = 'no answer: ' + (err or out).strip()[-120:]
    run(['docker', 'exec', app, 'curl', '-sS', '-o', '/dev/null', '-X', 'DELETE',
         'http://127.0.0.1:3013/project/%s/user/%s' % (project, user)])
    return {'at': start, 'status': status, 'seconds': seconds}


def timeline(args, since, until):
    rows = []
    for unit, props in unit_times().items():
        for key in ('ActiveEnterTimestamp', 'ExecMainStartTimestamp', 'LastTriggerUSec'):
            t = parse_time(props.get(key))
            if t and t >= since - 1:
                rows.append((t, 'systemd', '%s %s' % (unit, key)))
    code, out, _ = run(['docker', 'events', '--since', '%d' % since, '--until', '%d' % until,
                        '--filter', 'type=container', '--filter',
                        'label=com.docker.compose.project=' + args.compose_project,
                        '--format', '{{json .}}'], timeout=30)
    for line in out.splitlines():
        try:
            e = json.loads(line)
        except ValueError:
            continue
        action = e.get('Action') or e.get('status') or ''
        if action.split(':')[0] not in ('create', 'start', 'die', 'stop', 'kill', 'restart',
                                        'health_status', 'oom'):
            continue
        attrs = (e.get('Actor') or {}).get('Attributes') or {}
        extra = ' exit %s' % attrs['exitCode'] if 'exitCode' in attrs else ''
        rows.append((e['timeNano'] / 1e9, 'docker', '%s %s%s' % (attrs.get('name'), action, extra)))
    for name, c in containers(args.compose_project).items():
        code, out, err = run(['docker', 'logs', '-t', '--since', '%d' % since, name], timeout=60)
        for line in (out + err).splitlines():
            stamp, _, text = line.partition(' ')
            for service, marker, label in MARKERS:
                if service == c['service'] and marker in text:
                    rows.append((parse_time(stamp) or 0, name + ' log', label))
    script = ('for f in /var/log/overleaf/*.log; do grep -h "listening on" "$f" | tail -3; done')
    code, out, _ = run(['docker', 'exec', args.app, 'sh', '-c', script])
    for line in out.splitlines():
        try:
            rec = json.loads(line)
        except ValueError:
            continue
        t = parse_time(rec.get('time'))
        if t and t >= since:
            rows.append((t, args.app + ' service log', '%s listening' % rec.get('name')))
    return sorted(rows)


def compare(before, after):
    notes = []
    if before.get('boot_id') == after.get('boot_id'):
        notes.append('boot id unchanged: the host did not reboot between before and after')
    for key in ('mongo', 'redis'):
        if before.get(key) != after.get(key):
            notes.append('%s counts changed: %s -> %s' % (key, before.get(key), after.get(key)))
    if before.get('project') is not None and before.get('project') != after.get('project'):
        notes.append('project document hashes changed: %s -> %s' % (before['project'], after['project']))
    if before.get('deployed_commit') != after.get('deployed_commit'):
        notes.append('deployed commit changed')
    for name, c in before.get('containers', {}).items():
        a = after.get('containers', {}).get(name)
        if not a:
            notes.append(name + ' is missing after the reboot')
        elif a['image_id'] != c['image_id']:
            notes.append(name + ' runs a different image after the reboot')
        elif a['status'] != 'running':
            notes.append('%s is %s after the reboot' % (name, a['status']))
    return notes


def report(args, before, after, since, source, ready, rows, probe, notes):
    def rel(t):
        return '+%.1f s' % (t - since) if t else ''
    out = ['# Reboot check', '',
           '- Boot (%s): %s' % (source, iso(since)),
           '- `after` started: %s (%s)' % (iso(ready['started']), rel(ready['started'])),
           '- `/status` 200 first seen by `after`: %s' % (rel(ready['status']) or 'not within the wait'),
           '- MongoDB healthy first seen by `after`: %s' % (rel(ready['mongo']) or 'not within the wait'),
           '- Deploy hold present: %s' % after.get('deploy_hold'), '',
           '| Time (UTC) | Since boot | Source | Event |', '| --- | --- | --- | --- |']
    out += ['| %s | %s | %s | %s |' % (iso(t)[11:19], rel(t), src, text) for t, src, text in rows]
    out += ['', '| Container | Status | Started | Restarts | Health | Policy |',
            '| --- | --- | --- | --- | --- | --- |']
    for name, c in sorted(after['containers'].items()):
        out.append('| %s | %s | %s | %s | %s | %s |' % (name, c['status'], rel(c['started_at']),
                                                       c['restart_count'], c['health'] or '',
                                                       c['restart_policy']))
    out += ['', '| Reading | Before | After |', '| --- | --- | --- |']
    for key in ('mongo', 'redis', 'project', 'deployed_commit'):
        out.append('| %s | `%s` | `%s` |' % (key, json.dumps((before or {}).get(key)),
                                             json.dumps(after.get(key))))
    if probe:
        out += ['', 'First compile (compile service, made-up project): `%s` in %s s, sent %s.'
                % (probe['status'], probe['seconds'], rel(probe['at']))]
    out += ['', 'Differences: ' + ('; '.join(notes) if notes else 'none') + '.']
    return '\n'.join(out) + '\n'


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('mode', choices=('before', 'after'))
    p.add_argument('--out', required=True)
    p.add_argument('--project', help='id of a synthetic project to hash')
    p.add_argument('--compile', action='store_true')
    p.add_argument('--wait', type=int, default=900)
    p.add_argument('--since', type=float, help='Unix time to use as the boot time')
    p.add_argument('--compose-project', default='iitmandi-latex')
    p.add_argument('--app', default='iitmandi-latex')
    p.add_argument('--mongo', default='iitmandi-latex-mongo')
    p.add_argument('--redis', default='iitmandi-latex-redis')
    p.add_argument('--status-url', default='http://127.0.0.1:8080/status')
    args = p.parse_args()
    os.makedirs(args.out, mode=0o700, exist_ok=True)

    if args.mode == 'before':
        data = readings(args)
        json.dump(data, open(os.path.join(args.out, 'before.json'), 'w'), indent=2)
        print(json.dumps({k: data[k] for k in ('boot_id', 'mongo', 'redis', 'project')}, indent=2))
        return 0

    ready = {'started': time.time(), 'status': None, 'mongo': None}
    deadline = ready['started'] + args.wait
    while time.time() < deadline and not (ready['status'] and ready['mongo']):
        if not ready['status'] and status_ok(args.status_url):
            ready['status'] = time.time()
        if not ready['mongo'] and mongo_healthy(args.mongo):
            ready['mongo'] = time.time()
        if not (ready['status'] and ready['mongo']):
            time.sleep(2)
    probe = compile_probe(args.app) if args.compile else None
    if args.since:
        since, source = args.since, '--since'
    else:
        since, source = boot_time()
    rows = timeline(args, since, time.time())
    after = readings(args)
    try:
        before = json.load(open(os.path.join(args.out, 'before.json')))
    except (OSError, ValueError):
        before = None
    notes = compare(before, after) if before else ['no before.json to compare with']
    json.dump({'since': since, 'since_source': source, 'ready': ready, 'compile': probe,
               'timeline': rows, 'readings': after, 'differences': notes},
              open(os.path.join(args.out, 'after.json'), 'w'), indent=2)
    text = report(args, before, after, since, source, ready, rows, probe, notes)
    open(os.path.join(args.out, 'reboot-check.md'), 'w').write(text)
    print(text)
    return 0 if ready['status'] and ready['mongo'] and (not probe or probe['status'] == 'success') else 1


if __name__ == '__main__':
    sys.exit(main())
