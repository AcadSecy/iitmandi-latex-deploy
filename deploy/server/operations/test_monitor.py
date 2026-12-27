import http.server
import importlib.util
import io
import json
import os
from contextlib import redirect_stdout
import datetime
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import types
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('monitor', Path(__file__).with_name('monitor.py'))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
REAL_FETCH_STATUS = m.fetch_status
REAL_INSPECT_CONTAINERS = m.inspect_containers
REAL_READ_COMPILE_WAIT = m.read_compile_wait

HOUR = 3600
START = 1796600000.0  # 2026-12-06 23:33 UTC
CONTAINERS = ['iitmandi-latex', 'iitmandi-latex-mongo', 'iitmandi-latex-redis', 'iitmandi-latex-ldap']
IMAGE = 'ghcr.io/acadsecy/iitmandi-latex-server:013c3b7d01d6b4353c2b1f3ac967c5a3564f3003'


class Host:
    """Controlled HTTP, Docker, disk, memory and job files for monitor runs."""

    def __init__(self, root):
        self.root = root
        self.now = START
        self.http = 200
        self.stopped = set()
        self.missing = set()
        self.docker_down = False
        # Docker's bindings for the Compose mapping ${LATEX_PORT:-8080}:80.
        self.published = {'80/tcp': [{'HostIp': '0.0.0.0', 'HostPort': '8080'},
                                     {'HostIp': '::', 'HostPort': '8080'}]}
        self.asked = []
        self.total_gib, self.free_gib = 3500, 3400
        self.compile_wait = 0
        (root / 'operations').mkdir(mode=0o700)
        (root / 'backups/scheduled').mkdir(parents=True)
        self.backup_age(2)
        self.write('operations/last-restore-test.json', {'at': self.now - 3 * 86400, 'ok': True})

    def write(self, name, value):
        (self.root / name).write_text(json.dumps(value))

    def backup_age(self, hours):
        # Shaped like backup.py's record: the snapshot's manifest plus its path.
        snapshot = self.root / 'backups/scheduled/20261206T000000Z'
        snapshot.mkdir(exist_ok=True)
        (snapshot / 'manifest.json').write_text('{}')
        self.write('backups/scheduled/last-success.json',
                   {'created_at': self.now - hours * HOUR, 'snapshot': str(snapshot)})

    def status(self, urls):
        self.asked.append(urls)
        if self.http is None:
            raise OSError('<urlopen error [Errno 111] Connection refused>')
        return self.http

    def disk_usage(self, path):
        if self.free_gib is None:
            raise PermissionError(13, 'Permission denied', str(path))
        return types.SimpleNamespace(total=self.total_gib * m.GIB, free=self.free_gib * m.GIB,
                                     used=(self.total_gib - self.free_gib) * m.GIB)

    def inspect(self):
        if self.docker_down:
            raise RuntimeError('Cannot connect to the Docker daemon')
        return [{'Name': '/' + n, 'Config': {'Image': IMAGE},
                 'NetworkSettings': {'Ports': self.published if n == CONTAINERS[0] else {}},
                 'State': {'Running': n not in self.stopped,
                           'Status': 'exited' if n in self.stopped else 'running'}}
                for n in CONTAINERS if n not in self.missing]

    def check(self, minutes=5, argv=()):
        self.now += minutes * 60
        out = io.StringIO()
        with patch.object(m.time, 'time', return_value=self.now), redirect_stdout(out):
            healthy = m.run(argv)
        return healthy, out.getvalue()

    def health(self):
        return json.loads((self.root / 'operations/health.json').read_text())

    def state(self):
        return json.loads((self.root / 'operations/alert-state.json').read_text())

    def events(self):
        path = self.root / 'operations/alert-events.jsonl'
        if not path.exists():
            return []
        return [json.loads(line) for line in path.read_text().splitlines()]

    def notices(self):
        return [e for e in self.events() if 'kind' in e and 'delivery' not in e]

    def configure(self, text):
        path = self.root / 'operations/alert.env'
        path.write_text(text)
        path.chmod(0o600)


class MonitorCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.host = Host(Path(self.tmp.name))
        self.patches = [
            patch.object(m, 'ROOT', self.host.root),
            patch.object(m, 'CONTAINERS', CONTAINERS),
            patch.object(m, 'fetch_status', side_effect=self.host.status),
            patch.object(m, 'inspect_containers', side_effect=self.host.inspect),
            patch.object(m.shutil, 'disk_usage', side_effect=self.host.disk_usage),
            patch.object(m, 'read_meminfo', return_value={'MemTotal': 100, 'MemAvailable': 60}),
            patch.object(m, 'read_compile_wait', side_effect=lambda: self.host.compile_wait),
            patch.object(m.socket, 'gethostname', return_value='test-host'),
        ]
        for p in self.patches:
            p.start()

    def tearDown(self):
        for p in reversed(self.patches):
            p.stop()
        self.tmp.cleanup()


class StaleBackup(MonitorCase):
    """#162: an old but valid snapshot is reported apart from app liveness."""

    def test_backup_age_crosses_threshold_and_recovers(self):
        healthy, _ = self.host.check()
        self.assertTrue(healthy)
        reading = self.host.health()
        self.assertEqual(reading['alerts'], [])
        self.assertLess(reading['backup_age_hours'], 3)

        self.host.backup_age(31)
        healthy, _ = self.host.check()
        self.assertFalse(healthy)
        reading = self.host.health()
        self.assertEqual(reading['alerts'], ['backup older than 30 hours'])
        self.assertEqual(reading['http_status'], 200)
        self.assertEqual(set(reading['containers'].values()), {'running'})
        self.assertGreater(reading['backup_age_hours'], 30)

        self.host.backup_age(1)
        healthy, _ = self.host.check()
        self.assertTrue(healthy)
        self.assertEqual(self.host.health()['alerts'], [])

    def test_alert_separates_backup_age_from_app_status(self):
        self.host.backup_age(31)
        self.host.check()
        self.host.check()
        [alert] = self.host.notices()
        self.assertEqual(alert['kind'], 'alert')
        self.assertIn('ALERT: backup older than 30 hours', alert['subject'])
        self.assertIn('app HTTP status: 200', alert['text'])
        self.assertIn('last successful backup: 31.2 h ago', alert['text'])
        self.assertNotIn('HTTP status unavailable', alert['text'])

    def test_missing_backup_record_is_not_confused_with_age(self):
        (self.host.root / 'backups/scheduled/last-success.json').unlink()
        healthy, _ = self.host.check()
        self.assertFalse(healthy)
        self.assertEqual(self.host.health()['alerts'], ['no successful scheduled backup recorded'])


class PausedContainer(MonitorCase):
    """docker pause leaves State.Running true; backup.py pauses the app on purpose."""

    def pause(self, name):
        def inspect():
            found = self.host.inspect()
            for c in found:
                if c['Name'] == '/' + name:
                    c['State'].update(Paused=True, Status='paused')
            return found
        return patch.object(m, 'inspect_containers', side_effect=inspect)

    def test_paused_container_alerts_and_recovers(self):
        self.host.check()
        with self.pause('iitmandi-latex-redis'):
            first, _ = self.host.check()
            second, _ = self.host.check()
            reading = self.host.health()
        self.assertFalse(first)
        self.assertFalse(second)
        self.assertEqual(reading['containers']['iitmandi-latex-redis'], 'paused')
        [alert] = self.host.notices()
        self.assertEqual(alert['new'], ['container:iitmandi-latex-redis'])
        self.assertIn('iitmandi-latex-redis is not healthy (paused)', alert['subject'])
        self.host.check()
        self.host.check()
        self.assertEqual([e['kind'] for e in self.host.notices()], ['alert', 'recovery'])

    def test_backup_pause_seen_by_one_check_does_not_alert(self):
        with self.pause('iitmandi-latex'):
            healthy, _ = self.host.check()
        self.assertFalse(healthy)
        self.host.check()
        _, out = self.host.check()
        self.assertIn('Cleared before alerting: iitmandi-latex is not healthy (paused)', out)
        self.assertEqual(self.host.notices(), [])

    def test_null_health_field_does_not_abort_container_inspection(self):
        def inspect():
            found = self.host.inspect()
            for c in found:
                c['State']['Health'] = None
            return found
        with patch.object(m, 'inspect_containers', side_effect=inspect):
            healthy, _ = self.host.check()
        self.assertTrue(healthy)
        self.assertEqual(self.host.health()['containers'], {n: 'running' for n in CONTAINERS})

    def test_restarting_container_alerts_even_when_running_is_true(self):
        def inspect():
            found = self.host.inspect()
            for c in found:
                if c['Name'] == '/iitmandi-latex-redis':
                    c['State'].update(Running=True, Restarting=True, Status='restarting')
            return found
        with patch.object(m, 'inspect_containers', side_effect=inspect):
            first, _ = self.host.check()
            second, _ = self.host.check()
            reading = self.host.health()
        self.assertFalse(first)
        self.assertFalse(second)
        self.assertEqual(reading['containers']['iitmandi-latex-redis'], 'restarting')
        [alert] = self.host.notices()
        self.assertEqual(alert['new'], ['container:iitmandi-latex-redis'])
        self.assertIn('iitmandi-latex-redis is not healthy (restarting)', alert['subject'])


