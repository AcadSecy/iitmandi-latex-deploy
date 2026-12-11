#!/usr/bin/env python3
"""Server health checks with deduplicated alerts and recovery notices.

Cron runs this every five minutes. Each run writes the current reading to
operations/health.json, logs readings that changed and exits 1 while anything
is unhealthy. Problems are tracked by a stable key in
operations/alert-state.json, so a failure that lasts many check intervals
produces one alert, a reminder every ALERT_REPEAT_HOURS and one recovery
notice. Notices go to standard output (the system journal under cron), to
operations/alert-events.jsonl and to the destinations set in
operations/alert.env (see README.md). The monitor runs on the same host, so an
external uptime monitor is still required to detect total host failure.

  monitor.py               run one check
  monitor.py --test-alert  send a test notice to the configured destinations

Run it as the owner of operations/ (the deploy user, whose crontab runs it).
"""
import datetime
import fcntl
import json
import os
from pathlib import Path
import pwd
import re
import shlex
import shutil
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request

ROOT = Path(os.environ.get('LATEX_ROOT', '/srv/iitmandi-latex'))
# Unset: the app's /status on the port Docker publishes it on (LATEX_PORT).
STATUS_URL = os.environ.get('MONITOR_STATUS_URL')
DEFAULT_STATUS_URL = 'http://127.0.0.1:8080/status'
CONTAINERS = [name.strip() for name in os.environ.get(
    'MONITOR_CONTAINERS',
    'iitmandi-latex,iitmandi-latex-mongo,iitmandi-latex-redis,iitmandi-latex-ldap',
).split(',') if name.strip()]
MEMINFO = Path('/proc/meminfo')
APP_PROBE_TIMEOUT = 30
JOURNAL_TAG = 'iitmandi-latex-monitor'
OUTBOX_LIMIT = 20
COMMAND_TIMEOUT = 30
EVENTS_LIMIT_BYTES = 512 * 1024
IST = datetime.timezone(datetime.timedelta(hours=5, minutes=30), 'IST')

# Settings read from operations/alert.env, with their defaults.
SETTINGS = {
    'ALERT_ENVIRONMENT': '',
    'ALERT_AFTER_CHECKS': '2',
    'CLEAR_AFTER_CHECKS': '2',
    'ALERT_REPEAT_HOURS': '12',
    'ALERT_WEBHOOK_URL': '',
    'ALERT_WEBHOOK_FORMAT': 'json',
    'ALERT_COMMAND': '',
}


def status_urls(published):
    """Return a /status URL for each TCP port Docker publishes for the app.

    The same rule as deploy.py: LATEX_PORT may be a bare port or ADDRESS:PORT,
    so a binding to every address is probed on loopback and a binding to one
    address on that address.
    """
    urls = set()
    for target, bindings in (published or {}).items():
        if not target.endswith('/tcp'):
            continue
        for binding in bindings or []:
            port = binding.get('HostPort')
            if not port:
                continue
            host = binding.get('HostIp') or '0.0.0.0'
            if host in ('0.0.0.0', '::'):
                host = '127.0.0.1'
            elif ':' in host:
                host = '[%s]' % host
            urls.add('http://%s:%s/status' % (host, port))
    return sorted(urls)


def app_status_urls(containers):
    """Where to ask the app for /status: MONITOR_STATUS_URL, else its published ports."""
    if STATUS_URL:
        return [STATUS_URL]
    for c in containers or []:
        if c['Name'].lstrip('/') == CONTAINERS[0]:
            urls = status_urls((c.get('NetworkSettings') or {}).get('Ports'))
            if urls:
                return urls
    return [DEFAULT_STATUS_URL]


def fetch_status(urls):
    """Return 200 if any URL answers 200, else the last status or error seen."""
    answer, error = None, None
    for url in urls:
        try:
            with urllib.request.urlopen(url, timeout=10) as r:
                answer = r.status
        except urllib.error.HTTPError as e:
            # urlopen raises for every status other than 2xx; the app answered.
            e.close()
            answer = e.code
        except OSError as e:
            error = e
            continue
        if answer == 200:
            return answer
    if answer is None:
        raise error
    return answer


