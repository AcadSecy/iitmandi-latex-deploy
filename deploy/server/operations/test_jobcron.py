import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import tempfile
import time
import unittest

OPS = Path(__file__).parent
JOB_PATH = OPS / 'job.py'
CRON_PATH = OPS / 'install-cron.py'


class JobWrapper(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.ops = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def write_launcher(self, timeout_replace=None):
        extra = f'.replace("TIMEOUT=900", "TIMEOUT={timeout_replace}")' if timeout_replace else ''
        launcher = self.ops / 'launch.py'
        launcher.write_text(f"""
import sys
from pathlib import Path
source = Path({str(JOB_PATH)!r}).read_text().replace(
    "Path('/srv/iitmandi-latex/operations')", "Path({str(self.ops)!r})"
){extra}
sys.argv = ['job.py', 'backup']
exec(compile(source, 'job.py', 'exec'), {{'__name__': '__main__'}})
""")
        return launcher

    def test_overlapping_job_does_not_clobber_running_state(self):
        ready = self.ops / 'ready'
        release = self.ops / 'release'
        (self.ops / 'backup.py').write_text(f"""
from pathlib import Path
import time
Path({str(ready)!r}).write_text('ok')
deadline = time.monotonic() + 10
while not Path({str(release)!r}).exists() and time.monotonic() < deadline:
    time.sleep(0.05)
""")
        launcher = self.write_launcher()
        first = subprocess.Popen([sys.executable, str(launcher)], stdout=subprocess.PIPE,
                                 stderr=subprocess.PIPE, text=True)
        self.addCleanup(lambda: first.poll() is None and first.kill())
        deadline = time.monotonic() + 5
        while not ready.exists() and time.monotonic() < deadline:
            time.sleep(0.05)
        self.assertTrue(ready.exists())
        before = json.loads((self.ops / 'backup-attempt.json').read_text())
        self.assertEqual(before['state'], 'running')
        second = subprocess.run([sys.executable, str(launcher)], capture_output=True,
                                text=True, timeout=5)
        self.assertNotEqual(second.returncode, 0)
        self.assertIn('already running', second.stderr)
        during = json.loads((self.ops / 'backup-attempt.json').read_text())
        self.assertEqual(during['at'], before['at'])
        release.write_text('go')
        first.communicate(timeout=5)
        self.assertEqual(first.returncode, 0)
        after = json.loads((self.ops / 'backup-attempt.json').read_text())
        self.assertEqual(after['state'], 'success')

    def test_sigterm_forwarded_to_child_and_records_failure(self):
        ready = self.ops / 'ready'
        cleaned = self.ops / 'cleaned'
        (self.ops / 'backup.py').write_text(f"""
from pathlib import Path
import signal, sys, time
def stop(signum, frame):
    Path({str(cleaned)!r}).write_text('term')
    sys.exit(143)
signal.signal(signal.SIGTERM, stop)
Path({str(ready)!r}).write_text('ok')
time.sleep(30)
""")
        launcher = self.write_launcher()
        proc = subprocess.Popen([sys.executable, str(launcher)], stdout=subprocess.PIPE,
                                stderr=subprocess.PIPE, text=True)
        self.addCleanup(lambda: proc.poll() is None and proc.kill())
        deadline = time.monotonic() + 5
        while not ready.exists() and time.monotonic() < deadline:
            time.sleep(0.05)
        self.assertTrue(ready.exists())
        proc.send_signal(signal.SIGTERM)
        proc.communicate(timeout=5)
        self.assertNotEqual(proc.returncode, 0)
        self.assertTrue(cleaned.exists(), 'child did not receive SIGTERM')
        status = json.loads((self.ops / 'backup-attempt.json').read_text())
        self.assertEqual(status['state'], 'failed')

    def test_timeout_sends_sigterm_before_sigkill(self):
        cleaned = self.ops / 'cleaned'
        (self.ops / 'backup.py').write_text(f"""
from pathlib import Path
import signal, sys, time
def stop(signum, frame):
    Path({str(cleaned)!r}).write_text('term')
    sys.exit(143)
signal.signal(signal.SIGTERM, stop)
time.sleep(30)
""")
        launcher = self.write_launcher(timeout_replace=1)
        proc = subprocess.run([sys.executable, str(launcher)], capture_output=True,
                              text=True, timeout=10)
        self.assertNotEqual(proc.returncode, 0)
        self.assertTrue(cleaned.exists(), 'timeout killed child without SIGTERM')
        status = json.loads((self.ops / 'backup-attempt.json').read_text())
        self.assertEqual(status['state'], 'failed')

    def test_stop_child_preserves_zero_exit_on_process_lookup_error(self):
        import importlib.util
        spec = importlib.util.spec_from_file_location('job_mod', JOB_PATH)
        mod = importlib.util.module_from_spec(spec)
        old_argv = sys.argv
        sys.argv = ['job.py', 'backup']
        try:
            spec.loader.exec_module(mod)
        finally:
            sys.argv = old_argv

        class RaceProc:
            def __init__(self):
                self.polls = iter([None, 0])

            def poll(self):
                return next(self.polls)

            def terminate(self):
                raise ProcessLookupError

        self.assertEqual(mod.stop_child(RaceProc()), 0)


class InstallCron(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.bindir = self.root / 'bin'
        self.bindir.mkdir()
        self.written = self.root / 'written.cron'
        self.existing = self.root / 'existing.cron'
        self.list_err = self.root / 'list.err'
        self.list_rc = self.root / 'list.rc'
        (self.bindir / 'timedatectl').write_text('#!/bin/sh\necho UTC\n')
        (self.bindir / 'timedatectl').chmod(0o755)
        (self.bindir / 'crontab').write_text(f"""#!/bin/sh
if [ "$1" = "-l" ]; then
  if [ -f "{self.existing}" ]; then cat "{self.existing}"; fi
  if [ -f "{self.list_err}" ]; then cat "{self.list_err}" >&2; fi
  exit $(cat "{self.list_rc}")
fi
if [ "$1" = "-" ]; then
  cat > "{self.written}"
  exit 0
fi
exit 2
""")
        (self.bindir / 'crontab').chmod(0o755)

    def tearDown(self):
        self.tmp.cleanup()

    def run_install(self, existing=None, list_rc=0, list_err=''):
        if self.written.exists():
            self.written.unlink()
        if existing is None:
            if self.existing.exists():
                self.existing.unlink()
        else:
            self.existing.write_text(existing)
        self.list_rc.write_text(str(list_rc))
        self.list_err.write_text(list_err)
        env = dict(os.environ, PATH=str(self.bindir) + os.pathsep + os.environ['PATH'])
        return subprocess.run([sys.executable, str(CRON_PATH)], env=env,
                              capture_output=True, text=True, timeout=10)

    def test_crontab_error_exit_1_does_not_wipe_existing_crontab(self):
        proc = self.run_install(existing=None, list_rc=1, list_err='You (deploy) are not allowed to use this program\n')
        self.assertNotEqual(proc.returncode, 0)
        self.assertFalse(self.written.exists(), 'crontab - was called after a non-empty-table error')

    def test_no_crontab_for_user_installs_cleanly(self):
        proc = self.run_install(existing=None, list_rc=1, list_err='no crontab for deploy\n')
        self.assertEqual(proc.returncode, 0, proc.stderr)
        text = self.written.read_text()
        self.assertEqual(text.count('# BEGIN IITMANDI LATEX OPERATIONS'), 1)
        self.assertEqual(text.count('# END IITMANDI LATEX OPERATIONS'), 1)

    def test_duplicate_managed_blocks_are_collapsed_to_one(self):
        block = ('# BEGIN IITMANDI LATEX OPERATIONS\n'
                 '45 21 * * * old-backup\n'
                 '# END IITMANDI LATEX OPERATIONS\n')
        existing = '0 * * * * unrelated-job\n' + block + '5 * * * * other-job\n' + block
        proc = self.run_install(existing=existing, list_rc=0)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        text = self.written.read_text()
        self.assertIn('0 * * * * unrelated-job', text)
        self.assertIn('5 * * * * other-job', text)
        self.assertNotIn('old-backup', text)
        self.assertEqual(text.count('# BEGIN IITMANDI LATEX OPERATIONS'), 1)
        self.assertEqual(text.count('# END IITMANDI LATEX OPERATIONS'), 1)

    def test_unclosed_begin_marker_refuses_without_overwriting(self):
        existing = '0 * * * * unrelated-job\n# BEGIN IITMANDI LATEX OPERATIONS\n45 21 * * * old-backup\n'
        proc = self.run_install(existing=existing, list_rc=0)
        self.assertNotEqual(proc.returncode, 0)
        self.assertFalse(self.written.exists())
        self.assertIn('missing', proc.stderr.lower())


if __name__ == '__main__':
    unittest.main()