class BackupStore(MonitorCase):
    """#160: the published snapshot, kept failed attempts and future-dated snapshots."""

    def test_deleted_published_snapshot_is_reported(self):
        (self.host.root / 'backups/scheduled/20261206T000000Z/manifest.json').unlink()
        healthy, _ = self.host.check()
        self.assertFalse(healthy)
        self.assertEqual(self.host.health()['alerts'], ['last successful backup snapshot is missing'])

    def test_empty_snapshot_path_is_reported_missing(self):
        self.host.write('backups/scheduled/last-success.json',
                        {'created_at': self.host.now, 'snapshot': ''})
        manifest_in_cwd = self.host.root / 'manifest.json'
        manifest_in_cwd.write_text('{}')
        old_cwd = os.getcwd()
        os.chdir(self.host.root)
        try:
            healthy, _ = self.host.check()
        finally:
            os.chdir(old_cwd)
        self.assertFalse(healthy)
        self.assertEqual(self.host.health()['alerts'], ['last successful backup snapshot is missing'])

    def test_failed_attempt_is_kept_for_review_and_alerts_once(self):
        store = self.host.root / 'backups/scheduled'
        (store / '20261207T010000Z.partial').mkdir()
        healthy, _ = self.host.check()
        self.assertFalse(healthy)
        reading = self.host.health()
        self.assertEqual(reading['failed_backup_attempts'], ['20261207T010000Z.partial'])
        self.assertEqual(reading['alerts'], ['1 failed backup attempt(s) kept in %s for review' % store])
        (store / '20261208T010000Z.partial').mkdir()
        self.host.check()
        self.host.check()
        self.assertEqual([e['kind'] for e in self.host.notices()], ['alert'])

    def test_snapshot_dated_in_the_future_needs_review(self):
        store = self.host.root / 'backups/scheduled'
        (store / '20990101T000000Z').mkdir()
        (store / '20261201T000000Z').mkdir()
        healthy, _ = self.host.check()
        self.assertFalse(healthy)
        reading = self.host.health()
        self.assertEqual(reading['future_backup_snapshots'], ['20990101T000000Z'])
        self.assertEqual(len(reading['alerts']), 1)
        self.assertIn('dated in the future', reading['alerts'][0])


class DiskLevels(MonitorCase):
    """#118: the levels of doc/testing/disk-runway-118.md, each left by a margin."""

    def at(self, free_gib, checks=2):
        self.host.free_gib = free_gib
        for _ in range(checks):
            self.host.check()
        return self.host.health()['alerts']

    def test_levels_as_the_disk_fills_up(self):
        notice = 'disk notice: less than 1000 GiB free'
        alert = 'disk storage threshold exceeded: 80% used or less than 200 GiB free'
        self.assertEqual(self.at(1000), [])
        self.assertEqual(self.at(999), [notice])
        self.assertEqual(self.at(701), [notice])
        self.assertEqual(self.at(700), [alert, notice])
        self.assertEqual(self.at(50), [alert, notice])
        worst = self.at(49)
        self.assertIn('disk critical: less than 50 GiB free', worst[0])
        self.assertEqual(worst[1:], [alert, notice])
        self.assertEqual([e['new'] for e in self.host.notices()],
                         [['disk-notice'], ['disk'], ['disk-critical']])

    def test_absolute_floor_counts_on_a_small_disk(self):
        self.host.total_gib = 400
        self.assertEqual(len(self.at(200)), 1)
        self.assertEqual(len(self.at(199)), 2)

    def test_hovering_around_a_level_gives_one_alert_and_one_recovery(self):
        for free in (999, 1001, 999, 1001, 1050, 999, 1099, 1001, 1099):
            self.at(free, checks=1)
        self.assertEqual([e['kind'] for e in self.host.notices()], ['alert'])
        self.at(1100)
        self.assertEqual([e['kind'] for e in self.host.notices()], ['alert', 'recovery'])

    def test_every_level_needs_its_margin(self):
        self.at(49)
        self.assertEqual(len(self.at(54)), 3)
        self.assertEqual(len(self.at(56)), 2)
        self.assertEqual(len(self.at(769)), 2, '80% used is left at 78%')
        self.assertEqual(len(self.at(771)), 1)
        self.assertEqual(len(self.at(1101)), 0)

    def test_one_reading_below_a_level_does_not_need_the_margin(self):
        self.at(999, checks=1)
        self.at(1001)
        self.assertEqual(self.host.notices(), [])

    def test_unreadable_disk_is_named_and_open_levels_stay_open(self):
        self.at(999)
        alerts = self.at(None, checks=3)
        self.assertEqual(len(alerts), 1)
        self.assertIn('disk usage unavailable: [Errno 13] Permission denied', alerts[0])
        self.assertEqual(self.host.health()['http_status'], 200)
        self.assertEqual(self.host.health()['memory_available_percent'], 60)
        self.assertEqual(sorted(self.host.state()['problems']), ['disk', 'disk-notice'])
        self.assertIn('not read: disk-notice (disk usage unavailable)', self.host.notices()[-1]['text'])
        self.at(3400)
        self.assertEqual(self.host.notices()[-1]['kind'], 'recovery')

    def test_use_over_a_week(self):
        def days(count, gib):
            for _ in range(count):
                self.host.free_gib -= gib
                self.host.check(minutes=24 * 60)
                self.host.backup_age(1)
                self.host.write('operations/last-restore-test.json', {'at': self.host.now, 'ok': True})
            return self.host.health()
        self.host.check()
        self.assertIsNone(days(6, 26)['disk_use_gib_per_day'])
        reading = days(1, 26)
        self.assertEqual(reading['disk_use_gib_per_day'], 26)
        self.assertEqual(reading['alerts'], ['disk notice: more than 25 GiB a day used over the last week'])
        days(1, 26)
        self.assertEqual(self.host.notices()[-1]['new'], ['disk-use'])
        self.assertEqual(len(days(7, 23)['alerts']), 1, 'inside the margin')
        self.assertEqual(days(7, 10)['alerts'], [])
        self.assertLessEqual(len(self.host.state()['disk_history']), 9)

    def test_odd_history_starts_again(self):
        future = self.host.now + 9 * 24 * HOUR
        for odd in (None, 5, 'text', {'a': 1}, [1], [['x', 1]], [[1, 2, 3]], [[future, 1]], [[0, None]]):
            with self.subTest(odd=odd):
                self.host.write('operations/alert-state.json', {'problems': {}, 'disk_history': odd})
                healthy, _ = self.host.check()
                self.assertTrue(healthy)
                self.assertEqual(self.host.state()['disk_history'], [[self.host.now, 3400]])

    def test_large_snapshot(self):
        archive = self.host.root / 'backups/scheduled/20261206T000000Z/app.tar.gz'
        archive.touch()
        for gib, alerts in ((25, 0), (26, 1), (26, 1), (23, 1), (22, 0)):
            os.truncate(archive, gib * m.GIB)  # sparse: takes no space
            self.host.check()
            self.assertEqual(len(self.host.health()['alerts']), alerts, gib)
        self.assertEqual(self.host.health()['backup_snapshot_gib'], 22)

    def test_missing_snapshot_is_named_and_the_rest_goes_on(self):
        self.host.write('backups/scheduled/last-success.json',
                        {'created_at': self.host.now, 'snapshot': str(self.host.root / 'gone')})
        _, first = self.host.check()
        reading = self.host.health()
        self.assertEqual(reading['alerts'], ['last successful backup snapshot is missing'])
        self.assertIn('No such file', reading['unread']['backup-size'])
        self.assertIn('"unread"', first)
        _, second = self.host.check()
        self.assertNotIn('"unread"', second, 'said once in the journal, not at every check')

    def test_a_failing_extra_check_does_not_stop_the_older_ones(self):
        self.host.http = 503
        with patch.object(m, 'disk_use_per_day', side_effect=RuntimeError('odd')), \
                patch.object(m, 'newest_snapshot_gib', side_effect=MemoryError):
            self.host.check()
        reading = self.host.health()
        self.assertEqual(reading['alerts'], ['HTTP status unhealthy (503)'])
        self.assertEqual(reading['unread'], {'disk-use': 'odd', 'backup-size': 'MemoryError'})

    def test_odd_files_of_an_earlier_version(self):
        self.host.write('operations/health.json', ['odd'])
        self.host.write('operations/alert-state.json', {'problems': {}, 'outbox': [], 'last_check': 1})
        healthy, _ = self.host.check()
        self.assertTrue(healthy)