def inspect_containers():
    r = subprocess.run(['docker', 'inspect', *CONTAINERS], capture_output=True, text=True, timeout=15)
    found = json.loads(r.stdout) if r.stdout.strip() else []
    if r.returncode and not found:
        raise RuntimeError((r.stderr.strip() or 'docker inspect exit status %d' % r.returncode)[-300:])
    return found


# Runs inside the app container (docker exec ... python3 -), so it takes the
# same path as sign-in: the container's directory settings, names and network.
# It sends an anonymous LDAP bind to each directory the app is configured with
# and reads the web process's count of rejected compiles. Any answer to the
# bind, a refusal included, means the directory is answering; silence for
# 5 seconds, a refused connection or a failed TLS check means it is not. It
# prints one JSON line naming only each directory's host and port.
APP_PROBE = r'''
import json, os, re, socket, ssl, time, urllib.parse, urllib.request

TIMEOUT = float(os.environ.get('MONITOR_PROBE_TIMEOUT') or 5)
METRICS_URL = os.environ.get('MONITOR_PROBE_METRICS_URL') or 'http://127.0.0.1:4000/metrics'
# LDAPMessage: messageID 1, BindRequest version 3, empty name, empty simple password
BIND = bytes.fromhex('300c020101600702010304008000')


def length(data, i):
    n = data[i]
    if n < 0x80:
        return n, i + 1
    return int.from_bytes(data[i + 1:i + 1 + (n & 0x7f)], 'big'), i + 1 + (n & 0x7f)


def bind_result(data):
    """The result code of a complete BindResponse to message 1, else None."""
    try:
        if data[0] != 0x30:
            raise ValueError('not an LDAP message')
        size, i = length(data, 1)
        if len(data) < i + size:
            return None  # the rest of the message is still on its way
        if data[i:i + 3] != b'\x02\x01\x01' or data[i + 3] != 0x61:
            raise ValueError('not an LDAP bind response')
        _, j = length(data, i + 4)
        if data[j:j + 2] != b'\x0a\x01':
            raise ValueError('not an LDAP bind response')
        return data[j + 2]
    except IndexError:
        return None


def cafiles(value):
    if not value:
        return []
    try:
        names = json.loads(value)
    except ValueError:
        return [value]
    return names if isinstance(names, list) else [value]


def directory(name, url, cas, verify):
    parsed = urllib.parse.urlparse(url.split()[0])
    tls = parsed.scheme == 'ldaps'
    port = parsed.port or (636 if tls else 389)
    out = {'name': name, 'address': '%s:%d' % (parsed.hostname, port), 'ok': False}
    start = time.monotonic()
    try:
        with socket.create_connection((parsed.hostname, port), timeout=TIMEOUT) as conn:
            if tls:
                context = ssl.create_default_context(cafile=cas[0] if cas else None)
                for extra in cas[1:]:
                    context.load_verify_locations(cafile=extra)
                if not verify:
                    context.check_hostname = False
                    context.verify_mode = ssl.CERT_NONE
                conn = context.wrap_socket(conn, server_hostname=parsed.hostname)
            conn.sendall(BIND)
            data = b''
            while True:
                code = bind_result(data) if data else None
                if code is not None:
                    break
                remaining = start + TIMEOUT - time.monotonic()
                if remaining <= 0:
                    raise TimeoutError('no answer within %g s' % TIMEOUT)
                conn.settimeout(remaining)
                chunk = conn.recv(4096)
                if not chunk:
                    raise ConnectionError('closed the connection without answering')
                data += chunk
                if len(data) > 65536:
                    raise ValueError('not an LDAP bind response')
        out.update(ok=True, result_code=code)
    except Exception as e:
        out['error'] = (type(e).__name__ + ': ' + str(e))[:200]
    out['seconds'] = round(time.monotonic() - start, 2)
    return out


def rejected_compiles():
    try:
        with urllib.request.urlopen(METRICS_URL, timeout=TIMEOUT) as r:
            text = r.read().decode('utf-8', 'replace')
    except Exception as e:
        return None, (type(e).__name__ + ': ' + str(e))[:200]
    total = 0.0
    for line in text.splitlines():
        found = re.match(r'compile_queue_rejected(?:_total)?(?:\{[^}]*\})?\s+(\S+)', line)
        if found:
            total += float(found.group(1))
    return int(total), None


env = os.environ
directories = []
if env.get('OVERLEAF_LDAP_URL'):
    directories.append(directory(
        'test directory', env['OVERLEAF_LDAP_URL'],
        cafiles(env.get('OVERLEAF_LDAP_TLS_OPTS_CA_PATH')),
        (env.get('OVERLEAF_LDAP_TLS_OPTS_REJECT_UNAUTH') or '').lower() != 'false'))
if env.get('OVERLEAF_CAMPUS_LDAP_URL'):
    directories.append(directory(
        'campus directory', env['OVERLEAF_CAMPUS_LDAP_URL'],
        cafiles(env.get('OVERLEAF_CAMPUS_LDAP_CA_PATH')), True))
rejected, metrics_error = rejected_compiles()
print(json.dumps({'directories': directories, 'compile_queue_rejected': rejected,
                  'metrics_error': metrics_error}))
'''


