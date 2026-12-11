import http.server
import importlib.util
import io
import json
import os
from contextlib import redirect_stdout
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import types
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('monitor', Path(__file__).with_name('monitor.py'))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
REAL_FETCH_STATUS = m.fetch_status
REAL_INSPECT_CONTAINERS = m.inspect_containers
REAL_PROBE_APP = m.probe_app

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
        # What APP_PROBE reports from inside the app container.
        self.directories = {'test directory': True}
        self.rejected = 0
        self.probe_error = None
        self.probed = 0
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

    def probe(self, container):
        self.probed += 1
        if self.probe_error:
            raise RuntimeError(self.probe_error)
        return {'directories': [
            {'name': name, 'address': 'ldap:389', 'ok': ok, 'seconds': 0.01 if ok else 5.0,
             **({} if ok else {'error': 'TimeoutError: no answer within 5 s'})}
            for name, ok in self.directories.items()],
            'compile_queue_rejected': self.rejected, 'metrics_error': None}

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
            patch.object(m, 'probe_app', side_effect=self.host.probe),
            patch.object(m.shutil, 'disk_usage', return_value=types.SimpleNamespace(
                total=1000 * 1024**3, used=400 * 1024**3, free=600 * 1024**3)),
            patch.object(m, 'read_meminfo', return_value={'MemTotal': 100, 'MemAvailable': 60}),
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


class BackupStore(MonitorCase):
    """#160: the published snapshot, kept failed attempts and future-dated snapshots."""

    def test_deleted_published_snapshot_is_reported(self):
        (self.host.root / 'backups/scheduled/20261206T000000Z/manifest.json').unlink()
        healthy, _ = self.host.check()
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


class DirectoryAndCompileQueue(MonitorCase):
    """#138 G5: a hung login directory and a full compile queue alert."""

    def test_directory_not_answering_alerts_and_recovers(self):
        self.host.check()
        self.assertEqual(self.host.health()['directories'], {'test directory': 'answering (0.0 s)'})
        self.host.directories['test directory'] = False
        self.host.check()
        healthy, _ = self.host.check()
        self.assertFalse(healthy)
        reading = self.host.health()
        self.assertEqual(reading['directories'], {'test directory': 'not answering'})
        self.assertEqual(reading['http_status'], 200)
        [alert] = self.host.notices()
        self.assertEqual(alert['new'], ['directory:test directory'])
        self.assertIn('the test directory at ldap:389 is not answering sign-in requests', alert['text'])
        self.assertIn('  test directory: not answering', alert['text'])
        self.host.directories['test directory'] = True
        self.host.check()
        self.host.check()
        self.assertEqual([e['kind'] for e in self.host.notices()], ['alert', 'recovery'])

    def test_campus_directory_is_its_own_problem(self):
        self.host.directories['campus directory'] = False
        self.host.check()
        self.host.check()
        [alert] = self.host.notices()
        self.assertEqual(alert['new'], ['directory:campus directory'])
        self.assertEqual(self.host.health()['directories'],
                         {'test directory': 'answering (0.0 s)', 'campus directory': 'not answering'})

    def test_rejected_compiles_alert_and_recover(self):
        self.host.rejected = 4
        self.host.check()
        # The first reading is a baseline, whatever the counter says.
        self.assertNotIn('compile_queue_rejected_since_last_check', self.host.health())
        self.assertTrue(self.host.health()['healthy'])
        self.host.rejected = 5
        self.host.check()
        self.host.rejected = 9
        healthy, _ = self.host.check()
        self.assertFalse(healthy)
        reading = self.host.health()
        self.assertEqual(reading['compile_queue_rejected_since_last_check'], 4)
        self.assertEqual(reading['alerts'], [
            '4 compiles rejected since the last check: every compile slot stayed busy past the longest wait'])
        [alert] = self.host.notices()
        self.assertEqual(alert['new'], ['compile-queue'])
        self.assertIn('  compiles rejected since the last check: 4', alert['text'])
        self.host.check()
        self.host.check()
        self.assertEqual(self.host.health()['compile_queue_rejected_since_last_check'], 0)
        self.assertEqual([e['kind'] for e in self.host.notices()], ['alert', 'recovery'])

    def test_one_rejection_in_one_check_does_not_alert(self):
        self.host.check()
        self.host.rejected = 1
        healthy, _ = self.host.check()
        self.assertFalse(healthy)
        self.assertEqual(self.host.health()['alerts'],
                         ['1 compile rejected since the last check: every compile slot stayed busy '
                          'past the longest wait'])
        self.host.check()
        self.host.check()
        self.assertEqual(self.host.notices(), [])

    def test_counter_starting_again_after_an_app_restart(self):
        self.host.rejected = 10
        self.host.check()
        self.host.rejected = 2
        self.host.check()
        self.assertEqual(self.host.health()['compile_queue_rejected_since_last_check'], 2)
        self.host.check()
        self.assertEqual(self.host.health()['compile_queue_rejected_since_last_check'], 0)

    def test_probe_skipped_while_the_app_is_down(self):
        self.host.stopped.add('iitmandi-latex')
        self.host.check()
        self.assertEqual(self.host.probed, 0)
        self.assertEqual(self.host.health()['alerts'], ['iitmandi-latex is not healthy (exited)'])
        self.host.stopped.clear()
        self.host.check()
        self.assertEqual(self.host.probed, 1)

    def test_probe_failure_is_a_problem(self):
        self.host.probe_error = 'OCI runtime exec failed: exec: "python3": executable file not found'
        self.host.check()
        self.host.check()
        [alert] = self.host.notices()
        self.assertEqual(alert['new'], ['app-probe'])
        self.assertIn('checks inside the app container failed: OCI runtime exec failed', alert['text'])

    def test_probe_runs_in_the_app_container_as_the_app_user(self):
        answer = subprocess.CompletedProcess(['docker'], 0, stdout=json.dumps(
            {'directories': [], 'compile_queue_rejected': 0, 'metrics_error': None}) + '\n', stderr='')
        with patch.object(m.subprocess, 'run', return_value=answer) as run:
            self.assertEqual(REAL_PROBE_APP('iitmandi-latex')['compile_queue_rejected'], 0)
        self.assertEqual(run.call_args[0][0],
                         ['docker', 'exec', '-i', '--user', 'www-data', 'iitmandi-latex', 'python3', '-'])
        self.assertEqual(run.call_args[1]['input'], m.APP_PROBE)
        failed = subprocess.CompletedProcess(['docker'], 1, stdout='', stderr='Error: No such container\n')
        with patch.object(m.subprocess, 'run', return_value=failed):
            with self.assertRaisesRegex(RuntimeError, 'No such container'):
                REAL_PROBE_APP('iitmandi-latex')