class CompileWait(MonitorCase):
    """#23: compiles that wait too long, read from the app's metrics by docker exec."""

    GAUGE = 'compile_queue_longest_wait_seconds{app="web",host="0a1b2c"} '

    def docker(self, script):
        """Put a docker command that runs this shell script first in PATH."""
        folder = self.host.root / 'bin'
        folder.mkdir(exist_ok=True)
        (folder / 'docker').write_text('#!/bin/sh\n' + script + '\n')
        (folder / 'docker').chmod(0o755)
        path = str(folder) + os.pathsep + os.environ['PATH']
        for p in (patch.dict(os.environ, PATH=path),
                  patch.object(m, 'read_compile_wait', REAL_READ_COMPILE_WAIT)):
            p.start()
            self.addCleanup(p.stop)

    def test_long_wait_alerts_once_and_recovers(self):
        for wait in (59.9, 60, 70, 240, 0, 61, 0, 0):
            self.host.compile_wait = wait
            self.host.check()
        alert, recovery = self.host.notices()
        self.assertEqual(alert['new'], ['compile-queue'])
        self.assertIn('ALERT: compiles wait longer than 60 seconds for a free slot', alert['subject'])
        self.assertIn('longest wait for a compile slot: 70 s', alert['text'])
        self.assertEqual(recovery['resolved'], ['compile-queue'])

    def test_one_long_wait_does_not_alert(self):
        for wait in (200, 0, 0):
            self.host.compile_wait = wait
            self.host.check()
        self.assertEqual(self.host.notices(), [])

    def test_number_is_read_from_the_metrics_page(self):
        self.docker("""case "$*" in
  "exec iitmandi-latex curl "*" http://127.0.0.1:4000/metrics") ;;
  *) echo "$*" >&2; exit 1;;
esac
cat <<'EOF'
# HELP compile_queue_longest_wait_seconds How long
# TYPE compile_queue_longest_wait_seconds gauge
""" + self.GAUGE + """83.249

nodejs_eventloop_lag_seconds{app="web"} 0.01
EOF""")
        self.host.check()
        reading = self.host.health()
        self.assertEqual(reading['compile_wait_seconds'], 83.2)
        self.assertEqual(reading['unread'], {})
        self.assertEqual(len(reading['alerts']), 1)

    def test_build_without_the_number_is_not_a_problem(self):
        self.docker('echo process_startup 1')
        healthy, _ = self.host.check()
        self.assertTrue(healthy)
        self.assertIsNone(self.host.health()['compile_wait_seconds'])
        self.assertEqual(self.host.health()['unread'], {})

    def test_failed_odd_or_slow_reading_does_not_stop_the_older_checks(self):
        self.host.http = 503
        for script, reason in (('echo "Error: container is paused" >&2; exit 1', 'container is paused'),
                               ('exit 22', 'docker exec exit status 22'),
                               ("echo '%sNaN'" % self.GAUGE, 'odd compile wait'),
                               ("echo '%s-5'" % self.GAUGE, 'odd compile wait'),
                               ("echo '%sabc'" % self.GAUGE, 'could not convert'),
                               ('exec sleep 20', 'timed out after 0.3 seconds')):
            with self.subTest(script=script), patch.object(m, 'METRICS_TIMEOUT', 0.3):
                self.docker(script)
                self.host.check()
                reading = self.host.health()
                self.assertEqual(reading['alerts'], ['HTTP status unhealthy (503)'])
                self.assertIn(reason, reading['unread']['compile-queue'])
                self.assertEqual(reading['disk_free_gib'], 3400)

    def test_missing_docker_command_is_named(self):
        with patch.object(m, 'read_compile_wait', REAL_READ_COMPILE_WAIT), \
                patch.dict(os.environ, PATH='/nonexistent'):
            healthy, _ = self.host.check()
        self.assertTrue(healthy)
        self.assertIn('No such file', self.host.health()['unread']['compile-queue'])

    def test_unread_queue_does_not_recover_an_open_alert(self):
        self.host.compile_wait = 90
        self.host.check()
        self.host.check()
        with patch.object(m, 'read_compile_wait', side_effect=OSError('no answer')):
            for _ in range(4):
                self.host.check()
        self.assertEqual([e['kind'] for e in self.host.notices()], ['alert'])
        self.host.compile_wait = 0
        self.host.check()
        self.host.check()
        self.assertEqual([e['kind'] for e in self.host.notices()], ['alert', 'recovery'])


class DeploymentHold(MonitorCase):
    """A hold placed with deploy.py --hold is shown, and alerts once forgotten."""

    def place_hold(self, hours_ago, reason='rollback to abc123; ask the admin'):
        placed = datetime.datetime.fromtimestamp(self.host.now - hours_ago * HOUR, datetime.timezone.utc)
        (self.host.root / 'deploy').mkdir(exist_ok=True)
        (self.host.root / 'deploy/hold').write_text(placed.strftime('%Y-%m-%dT%H:%M:%S%z ') + reason + '\n')

    def test_recent_hold_is_shown_but_healthy(self):
        self.place_hold(1)
        healthy, _ = self.host.check()
        self.assertTrue(healthy)
        hold = self.host.health()['deploy_hold']
        self.assertEqual(hold['reason'], 'rollback to abc123; ask the admin')
        self.assertAlmostEqual(hold['age_hours'], 1 + 5 / 60, places=2)

    def test_no_hold_is_null(self):
        self.host.check()
        self.assertIsNone(self.host.health()['deploy_hold'])

    def test_forgotten_hold_alerts_and_clears_on_resume(self):
        self.place_hold(24)
        self.host.check()
        self.host.check()
        [alert] = self.host.notices()
        self.assertEqual(alert['new'], ['deploy-hold'])
        self.assertIn('deployments held for more than 24 hours', alert['text'])
        self.assertIn('deployment hold: placed 24.2 h ago: rollback to abc123; ask the admin', alert['text'])

        (self.host.root / 'deploy/hold').unlink()
        self.host.check()
        self.host.check()
        alert, recovery = self.host.notices()
        self.assertEqual(recovery['resolved'], ['deploy-hold'])
        self.assertNotIn('deployment hold:', recovery['text'])

    def test_hold_without_a_time_uses_the_file_time(self):
        (self.host.root / 'deploy').mkdir(exist_ok=True)
        path = self.host.root / 'deploy/hold'
        path.write_text('placed by hand\n')
        os.utime(path, (self.host.now - 30 * HOUR, self.host.now - 30 * HOUR))
        self.host.check()
        hold = self.host.health()['deploy_hold']
        self.assertEqual(hold['reason'], 'placed by hand')
        self.assertIn('deploy-hold', self.host.state()['problems'])