def probe_app(container):
    """Run APP_PROBE in the app container as the app's own user."""
    r = subprocess.run(['docker', 'exec', '-i', '--user', 'www-data', container, 'python3', '-'],
                       input=APP_PROBE, capture_output=True, text=True, timeout=APP_PROBE_TIMEOUT)
    if r.returncode:
        raise RuntimeError((r.stderr.strip() or 'docker exec exit status %d' % r.returncode)[-300:])
    return json.loads(r.stdout.strip().splitlines()[-1])


def probe_problems(probe, data, previous_total):
    """Turn APP_PROBE's answer into readings and problems."""
    problems = {}
    data['directories'] = {}
    for d in probe.get('directories', []):
        if d['ok']:
            data['directories'][d['name']] = 'answering (%.1f s)' % d['seconds']
        else:
            data['directories'][d['name']] = 'not answering'
            problems['directory:' + d['name']] = 'the %s at %s is not answering sign-in requests (%s)' % (
                d['name'], d['address'], d.get('error', 'no answer'))
    total = probe.get('compile_queue_rejected')
    if total is None:
        return problems
    data['compile_queue_rejected_total'] = total
    if previous_total is not None:
        # The counter starts again from 0 when the app restarts.
        new = total - previous_total if total >= previous_total else total
        data['compile_queue_rejected_since_last_check'] = new
        if new:
            problems['compile-queue'] = (
                '%d compile%s rejected since the last check: every compile slot stayed '
                'busy past the longest wait' % (new, '' if new == 1 else 's'))
    return problems


def read_meminfo():
    return dict((k, int(v.split()[0])) for k, v in
                (line.split(':', 1) for line in MEMINFO.read_text().splitlines()))


def read_json(path):
    return json.loads(path.read_text())


def write_json(path, value):
    tmp = path.with_name(path.name + '.tmp')
    tmp.write_text(json.dumps(value, indent=2) + '\n')
    tmp.replace(path)


def backup_problems(store, data, now):
    """Last success must be recent and still on disk; failed attempts and
    snapshots dated in the future need review. Returns {problem key: message}."""
    problems = {}
    try:
        backup = read_json(store / 'last-success.json')
        data['backup_age_hours'] = round((now - backup['created_at']) / 3600, 2)
        if data['backup_age_hours'] > 30:
            problems['backup'] = 'backup older than 30 hours'
        if not (Path(backup['snapshot']) / 'manifest.json').is_file():
            problems['backup-snapshot'] = 'last successful backup snapshot is missing'
    except (OSError, ValueError, KeyError, TypeError):
        problems['backup'] = 'no successful scheduled backup recorded'
    try:
        failed = sorted(p.name for p in store.glob('*.partial') if p.is_dir())
    except OSError:
        failed = []
    data['failed_backup_attempts'] = failed
    if failed:
        problems['backup-partial'] = '%d failed backup attempt(s) kept in %s for review' % (len(failed), store)
    # Named while the clock was ahead: rotation never deletes these, so they need review.
    stamp = time.strftime('%Y%m%dT%H%M%SZ', time.gmtime(now))
    try:
        future = sorted(p.name for p in store.iterdir()
                        if p.is_dir() and re.fullmatch(r'\d{8}T\d{6}Z', p.name) and p.name > stamp)
    except OSError:
        future = []
    data['future_backup_snapshots'] = future
    if future:
        problems['backup-future'] = ('%d backup snapshot(s) in %s are dated in the future; '
                                     'rotation keeps them until they are reviewed' % (len(future), store))
    return problems


