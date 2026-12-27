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
  monitor.py --summary     print and send a daily summary (includes the last timed check)
  monitor.py --test-alert  send a test notice to the configured destinations

Run it as the owner of operations/ (the deploy user, whose crontab runs it).
"""
import datetime
import fcntl
import json
import math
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
JOURNAL_TAG = 'iitmandi-latex-monitor'
OUTBOX_LIMIT = 20
COMMAND_TIMEOUT = 30
EVENTS_LIMIT_BYTES = 512 * 1024
IST = datetime.timezone(datetime.timedelta(hours=5, minutes=30), 'IST')
HOLD_ALERT_HOURS = 24
GIB = 1024**3
DAY = 86400
# Disk levels proposed in doc/testing/disk-runway-118.md. Once a level has
# alerted, it is left only when the reading is better than it by DISK_MARGIN,
# so a value that hovers around a level gives one alert.
DISK_NOTICE_GIB = 1000
DISK_ALERT_GIB = 200
DISK_ALERT_FREE_SHARE = .20
DISK_CRITICAL_GIB = 50
DISK_USE_GIB_PER_DAY = 25
SNAPSHOT_NOTICE_GIB = 25
DISK_MARGIN = 1.1
# A compile gives up its slot after a turn of 60 seconds when others wait, so a
# longer wait means that the server cannot keep up.
COMPILE_WAIT_SECONDS = 60
METRICS_TIMEOUT = 10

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


def read_compile_wait():
    """Seconds the first of the compiles waiting for a slot has waited, or None
    when the running build does not report it.

    The app's web process has the number on its own /metrics page, which only
    the inside of the container can reach; hence docker exec. As a health probe
    (the user agent) the request does not start a session.
    """
    r = subprocess.run(['docker', 'exec', CONTAINERS[0], 'curl', '-sSf', '--noproxy', '*',
                        '-A', 'kube-probe', '--max-time', '5', 'http://127.0.0.1:4000/metrics'],
                       capture_output=True, text=True, errors='replace', timeout=METRICS_TIMEOUT)
    if r.returncode:
        raise RuntimeError(r.stderr.strip() or 'docker exec exit status %d' % r.returncode)
    found = re.search(r'^compile_queue_longest_wait_seconds(?:\{.*\})? (\S+)$', r.stdout, re.M)
    if not found:
        return None
    wait = float(found[1])
    if not math.isfinite(wait) or wait < 0:
        raise ValueError('odd compile wait: ' + found[1])
    return round(wait, 1)


def read_meminfo():
    return dict((k, int(v.split()[0])) for k, v in
                (line.split(':', 1) for line in MEMINFO.read_text().splitlines()))


def _reject_non_finite(token):
    raise ValueError('non-finite JSON number: ' + token)


def _finite_float(token):
    value = float(token)
    if not math.isfinite(value):
        raise ValueError('non-finite JSON number: ' + token)
    return value


def read_json(path):
    return json.loads(path.read_text(), parse_constant=_reject_non_finite, parse_float=_finite_float)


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
        elif data['backup_age_hours'] < -1:
            problems['backup'] = 'last backup time is in the future; check the host clock'
        snapshot = backup['snapshot']
        if not isinstance(snapshot, str) or not snapshot or not (Path(snapshot) / 'manifest.json').is_file():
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


def deploy_hold(store, now):
    """The deployment hold placed with deploy.py --hold, or None.

    The file holds the time it was placed and the reason given. A hold is
    deliberate, so it is only a problem once it has lasted HOLD_ALERT_HOURS:
    by then it has probably been forgotten, and staging is still not deployed.
    """
    path = store / 'hold'
    try:
        text = path.read_text().strip()
    except FileNotFoundError:
        return None
    placed, _, reason = text.partition(' ')
    try:
        since = datetime.datetime.strptime(placed, '%Y-%m-%dT%H:%M:%S%z').timestamp()
    except ValueError:
        since, reason = path.stat().st_mtime, text
    return {'placed_at': since, 'age_hours': round((now - since) / 3600, 2), 'reason': reason}


def disk_levels(usage, held):
    """The disk levels passed, worst first, as {problem key: message}.

    held names the problems already alerted, which need the margin to clear.
    """
    def margin(key):
        return DISK_MARGIN if key in held else 1

    def below(key, gib):
        return usage.free < gib * GIB * margin(key)
    problems = {}
    if below('disk-critical', DISK_CRITICAL_GIB):
        problems['disk-critical'] = ('disk critical: less than %d GiB free; stop deployments and put '
                                     'the site in maintenance' % DISK_CRITICAL_GIB)
    if (below('disk', DISK_ALERT_GIB)
            or usage.used / usage.total >= 1 - DISK_ALERT_FREE_SHARE * margin('disk')):
        problems['disk'] = ('disk storage threshold exceeded: 80%% used or less than %d GiB free'
                            % DISK_ALERT_GIB)
    if below('disk-notice', DISK_NOTICE_GIB):
        problems['disk-notice'] = 'disk notice: less than %d GiB free' % DISK_NOTICE_GIB
    return problems


def disk_use_per_day(state, now, free_gib):
    """Average GiB used per day since the reading seven days ago, or None before
    there is one. Keeps one reading a day in the alert state."""
    try:
        days = [[float(at), float(free)] for at, free in state.get('disk_history', [])]
    except (TypeError, ValueError):
        days = []
    days = [d for d in days if math.isfinite(d[0]) and d[0] <= now and math.isfinite(d[1])]
    if not days or now - days[-1][0] >= DAY:
        days.append([now, free_gib])
    while len(days) > 1 and now - days[1][0] >= 7 * DAY:
        days.pop(0)
    state['disk_history'] = days
    age = (now - days[0][0]) / DAY
    return round((days[0][1] - free_gib) / age, 2) if age >= 7 else None


def newest_snapshot_gib(store):
    """Size of the files in the last successful backup snapshot."""
    snapshot = read_json(store / 'last-success.json')['snapshot']
    if not snapshot:
        raise ValueError('no snapshot recorded')
    return round(sum(p.stat().st_size for p in Path(snapshot).iterdir() if p.is_file()) / GIB, 3)


def extra_check(data, problems, key, check):
    """Run a check that the older ones must not depend on. If it fails, record
    under 'unread' what could not be read, and go on."""
    try:
        message = check()
    except Exception as e:
        data['unread'][key] = ' '.join(str(e).split())[-200:] or type(e).__name__
    else:
        if message:
            problems[key] = message


def read_timed_check(path):
    """Summary of operations/last-timed-check.json, or None if absent."""
    try:
        entry = json.loads(path.read_text(encoding='utf-8'),
                           parse_constant=_reject_non_finite, parse_float=_finite_float)
    except FileNotFoundError:
        return None
    if not isinstance(entry, dict):
        raise ValueError('timed check record is not an object')
    at, passed, total = entry.get('at'), entry.get('passed'), entry.get('total_seconds')
    if isinstance(at, bool) or not isinstance(at, (int, float)) or not math.isfinite(at):
        raise ValueError('invalid timed check time')
    stamp(at)  # reject out-of-range timestamps before writing health.json
    if not isinstance(passed, bool):
        raise ValueError('invalid timed check result')
    if (isinstance(total, bool) or not isinstance(total, (int, float))
            or not math.isfinite(total) or total < 0):
        raise ValueError('invalid timed check duration')
    cleanup_ok, interrupted = entry.get('cleanup_ok', True), entry.get('interrupted', False)
    if not isinstance(cleanup_ok, bool) or not isinstance(interrupted, bool):
        raise ValueError('invalid timed check flags')
    steps = entry.get('steps') if isinstance(entry.get('steps'), list) else []
    failed = [' '.join(s['step'].split())[:40] for s in steps
              if isinstance(s, dict) and s.get('status') == 'fail'
              and isinstance(s.get('step'), str) and s['step'].strip()]
    return {'at': float(at), 'passed': passed, 'total_seconds': round(float(total), 2),
            'failed_steps': failed[:10], 'cleanup_ok': cleanup_ok, 'interrupted': interrupted}


def collect(now, problems=None, state=None):
    """Take one reading. Returns (reading, {stable problem key: message})."""
    problems = dict(problems or {})
    state = {} if state is None else state
    held = {key for key, p in state.get('problems', {}).items()
            if isinstance(p, dict) and p.get('alerted_at') is not None}
    data = {'at': now, 'off_host_backup': False, 'unread': {}}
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
            health = (c['State'].get('Health') or {}).get('Status', 'healthy')
            # Docker keeps Running true while a container is paused or
            # restarting; neither answers requests normally, so both count as
            # not running.
            running = (c['State']['Running'] and not c['State'].get('Paused')
                       and not c['State'].get('Restarting')
                       and c['State'].get('Status') != 'restarting')
            if not running or health == 'unhealthy':
                shown = health if running else c['State']['Status']
                problems['container:' + name] = '%s is not healthy (%s)' % (name, shown)
        for name in CONTAINERS:
            if name not in data['containers']:
                problems['container:' + name] = name + ' is missing'
    except Exception as e:
        problems['containers'] = 'container inspection failed: ' + str(e)
    try:
        usage = shutil.disk_usage(ROOT)
        data['disk_used_percent'] = round(100 * usage.used / usage.total, 2)
        data['disk_free_gib'] = round(usage.free / GIB, 2)
        problems.update(disk_levels(usage, held))
    except Exception as e:
        problems['disk'] = 'disk usage unavailable: ' + str(e)
        for key in ('disk-critical', 'disk-notice', 'disk-use'):
            data['unread'][key] = 'disk usage unavailable'
    else:
        def disk_use():
            rate = data['disk_use_gib_per_day'] = disk_use_per_day(state, now, data['disk_free_gib'])
            limit = DISK_USE_GIB_PER_DAY / (DISK_MARGIN if 'disk-use' in held else 1)
            if rate is not None and rate > limit:
                return 'disk notice: more than %d GiB a day used over the last week' % DISK_USE_GIB_PER_DAY
        extra_check(data, problems, 'disk-use', disk_use)
    try:
        memory = read_meminfo()
        data['memory_available_percent'] = round(100 * memory['MemAvailable'] / memory['MemTotal'], 2)
        if data['memory_available_percent'] < 15:
            problems['memory'] = 'less than 15% host memory available'
    except (OSError, ValueError, KeyError, ZeroDivisionError) as e:
        problems['memory'] = 'memory reading unavailable: ' + str(e)
    problems.update(backup_problems(ROOT / 'backups/scheduled', data, now))

    def snapshot_size():
        size = data['backup_snapshot_gib'] = newest_snapshot_gib(ROOT / 'backups/scheduled')
        if size > SNAPSHOT_NOTICE_GIB / (DISK_MARGIN if 'backup-size' in held else 1):
            return 'disk notice: the newest backup snapshot is larger than %d GiB' % SNAPSHOT_NOTICE_GIB
    extra_check(data, problems, 'backup-size', snapshot_size)
    try:
        data['deploy_hold'] = deploy_hold(ROOT / 'deploy', now)
    except (OSError, UnicodeDecodeError) as e:
        data['deploy_hold'] = None
        problems['deploy-hold'] = 'deployment hold unreadable: ' + str(e)
    else:
        if data['deploy_hold'] and data['deploy_hold']['age_hours'] >= HOLD_ALERT_HOURS:
            problems['deploy-hold'] = ('deployments held for more than %d hours; staging is not '
                                       'deployed until deploy.py --resume' % HOLD_ALERT_HOURS)
    try:
        restore = read_json(ROOT / 'operations/last-restore-test.json')
        restore_age = now - restore['at']
        if restore_age > 8 * 86400 or restore_age < -3600 or restore['ok'] is not True:
            problems['restore'] = 'restore verification overdue or failed'
    except (OSError, ValueError, KeyError, TypeError):
        problems['restore'] = 'no successful restore verification recorded'
    for job in ('backup', 'restore'):
        attempt = ROOT / 'operations' / (job + '-attempt.json')
        if attempt.exists():
            try:
                status = read_json(attempt)
                state, started = status['state'], float(status['at'])
                if not math.isfinite(started):
                    raise ValueError('non-finite attempt time')
            except (OSError, ValueError, KeyError, TypeError):
                problems[job + '-job'] = job + ' job status unreadable'
                continue
            if state == 'failed':
                problems[job + '-job'] = job + ' job failed; inspect journal logs'
            elif state == 'running' and now - started > 1200:
                problems[job + '-job'] = job + ' job stalled'
            elif state == 'running' and started - now > 3600:
                problems[job + '-job'] = job + ' job start time is in the future; check the host clock'
            elif state not in ('running', 'success'):
                problems[job + '-job'] = job + ' job status unreadable'

    def compile_wait():
        wait = data['compile_wait_seconds'] = read_compile_wait()
        if wait is not None and wait >= COMPILE_WAIT_SECONDS:
            return 'compiles wait longer than %d seconds for a free slot' % COMPILE_WAIT_SECONDS
    extra_check(data, problems, 'compile-queue', compile_wait)

    data['last_timed_check'] = None
    extra_check(data, problems, 'timed-check',
                lambda: data.update(last_timed_check=read_timed_check(ROOT / 'operations/last-timed-check.json')))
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
            if not math.isfinite(config[key]) or config[key] < low:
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
    minutes = int(max(0, seconds) // 60)
    if minutes < 60:
        return '%d min' % minutes
    if minutes < 48 * 60:
        return '%d h %d min' % (minutes // 60, minutes % 60)
    return '%d d %d h' % (minutes // 1440, minutes % 1440 // 60)


def unchecked(key, problems, unread=()):
    """True when the check that owns this key could not run this time.

    While Docker cannot be asked, a stopped container is neither failing nor
    passing, so it must not count towards its recovery. The same holds for the
    keys in unread.
    """
    return key in unread or key.startswith('container:') and 'containers' in problems


def track(state, problems, now, config, unread=()):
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
        if key in problems or unchecked(key, problems, unread):
            continue
        p['passes'] = p.get('passes', 0) + 1
        if p['passes'] >= config['CLEAR_AFTER_CHECKS']:
            del tracked[key]
            if p['alerted_at'] is None:
                print('Cleared before alerting: ' + p['message'])
            else:
                resolved.append(dict(p, key=key))
    open_keys = [k for k, p in tracked.items() if p['alerted_at'] is not None]
    for k in open_keys:
        if tracked[k].get('reminded_at', now) > now:
            tracked[k]['reminded_at'] = now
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
                                            data.get('disk_free_gib', '?'))
        + ('' if data.get('disk_use_gib_per_day') is None
           else ', %s GiB a day used over the last week' % data['disk_use_gib_per_day']),
        '  memory: %s%% available' % data.get('memory_available_percent', '?'),
        '  last successful backup: ' + ('%.1f h ago' % backup if backup is not None
                                        else 'none recorded'),
    ]
    if data.get('compile_wait_seconds') is not None:
        lines.append('  longest wait for a compile slot: %g s' % data['compile_wait_seconds'])
    timed = data.get('last_timed_check')
    if timed:
        notes = (['interrupted'] if timed['interrupted'] else [])
        if timed['failed_steps']:
            notes.append('failed: ' + ', '.join(timed['failed_steps'][:5]))
        if not timed['cleanup_ok']:
            notes.append('cleanup failed')
        extra = ('; ' + '; '.join(notes)) if notes else ''
        lines.append('  last timed check: %s (%.1f s, %s%s)' % (
            'PASS' if timed['passed'] else 'FAIL', timed['total_seconds'], stamp(timed['at']), extra))
    hold = data.get('deploy_hold')
    if hold:
        lines.append('  deployment hold: placed %.1f h ago: %s' % (hold['age_hours'], hold['reason']))
    lines += ['  not read: %s (%s)' % item for item in data.get('unread', {}).items()]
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
        'summary': 'SUMMARY: ' + ('healthy' if data['healthy'] else '%d problem(s)' % len(data['alerts'])),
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
    try:
        if events.exists() and events.stat().st_size > EVENTS_LIMIT_BYTES:
            # Keep the newest lines that fit in half the limit.
            kept, size = [], 0
            for line in reversed(events.read_text(encoding='utf-8', errors='replace').splitlines()):
                size += len(line.encode('utf-8')) + 1
                if size > EVENTS_LIMIT_BYTES // 2:
                    break
                kept.append(line)
            tmp = events.with_name(events.name + '.tmp')
            tmp.write_text(''.join(line + '\n' for line in reversed(kept)), encoding='utf-8')
            tmp.replace(events)
        with events.open('a', encoding='utf-8') as f:
            f.write(json.dumps(entry) + '\n')
    except OSError as e:
        print('Could not write %s: %s' % (events, e))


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


def send_once(state_dir, config, event, now, label, require_sink):
    announce(event)
    record(state_dir, event)
    senders = configured_sinks(config)
    if not senders:
        print('No alert destination is configured in ' + str(state_dir / 'alert.env'))
        return not require_sink
    ok = True
    for name, send in sorted(senders.items()):
        try:
            send(event)
        except Exception as e:
            ok = False
            error = redact(e, config)
            print('%s via %s failed: %s' % (label, name, error))
            record(state_dir, {'at': now, 'delivery': name, 'event_at': now, 'kind': event['kind'],
                               'ok': False, 'error': error})
            continue
        print('%s delivered via %s' % (label, name))
        record(state_dir, {'at': now, 'delivery': name, 'event_at': now, 'kind': event['kind'], 'ok': True})
    return ok


def send_summary(state_dir, config, data, tracked, now):
    event = make_event('summary', now, data, tracked, [], [], config)
    return send_once(state_dir, config, event, now, 'Summary', require_sink=False)


def send_test(state_dir, config, data, now):
    event = make_event('test', now, data, {}, [], [], config)
    return send_once(state_dir, config, event, now, 'Test alert', require_sink=True)


def load_state(path):
    try:
        state = read_json(path)
        if (isinstance(state, dict)
                and isinstance(state.get('problems', {}), dict)
                and isinstance(state.get('outbox', []), list)):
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
        now = time.time()
        config, config_problem = load_config(state_dir / 'alert.env')
        state = load_state(state_dir / 'alert-state.json')
        data, problems = collect(now, {'config': config_problem} if config_problem else None, state)
        if '--test-alert' in argv:
            return send_test(state_dir, config, data, now)
        if '--summary' in argv:
            return send_summary(state_dir, config, data, state.get('problems', {}), now)
        health = state_dir / 'health.json'
        try:
            previous = read_json(health)
        except (OSError, ValueError):
            previous = {}
        if not isinstance(previous, dict):
            previous = {}
        try:
            write_json(health, data)
        except OSError as e:
            print('Could not write %s: %s' % (health, e))
        if data['alerts'] != previous.get('alerts') or data['unread'] != previous.get('unread', {}):
            print(json.dumps(data))
        new, reminders, resolved = track(state, problems, now, config, data['unread'])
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
        try:
            write_json(state_dir / 'alert-state.json', state)
        except OSError as e:
            print('Could not write %s: %s' % (state_dir / 'alert-state.json', e))
        return data['healthy']


if __name__ == '__main__':
    raise SystemExit(0 if run(sys.argv[1:]) else 1)