class Deduplication(MonitorCase):
    def test_repeated_failure_alerts_once_then_recovers_once(self):
        self.host.check()
        self.host.http = None
        self.host.stopped.add('iitmandi-latex')
        results = [self.host.check() for _ in range(6)]
        self.assertTrue(all(not healthy for healthy, _ in results))
        [alert] = self.host.notices()
        self.assertEqual(alert['kind'], 'alert')
        self.assertEqual(sorted(alert['new']), ['container:iitmandi-latex', 'http'])
        self.assertIn('[IIT Mandi LaTeX on test-host] ALERT:', alert['subject'])
        self.assertIn('iitmandi-latex is not healthy (exited)', alert['text'])
        self.assertIn('build: ' + IMAGE, alert['text'])
        self.assertEqual(self.host.state()['problems']['http']['failures'], 6)

        self.host.http = 200
        self.host.stopped.clear()
        healthy, _ = self.host.check()
        self.assertTrue(healthy)
        self.assertEqual(len(self.host.notices()), 1, 'one passing check does not clear yet')
        self.host.check()
        for _ in range(5):
            self.host.check()
        kinds = [e['kind'] for e in self.host.notices()]
        self.assertEqual(kinds, ['alert', 'recovery'])
        recovery = self.host.notices()[1]
        self.assertIn('RECOVERED', recovery['subject'])
        self.assertIn('HTTP status unavailable', recovery['text'])
        self.assertIn('failing for 25 min', recovery['text'])
        self.assertIn('6 failing checks', recovery['text'])
        self.assertEqual(self.host.state()['problems'], {})

    def test_changing_error_detail_keeps_one_alert(self):
        messages = iter(['timed out', 'Connection refused', 'Connection reset by peer', 'timed out'])

        def status(urls):
            raise OSError(next(messages))
        with patch.object(m, 'fetch_status', side_effect=status):
            for _ in range(4):
                self.host.check()
        [alert] = self.host.notices()
        self.assertEqual(alert['new'], ['http'])
        self.assertIn('Connection refused', alert['subject'])

    def test_single_blip_never_alerts(self):
        self.host.http = 502
        healthy, out = self.host.check()
        self.assertFalse(healthy)
        self.host.http = 200
        self.host.check()
        _, out = self.host.check()
        self.assertIn('Cleared before alerting: HTTP status unhealthy', out)
        self.assertEqual(self.host.notices(), [])
        self.assertEqual(self.host.state()['problems'], {})

    def test_flapping_dependency_alerts_once_and_recovers_once(self):
        for http in (None, 200, None, 200, None, 200, None, 200, 200, 200):
            self.host.http = http
            self.host.check()
        self.assertEqual([e['kind'] for e in self.host.notices()], ['alert', 'recovery'])

    def test_second_problem_during_incident_is_announced_alone(self):
        self.host.http = None
        self.host.check()
        self.host.check()
        self.host.missing.add('iitmandi-latex-redis')
        self.host.check()
        self.host.check()
        self.host.check()
        alerts = self.host.notices()
        self.assertEqual([e['kind'] for e in alerts], ['alert', 'alert'])
        self.assertEqual(alerts[1]['new'], ['container:iitmandi-latex-redis'])
        self.assertIn('iitmandi-latex-redis is missing', alerts[1]['subject'])
        self.assertNotIn('HTTP', alerts[1]['subject'])
        self.assertIn('Still failing:\n- HTTP status unavailable', alerts[1]['text'])

        self.host.http = 200
        self.host.check()
        self.host.check()
        partial = self.host.notices()[-1]
        self.assertEqual(partial['kind'], 'partial-recovery')
        self.assertEqual(partial['resolved'], ['http'])
        self.assertEqual(partial['open'], ['container:iitmandi-latex-redis'])
        self.host.missing.clear()
        self.host.check()
        self.host.check()
        self.assertEqual(self.host.notices()[-1]['kind'], 'recovery')

    def test_docker_outage_does_not_recover_a_stopped_container(self):
        self.host.stopped.add('iitmandi-latex-redis')
        self.host.check()
        self.host.check()
        self.host.docker_down = True
        for _ in range(4):
            self.host.check()
        alerts = self.host.notices()
        self.assertEqual([e['kind'] for e in alerts], ['alert', 'alert'])
        self.assertEqual(alerts[1]['new'], ['containers'])
        self.assertEqual(alerts[1]['resolved'], [])
        self.assertEqual(alerts[1]['open'], ['container:iitmandi-latex-redis', 'containers'])
        self.assertIn('Still failing:\n- iitmandi-latex-redis is not healthy (exited)', alerts[1]['text'])

        # Docker answers again and redis is still stopped: same incident.
        self.host.docker_down = False
        for _ in range(3):
            self.host.check()
        partial = self.host.notices()[-1]
        self.assertEqual([e['kind'] for e in self.host.notices()], ['alert', 'alert', 'partial-recovery'])
        self.assertEqual(partial['resolved'], ['containers'])
        self.assertEqual(partial['open'], ['container:iitmandi-latex-redis'])

        self.host.stopped.clear()
        self.host.check()
        self.host.check()
        recovery = self.host.notices()[-1]
        self.assertEqual(recovery['kind'], 'recovery')
        self.assertEqual(recovery['resolved'], ['container:iitmandi-latex-redis'])
        self.assertIn('5 failing checks', recovery['text'])

    def test_partial_docker_inspect_names_the_missing_container(self):
        found = [{'Name': '/' + n, 'Config': {'Image': IMAGE},
                  'State': {'Running': True, 'Status': 'running'}} for n in CONTAINERS[:3]]
        # What docker inspect does when one of the names does not exist.
        partial = subprocess.CompletedProcess(['docker'], 1, stdout=json.dumps(found),
                                              stderr='error: no such object: iitmandi-latex-ldap\n')
        with patch.object(m, 'inspect_containers', REAL_INSPECT_CONTAINERS), \
                patch.object(m.subprocess, 'run', return_value=partial) as run:
            healthy, _ = self.host.check()
        self.assertFalse(healthy)
        self.assertEqual(run.call_args[0][0], ['docker', 'inspect'] + CONTAINERS)
        reading = self.host.health()
        self.assertEqual(reading['alerts'], ['iitmandi-latex-ldap is missing'])
        self.assertEqual(reading['containers'], {n: 'running' for n in CONTAINERS[:3]})
        self.assertEqual(reading['app_image'], IMAGE)

        down = subprocess.CompletedProcess(['docker'], 1, stdout='',
                                           stderr='Cannot connect to the Docker daemon\n')
        with patch.object(m, 'inspect_containers', REAL_INSPECT_CONTAINERS), \
                patch.object(m.subprocess, 'run', return_value=down):
            self.host.check()
        self.assertEqual(self.host.health()['alerts'],
                         ['container inspection failed: Cannot connect to the Docker daemon'])

    def test_problems_alerted_apart_share_one_reminder(self):
        self.host.http = None
        for _ in range(14):
            self.host.check()
        self.host.missing.add('iitmandi-latex-redis')
        self.host.check()
        self.host.check()
        for _ in range(156):
            self.host.check()
        notices = self.host.notices()
        self.assertEqual([e['kind'] for e in notices], ['alert', 'alert', 'reminder'])
        self.assertEqual(notices[2]['at'] - notices[1]['at'], 12 * HOUR)
        self.assertIn('HTTP status unavailable', notices[2]['subject'])
        self.assertIn('iitmandi-latex-redis is missing', notices[2]['subject'])

    def test_refuses_to_run_as_another_user(self):
        operations = self.host.root / 'operations'
        with patch.object(m.os, 'geteuid', return_value=operations.stat().st_uid + 1):
            healthy, out = self.host.check()
        self.assertFalse(healthy)
        self.assertIn('Run monitor.py as ', out)
        self.assertIn(', the owner of %s, not as ' % operations, out)
        self.assertEqual([p.name for p in operations.iterdir()], ['last-restore-test.json'])

    def test_failed_backup_job_alerts_until_the_next_success(self):
        self.host.write('operations/backup-attempt.json', {'at': self.host.now, 'state': 'failed', 'exit_code': 1})
        for _ in range(3):
            self.host.check()
        self.host.write('operations/backup-attempt.json', {'at': self.host.now, 'state': 'success', 'exit_code': 0})
        for _ in range(3):
            self.host.check()
        alert, recovery = self.host.notices()
        self.assertIn('ALERT: backup job failed; inspect journal logs', alert['subject'])
        self.assertEqual(recovery['resolved'], ['backup-job'])

    def test_incomplete_job_status_is_reported_not_raised(self):
        self.host.write('operations/backup-attempt.json', {'state': 'running'})
        self.host.write('operations/restore-attempt.json', ['not', 'a', 'record'])
        healthy, _ = self.host.check()
        self.assertFalse(healthy)
        self.assertEqual(self.host.health()['alerts'],
                         ['backup job status unreadable', 'restore job status unreadable'])

    def test_unreadable_memory_is_a_problem_not_a_crash(self):
        with patch.object(m, 'read_meminfo', side_effect=OSError('no /proc')):
            healthy, _ = self.host.check()
        self.assertFalse(healthy)
        self.assertEqual(self.host.health()['alerts'], ['memory reading unavailable: no /proc'])

    def test_event_log_keeps_newest_lines_within_limit(self):
        events = self.host.root / 'operations/alert-events.jsonl'
        events.write_text(''.join(json.dumps({'filler': i, 'pad': 'x' * 80}) + '\n' for i in range(100)))
        self.host.http = None
        with patch.object(m, 'EVENTS_LIMIT_BYTES', 4000):
            self.host.check()
            self.host.check()
        self.assertLess(events.stat().st_size, 4000)
        lines = [json.loads(line) for line in events.read_text().splitlines()]
        self.assertEqual(lines[-1]['kind'], 'alert')
        fillers = [line['filler'] for line in lines if 'filler' in line]
        self.assertEqual(fillers, list(range(fillers[0], 100)))
        self.assertGreater(fillers[0], 50)

    def test_reminder_while_problem_lasts(self):
        self.host.docker_down = True
        for _ in range(2 + 12 * 12):
            self.host.check()
        kinds = [e['kind'] for e in self.host.notices()]
        self.assertEqual(kinds, ['alert', 'reminder'])
        self.assertIn('STILL FAILING: container inspection failed', self.host.notices()[1]['subject'])

    def test_thresholds_and_reminders_are_configurable(self):
        self.host.configure('ALERT_AFTER_CHECKS=1\nCLEAR_AFTER_CHECKS=3\nALERT_REPEAT_HOURS=0\n')
        self.host.http = None
        for _ in range(200):
            self.host.check()
        self.assertEqual([e['kind'] for e in self.host.notices()], ['alert'])
        self.host.http = 200
        self.host.check()
        self.host.check()
        self.assertEqual(len(self.host.notices()), 1)
        self.host.check()
        self.assertEqual([e['kind'] for e in self.host.notices()], ['alert', 'recovery'])

    def test_unreadable_state_starts_again(self):
        (self.host.root / 'operations/alert-state.json').write_text('{not json')
        healthy, out = self.host.check()
        self.assertTrue(healthy)
        self.assertIn('starting again', out)
        self.assertEqual(self.host.state()['problems'], {})

    def test_wrong_state_field_types_start_again(self):
        for payload in ({'problems': []}, {'outbox': {}}):
            (self.host.root / 'operations/alert-state.json').write_text(json.dumps(payload))
            healthy, out = self.host.check()
            self.assertTrue(healthy)
            self.assertIn('starting again', out)
            self.assertEqual(self.host.state()['problems'], {})
            self.assertEqual(self.host.state()['outbox'], [])

    def test_journal_says_when_no_destination_is_configured(self):
        self.host.http = None
        self.host.check()
        _, out = self.host.check()
        self.assertIn('NOTICE [IIT Mandi LaTeX on test-host] ALERT: HTTP status unavailable', out)
        self.assertIn('No alert destination is configured', out)
        self.assertEqual(self.host.state()['outbox'], [])