def backup_issues(store, data):
    """The messages of backup_problems, at the current time."""
    return list(backup_problems(store, data, time.time()).values())


def collect(now, problems=None):
    """Take one reading. Returns (reading, {stable problem key: message})."""
    problems = dict(problems or {})
    data = {'at': now, 'off_host_backup': False}
    try:
        containers = inspect_containers()
    except Exception as e:
        containers, inspection_error = None, e
    try:
        data['status_urls'] = app_status_urls(containers)
        data['http_status'] = fetch_status(data['status_urls'])
        if data['http_status'] != 200:
            problems['http'] = 'HTTP status unhealthy (%s)' % data['http_status']
    except Exception as e:
        data['http_status'] = None
        problems['http'] = 'HTTP status unavailable: ' + str(e)
    try:
        if containers is None:
            raise inspection_error
        data['containers'] = {c['Name'].lstrip('/'): c['State']['Status'] for c in containers}
        for c in containers:
            name = c['Name'].lstrip('/')
            if name == CONTAINERS[0]:
                data['app_image'] = c.get('Config', {}).get('Image')
            health = c['State'].get('Health', {}).get('Status', 'healthy')
            # Docker keeps Running true while a container is paused; a paused
            # app or database answers nothing, so it counts as not running.
            running = c['State']['Running'] and not c['State'].get('Paused')
            if not running or health == 'unhealthy':
                shown = health if running else c['State']['Status']
                problems['container:' + name] = '%s is not healthy (%s)' % (name, shown)
        for name in CONTAINERS:
            if name not in data['containers']:
                problems['container:' + name] = name + ' is missing'
    except Exception as e:
        problems['containers'] = 'container inspection failed: ' + str(e)
    # The login directory and the compile queue, seen from inside the app.
    # Skipped while the app container is down: that is already a problem.
    app = next((c for c in containers or [] if c['Name'].lstrip('/') == CONTAINERS[0]), None)
    if app and app['State']['Running'] and not app['State'].get('Paused'):
        try:
            previous_total = read_json(ROOT / 'operations/health.json').get('compile_queue_rejected_total')
        except (OSError, ValueError, AttributeError):
            previous_total = None
        try:
            problems.update(probe_problems(probe_app(CONTAINERS[0]), data, previous_total))
        except Exception as e:
            problems['app-probe'] = 'checks inside the app container failed: ' + str(e)
    try:
        usage = shutil.disk_usage(ROOT)
        data['disk_used_percent'] = round(100 * usage.used / usage.total, 2)
        data['disk_free_gib'] = round(usage.free / 1024**3, 2)
        if usage.used / usage.total >= .80 or usage.free < 20 * 1024**3:
            problems['disk'] = 'disk storage threshold exceeded'
    except OSError as e:
        problems['disk'] = 'disk usage unavailable: ' + str(e)
    try:
        memory = read_meminfo()
        data['memory_available_percent'] = round(100 * memory['MemAvailable'] / memory['MemTotal'], 2)
        if data['memory_available_percent'] < 15:
            problems['memory'] = 'less than 15% host memory available'
    except (OSError, ValueError, KeyError, ZeroDivisionError) as e:
        problems['memory'] = 'memory reading unavailable: ' + str(e)
    problems.update(backup_problems(ROOT / 'backups/scheduled', data, now))
    try:
        restore = read_json(ROOT / 'operations/last-restore-test.json')
        if now - restore['at'] > 8 * 86400 or not restore['ok']:
            problems['restore'] = 'restore verification overdue or failed'
    except (OSError, ValueError, KeyError, TypeError):
        problems['restore'] = 'no successful restore verification recorded'
    for job in ('backup', 'restore'):
        attempt = ROOT / 'operations' / (job + '-attempt.json')
        if attempt.exists():
            try:
                status = read_json(attempt)
                state, started = status['state'], float(status['at'])
            except (OSError, ValueError, KeyError, TypeError):
                problems[job + '-job'] = job + ' job status unreadable'
                continue
            if state == 'failed':
                problems[job + '-job'] = job + ' job failed; inspect journal logs'
            elif state == 'running' and now - started > 1200:
                problems[job + '-job'] = job + ' job stalled'
    data['alerts'] = list(problems.values())
    data['healthy'] = not problems
    return data, problems