def bind_response(code):
    """An LDAP BindResponse to message 1 with the given result code."""
    result = bytes([0x0a, 0x01, code, 0x04, 0x00, 0x04, 0x00])
    message = bytes([0x02, 0x01, 0x01, 0x61, len(result)]) + result
    return bytes([0x30, len(message)]) + message


class FakeDirectory:
    """A TCP server that answers, hangs or talks nonsense, optionally over TLS."""

    def __init__(self, mode, context=None):
        import socket as socketlib
        self.mode, self.context, self.received = mode, context, b''
        self.server = socketlib.socket()
        self.server.bind(('127.0.0.1', 0))
        self.server.listen(1)
        self.port = self.server.getsockname()[1]
        self.done = threading.Event()
        threading.Thread(target=self.serve, daemon=True).start()

    def serve(self):
        try:
            conn, _ = self.server.accept()
        except OSError:
            return
        try:
            if self.context:
                conn = self.context.wrap_socket(conn, server_side=True)
            conn.settimeout(5)
            self.received = conn.recv(64)
            if self.mode == 'answer':
                reply = bind_response(0x35)  # unwillingToPerform: an anonymous bind refused
                conn.sendall(reply[:3])  # in two parts, as a slow network might
                time.sleep(0.2)
                conn.sendall(reply[3:])
            elif self.mode == 'long-length':
                reply = bind_response(0x00)
                conn.sendall(bytes([0x30, 0x81]) + reply[1:])
            elif self.mode == 'nonsense':
                conn.sendall(b'HTTP/1.1 400 Bad Request\r\n\r\n')
            elif self.mode == 'hang':
                self.done.wait(10)
        except OSError:
            pass
        finally:
            conn.close()

    def close(self):
        self.done.set()
        self.server.close()