class Settings(MonitorCase):
    def settings_file(self):
        return self.host.root / 'operations/alert.env'

    @unittest.skipIf(os.geteuid() == 0, 'root can read a mode 000 file')
    def test_unreadable_settings_file_does_not_stop_the_checks(self):
        self.host.configure('ALERT_WEBHOOK_URL=http://127.0.0.1:9/hook/private-token\n')
        self.settings_file().chmod(0)
        healthy, out = self.host.check()
        self.assertFalse(healthy)
        self.assertIn('alert.env could not be read (Permission denied); using the default settings', out)
        reading = self.host.health()
        self.assertEqual(reading['alerts'], ['alert settings unreadable: alert.env (Permission denied)'])
        self.assertEqual(reading['http_status'], 200)
        _, more = self.host.check()
        out += more
        [alert] = self.host.notices()
        self.assertEqual(alert['new'], ['config'])

        self.settings_file().chmod(0o600)
        for _ in range(2):
            _, more = self.host.check()
            out += more
        self.assertEqual([e['kind'] for e in self.host.notices()], ['alert', 'recovery'])
        self.assertNotIn('private-token', out)
        self.assertNotIn('private-token', json.dumps(self.host.events()))

    def test_settings_file_that_is_not_utf8_does_not_stop_the_checks(self):
        self.settings_file().write_bytes(b'ALERT_WEBHOOK_URL=http://127.0.0.1:9/\xffprivate-token\n')
        self.settings_file().chmod(0o600)
        healthy, out = self.host.check()
        self.assertFalse(healthy)
        self.assertIn('alert.env could not be read (not UTF-8 text)', out)
        self.assertEqual(self.host.health()['alerts'],
                         ['alert settings unreadable: alert.env (not UTF-8 text)'])
        self.assertNotIn('private-token', out)


class StatusPort(MonitorCase):
    """The app is checked on the port Docker publishes it on (LATEX_PORT)."""

    def test_default_port_is_checked_on_loopback(self):
        self.host.check()
        self.assertEqual(self.host.asked, [['http://127.0.0.1:8080/status']])
        self.assertEqual(self.host.health()['status_urls'], ['http://127.0.0.1:8080/status'])

    def test_another_latex_port_is_followed(self):
        for latex_port, published, urls in [
            ('9090', [('0.0.0.0', '9090'), ('::', '9090')], ['http://127.0.0.1:9090/status']),
            ('127.0.0.1:8095', [('127.0.0.1', '8095')], ['http://127.0.0.1:8095/status']),
            ('[::1]:8095', [('::1', '8095')], ['http://[::1]:8095/status']),
        ]:
            with self.subTest(LATEX_PORT=latex_port):
                self.host.asked = []
                self.host.published = {'80/tcp': [{'HostIp': h, 'HostPort': p} for h, p in published]}
                healthy, _ = self.host.check()
                self.assertTrue(healthy)
                self.assertEqual(self.host.asked, [urls])

    def test_unpublished_or_missing_app_falls_back_to_the_default_url(self):
        self.host.published = {}
        self.host.check()
        self.host.missing.add(CONTAINERS[0])
        self.host.check()
        self.host.missing.clear()
        self.host.docker_down = True
        self.host.check()
        self.assertEqual(self.host.asked, [['http://127.0.0.1:8080/status']] * 3)

    def test_monitor_status_url_overrides_the_published_port(self):
        self.host.published = {'80/tcp': [{'HostIp': '', 'HostPort': '9090'}]}
        with patch.object(m, 'STATUS_URL', 'http://127.0.0.1:18149/status'):
            self.host.check()
        self.assertEqual(self.host.asked, [['http://127.0.0.1:18149/status']])

    def test_app_on_a_non_default_port_is_healthy_end_to_end(self):
        server = http.server.HTTPServer(('127.0.0.1', 0), Capture)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        Capture.status = 200
        self.host.published = {'80/tcp': [{'HostIp': '0.0.0.0', 'HostPort': str(server.server_port)}]}
        with patch.object(m, 'fetch_status', REAL_FETCH_STATUS):
            healthy, _ = self.host.check()
            self.assertTrue(healthy)
            self.assertEqual(self.host.health()['http_status'], 200)
            # The previous fixed URL finds nothing on 8080 here.
            self.host.published = {}
            with patch.object(m, 'DEFAULT_STATUS_URL', 'http://127.0.0.1:1/status'):
                self.host.check()
            self.assertIsNone(self.host.health()['http_status'])
            self.assertIn('HTTP status unavailable', self.host.health()['alerts'][0])

    def test_any_published_address_answering_200_is_healthy(self):
        server = http.server.HTTPServer(('127.0.0.1', 0), Capture)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        Capture.status = 200
        good = 'http://127.0.0.1:%d/status' % server.server_port
        self.assertEqual(REAL_FETCH_STATUS(['http://127.0.0.1:1/status', good]), 200)
        with self.assertRaises(OSError):
            REAL_FETCH_STATUS(['http://127.0.0.1:1/status'])


class Capture(http.server.BaseHTTPRequestHandler):
    received = []
    fail = 0
    status = 200

    def do_GET(self):
        self.send_response(Capture.status)
        self.end_headers()

    def do_POST(self):
        body = self.rfile.read(int(self.headers['Content-Length']))
        if Capture.fail:
            Capture.fail -= 1
            self.send_response(503)
            self.end_headers()
            return
        Capture.received.append((self.headers.get('Content-Type'), self.headers.get('Title'), body))
        self.send_response(200)
        self.end_headers()

    def log_message(self, *args):
        pass


