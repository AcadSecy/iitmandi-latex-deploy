import datetime as dt
import errno
import importlib.util
import hashlib
import io
import json
import os
from pathlib import Path
import pwd
import tarfile
import tempfile
import time
import types
import unittest
from unittest.mock import patch

spec=importlib.util.spec_from_file_location('backup',Path(__file__).with_name('backup.py'))
b=importlib.util.module_from_spec(spec)
spec.loader.exec_module(b)

restore_spec = importlib.util.spec_from_file_location(
    'verify_backup', Path(__file__).with_name('verify-backup.py')
)
restore = importlib.util.module_from_spec(restore_spec)
restore_spec.loader.exec_module(restore)

monitor_spec = importlib.util.spec_from_file_location('monitor', Path(__file__).with_name('monitor.py'))
monitor = importlib.util.module_from_spec(monitor_spec)
monitor_spec.loader.exec_module(monitor)

class SnapshotSafety(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        root=Path(self.tmp.name)
        (root/'deploy').mkdir()
        (root/'compose').mkdir()
        (root/'compose/secrets.env').write_text('private-config')
        self.calls=[]
        def ok_run(*a, **k):
            self.calls.append(a)
            return types.SimpleNamespace(stdout='OK\n', stderr='')
        self.patches=[patch.object(b,'ROOT',root),patch.object(b,'STORE',root/'backups'),
            patch.object(b.shutil,'disk_usage',return_value=types.SimpleNamespace(free=100*1024**3)),
            patch.object(b.sp,'check_output',return_value='tested-image\n'),
            patch.object(b.sp,'Popen',return_value=types.SimpleNamespace(pid=12345,poll=lambda:None)),
            patch.object(b.os,'killpg'),
            patch.object(b,'run',side_effect=ok_run)]
        for p in self.patches:p.start()
    def tearDown(self):
        for p in reversed(self.patches):p.stop()
        self.tmp.cleanup()
    def test_hashes_work_on_python_310_and_detect_changes(self):
        sample = Path(self.tmp.name)/'example.bin'
        payload = b'abcd' * (1024 * 300 + 7)
        sample.write_bytes(payload)
        expected = hashlib.sha256(payload).hexdigest()
        self.assertEqual(b.sha256_file(sample), expected)
        self.assertEqual(restore.sha256_file(sample), expected)
        sample.write_bytes(payload + b'corrupted')
        self.assertNotEqual(b.sha256_file(sample), expected)
        self.assertNotEqual(restore.sha256_file(sample), expected)

    def test_capture_failure_resumes_app_and_never_publishes_success(self):
        with patch.object(b,'capture',side_effect=RuntimeError('simulated dump failure')):
            with self.assertRaisesRegex(RuntimeError,'simulated'):
                b.main()
        self.assertIn(('docker','pause',b.APP),self.calls)
        self.assertIn(('docker','unpause',b.APP),self.calls)
        self.assertFalse((b.STORE/'last-success.json').exists())
        self.assertFalse(list(b.STORE.glob('*/manifest.json')))
    def test_failed_unpause_does_not_disarm_independent_watchdog(self):
        # A transient Docker failure must not cancel the only remaining
        # safeguard against leaving the live application paused.
        def fail_unpause(*args, **kwargs):
            self.calls.append(args)
            if args == ('docker', 'unpause', b.APP):
                raise RuntimeError('simulated Docker unpause failure')
            return types.SimpleNamespace(stdout='OK\n', stderr='')
        with patch.object(b, 'run', side_effect=fail_unpause):
            with patch.object(b, 'capture', side_effect=RuntimeError('simulated dump failure')):
                with self.assertRaisesRegex(RuntimeError, 'unpause failure'):
                    b.main()
        self.assertIn(('docker', 'pause', b.APP), self.calls)
        self.assertIn(('docker', 'unpause', b.APP), self.calls)
        b.os.killpg.assert_not_called()
        self.assertFalse((b.STORE/'last-success.json').exists())

    def test_failed_pause_still_attempts_unpause(self):
        # Docker can time out after actually pausing the container.
        def fail_pause(*args, **kwargs):
            self.calls.append(args)
            if args == ('docker', 'pause', b.APP):
                raise RuntimeError('simulated pause timeout')
            return types.SimpleNamespace(stdout='OK\n', stderr='')
        with patch.object(b, 'run', side_effect=fail_pause):
            with self.assertRaisesRegex(RuntimeError, 'pause timeout'):
                b.main()
        self.assertIn(('docker', 'unpause', b.APP), self.calls)
        b.os.killpg.assert_called_once()
        self.assertFalse((b.STORE/'last-success.json').exists())

    def test_failed_backup_keeps_the_lock_until_its_watchdog_exits(self):
        inherited = []

        def watchdog(args, **kwargs):
            for fd in kwargs.get('pass_fds', ()):
                duplicate = os.dup(fd)
                inherited.append(duplicate)
                self.addCleanup(os.close, duplicate)
            return types.SimpleNamespace(pid=12345, poll=lambda: None)

        def run(*args, **kwargs):
            self.calls.append(args)
            if args[1] == 'unpause':
                raise RuntimeError('Docker unavailable')

        with patch.object(b.sp, 'Popen', side_effect=watchdog), \
             patch.object(b, 'capture', side_effect=RuntimeError('capture failed')), \
             patch.object(b, 'run', side_effect=run), \
             self.assertRaisesRegex(RuntimeError, 'Docker unavailable'):
            b.main()
        self.assertEqual(self.calls, [('docker', 'pause', b.APP), ('docker', 'unpause', b.APP)])
        with (b.ROOT/'deploy/lock').open('a') as next_run:
            with self.assertRaises(BlockingIOError):
                b.fcntl.flock(next_run, b.fcntl.LOCK_EX | b.fcntl.LOCK_NB)
        self.assertEqual(len(inherited), 1)

    def test_success_includes_redis_and_config_without_copying_live_mongo_files(self):
        commands=[]
        def capture(path,*cmd):
            commands.append(cmd)
            path.write_bytes(b'backup-bytes')
        with patch.object(b,'capture',side_effect=capture):
            b.main()
        self.assertTrue((b.STORE/'last-success.json').exists())
        self.assertTrue(any('/data/dump.rdb' in cmd for cmd in commands))
        dump=next(cmd for cmd in commands if 'mongodump' in cmd)
        self.assertIn('--oplog',dump)
        self.assertIn(('docker','unpause',b.APP),self.calls)

    def test_pause_and_unpause_suppress_stdout_and_watchdog_uses_app_name(self):
        recorded = []
        watchdogs = []
        def record_run(*args, **kwargs):
            recorded.append((args, kwargs))
            return types.SimpleNamespace(stdout='OK\n', stderr='')
        def record_popen(args, **kwargs):
            watchdogs.append(args)
            return types.SimpleNamespace(pid=12345, poll=lambda: None)
        out = io.StringIO()
        with patch.object(b, 'APP', 'custom-app-name'), \
             patch.object(b, 'run', side_effect=record_run), \
             patch.object(b.sp, 'Popen', side_effect=record_popen), \
             patch.object(b, 'capture', side_effect=self.fake_capture), \
             patch('sys.stdout', out):
            b.main()
        pause_kw = next(kw for args, kw in recorded if args == ('docker', 'pause', 'custom-app-name'))
        unpause_kw = next(kw for args, kw in recorded if args == ('docker', 'unpause', 'custom-app-name'))
        self.assertEqual(pause_kw.get('stdout'), b.sp.DEVNULL)
        self.assertEqual(unpause_kw.get('stdout'), b.sp.DEVNULL)
        self.assertEqual(watchdogs[0][-1], 'custom-app-name')
        self.assertNotIn('iitmandi-latex', watchdogs[0][2])
        parsed = json.loads(out.getvalue())
        self.assertEqual(parsed['image'], 'tested-image')

    def fake_capture(self, path, *cmd):
        path.write_bytes(b'backup-bytes')

    def seed(self, days, prefix_time=None):
        """Completed snapshots as earlier runs left them, `days` ago."""
        names = []
        for age in days:
            when = (prefix_time or dt.datetime.now(dt.timezone.utc)) - dt.timedelta(days=age)
            snap = b.STORE/when.strftime('%Y%m%dT%H%M%SZ')
            snap.mkdir(parents=True)
            (snap/'mongo.archive.gz').write_bytes(b'old-dump')
            digest = hashlib.sha256(b'old-dump').hexdigest()
            (snap/'manifest.json').write_text(json.dumps({'created_at': when.timestamp(),
                                                         'sha256': {'mongo.archive.gz': digest}}))
            names.append(snap.name)
        newest = b.STORE/max(names)
        b.write_json(b.STORE/'last-success.json',
                     json.loads((newest/'manifest.json').read_text()) | {'snapshot': str(newest)})
        return sorted(names)

    def snapshots(self):
        return sorted(p.name for p in b.STORE.iterdir() if b.STAMP.fullmatch(p.name))

    def assert_last_success_readable(self):
        info = json.loads((b.STORE/'last-success.json').read_text())
        snap = Path(info['snapshot'])
        for name, digest in info['sha256'].items():
            self.assertEqual(b.sha256_file(snap/name), digest)
        return snap

    def test_failed_attempt_keeps_last_success_and_the_retention_set(self):
        seeded = self.seed(range(16, 0, -1))
        before = (b.STORE/'last-success.json').read_text()
        def dump_fails(path, *cmd):
            if 'mongodump' in cmd:
                raise RuntimeError('simulated dump failure')
            self.fake_capture(path, *cmd)
        with patch.object(b, 'capture', side_effect=dump_fails):
            with self.assertRaisesRegex(RuntimeError, 'simulated'):
                b.main()
        # Nothing is published or rotated by a failed attempt.
        self.assertEqual((b.STORE/'last-success.json').read_text(), before)
        self.assertEqual(self.snapshots(), seeded)
        self.assertEqual(self.assert_last_success_readable().name, seeded[-1])
        partial, = b.STORE.glob('*.partial')
        failure = json.loads((partial/'failure.json').read_text())
        self.assertIn('simulated dump failure', failure['error'])
        self.assertEqual(failure['files'], {'counts.json': len(b'backup-bytes')})
        self.assertFalse((partial/'manifest.json').exists())
        # The retry is the next night's run.
        partial = partial.rename(b.STORE/'20000101T000000Z.partial')

        with patch.object(b, 'capture', side_effect=self.fake_capture), patch('builtins.print'):
            b.main()
        kept = self.snapshots()
        self.assertEqual(len(kept), b.KEEP)
        self.assertEqual(kept[:-1], seeded[-(b.KEEP - 1):])
        self.assertEqual(self.assert_last_success_readable().name, kept[-1])
        self.assertTrue(partial.is_dir(), 'failed attempts stay for review')
        self.assertFalse((b.STORE/'last-success.json.tmp').exists())

    def test_disk_full_flushing_archive_keeps_the_previous_backup(self):
        seeded = self.seed(range(16, 0, -1))
        before = (b.STORE/'last-success.json').read_bytes()
        real_fsync = os.fsync

        def flush(fd):
            inode = os.fstat(fd).st_ino
            if any(path.stat().st_ino == inode for path in b.STORE.glob('*.partial/mongo.archive.gz')):
                raise OSError(errno.ENOSPC, 'no space for the archive')
            real_fsync(fd)

        with patch.object(b, 'capture', side_effect=self.fake_capture), \
             patch.object(b.os, 'fsync', side_effect=flush), \
             self.assertRaisesRegex(OSError, 'no space for the archive'):
            b.main()
        self.assertEqual((b.STORE/'last-success.json').read_bytes(), before)
        self.assertEqual(self.snapshots(), seeded)
        self.assertIn(('docker', 'unpause', b.APP), self.calls)

    def test_freeze_time_excludes_hashing_after_unpause(self):
        now = 0
        sha256_file = b.sha256_file

        def hash_file(path):
            nonlocal now
            self.assertIn(('docker', 'unpause', b.APP), self.calls)
            now += 60
            return sha256_file(path)

        with patch.object(b, 'capture', side_effect=self.fake_capture), \
             patch.object(b.time, 'monotonic', side_effect=lambda: now), \
             patch.object(b, 'sha256_file', side_effect=hash_file), patch('builtins.print'):
            b.main()
        manifest = json.loads((b.STORE/'last-success.json').read_text())
        self.assertEqual(manifest['freeze_seconds'], 0)

    def clock(self, when):
        """backup.py's UTC clock reads `when`."""
        class Clock(dt.datetime):
            @classmethod
            def now(cls, tz=None):
                return when
        return patch.object(b, 'dt', types.SimpleNamespace(datetime=Clock, timezone=dt.timezone))

    def test_snapshots_named_in_the_future_do_not_crowd_out_real_ones(self):
        # Sixteen real nightly snapshots, then thirteen taken while the clock was
        # 400 days ahead, then a week of nightly runs with the clock right again.
        today = dt.datetime.now(dt.timezone.utc).replace(microsecond=0)
        first_night = today - dt.timedelta(days=7)
        real = self.seed(range(16, 0, -1), prefix_time=first_night)
        future = self.seed(range(13, 0, -1), prefix_time=today + dt.timedelta(days=400))
        untouched = {name: (b.STORE/name/'manifest.json').read_text() for name in future}
        for night in range(7):
            when = first_night + dt.timedelta(days=night)
            with self.clock(when), patch.object(b, 'capture', side_effect=self.fake_capture), \
                 patch('builtins.print'):
                b.main()
            real.append(when.strftime('%Y%m%dT%H%M%SZ'))
            published = self.assert_last_success_readable()
            self.assertEqual(published.name, real[-1])
            kept = [name for name in self.snapshots() if name not in untouched]
            self.assertEqual(kept, real[-b.KEEP:], f'night {night + 1}')
            self.assertEqual({name: (b.STORE/name/'manifest.json').read_text() for name in future}, untouched)
        data = {}
        issues = monitor.backup_issues(b.STORE, data)
        self.assertIn(f'13 backup snapshot(s) in {b.STORE} are dated in the future; '
                      'rotation keeps them until they are reviewed', issues)
        self.assertEqual(data['future_backup_snapshots'], future)

    def test_rotation_leaves_directories_it_did_not_create(self):
        self.seed(range(20, 0, -1))
        for name in ('before-upgrade', '20261101T000000Z.partial'):
            (b.STORE/name).mkdir()
            (b.STORE/name/'manifest.json').write_text('{}')
        with patch.object(b, 'capture', side_effect=self.fake_capture), patch('builtins.print'):
            b.main()
        self.assertEqual(len(self.snapshots()), b.KEEP)
        self.assertTrue((b.STORE/'before-upgrade/manifest.json').exists())
        self.assertTrue((b.STORE/'20261101T000000Z.partial/manifest.json').exists())

    def test_monitor_flags_missing_snapshot_and_failed_attempts(self):
        store = b.STORE
        store.mkdir(parents=True)
        snap = store/'20261206T214501Z'
        snap.mkdir()
        (snap/'manifest.json').write_text('{}')
        (store/'last-success.json').write_text(json.dumps({'created_at': time.time(), 'snapshot': str(snap)}))
        data = {}
        self.assertEqual(monitor.backup_issues(store, data), [])
        (store/'20261207T214501Z.partial').mkdir()
        (snap/'manifest.json').unlink()
        issues = monitor.backup_issues(store, data)
        self.assertIn('last successful backup snapshot is missing', issues)
        self.assertTrue(any('1 failed backup attempt' in issue for issue in issues))
        self.assertEqual(data['failed_backup_attempts'], ['20261207T214501Z.partial'])

    def test_backward_wall_clock_jump_still_rejects_expired_freeze_window(self):
        wall = iter([1000.0, 940.0, 940.0, 940.0, 940.0])
        mono = iter([0.0, 100.0, 395.0, 395.0, 395.0])
        with patch.object(b.time, 'time', side_effect=lambda: next(wall, 940.0)), \
             patch.object(b.time, 'monotonic', side_effect=lambda: next(mono, 395.0)), \
             patch.object(b, 'capture', side_effect=self.fake_capture):
            with self.assertRaisesRegex(RuntimeError, 'safe freeze window'):
                b.main()
        self.assertFalse((b.STORE/'last-success.json').exists())

    def test_forward_wall_clock_jump_does_not_abort_fast_snapshot(self):
        wall = iter([1000.0, 1600.0, 1600.0, 1600.0, 1600.0])
        mono = iter([0.0, 100.0, 101.0, 101.5, 101.5])
        with patch.object(b.time, 'time', side_effect=lambda: next(wall, 1600.0)), \
             patch.object(b.time, 'monotonic', side_effect=lambda: next(mono, 101.5)), \
             patch.object(b, 'capture', side_effect=self.fake_capture), \
             patch('builtins.print'):
            b.main()
        info = json.loads((b.STORE/'last-success.json').read_text())
        self.assertLess(info['freeze_seconds'], 10)


class BackupSubprocess(unittest.TestCase):
    """Run backup.py as a real process against a stand-in docker command."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        (self.root/'deploy').mkdir()
        (self.root/'compose').mkdir()
        (self.root/'compose/secrets.env').write_text('private-config')
        self.bindir = self.root/'bin'
        self.bindir.mkdir()
        self.log = self.root/'docker.log'
        self.launcher = self.root/'run_backup.py'
        self.launcher.write_text(f"""
import importlib.util, shutil, types
from pathlib import Path
spec = importlib.util.spec_from_file_location('backup', {str(Path(__file__).with_name('backup.py'))!r})
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
shutil.disk_usage = lambda _p: types.SimpleNamespace(free=100 * 1024**3)
mod.main()
""")

    def tearDown(self):
        self.tmp.cleanup()

    def test_redis_save_error_reply_fails_and_does_not_publish(self):
        import shutil
        import subprocess as sp
        fake_docker = self.bindir/'docker'
        fake_docker.write_text(f"""#!/bin/sh
echo "$*" >> "{self.log}"
case "$1 $2" in
  "inspect -f") echo tested-image ;;
  "pause "*|"unpause "*) exit 0 ;;
  "exec "*)
    case "$*" in
      *"redis-cli SAVE"*) printf '%b\\n' "$FAKE_REDIS_REPLY"; exit 0 ;;
      *"cat /data/dump.rdb"*) printf 'stale-rdb' ;;
      *) printf 'data' ;;
    esac ;;
  "run "*) printf 'app-tar' ;;
  *) exit 1 ;;