def load_config(path):
    """Read operations/alert.env. Returns (settings, problem message or None).

    A file that exists but cannot be read leaves the defaults in place and is
    reported as a problem, so the checks still run. Its contents are never
    printed.
    """
    config = dict(SETTINGS)
    problem = None
    try:
        text = path.read_text(encoding='utf-8')
    except FileNotFoundError:
        text = ''
    except (OSError, UnicodeDecodeError) as e:
        reason = 'not UTF-8 text' if isinstance(e, UnicodeDecodeError) else e.strerror or type(e).__name__
        print('%s could not be read (%s); using the default settings and no alert destination'
              % (path, reason))
        problem = 'alert settings unreadable: %s (%s)' % (path.name, reason)
        text = ''
    else:
        if path.stat().st_mode & 0o077:
            print(str(path) + ' is readable by other users; restrict it with chmod 600')
    for number, line in enumerate(text.splitlines(), 1):
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        key, sep, value = line.partition('=')
        key, value = key.strip(), value.strip()
        if not sep or key not in SETTINGS:
            print('%s line %d ignored: not a known setting' % (path, number))
            continue
        if len(value) > 1 and value[0] == value[-1] and value[0] in '"\'':
            value = value[1:-1]
        config[key] = value
    for key, low, kind in (('ALERT_AFTER_CHECKS', 1, int), ('CLEAR_AFTER_CHECKS', 1, int),
                           ('ALERT_REPEAT_HOURS', 0, float)):
        try:
            config[key] = kind(config[key])
            if config[key] < low:
                raise ValueError
        except ValueError:
            print('%s: %s must be a number of at least %d; using %s' % (path, key, low, SETTINGS[key]))
            config[key] = kind(SETTINGS[key])
    if config['ALERT_WEBHOOK_FORMAT'] not in ('json', 'text'):
        print('%s: ALERT_WEBHOOK_FORMAT must be json or text; using json' % path)
        config['ALERT_WEBHOOK_FORMAT'] = 'json'
    return config, problem


# Delivery destinations. Each factory returns a sender for the configuration,
# or None when it is not configured. A sender raises if delivery failed.
SINKS = {}


def sink(name):
    def register(factory):
        SINKS[name] = factory
        return factory
    return register


@sink('webhook')
def webhook_sink(config):
    url = config['ALERT_WEBHOOK_URL']
    if not url:
        return None

    def send(event):
        if config['ALERT_WEBHOOK_FORMAT'] == 'text':
            body = event['text'].encode()
            headers = {'Content-Type': 'text/plain; charset=utf-8',
                       'Title': event['subject'].encode('ascii', 'replace').decode()}
        else:
            body = json.dumps({'text': event['subject'] + '\n\n' + event['text']}).encode()
            headers = {'Content-Type': 'application/json'}
        request = urllib.request.Request(url, data=body, headers=headers, method='POST')
        try:
            with urllib.request.urlopen(request, timeout=10) as r:
                if not 200 <= r.status < 300:
                    raise RuntimeError('HTTP %d' % r.status)
        except urllib.error.HTTPError as e:
            e.close()
            raise RuntimeError('HTTP Error %d: %s' % (e.code, e.reason)) from None
    return send


@sink('command')
def command_sink(config):
    if not config['ALERT_COMMAND']:
        return None
    argv = shlex.split(config['ALERT_COMMAND'])

    def send(event):
        env = dict(os.environ, ALERT_SUBJECT=event['subject'], ALERT_KIND=event['kind'])
        # The texts of TimeoutExpired and OSError name the command and its
        # arguments, so they are replaced with ones that do not.
        try:
            r = subprocess.run(argv, input=event['text'], text=True, errors='replace', env=env,
                               capture_output=True, timeout=COMMAND_TIMEOUT)
        except subprocess.TimeoutExpired:
            raise RuntimeError('timed out after %g s' % COMMAND_TIMEOUT) from None
        except OSError as e:
            raise RuntimeError('could not start: ' + (e.strerror or type(e).__name__)) from None
        if r.returncode:
            raise RuntimeError('exit status %d %s' % (r.returncode, r.stderr.strip()[-200:]))
    return send