class Delivery(MonitorCase):
    def setUp(self):
        super().setUp()
        Capture.received = []
        Capture.fail = 0
        Capture.status = 200
        self.server = http.server.HTTPServer(('127.0.0.1', 0), Capture)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.url = 'http://127.0.0.1:%d/hook/private-token' % self.server.server_port

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        super().tearDown()

    def outage(self, failing=3, passing=3):
        self.host.http = None
        for _ in range(failing):
            self.host.check()
        self.host.http = 200
        for _ in range(passing):
            self.host.check()

    def test_webhook_json_receives_alert_and_recovery_once(self):
        self.host.configure('ALERT_ENVIRONMENT="Institute staging"\nALERT_WEBHOOK_URL=%s\n' % self.url)
        self.outage()
        self.assertEqual(len(Capture.received), 2)
        texts = [json.loads(body)['text'] for _, _, body in Capture.received]
        self.assertTrue(texts[0].startswith('[Institute staging] ALERT: HTTP status unavailable'))
        self.assertTrue(texts[1].startswith('[Institute staging] RECOVERED'))
        self.assertEqual({ctype for ctype, _, _ in Capture.received}, {'application/json'})
        self.assertEqual(self.host.state()['outbox'], [])

    def test_webhook_text_format_sets_title(self):
        self.host.configure('ALERT_WEBHOOK_URL=%s\nALERT_WEBHOOK_FORMAT=text\n' % self.url)
        self.outage(failing=2, passing=0)
        [(ctype, title, body)] = Capture.received
        self.assertTrue(ctype.startswith('text/plain'))
        self.assertIn('ALERT: HTTP status unavailable', title)
        self.assertIn('app HTTP status: no response', body.decode())

    def test_failed_delivery_is_retried_in_order_without_leaking_url(self):
        self.host.configure('ALERT_WEBHOOK_URL=%s\n' % self.url)
        Capture.fail = 3
        self.host.http = None
        self.host.check()
        _, out = self.host.check()
        self.assertIn('Alert delivery via webhook failed, retrying next check: HTTP Error 503', out)
        self.assertNotIn('private-token', out)
        self.assertEqual(len(self.host.state()['outbox']), 1)
        self.host.http = 200
        self.host.check()
        self.host.check()
        # The recovery waits behind the undelivered alert.
        self.assertEqual(len(self.host.state()['outbox']), 2)
        self.assertEqual(Capture.received, [])
        self.host.check()
        texts = [json.loads(body)['text'] for _, _, body in Capture.received]
        self.assertEqual([t.split(': ', 1)[0].split('] ')[1] for t in texts], ['ALERT', 'RECOVERED'])
        self.assertEqual(self.host.state()['outbox'], [])
        failures = [e for e in self.host.events() if e.get('delivery') and not e['ok']]
        self.assertEqual(len(failures), 3)
        self.assertNotIn('private-token', json.dumps(self.host.events()))

    def test_command_receives_message_and_subject(self):
        out = self.host.root / 'command-output.txt'
        script = ('import os,sys; open(sys.argv[1],"a").write('
                  'os.environ["ALERT_KIND"]+"|"+os.environ["ALERT_SUBJECT"]+"|"+sys.stdin.read())')
        self.host.configure("ALERT_COMMAND=%s -c '%s' %s\n" % (sys.executable, script, out))
        self.outage()
        text = out.read_text()
        self.assertIn('alert|[IIT Mandi LaTeX on test-host] ALERT: HTTP status unavailable', text)
        self.assertIn('recovery|[IIT Mandi LaTeX on test-host] RECOVERED', text)
        self.assertIn('Reading at ', text)

    def test_one_failing_destination_does_not_resend_to_the_other(self):
        out = self.host.root / 'command-output.txt'
        self.host.configure('ALERT_WEBHOOK_URL=%s\nALERT_COMMAND=%s -c "import sys; open(%r, \'a\').write(sys.stdin.read()[:5])"\n'
                            % (self.url, sys.executable, str(out)))
        Capture.fail = 1
        self.host.http = None
        self.host.check()
        self.host.check()
        self.host.check()
        self.assertEqual(len(Capture.received), 1)
        self.assertEqual(out.read_text().count('New p'), 1)

    def test_command_timeout_does_not_print_the_command(self):
        self.host.configure('ALERT_COMMAND=%s -c "import time; time.sleep(5)" --token=SECRETTOKEN\n'
                            % sys.executable)
        self.host.http = None
        with patch.object(m, 'COMMAND_TIMEOUT', 0.5):
            self.host.check()
            _, out = self.host.check()
        self.assertIn('Alert delivery via command failed, retrying next check: timed out after 0.5 s', out)
        self.assertNotIn('SECRETTOKEN', out)
        self.assertNotIn('SECRETTOKEN', json.dumps(self.host.events()))
        self.assertNotIn('SECRETTOKEN', json.dumps(self.host.state()))

    def test_command_that_cannot_start_does_not_print_its_path(self):
        self.host.configure('ALERT_COMMAND=/nonexistent/secret-notifier --to someone\n')
        self.host.http = None
        self.host.check()
        _, out = self.host.check()
        self.assertIn('Alert delivery via command failed, retrying next check: '
                      'could not start: No such file or directory', out)
        self.assertNotIn('secret-notifier', out)
        self.assertNotIn('secret-notifier', json.dumps(self.host.events()))

    def test_app_error_status_is_reported_with_its_code(self):
        Capture.status = 503
        url = 'http://127.0.0.1:%d/status' % self.server.server_port
        with patch.object(m, 'fetch_status', REAL_FETCH_STATUS), patch.object(m, 'STATUS_URL', url):
            self.host.check()
            self.host.check()
        reading = self.host.health()
        self.assertEqual(reading['http_status'], 503)
        self.assertEqual(reading['alerts'], ['HTTP status unhealthy (503)'])
        [alert] = self.host.notices()
        self.assertIn('ALERT: HTTP status unhealthy (503)', alert['subject'])
        self.assertIn('app HTTP status: 503', alert['text'])

    def test_full_outbox_keeps_the_alert_and_drops_reminders(self):
        self.host.configure('ALERT_WEBHOOK_URL=%s\nALERT_REPEAT_HOURS=1\n' % self.url)
        Capture.fail = 10**6
        self.host.http = None
        with patch.object(m, 'OUTBOX_LIMIT', 3):
            for _ in range(2 + 5 * 12):
                self.host.check()
            self.assertEqual([e['kind'] for e in self.host.notices()], ['alert'] + ['reminder'] * 5)
            self.assertEqual([q['kind'] for q in self.host.state()['outbox']],
                             ['alert', 'reminder', 'reminder'])
            self.host.http = 200
            self.host.check()
            _, out = self.host.check()
            self.assertIn('Dropped undelivered notice', out)
            self.assertEqual([q['kind'] for q in self.host.state()['outbox']],
                             ['alert', 'reminder', 'recovery'])
            Capture.fail = 0
            self.host.check()
        texts = [json.loads(body)['text'] for _, _, body in Capture.received]
        self.assertEqual([t.split(': ', 1)[0].split('] ')[1] for t in texts],
                         ['ALERT', 'STILL FAILING', 'RECOVERED'])
        self.assertEqual(self.host.state()['outbox'], [])

    def test_test_alert_reports_each_destination(self):
        self.host.configure('ALERT_WEBHOOK_URL=%s\n' % self.url)
        ok, out = self.host.check(argv=['--test-alert'])
        self.assertTrue(ok)
        self.assertIn('Test alert delivered via webhook', out)
        [(_, _, body)] = Capture.received
        self.assertIn('TEST: alert delivery check', json.loads(body)['text'])
        self.assertFalse((self.host.root / 'operations/alert-state.json').exists())

        self.host.configure('ALERT_WEBHOOK_URL=http://127.0.0.1:9/closed/secret\n')
        ok, out = self.host.check(argv=['--test-alert'])
        self.assertFalse(ok)
        self.assertIn('Test alert via webhook failed', out)
        self.assertNotIn('secret', out)

        (self.host.root / 'operations/alert.env').unlink()
        ok, out = self.host.check(argv=['--test-alert'])
        self.assertFalse(ok)
        self.assertIn('No alert destination is configured', out)

    def test_misconfigured_command_does_not_stop_other_destinations(self):
        self.host.configure('ALERT_WEBHOOK_URL=%s\nALERT_COMMAND=notify "unterminated\n' % self.url)
        self.host.http = None
        self.host.check()
        healthy, out = self.host.check()
        self.assertFalse(healthy)
        self.assertIn('Alert destination command is misconfigured', out)
        self.assertEqual(len(Capture.received), 1)

    def test_config_problems_are_reported_without_values(self):
        self.host.configure('# comment\nALERT_WEBHOOK=https://example.invalid/secret\n'
                            'ALERT_AFTER_CHECKS=zero\nALERT_WEBHOOK_FORMAT=xml\n')
        (self.host.root / 'operations/alert.env').chmod(0o644)
        _, out = self.host.check()
        self.assertIn('line 2 ignored: not a known setting', out)
        self.assertIn('ALERT_AFTER_CHECKS must be a number', out)
        self.assertIn('ALERT_WEBHOOK_FORMAT must be json or text', out)
        self.assertIn('readable by other users', out)
        self.assertNotIn('secret', out)

    def test_non_finite_repeat_hours_falls_back_to_default(self):
        for bad in ('nan', 'inf', '-inf'):
            self.host.configure(f'ALERT_REPEAT_HOURS={bad}\n')
            config, problem = m.load_config(self.host.root / 'operations/alert.env')
            self.assertIsNone(problem)
            self.assertEqual(config['ALERT_REPEAT_HOURS'], 12.0)