esac
""")
        fake_docker.chmod(0o755)
        for reply in ('ERR Background save already in progress',
                      'MISCONF Redis is configured to save RDB snapshots',
                      '',
                      '\\377\\376ERR',
                      'सहेजना विफल'):
            with self.subTest(reply=reply):
                if (self.root/'backups').exists():
                    shutil.rmtree(self.root/'backups')
                self.log.write_text('')
                env = dict(os.environ, LATEX_ROOT=str(self.root),
                           PATH=str(self.bindir) + os.pathsep + os.environ['PATH'],
                           FAKE_REDIS_REPLY=reply)
                proc = sp.run([os.sys.executable, str(self.launcher)],
                              env=env, capture_output=True, text=True, timeout=15)
                self.assertNotEqual(proc.returncode, 0, f'redis-cli reply {reply!r} was accepted')
                self.assertFalse((self.root/'backups/scheduled/last-success.json').exists())
                calls = self.log.read_text()
                self.assertIn('pause iitmandi-latex', calls)
                self.assertIn('unpause iitmandi-latex', calls)
                partial, = (self.root/'backups/scheduled').glob('*.partial')
                self.assertTrue((partial/'failure.json').is_file())

    def test_sigterm_during_capture_unpauses_app_and_records_failure(self):
        import signal
        import subprocess as sp
        ready = self.root/'ready'
        fake_docker = self.bindir/'docker'
        fake_docker.write_text(f"""#!/bin/sh