class AppProbeScript(unittest.TestCase):
    """The script monitor.py runs inside the app container, run here directly."""

    def probe(self, **env):
        clean = {k: v for k, v in os.environ.items() if not k.startswith(('OVERLEAF_', 'MONITOR_'))}
        clean.update({'MONITOR_PROBE_TIMEOUT': '1', 'MONITOR_PROBE_METRICS_URL': 'http://127.0.0.1:1/metrics'})
        clean.update(env)
        r = subprocess.run([sys.executable, '-'], input=m.APP_PROBE, capture_output=True,
                           text=True, env=clean, timeout=30)
        self.assertEqual(r.returncode, 0, r.stderr)
        return json.loads(r.stdout)

    def directory(self, mode, **env):
        fake = FakeDirectory(mode)
        self.addCleanup(fake.close)
        result = self.probe(OVERLEAF_LDAP_URL='ldap://127.0.0.1:%d' % fake.port, **env)
        [found] = result['directories']
        return found, fake

    def test_a_directory_that_refuses_the_bind_is_answering(self):
        found, fake = self.directory('answer')
        self.assertEqual(fake.received, bytes.fromhex('300c020101600702010304008000'))
        self.assertTrue(found['ok'])
        self.assertEqual(found['result_code'], 0x35)
        self.assertEqual(found['name'], 'test directory')
        self.assertEqual(found['address'], '127.0.0.1:%d' % fake.port)

    def test_long_form_length(self):
        found, _ = self.directory('long-length')
        self.assertTrue(found['ok'])
        self.assertEqual(found['result_code'], 0)

    def test_a_hung_directory_is_not_answering(self):
        found, _ = self.directory('hang')
        self.assertFalse(found['ok'])
        self.assertIn('TimeoutError', found['error'])
        self.assertLess(found['seconds'], 3)

    def test_something_else_on_the_port_is_not_a_directory(self):
        found, _ = self.directory('nonsense')
        self.assertFalse(found['ok'])
        self.assertIn('not an LDAP message', found['error'])

    def test_a_closed_port_is_not_answering(self):
        import socket as socketlib
        with socketlib.socket() as unused:
            unused.bind(('127.0.0.1', 0))
            port = unused.getsockname()[1]
        result = self.probe(OVERLEAF_LDAP_URL='ldap://127.0.0.1:%d' % port)
        [found] = result['directories']
        self.assertFalse(found['ok'])
        self.assertIn('ConnectionRefusedError', found['error'])

    def test_no_directory_configured(self):
        self.assertEqual(self.probe()['directories'], [])

    def test_the_campus_directory_is_checked_too(self):
        test_dir, campus = FakeDirectory('answer'), FakeDirectory('hang')
        self.addCleanup(test_dir.close)
        self.addCleanup(campus.close)
        result = self.probe(OVERLEAF_LDAP_URL='ldap://127.0.0.1:%d' % test_dir.port,
                            OVERLEAF_CAMPUS_LDAP_URL='ldap://127.0.0.1:%d' % campus.port)
        self.assertEqual([(d['name'], d['ok']) for d in result['directories']],
                         [('test directory', True), ('campus directory', False)])

    @unittest.skipUnless(shutil.which('openssl'), 'needs openssl to make a certificate')
    def test_ldaps_follows_the_app_certificate_settings(self):
        import ssl
        tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, tmp, ignore_errors=True)
        subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
                        '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost',
                        '-keyout', str(tmp / 'key.pem'), '-out', str(tmp / 'cert.pem')],
                       check=True, capture_output=True)
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(tmp / 'cert.pem', tmp / 'key.pem')

        def run(**env):
            fake = FakeDirectory('answer', context)
            self.addCleanup(fake.close)
            return self.probe(OVERLEAF_LDAP_URL='ldaps://localhost:%d' % fake.port, **env)['directories'][0]

        untrusted = run()
        self.assertFalse(untrusted['ok'])
        self.assertIn('CERTIFICATE_VERIFY_FAILED', untrusted['error'])
        self.assertTrue(run(OVERLEAF_LDAP_TLS_OPTS_CA_PATH=str(tmp / 'cert.pem'))['ok'])
        self.assertTrue(run(OVERLEAF_LDAP_TLS_OPTS_CA_PATH=json.dumps([str(tmp / 'cert.pem')]))['ok'])
        self.assertTrue(run(OVERLEAF_LDAP_TLS_OPTS_REJECT_UNAUTH='false')['ok'])

    def test_rejected_compiles_are_read_from_the_metrics(self):
        text = '\n'.join([
            '# HELP compile_queue_rejected compile_queue_rejected',
            '# TYPE compile_queue_rejected counter',
            'compile_queue_rejected{app="web",host="h",reason="timeout"} 3',
            'compile_queue_rejected{app="web",host="h",reason="full"} 2',
            'compile_queue_rejected_seconds 99',
            'capacity_compile_outcome{outcome="ok"} 40',
        ]) + '\n'

        class Metrics(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                body = text.encode()
                self.send_response(200)
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *args):
                pass

        server = http.server.HTTPServer(('127.0.0.1', 0), Metrics)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        result = self.probe(MONITOR_PROBE_METRICS_URL='http://127.0.0.1:%d/metrics' % server.server_port)
        self.assertEqual(result['compile_queue_rejected'], 5)
        self.assertIsNone(result['metrics_error'])

    def test_unreachable_metrics_give_no_count(self):
        result = self.probe()
        self.assertIsNone(result['compile_queue_rejected'])
        self.assertIn('URLError', result['metrics_error'])


if __name__ == '__main__':
    unittest.main()