class FailureResilience(MonitorCase):
    """Disk full, damaged logs, non-finite JSON and backward clock jumps."""

    def test_reading_takes_its_time_after_waiting_for_the_previous_run(self):
        real_flock = m.fcntl.flock

        def wait_for_previous_run(lock, operation):
            self.host.now += 300
            real_flock(lock, operation)

        with patch.object(m.fcntl, 'flock', side_effect=wait_for_previous_run), \
             patch.object(m.time, 'time', side_effect=lambda: self.host.now):
            self.assertTrue(m.run())
        self.assertEqual(self.host.health()['at'], self.host.now)
        self.assertEqual(self.host.state()['last_check'], self.host.now)

    def test_disk_full_writing_health_still_delivers_critical_alert(self):
        import errno
        server = http.server.HTTPServer(('127.0.0.1', 0), Capture)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        Capture.received = []
        Capture.fail = 0
        url = 'http://127.0.0.1:%d/hook/token' % server.server_port
        self.host.configure('ALERT_AFTER_CHECKS=1\nALERT_WEBHOOK_URL=%s\n' % url)
        self.host.free_gib = 10
        enospc = OSError(errno.ENOSPC, 'No space left on device')
        real_write = m.write_json
        real_open = Path.open
        def fail_write(path, value):
            if path.name in ('health.json', 'alert-state.json'):
                raise enospc
            return real_write(path, value)
        def fail_event_open(path_self, mode='r', *args, **kwargs):
            if path_self.name == 'alert-events.jsonl' and 'a' in mode:
                raise enospc
            return real_open(path_self, mode, *args, **kwargs)
        with patch.object(m, 'write_json', side_effect=fail_write), \
             patch.object(Path, 'open', autospec=True, side_effect=fail_event_open):
            healthy, out = self.host.check()
        self.assertFalse(healthy)
        self.assertIn('ALERT: disk critical', out)
        self.assertEqual(len(Capture.received), 1)
        self.assertIn('disk critical', json.loads(Capture.received[0][2])['text'])

    def test_corrupt_event_log_over_limit_does_not_block_delivery(self):
        server = http.server.HTTPServer(('127.0.0.1', 0), Capture)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        Capture.received = []
        Capture.fail = 0
        url = 'http://127.0.0.1:%d/hook/token' % server.server_port
        self.host.configure('ALERT_AFTER_CHECKS=1\nALERT_WEBHOOK_URL=%s\n' % url)
        events = self.host.root / 'operations/alert-events.jsonl'
        events.write_bytes(b'\xff\xfe' * 2500 + b'\n')
        self.host.http = None
        with patch.object(m, 'EVENTS_LIMIT_BYTES', 4000):
            self.host.check()
            self.host.check()
        self.assertEqual(len(Capture.received), 1)
        self.assertEqual(self.host.state()['outbox'], [])

    def test_event_log_error_in_deliver_does_not_skip_second_sink_or_resend(self):
        import errno
        server = http.server.HTTPServer(('127.0.0.1', 0), Capture)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        Capture.received = []
        Capture.fail = 0
        url = 'http://127.0.0.1:%d/hook/token' % server.server_port
        out_file = self.host.root / 'cmd.txt'
        self.host.configure('ALERT_AFTER_CHECKS=1\nALERT_WEBHOOK_URL=%s\n'
                            'ALERT_COMMAND=%s -c "import sys; open(%r, \'a\').write(sys.stdin.read())"\n'
                            % (url, sys.executable, str(out_file)))
        self.host.http = None
        enospc = OSError(errno.ENOSPC, 'No space left on device')
        real_open = Path.open
        def fail_event_open(path_self, mode='r', *args, **kwargs):
            if path_self.name == 'alert-events.jsonl' and 'a' in mode:
                raise enospc
            return real_open(path_self, mode, *args, **kwargs)
        with patch.object(Path, 'open', autospec=True, side_effect=fail_event_open):
            self.host.check()
            self.host.check()
        self.assertEqual(len(Capture.received), 1)
        self.assertEqual(out_file.read_text().count('New problems:'), 1)
        self.assertEqual(self.host.state()['outbox'], [])

    def test_non_finite_json_timestamps_are_rejected(self):
        snap = self.host.root / 'backups/scheduled/20261206T000000Z'
        for bad in ('NaN', 'Infinity', '-Infinity', '1e309', '-1e309'):
            with self.subTest(bad=bad):
                (self.host.root / 'backups/scheduled/last-success.json').write_text(
                    '{"created_at": %s, "snapshot": %s}' % (bad, json.dumps(str(snap))))
                (self.host.root / 'operations/last-restore-test.json').write_text(
                    '{"at": %s, "ok": true}' % bad)
                (self.host.root / 'operations/backup-attempt.json').write_text(
                    '{"at": %s, "state": "running"}' % bad)
                healthy, _ = self.host.check()
                self.assertFalse(healthy)
                health_text = (self.host.root / 'operations/health.json').read_text()
                json.loads(health_text, parse_constant=lambda t: (_ for _ in ()).throw(ValueError(t)))
                alerts = ' '.join(self.host.health()['alerts'])
                self.assertIn('backup', alerts)
                self.assertIn('restore', alerts)
                self.assertIn('backup job', alerts)

    def test_non_boolean_restore_ok_is_rejected(self):
        for bad in ('false', 1, [True]):
            with self.subTest(ok=bad):
                self.host.write('operations/last-restore-test.json', {'at': self.host.now, 'ok': bad})
                healthy, _ = self.host.check()
                self.assertFalse(healthy)
                self.assertIn('restore verification overdue or failed', self.host.health()['alerts'])

    def test_raw_hindi_event_log_trims_by_utf8_bytes(self):
        events = self.host.root / 'operations/alert-events.jsonl'
        line = json.dumps({'msg': 'अ' * 100}, ensure_ascii=False) + '\n'
        events.write_text(line * 20, encoding='utf-8')
        with patch.object(m, 'EVENTS_LIMIT_BYTES', 4000):
            m.record(self.host.root / 'operations', {'msg': 'नया'})
        self.assertLess(events.stat().st_size, 4000)

    def test_future_timestamps_and_unknown_job_state_alert(self):
        future = self.host.now + 2 * 86400
        snap = self.host.root / 'backups/scheduled/20261206T000000Z'
        self.host.write('backups/scheduled/last-success.json',
                        {'created_at': future, 'snapshot': str(snap)})
        self.host.write('operations/last-restore-test.json', {'at': future, 'ok': True})
        self.host.write('operations/backup-attempt.json', {'at': future, 'state': 'running'})
        self.host.write('operations/restore-attempt.json', {'at': self.host.now, 'state': 'weird'})
        healthy, _ = self.host.check()
        self.assertFalse(healthy)
        alerts = ' '.join(self.host.health()['alerts'])
        self.assertIn('future', alerts)
        self.assertIn('restore verification', alerts)
        self.assertIn('backup job', alerts)
        self.assertIn('restore job status unreadable', alerts)

    def test_string_non_finite_attempt_timestamp_is_rejected(self):
        for bad in ('NaN', 'Infinity', '-Infinity', '1e309', '', '   ', 'अ', '9' * 500, [], {}):
            with self.subTest(bad=bad):
                self.host.write('operations/backup-attempt.json', {'at': bad, 'state': 'running'})
                healthy, _ = self.host.check()
                self.assertFalse(healthy)
                self.assertIn('backup job status unreadable', self.host.health()['alerts'])

    def test_non_finite_string_disk_history_timestamps_are_ignored(self):
        state = {
            'disk_history': [
                ['-Infinity', 500.0],
                ['Infinity', 500.0],
                ['NaN', 500.0],
                ['1e309', 500.0],
                [self.host.now - 8 * 86400, 400.0],
            ]
        }
        rate = m.disk_use_per_day(state, self.host.now, 200.0)
        self.assertEqual(rate, 25.0)
        self.assertEqual(len(state['disk_history']), 2)

    def test_raw_hindi_event_log_trims_under_ascii_locale(self):
        events = self.host.root / 'operations/alert-events.jsonl'
        events.write_text((json.dumps({'msg': 'अ' * 100}, ensure_ascii=False) + '\n') * 20, encoding='utf-8')
        env = dict(os.environ, LC_ALL='C', PYTHONCOERCECLOCALE='0', PYTHONUTF8='0')
        script = (
            "import importlib.util\n"
            "from pathlib import Path\n"
            "from unittest.mock import patch\n"
            "spec = importlib.util.spec_from_file_location('m', %r)\n"
            "m = importlib.util.module_from_spec(spec)\n"
            "spec.loader.exec_module(m)\n"
            "with patch.object(m, 'EVENTS_LIMIT_BYTES', 4000):\n"
            "    m.record(Path(%r), {'msg': '\\u0928\\u092f\\u093e'})\n"
            % (str(Path(m.__file__)), str(self.host.root / 'operations'))
        )
        proc = subprocess.run([sys.executable, '-c', script], env=env,
                              capture_output=True, text=True, timeout=10)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertLess(events.stat().st_size, 4000)

    def test_reminder_resumes_after_backward_clock_jump(self):
        # Alert state recorded while the host clock was 30 days ahead.
        ahead = self.host.now + 30 * 86400
        self.host.write('operations/alert-state.json', {
            'problems': {
                'http': {
                    'since': ahead,
                    'last_failed': ahead,
                    'alerted_at': ahead,
                    'reminded_at': ahead,
                    'failures': 2,
                    'passes': 0,
                    'message': 'HTTP status unavailable',
                },
            },
            'outbox': [],
        })
        self.host.http = None
        # Clock corrected back to normal; reminder must arrive within ALERT_REPEAT_HOURS (12 h).
        for _ in range(1 + 12 * 12):
            self.host.check()
        kinds = [e['kind'] for e in self.host.notices()]
        self.assertEqual(kinds, ['reminder'])
        # Recovery duration must not be negative.
        self.host.http = 200
        self.host.check()
        self.host.check()
        recovery = self.host.notices()[-1]
        self.assertEqual(recovery['kind'], 'recovery')
        self.assertNotIn('failing for -', recovery['text'])