echo "$1 $2" >> "{self.log}"
case "$1 $2" in
  "inspect -f") echo tested-image ;;
  "pause "*) exit 0 ;;
  "unpause "*) sleep 0.3; echo "unpause-done" >> "{self.log}"; exit 0 ;;
  "exec "*)
    case "$*" in
      *"mongodump"*) touch "{ready}"; exec sleep 30 ;;
      *) printf '{{"users":0,"projects":0,"docs":0}}' ;;
    esac ;;
  *) exit 0 ;;
esac
""")
        fake_docker.chmod(0o755)
        env = dict(os.environ, LATEX_ROOT=str(self.root),
                   PATH=str(self.bindir) + os.pathsep + os.environ['PATH'])
        proc = sp.Popen([os.sys.executable, str(self.launcher)],
                        env=env, stdout=sp.PIPE, stderr=sp.PIPE, text=True)
        deadline = time.monotonic() + 5
        while not ready.exists() and time.monotonic() < deadline:
            time.sleep(0.05)
        self.assertTrue(ready.exists(), 'backup.py did not reach mongodump')
        proc.send_signal(signal.SIGTERM)
        time.sleep(0.1)
        # Second SIGTERM during unpause must not abort unpause.
        proc.send_signal(signal.SIGTERM)
        _, stderr = proc.communicate(timeout=5)
        self.assertNotEqual(proc.returncode, 0)
        events = self.log.read_text().splitlines()
        self.assertIn('unpause iitmandi-latex', events, stderr)
        self.assertIn('unpause-done', events, stderr)
        self.assertFalse((self.root/'backups/scheduled/last-success.json').exists())
        partial, = (self.root/'backups/scheduled').glob('*.partial')
        failure = json.loads((partial/'failure.json').read_text())
        self.assertIn('SIGTERM', failure['error'])


class RestoredConfigPermissions(unittest.TestCase):
    """Saved Compose configuration against the deploy unit's User= and the containers."""
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        me = pwd.getpwuid(os.getuid())
        self.unit = self.root/'iitmandi-latex-deploy.service'
        self.unit.write_text(f'[Unit]\nDescription=test\n\n[Service]\nUser={me.pw_name}\nUMask=0077\n')
        self.service = restore.deploy_service(self.unit)
        self.compose = self.root/'compose'
        self.compose.mkdir(mode=0o700)
        self.compose.chmod(0o700)
        for name, mode in [('.env', 0o600), ('docker-compose.yml', 0o600), ('server.env', 0o600),
                           ('secrets.env', 0o600), ('ldap.env', 0o600), ('ldap.cfg', 0o600),
                           ('mongodb-init-replica-set.js', 0o644), ('docker-compose.override.yml', 0o664)]:
            (self.compose/name).write_text('SECRET_VALUE_MUST_NOT_APPEAR=1\n')
            (self.compose/name).chmod(mode)
    def tearDown(self):
        self.tmp.cleanup()

    def archive(self, **owner):
        """compose.tar.gz as backup.py writes it; owner= overrides the recorded uid/gid/uname/gname."""
        def recorded(member):
            for key, value in owner.items():
                setattr(member, key, value)
            return member
        path = self.root/'compose.tar.gz'
        with tarfile.open(path, 'w:gz') as archive:
            archive.add(self.compose, arcname='compose', filter=recorded)
        return path

    def test_layout_like_the_institute_server_passes(self):
        self.assertEqual(restore.config_problems(restore.directory_entries(self.compose), self.service), [])
        self.assertEqual(restore.config_problems(restore.archive_entries(self.archive()), self.service), [])
        self.assertEqual(self.service['umask'], '0077')

    def test_report_names_each_mismatch_without_values(self):
        (self.compose/'mongodb-init-replica-set.js').chmod(0o600)
        (self.compose/'secrets.env').chmod(0o644)
        (self.compose/'server.env').chmod(0o666)
        (self.compose/'ldap.cfg').unlink()
        self.compose.chmod(0o755)
        report = restore.config_report(restore.archive_entries(self.archive()), self.service)
        problems = '\n'.join(report['problems'])
        self.assertFalse(report['ok'])
        self.assertIn('compose/mongodb-init-replica-set.js: mode 0600, the container reads it as uid 999', problems)
        self.assertIn('compose/secrets.env: mode 0644, credentials must be 0600', problems)
        self.assertIn('compose/server.env: mode 0666 lets other users change', problems)
        self.assertIn('compose/ldap.cfg: missing', problems)
        self.assertIn('compose: mode 0755, it holds credentials', problems)
        self.assertNotIn('SECRET_VALUE', json.dumps(report))

    def test_owner_must_be_the_deploy_unit_user_on_this_host(self):
        # A replacement host where the deploy account got a different uid.
        entries = [e | {'uid': self.service['uid'] + 1} for e in restore.directory_entries(self.compose)]
        problems = restore.config_problems(entries, self.service)
        self.assertEqual(len(problems), len(entries))
        self.assertTrue(all(f"runs as {self.service['user']}" in p for p in problems))

    def test_archive_owner_counts_by_name_as_tar_restores_it(self):
        # Saved on a host where the deploy account was another uid: tar run as
        # root gives the files to the account of the same name here.
        other = self.service['uid'] + 1
        moved = self.archive(uid=other, uname=self.service['user'])
        self.assertEqual(restore.config_problems(restore.archive_entries(moved), self.service), [])
        stranger = self.archive(uid=other, uname='someone-else')
        problems = restore.config_problems(restore.archive_entries(stranger), self.service)
        self.assertTrue(problems)
        self.assertTrue(all(f'owner someone-else (uid {other})' in p for p in problems))
        # The group of the group-writable override goes by name the same way.
        other_gid = self.service['gid'] + 1
        moved = self.archive(uid=other, gid=other_gid, uname=self.service['user'], gname=self.service['group'])
        self.assertEqual(restore.config_problems(restore.archive_entries(moved), self.service), [])
        stranger = self.archive(uid=other, gid=other_gid, uname=self.service['user'], gname='someone-else')
        self.assertEqual(restore.config_problems(restore.archive_entries(stranger), self.service),
                         ['compose/docker-compose.override.yml: mode 0664 lets other users change '
                          'what the deploy unit starts'])

    def test_owner_needs_write_only_on_files_deploy_rewrites(self):
        (self.compose/'ldap.cfg').chmod(0o400)
        (self.compose/'secrets.env').chmod(0o400)
        self.assertEqual(restore.config_problems(restore.directory_entries(self.compose), self.service), [])
        (self.compose/'.env').chmod(0o400)
        problems = restore.config_problems(restore.directory_entries(self.compose), self.service)
        self.assertEqual(problems, ['compose/.env: mode 0400, the owner needs 0600 for deploy.py'])
        (self.compose/'.env').chmod(0o600)
        (self.compose/'git-access.yml').write_text('services: {}\n')
        (self.compose/'git-access.yml').chmod(0o400)
        problems = restore.config_problems(restore.directory_entries(self.compose), self.service)
        self.assertEqual(problems, ['compose/git-access.yml: mode 0400, the owner needs 0600 for deploy.py'])
        archive_problems = restore.config_problems(restore.archive_entries(self.archive()), self.service)
        self.assertEqual(archive_problems, ['compose/git-access.yml: mode 0400, the owner needs 0600 for deploy.py'])
        (self.compose/'git-access.yml').chmod(0o666)
        self.assertEqual(
            restore.config_problems(restore.directory_entries(self.compose), self.service),
            ['compose/git-access.yml: mode 0666 lets other users change what the deploy unit starts'],
        )
        (self.compose/'git-access.yml').chmod(0o600)
        (self.compose/'टिप्पणी.txt').write_text('note\n')
        (self.compose/'टिप्पणी.txt').chmod(0o600)
        self.assertEqual(restore.config_problems(restore.directory_entries(self.compose), self.service), [])
        self.assertEqual(restore.config_problems(restore.archive_entries(self.archive()), self.service), [])

    def test_drop_in_user_wins_and_unknown_user_is_reported(self):
        dropins = Path(str(self.unit) + '.d')
        dropins.mkdir()
        (dropins/'override.conf').write_text('[Service]\nUser=no-such-deploy-user\n')
        with self.assertRaisesRegex(RuntimeError, 'no-such-deploy-user does not exist'):
            restore.deploy_service(self.unit)
        with self.assertRaisesRegex(RuntimeError, 'deploy unit not found'):
            restore.deploy_service(self.root/'missing.service')

    def test_command_line_check_exit_status(self):
        out = io.StringIO()
        with patch('sys.stdout', out):
            self.assertTrue(restore.check_config(self.compose, self.unit))
            (self.compose/'ldap.env').chmod(0o640)
            self.assertFalse(restore.check_config(self.archive(), self.unit))
        self.assertIn('PROBLEM: compose/ldap.env: mode 0640', out.getvalue())
        self.assertNotIn('SECRET_VALUE', out.getvalue())

    def test_required_file_cannot_be_a_directory(self):
        config = self.compose/'ldap.cfg'
        config.unlink()
        config.mkdir(mode=0o700)
        for entries in (restore.directory_entries(self.compose), restore.archive_entries(self.archive())):
            self.assertIn('compose/ldap.cfg: expected a regular file',
                          restore.config_problems(entries, self.service))

    def test_scheduled_verification_fails_on_configuration_problems(self):
        (self.compose/'mongodb-init-replica-set.js').chmod(0o600)
        snap = self.root/'backups/scheduled/20261206T214501Z'
        snap.mkdir(parents=True)
        self.archive().rename(snap/'compose.tar.gz')
        counts = {'users': 1, 'projects': 2, 'docs': 3}
        (snap/'counts.json').write_text(json.dumps(counts))
        for name in ('mongo.archive.gz', 'redis.rdb'):
            (snap/name).write_bytes(b'data')
        with tarfile.open(snap/'app.tar.gz', 'w:gz'):
            pass
        sums = {p.name: restore.sha256_file(p) for p in snap.iterdir()}
        (snap.parent/'last-success.json').write_text(json.dumps({'snapshot': str(snap), 'sha256': sums}))
        (self.root/'operations').mkdir()
        def output(args, **kwargs):
            return json.dumps(counts) if 'mongosh' in args else '7\n'
        with patch.object(restore, 'ROOT', self.root), patch.object(restore, 'DEPLOY_UNIT', self.unit), \
             patch.object(restore, 'run'), patch.object(restore.time, 'sleep'), \
             patch.object(restore.sp, 'run', return_value=types.SimpleNamespace(returncode=0, stdout='PONG\n')), \
             patch.object(restore.sp, 'check_output', side_effect=output), patch('builtins.print'):
            with self.assertRaisesRegex(RuntimeError, 'would not start under the deploy unit'):
                restore.main()
            result = json.loads((self.root/'operations/last-restore-test.json').read_text())
            self.assertFalse(result['ok'])
            self.assertEqual(result['restored_counts'], counts)
            self.assertIn('uid 999', result['config']['problems'][0])
            # Same snapshot once the script is readable: passes.
            (self.compose/'mongodb-init-replica-set.js').chmod(0o644)
            self.archive().replace(snap/'compose.tar.gz')
            sums['compose.tar.gz'] = restore.sha256_file(snap/'compose.tar.gz')
            (snap.parent/'last-success.json').write_text(json.dumps({'snapshot': str(snap), 'sha256': sums}))
            restore.main()
            self.assertTrue(json.loads((self.root/'operations/last-restore-test.json').read_text())['ok'])

    def test_scheduled_verification_uses_distinct_redis_check_name_and_atomic_write(self):
        snap = self.root/'backups/scheduled/20261206T214501Z'
        snap.mkdir(parents=True)
        self.archive().rename(snap/'compose.tar.gz')
        counts = {'users': 1, 'projects': 2, 'docs': 3}
        (snap/'counts.json').write_text(json.dumps(counts))
        for name in ('mongo.archive.gz', 'redis.rdb'):
            (snap/name).write_bytes(b'data')
        with tarfile.open(snap/'app.tar.gz', 'w:gz'):
            pass
        sums = {p.name: restore.sha256_file(p) for p in snap.iterdir()}
        (snap.parent/'last-success.json').write_text(json.dumps({'snapshot': str(snap), 'sha256': sums}))
        (self.root/'operations').mkdir()
        run_calls = []
        rm_calls = []
        cleanup_error = None
        def fake_run(*args, **kwargs):
            run_calls.append(args)
        def fake_sp_run(args, **kwargs):
            if args[:3] == ['docker', 'rm', '-f']:
                rm_calls.append(args[3])
                if len(rm_calls) == 1 and cleanup_error == 'timeout':
                    raise restore.sp.TimeoutExpired(args, kwargs.get('timeout'))
                if len(rm_calls) == 1 and cleanup_error == 'remove':
                    return types.SimpleNamespace(returncode=1, stderr='could not remove container\n')
                if args[3].endswith('-rdb'):
                    return types.SimpleNamespace(returncode=1, stderr=f'Error response from daemon: No such container: {args[3]}\n')
            return types.SimpleNamespace(returncode=0, stdout='PONG\n')
        def output(args, **kwargs):
            return json.dumps(counts) if 'mongosh' in args else '7\n'
        with patch.object(restore, 'ROOT', self.root), patch.object(restore, 'DEPLOY_UNIT', self.unit), \
             patch.object(restore, 'run', side_effect=fake_run), patch.object(restore.time, 'sleep'), \
             patch.object(restore.sp, 'run', side_effect=fake_sp_run), \
             patch.object(restore.sp, 'check_output', side_effect=output), patch('builtins.print'):
            restore.main()
            first_cleanup = list(rm_calls)
            result_path = self.root/'operations/last-restore-test.json'
            previous_result = result_path.read_bytes()
            for cleanup_error in ('timeout', 'remove'):
                with self.subTest(cleanup_error=cleanup_error):
                    rm_calls.clear()
                    with self.assertRaisesRegex(RuntimeError, 'could not finish removing'):
                        restore.main()
                    self.assertEqual(rm_calls, first_cleanup)
                    self.assertEqual(result_path.read_bytes(), previous_result)
        check_cmd = next(args for args in run_calls if 'redis-check-rdb' in args)
        server_cmd = next(args for args in run_calls if 'redis-server' in args)
        check_name = check_cmd[check_cmd.index('--name') + 1]
        server_name = server_cmd[server_cmd.index('--name') + 1]
        self.assertNotEqual(check_name, server_name)
        self.assertIn(check_name, rm_calls)
        self.assertIn(server_name, rm_calls)
        self.assertTrue((self.root/'operations/last-restore-test.json').is_file())
        self.assertFalse(list((self.root/'operations').glob('last-restore-test.json*.tmp')))

    def _make_snapshot(self):
        snap = self.root/'backups/scheduled/20261206T214501Z'
        snap.mkdir(parents=True, exist_ok=True)
        self.archive().replace(snap/'compose.tar.gz')
        counts = {'users': 1, 'projects': 2, 'docs': 3}
        (snap/'counts.json').write_text(json.dumps(counts))
        for name in ('mongo.archive.gz', 'redis.rdb'):
            (snap/name).write_bytes(b'data')
        with tarfile.open(snap/'app.tar.gz', 'w:gz'):
            pass
        sums = {p.name: restore.sha256_file(p) for p in snap.iterdir() if p.name != 'manifest.json'}
        (self.root/'operations').mkdir(exist_ok=True)
        return snap, counts, sums

    def test_overlapping_restore_checks_publish_without_sharing_a_temp_file(self):
        snap, counts, sums = self._make_snapshot()
        (snap.parent/'last-success.json').write_text(json.dumps({'snapshot': str(snap), 'sha256': sums}))
        result_path = self.root/'operations/last-restore-test.json'
        real_replace = Path.replace
        second_run = False

        def replace(path, target):
            nonlocal second_run
            if target == result_path and not second_run:
                second_run = True
                with patch.object(restore.os, 'getpid', return_value=os.getpid() + 1):
                    restore.main()
            return real_replace(path, target)

        def output(args, **kwargs):
            return json.dumps(counts) if 'mongosh' in args else '7\n'

        with patch.object(restore, 'ROOT', self.root), patch.object(restore, 'DEPLOY_UNIT', self.unit), \
             patch.object(restore, 'run'), patch.object(restore.sp, 'check_output', side_effect=output), \
             patch.object(restore.sp, 'run', return_value=types.SimpleNamespace(returncode=0, stdout='PONG\n')), \
             patch.object(Path, 'replace', replace), patch('builtins.print') as published:
            restore.main()
        self.assertEqual(published.call_count, 2)
        self.assertTrue(json.loads(result_path.read_text())['ok'])
        self.assertFalse(list(result_path.parent.glob('last-restore-test.json*.tmp')))

    def test_redis_loading_reply_is_retried_before_reading_keys(self):
        snap, counts, sums = self._make_snapshot()
        (snap.parent/'last-success.json').write_text(json.dumps({'snapshot': str(snap), 'sha256': sums}))
        replies = iter(('LOADING Redis is loading the dataset in memory\n', 'PONG\n'))
        ready = False

        def docker_run(args, **kwargs):
            nonlocal ready
            if args[-1] == 'PING':
                reply = next(replies)
                ready = reply == 'PONG\n'
                return types.SimpleNamespace(returncode=0, stdout=reply)
            return types.SimpleNamespace(returncode=0)

        def output(args, **kwargs):
            if 'mongosh' in args:
                return json.dumps(counts)
            return '7\n' if ready else 'LOADING Redis is loading the dataset in memory\n'

        with patch.object(restore, 'ROOT', self.root), patch.object(restore, 'DEPLOY_UNIT', self.unit), \
             patch.object(restore, 'run'), patch.object(restore.time, 'sleep'), \
             patch.object(restore.sp, 'run', side_effect=docker_run), \
             patch.object(restore.sp, 'check_output', side_effect=output), patch('builtins.print'):
            restore.main()
        result = json.loads((self.root/'operations/last-restore-test.json').read_text())
        self.assertEqual(result['redis_keys'], 7)

    def test_termination_cleans_up_the_restore_containers(self):
        import signal
        import subprocess as sp
        snap, _, sums = self._make_snapshot()
        (snap.parent/'last-success.json').write_text(json.dumps({'snapshot': str(snap), 'sha256': sums}))
        bindir = self.root/'bin'
        bindir.mkdir()
        ready = self.root/'ready'
        log = self.root/'docker.log'
        docker = bindir/'docker'
        docker.write_text(f'''#!/bin/sh
case "$1" in
  run) exit 0 ;;
  exec) touch "{ready}"; exec sleep 30 ;;
  rm) echo "$3" >> "{log}" ;;
esac
''')
        docker.chmod(0o755)
        env = dict(os.environ, LATEX_ROOT=str(self.root), LATEX_DEPLOY_UNIT=str(self.unit),
                   PATH=str(bindir) + os.pathsep + os.environ['PATH'])
        script = Path(__file__).with_name('verify-backup.py')
        with sp.Popen([os.sys.executable, str(script)], env=env, stdout=sp.DEVNULL,
                      stderr=sp.DEVNULL, start_new_session=True) as proc:
            try:
                deadline = time.monotonic() + 5
                while not ready.exists() and time.monotonic() < deadline:
                    time.sleep(0.05)
                self.assertTrue(ready.exists())
                proc.send_signal(signal.SIGTERM)
                self.assertNotEqual(proc.wait(timeout=5), 0)
                self.assertTrue(log.is_file(), 'restore exited without removing its containers')
                self.assertEqual(len(log.read_text().splitlines()), 3)
                self.assertFalse((self.root/'operations/last-restore-test.json').exists())
            finally:
                try:
                    os.killpg(proc.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass

    def test_verify_rejects_missing_required_files_traversal_and_empty_snapshot(self):
        snap, counts, sums = self._make_snapshot()
        bad_records = [
            {'snapshot': '', 'sha256': sums},
            {'snapshot': str(snap), 'sha256': {}},
            {'snapshot': str(snap), 'sha256': {k: v for k, v in sums.items() if k != 'redis.rdb'}},
            {'snapshot': str(snap), 'sha256': {k: v for k, v in sums.items() if k != 'counts.json'}},
            {'snapshot': str(snap), 'sha256': {k: v for k, v in sums.items() if k != 'mongo.archive.gz'}},
            {'snapshot': str(snap), 'sha256': sums | {'../outside': restore.sha256_file(snap/'redis.rdb')}},
        ]
        for record in bad_records:
            with self.subTest(record=record):
                (snap.parent/'last-success.json').write_text(json.dumps(record))
                with patch.object(restore, 'ROOT', self.root), \
                     patch.object(restore, 'DEPLOY_UNIT', self.unit), \
                     patch.object(restore, 'run') as docker_run, \
                     patch.object(restore.time, 'sleep'), \
                     patch.object(restore.sp, 'run', return_value=types.SimpleNamespace(returncode=0)), \
                     patch.object(restore.sp, 'check_output', return_value=json.dumps(counts)):
                    with self.assertRaises(RuntimeError):
                        restore.main()
                    docker_run.assert_not_called()

    def test_verify_rejects_missing_counts_and_manifest_mismatch(self):
        snap, counts, sums = self._make_snapshot()
        (snap/'counts.json').unlink()
        (snap.parent/'last-success.json').write_text(json.dumps({'snapshot': str(snap), 'sha256': sums}))
        with patch.object(restore, 'ROOT', self.root), patch.object(restore, 'DEPLOY_UNIT', self.unit), \
             patch.object(restore, 'run'), patch.object(restore.time, 'sleep'), \
             patch.object(restore.sp, 'run', return_value=types.SimpleNamespace(returncode=0)), \
             patch.object(restore.sp, 'check_output', return_value=json.dumps(counts)):
            with self.assertRaises((RuntimeError, FileNotFoundError)):
                restore.main()
        # Restore counts.json, then write a disagreeing manifest.json.
        (snap/'counts.json').write_text(json.dumps(counts))
        sums['counts.json'] = restore.sha256_file(snap/'counts.json')
        (snap/'manifest.json').write_text(json.dumps({'sha256': sums | {'redis.rdb': '0' * 64}}))
        (snap.parent/'last-success.json').write_text(json.dumps({'snapshot': str(snap), 'sha256': sums}))
        with patch.object(restore, 'ROOT', self.root), patch.object(restore, 'DEPLOY_UNIT', self.unit), \
             patch.object(restore, 'run') as docker_run, \
             patch.object(restore.time, 'sleep'), \
             patch.object(restore.sp, 'run', return_value=types.SimpleNamespace(returncode=0)), \
             patch.object(restore.sp, 'check_output', return_value=json.dumps(counts)):
            with self.assertRaisesRegex(RuntimeError, 'manifest'):
                restore.main()
            docker_run.assert_not_called()

    def test_verify_rejects_count_mismatch_even_with_python_optimized(self):
        import subprocess as sp
        snap, counts, sums = self._make_snapshot()
        (snap.parent/'last-success.json').write_text(json.dumps({'snapshot': str(snap), 'sha256': sums}))
        driver = self.root/'run_verify.py'
        driver.write_text(f"""
import importlib.util, json, types
from pathlib import Path
from unittest.mock import patch
spec = importlib.util.spec_from_file_location('verify_backup', {str(Path(__file__).with_name('verify-backup.py'))!r})
r = importlib.util.module_from_spec(spec)
spec.loader.exec_module(r)
wrong = json.dumps({{'users': 999, 'projects': 2, 'docs': 3}})
with patch.object(r, 'ROOT', Path({str(self.root)!r})), \\
     patch.object(r, 'DEPLOY_UNIT', Path({str(self.unit)!r})), \\
     patch.object(r, 'run'), patch.object(r.time, 'sleep'), \\
     patch.object(r.sp, 'run', return_value=types.SimpleNamespace(returncode=0)), \\
     patch.object(r.sp, 'check_output', side_effect=lambda a, **k: wrong if 'mongosh' in a else '7\\n'):
    r.main()
""")
        proc = sp.run([os.sys.executable, '-O', str(driver)], capture_output=True, text=True, timeout=15)
        self.assertNotEqual(proc.returncode, 0, 'count mismatch passed under python -O')
        self.assertIn('counts differ', proc.stderr)

if __name__=='__main__':unittest.main()