def configured_sinks(config):
    senders = {}
    for name, factory in SINKS.items():
        try:
            send = factory(config)
        except Exception as e:
            print('Alert destination %s is misconfigured: %s' % (name, redact(e, config)))
            continue
        if send is not None:
            senders[name] = send
    return senders


def redact(error, config):
    text = str(error)
    for key in ('ALERT_WEBHOOK_URL', 'ALERT_COMMAND'):
        if config[key]:
            text = text.replace(config[key], '<' + key + '>')
    return text


def stamp(t):
    utc = datetime.datetime.fromtimestamp(t, datetime.timezone.utc)
    return utc.strftime('%Y-%m-%d %H:%M UTC') + utc.astimezone(IST).strftime(' (%H:%M IST)')


def duration(seconds):
    minutes = int(seconds // 60)
    if minutes < 60:
        return '%d min' % minutes
    if minutes < 48 * 60:
        return '%d h %d min' % (minutes // 60, minutes % 60)
    return '%d d %d h' % (minutes // 1440, minutes % 1440 // 60)


def unchecked(key, problems):
    """True when the check that owns this key could not run this time.

    While Docker cannot be asked, a stopped container is neither failing nor
    passing, so it must not count towards its recovery.
    """
    return key.startswith('container:') and 'containers' in problems


def track(state, problems, now, config):
    """Advance per-problem counters. Returns (new, reminders, resolved).

    A problem is raised once it has failed ALERT_AFTER_CHECKS checks and is
    cleared after CLEAR_AFTER_CHECKS passing checks in a row, so a one-off
    blip never alerts and a flapping dependency neither stays silent nor
    sends an alert and a recovery on every check. Open problems share one
    reminder clock: any notice that lists them restarts it, so an incident is
    reminded once every ALERT_REPEAT_HOURS however many problems it has.
    """
    repeat = config['ALERT_REPEAT_HOURS'] * 3600
    tracked = state.setdefault('problems', {})
    new, resolved = [], []
    for key, message in problems.items():
        p = tracked.setdefault(key, {'since': now, 'failures': 0, 'alerted_at': None})
        p.update(message=message, last_failed=now, passes=0)
        p['failures'] += 1
        if p['alerted_at'] is None and p['failures'] >= config['ALERT_AFTER_CHECKS']:
            p['alerted_at'] = p['reminded_at'] = now
            new.append(key)
    for key, p in list(tracked.items()):
        if key in problems or unchecked(key, problems):
            continue
        p['passes'] = p.get('passes', 0) + 1
        if p['passes'] >= config['CLEAR_AFTER_CHECKS']:
            del tracked[key]
            if p['alerted_at'] is None:
                print('Cleared before alerting: ' + p['message'])
            else:
                resolved.append(dict(p, key=key))
    open_keys = [k for k, p in tracked.items() if p['alerted_at'] is not None]
    reminders = [k for k in open_keys if repeat and not tracked[k].get('passes')
                 and now - tracked[k]['reminded_at'] >= repeat]
    if new or resolved or reminders:
        for k in open_keys:
            tracked[k]['reminded_at'] = now
    return new, reminders, resolved


def reading_lines(data):
    status = data.get('http_status')
    containers = data.get('containers')
    backup = data.get('backup_age_hours')
    lines = [
        '  app HTTP status: ' + (str(status) if status is not None else 'no response'),
        '  containers: ' + (', '.join(n + ' ' + s for n, s in containers.items())
                            if containers else 'not inspected'),
        '  disk: %s%% used, %s GiB free' % (data.get('disk_used_percent', '?'),
                                            data.get('disk_free_gib', '?')),
        '  memory: %s%% available' % data.get('memory_available_percent', '?'),
        '  last successful backup: ' + ('%.1f h ago' % backup if backup is not None
                                        else 'none recorded'),
    ]
    for name, state in (data.get('directories') or {}).items():
        lines.append('  %s: %s' % (name, state))
    if data.get('compile_queue_rejected_since_last_check') is not None:
        lines.append('  compiles rejected since the last check: %d'
                     % data['compile_queue_rejected_since_last_check'])
    if data.get('app_image'):
        lines.append('  build: ' + data['app_image'])
    return lines


def make_event(kind, now, data, tracked, new, resolved, config):
    open_keys = [k for k, p in tracked.items() if p['alerted_at'] is not None]
    unconfirmed = [k for k, p in tracked.items() if p['alerted_at'] is None and not p['passes']]
    heads = {
        'alert': 'ALERT: ' + '; '.join(tracked[k]['message'] for k in new),
        'reminder': 'STILL FAILING: ' + '; '.join(tracked[k]['message'] for k in open_keys),
        'partial-recovery': 'PARTLY RECOVERED: %d problem(s) still open' % len(open_keys),
        'recovery': 'RECOVERED: alerted problems have cleared',
        'test': 'TEST: alert delivery check',
    }
    environment = config['ALERT_ENVIRONMENT'] or 'IIT Mandi LaTeX on ' + socket.gethostname()
    subject = '[%s] %s' % (environment, heads[kind])
    if len(subject) > 200:
        subject = subject[:197] + '...'

    def item(p):
        return '- %s (since %s, %d failing checks)' % (p['message'], stamp(p['since']), p['failures'])
    lines = []
    if kind == 'test':
        lines.append('Test notice sent with monitor.py --test-alert. No action is needed.')
    if new:
        lines += ['New problems:'] + [item(tracked[k]) for k in new]
    still = [k for k in open_keys if k not in new]
    if still:
        lines += ['Still failing:'] + [item(tracked[k]) for k in still]
    if resolved:
        lines.append('Recovered:')
        for p in resolved:
            lines.append('- %s (failing for %s, %s to %s, %d failing checks)' % (
                p['message'], duration(p['last_failed'] - p['since']), stamp(p['since']),
                stamp(p['last_failed']), p['failures']))
    if unconfirmed:
        lines += ['Not yet confirmed:'] + ['- ' + tracked[k]['message'] for k in unconfirmed]
    lines += ['', 'Reading at ' + stamp(now) + ':'] + reading_lines(data)
    lines += ['', 'Details: %s and journalctl -t %s' % (ROOT / 'operations/health.json', JOURNAL_TAG)]
    return {'at': now, 'kind': kind, 'subject': subject, 'text': '\n'.join(lines) + '\n',
            'new': new, 'open': open_keys, 'resolved': [p['key'] for p in resolved]}


def record(state_dir, entry):
    events = state_dir / 'alert-events.jsonl'
    if events.exists() and events.stat().st_size > EVENTS_LIMIT_BYTES:
        # Keep the newest lines that fit in half the limit.
        kept, size = [], 0
        for line in reversed(events.read_text().splitlines()):
            size += len(line) + 1
            if size > EVENTS_LIMIT_BYTES // 2:
                break
            kept.append(line)
        tmp = events.with_name(events.name + '.tmp')
        tmp.write_text(''.join(line + '\n' for line in reversed(kept)))
        tmp.replace(events)
    with events.open('a') as f:
        f.write(json.dumps(entry) + '\n')


def announce(event):
    print('NOTICE ' + event['subject'])
    for line in event['text'].splitlines():
        if line:
            print('  ' + line)


def deliver(state, state_dir, event, config, now):
    """Queue the event for each destination and send everything pending.

    Undelivered notices stay in the state file and are retried on the next
    check, oldest first, so a recovery never arrives before its alert.
    """
    senders = configured_sinks(config)
    outbox = state.setdefault('outbox', [])
    if event is not None:
        if senders:
            outbox.append(dict(event, pending=sorted(senders)))
        else:
            print('No alert destination is configured in %s; this notice is only in the '
                  'journal and alert-events.jsonl' % (state_dir / 'alert.env'))
    while len(outbox) > OUTBOX_LIMIT:
        # Drop reminders first, and never the oldest alert: after a long
        # outage of the destination the person still learns what happened.
        kinds = [queued['kind'] for queued in outbox]
        if 'reminder' in kinds:
            index = kinds.index('reminder')
        else:
            index = 1 if kinds[0] == 'alert' else 0
        dropped = outbox.pop(index)
        print('Dropped undelivered notice from %s: %s' % (stamp(dropped['at']), dropped['subject']))
    failed = set()
    for queued in list(outbox):
        for name in list(queued['pending']):
            if name not in senders:
                print('Destination %s is no longer configured; not resending %s' % (name, queued['subject']))
                queued['pending'].remove(name)
                continue
            if name in failed:
                continue
            try:
                senders[name](queued)
            except Exception as e:
                failed.add(name)
                error = redact(e, config)
                print('Alert delivery via %s failed, retrying next check: %s' % (name, error))
                record(state_dir, {'at': now, 'delivery': name, 'event_at': queued['at'],
                                   'kind': queued['kind'], 'ok': False, 'error': error})
                continue
            queued['pending'].remove(name)
            print('Alert delivered via %s: %s' % (name, queued['subject']))
            record(state_dir, {'at': now, 'delivery': name, 'event_at': queued['at'],
                               'kind': queued['kind'], 'ok': True})
        if not queued['pending']:
            outbox.remove(queued)


def send_test(state_dir, config, data, now):
    event = make_event('test', now, data, {}, [], [], config)
    announce(event)
    record(state_dir, event)
    senders = configured_sinks(config)
    if not senders:
        print('No alert destination is configured in ' + str(state_dir / 'alert.env'))
        return False
    ok = True
    for name, send in sorted(senders.items()):
        try:
            send(event)
        except Exception as e:
            ok = False
            error = redact(e, config)
            print('Test alert via %s failed: %s' % (name, error))
            record(state_dir, {'at': now, 'delivery': name, 'event_at': now, 'kind': 'test',
                               'ok': False, 'error': error})
            continue
        print('Test alert delivered via ' + name)
        record(state_dir, {'at': now, 'delivery': name, 'event_at': now, 'kind': 'test', 'ok': True})
    return ok


def load_state(path):
    try:
        state = read_json(path)
        if isinstance(state, dict):
            return state
    except FileNotFoundError:
        return {}
    except (OSError, ValueError):
        pass
    print('Alert state %s was unreadable; starting again' % path)
    return {}


def user_name(uid):
    try:
        return pwd.getpwuid(uid).pw_name
    except KeyError:
        return 'uid %d' % uid


def run(argv=()):
    now = time.time()
    state_dir = ROOT / 'operations'
    state_dir.mkdir(mode=0o700, exist_ok=True)
    owner = state_dir.stat().st_uid
    if owner != os.geteuid():
        # Files created as another user (often root) would stop the cron run,
        # which runs as the owner of the operations directory.
        print('Run monitor.py as %s, the owner of %s, not as %s'
              % (user_name(owner), state_dir, user_name(os.geteuid())))
        return False
    with open(state_dir / 'monitor.lock', 'a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        config, config_problem = load_config(state_dir / 'alert.env')
        data, problems = collect(now, {'config': config_problem} if config_problem else None)
        if '--test-alert' in argv:
            return send_test(state_dir, config, data, now)
        health = state_dir / 'health.json'
        try:
            previous = read_json(health)
        except (OSError, ValueError):
            previous = {}
        write_json(health, data)
        if data['alerts'] != previous.get('alerts'):
            print(json.dumps(data))
        state = load_state(state_dir / 'alert-state.json')
        new, reminders, resolved = track(state, problems, now, config)
        tracked = state['problems']
        still_open = any(p['alerted_at'] is not None for p in tracked.values())
        if new:
            kind = 'alert'
        elif resolved:
            kind = 'partial-recovery' if still_open else 'recovery'
        elif reminders:
            kind = 'reminder'
        else:
            kind = None
        event = make_event(kind, now, data, tracked, new, resolved, config) if kind else None
        if event is not None:
            announce(event)
            record(state_dir, event)
        deliver(state, state_dir, event, config, now)
        state['last_check'] = now
        write_json(state_dir / 'alert-state.json', state)
        return data['healthy']


if __name__ == '__main__':
    raise SystemExit(0 if run(sys.argv[1:]) else 1)