class TimedCheckSummary(MonitorCase):
    """Show the last post-update timed check result when one exists."""

    def setUp(self):
        super().setUp()
        Capture.received = []
        Capture.fail = 0
        Capture.status = 200
        self.server = http.server.HTTPServer(('127.0.0.1', 0), Capture)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.url = 'http://127.0.0.1:%d/hook/summary-token' % self.server.server_port

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        super().tearDown()

    def write_timed(self, **overrides):
        record = {
            'at': self.host.now - 300,
            'passed': True,
            'total_seconds': 5.2,
            'cleanup_ok': True,
            'interrupted': False,
            'steps': [{'step': 'compile', 'status': 'pass', 'seconds': 2.8}],
        }
        record.update(overrides)
        self.host.write('operations/last-timed-check.json', record)

    def test_summary_without_timed_check_omits_line(self):
        ok, out = self.host.check(argv=['--summary'])
        self.assertTrue(ok)
        self.assertIn('SUMMARY: healthy', out)
        self.assertNotIn('last timed check:', out)
        self.assertFalse((self.host.root / 'operations/alert-state.json').exists())

    def test_summary_shows_last_passing_timed_check_and_delivers(self):
        self.write_timed()
        self.host.configure('ALERT_WEBHOOK_URL=%s\n' % self.url)
        ok, out = self.host.check(argv=['--summary'])
        self.assertTrue(ok)
        self.assertIn('last timed check: PASS (5.2 s,', out)
        self.assertFalse((self.host.root / 'operations/alert-state.json').exists())
        [(_, _, body)] = Capture.received
        text = json.loads(body)['text']
        self.assertIn('SUMMARY: healthy', text)
        self.assertIn('last timed check: PASS (5.2 s,', text)

        healthy, _ = self.host.check()
        self.assertTrue(healthy)
        reading = self.host.health()
        self.assertEqual(reading['unread'], {})
        self.assertTrue(reading['last_timed_check']['passed'])
        self.assertEqual(reading['last_timed_check']['total_seconds'], 5.2)

    def test_summary_shows_last_failing_timed_check_without_failing_health(self):
        self.write_timed(
            passed=False,
            total_seconds=61.8,
            interrupted=True,
            cleanup_ok=False,
            steps=[
                {'step': 'compile', 'status': 'fail', 'seconds': 60.0},
                {'step': 'जाँच\n' + 'अ' * 60, 'status': 'fail', 'seconds': 0.2},
                {'step': '   ', 'status': 'fail', 'seconds': 0.1},
                {'step': 123, 'status': 'fail', 'seconds': 0.1},
            ],
        )
        healthy, _ = self.host.check()
        self.assertTrue(healthy)
        self.assertEqual(self.host.health()['alerts'], [])
        trimmed = self.host.health()['last_timed_check']['failed_steps']
        self.assertEqual(trimmed[0], 'compile')
        self.assertEqual(len(trimmed[1]), 40)
        self.assertNotIn('\n', trimmed[1])
        self.assertEqual(len(trimmed), 2)
        ok, out = self.host.check(argv=['--summary'])
        self.assertTrue(ok)
        self.assertIn('last timed check: FAIL (61.8 s,', out)
        self.assertIn('interrupted', out)
        self.assertIn('failed: compile, जाँच ', out)
        self.assertIn('cleanup failed', out)

    def test_summary_reports_open_problems(self):
        self.write_timed()
        self.host.write('operations/alert-state.json', {
            'problems': {
                'http': {
                    'since': self.host.now - 900,
                    'last_failed': self.host.now - 300,
                    'alerted_at': self.host.now - 600,
                    'failures': 3,
                    'passes': 0,
                    'message': 'HTTP status unavailable',
                },
            },
            'outbox': [],
        })
        ok, out = self.host.check(argv=['--summary'])
        self.assertTrue(ok)
        self.assertIn('Still failing:', out)
        self.assertIn('HTTP status unavailable', out)
        self.assertIn('last timed check: PASS (5.2 s,', out)

    def test_summary_returns_false_when_configured_sink_fails(self):
        self.host.configure('ALERT_WEBHOOK_URL=http://127.0.0.1:9/closed/summary-secret\n')
        ok, out = self.host.check(argv=['--summary'])
        self.assertFalse(ok)
        self.assertIn('Summary via webhook failed', out)
        self.assertNotIn('summary-secret', out)

    def test_corrupt_empty_or_partial_timed_check_is_unread_not_fatal(self):
        path = self.host.root / 'operations/last-timed-check.json'
        cases = (
            b'',
            b'{"at": 1796600000, "pas',
            b'\xff\xfe\x00',
            b'[]',
            json.dumps({'at': self.host.now, 'passed': 'yes', 'total_seconds': 1.0}).encode(),
            b'{"at": NaN, "passed": true, "total_seconds": 1.0}',
            json.dumps({'at': 1e30, 'passed': True, 'total_seconds': 1.0}).encode(),
            json.dumps({'at': True, 'passed': True, 'total_seconds': 1.0}).encode(),
            json.dumps({'at': self.host.now, 'passed': True, 'total_seconds': -1.0}).encode(),
            json.dumps({'at': self.host.now, 'passed': True, 'total_seconds': 1.0, 'cleanup_ok': 'no'}).encode(),
            json.dumps({'at': self.host.now, 'passed': 1, 'total_seconds': 1.0}).encode(),
            json.dumps({'at': self.host.now, 'passed': True, 'total_seconds': 1.0, 'interrupted': 0}).encode(),
            b'{"at": ' + str(10**400).encode() + b', "passed": true, "total_seconds": 1.0}',
            b'{"at": 1796600000, "passed": true, "total_seconds": ' + str(10**400).encode() + b'}',
        )
        for raw in cases:
            with self.subTest(raw=raw):
                path.write_bytes(raw)
                healthy, _ = self.host.check()
                self.assertTrue(healthy)
                reading = self.host.health()
                self.assertIsNone(reading['last_timed_check'])
                self.assertIn('timed-check', reading['unread'])


if __name__ == '__main__':
    unittest.main()
