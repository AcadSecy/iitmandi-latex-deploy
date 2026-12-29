import errno
import fcntl
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import textwrap
import threading
import types
import unittest
from unittest.mock import MagicMock, patch

SCRIPT = Path(__file__).with_name('deploy.py')
spec = importlib.util.spec_from_file_location('latex_deploy', SCRIPT)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
SHA = 'a' * 40
BASE = 'ghcr.io/acadsecy/iitmandi-latex-server-base@sha256:' + 'c' * 64
IMAGE = 'ghcr.io/acadsecy/iitmandi-latex-server:' + SHA
call = unittest.mock.call
DIGEST = 'ghcr.io/acadsecy/iitmandi-latex-server@sha256:' + 'd' * 64
ALIAS = 'iitmandi/texlive-pi:2026.1'
CONFIG = call('config', '--quiet')
UP = call('up', '-d', '--remove-orphans')
STOP = call('stop', 'sharelatex')

NEVER_INITIATED = ('the replica set was never initiated; the init script runs only on an empty data directory, so run it once: '
                   'docker compose exec mongo mongosh /docker-entrypoint-initdb.d/mongodb-init-replica-set.js')

@unittest.skipUnless(shutil.which('node'), 'node runs the health check script')
class MongoHealthCheck(unittest.TestCase):
    """The app starts only when MongoDB's Compose health check passes."""
    config = SCRIPT.with_name('docker-compose.yml').read_text()
    script = textwrap.dedent(re.search(r'- --eval\n +- \|\n((?: {10}.*\n)+)', config).group(1))
    def check(self, hello, replica_set_config=None):
        stub = ('const [hello, config] = JSON.parse(process.argv[1]);\n'
                'const db = {hello: () => hello, getSiblingDB: () => ({getCollection: () => ({findOne: () => config})})};\n'
                'const print = console.log, quit = process.exit;\n')
        result = subprocess.run(['node', '-e', stub + self.script, json.dumps([hello, replica_set_config])],
                                capture_output=True, text=True, timeout=30)
        self.assertEqual(result.stderr, '')
        return result.returncode, result.stdout.strip()
    def test_the_app_depends_on_the_check_and_the_init_script_it_names_is_mounted(self):
        self.assertRegex(self.config, r'depends_on:\n +mongo:\n +condition: service_healthy')
        self.assertIn('./mongodb-init-replica-set.js:/docker-entrypoint-initdb.d/mongodb-init-replica-set.js:ro', self.config)
    def test_only_a_writable_replica_set_primary_passes(self):
        self.assertEqual(self.check({'setName': 'overleaf', 'isWritablePrimary': True}), (0, ''))
        self.assertEqual(self.check({'setName': 'overleaf', 'isWritablePrimary': False, 'me': 'mongo:27017'}),
                         (1, 'replica set overleaf has no writable primary yet (this member: mongo:27017, primary: none)'))
        uninitiated = {'isWritablePrimary': False, 'isreplicaset': True, 'info': 'Does not have a valid replica set config'}
        self.assertEqual(self.check(uninitiated), (1, NEVER_INITIATED))
        self.assertEqual(self.check(uninitiated, {'_id': 'overleaf', 'members': [{'host': 'mongo:27017'}]}),
                         (1, 'this member is not in replica set overleaf (members: mongo:27017); the name mongo must resolve to this container'))
        self.assertEqual(self.check({'isWritablePrimary': True}), (1, 'mongod was started without --replSet, so it has no replica set'))

class DeploymentSafety(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.compose = self.root / 'compose'
        self.compose.mkdir()
        (self.compose / '.env').write_text('LATEX_IMAGE=old-image\nLATEX_PORT=8080\n')
        (self.compose / 'secrets.env').write_text('invitation-secret-that-must-survive\n')
        (self.compose / 'docker-compose.yml').write_text('old configuration\n')
        self.calls = []
        self.probes = []
        self.container = ('old-image', self.published('8080'))  # image and port bindings of the app
        self.status_url = 'http://127.0.0.1:8080/status'  # the only URL on which the fake app answers
        self.arch = 'amd64'
        self.revision = SHA
        self.staging = SHA
        self.git_health = 'healthy'
        self.git_revision = None
        self.source_has_git = True
        self.patches = [patch.object(m, 'ROOT', self.root), patch.object(m, 'COMPOSE', self.compose),
                        patch.object(m, 'STATE', self.root/'deploy'), patch.object(m, 'run', self.fake_run),
                        patch.object(m.subprocess, 'run', return_value=types.SimpleNamespace(returncode=0, stdout='sha256:oldbase\n')),
                        patch.object(m.shutil, 'disk_usage', return_value=types.SimpleNamespace(free=100*1024**3)),
                        patch.object(m.urllib.request, 'urlopen', self.fake_urlopen),
                        patch.object(m.time, 'sleep', side_effect=AssertionError('readiness looped'))]
        for p in self.patches: p.start()
    def tearDown(self):
        for p in reversed(self.patches): p.stop()
        self.tmp.cleanup()
    # LATEX_PORT in compose/.env (None leaves it unset) and the URL the app answers on.
    ports = [(None, 'http://127.0.0.1:8080/status'), ('8080', 'http://127.0.0.1:8080/status'),
             ('8087', 'http://127.0.0.1:8087/status'), ('192.0.2.10:8087', 'http://192.0.2.10:8087/status')]
    @staticmethod
    def published(latex_port):
        """Docker's port bindings for the compose mapping ${LATEX_PORT:-8080}:80."""
        host, _, port = (latex_port or '8080').rpartition(':')
        hosts = [host.strip('[]')] if host else ['0.0.0.0', '::']
        return {'80/tcp': [{'HostIp': h, 'HostPort': port} for h in hosts]}
    def start_over(self, latex_port, status_url, image='old-image'):
        """Reset the fake host: image runs as compose publishes it for LATEX_PORT."""
        shutil.rmtree(m.STATE, ignore_errors=True)
        (self.compose/'.env').write_text(f'LATEX_IMAGE={image}\n' + (f'LATEX_PORT={latex_port}\n' if latex_port else ''))
        (self.compose/'docker-compose.yml').write_text('old configuration\n')
        self.container = (image, self.published(latex_port))
        self.status_url = status_url
        self.calls.clear(); self.probes.clear()
    def fake_compose(self, *args):
        if args[0] == 'up':
            settings = m.env(self.compose/'.env')
            self.container = (settings['LATEX_IMAGE'], self.published(settings.get('LATEX_PORT')))
        elif args[0] == 'stop':
            self.container = None
    def fake_urlopen(self, url, timeout):
        self.probes.append(url)
        if self.container is None or url != self.status_url:
            raise ConnectionRefusedError(111, 'Connection refused')
        response = MagicMock()
        response.__enter__.return_value.status = 200
        return response
    def fake_run(self, *args, **kwargs):
        self.calls.append(args)
        if args[:2] == ('docker', 'inspect'):
            if args[-1] == 'iitmandi-latex-git':
                return self.git_health + '\n'
            if self.container is None:
                raise m.subprocess.CalledProcessError(1, args)
            image, ports = self.container
            return (args[3].replace('{{.RestartCount}}', '0')
                    .replace('{{.Config.Image}}', image).replace('{{.State.Running}}', 'true')
                    .replace('{{json .NetworkSettings.Ports}}', json.dumps(ports)) + '\n')
        if args[:3] == ('docker', 'image', 'inspect'):
            rev = self.git_revision if (args[-1].endswith('-git') and self.git_revision is not None) else self.revision
            return json.dumps([{'Architecture':self.arch, 'RepoDigests':['elsewhere/copy@sha256:'+'e'*64, DIGEST], 'Config':{'Labels':{
                'com.overleaf.ce.revision':rev, 'org.iitmandi.compile-image':BASE}}}])
        if args[:2] == ('git', 'init'):
            checkout = Path(args[-1]); checkout.mkdir()
            shutil.copytree(SCRIPT.parent, checkout/'deploy/server', ignore=shutil.ignore_patterns('__pycache__'))
            # As git checks it out under the deploy unit's UMask=0077.
            (checkout/'deploy/server/mongodb-init-replica-set.js').chmod(0o600)
            if not self.source_has_git:
                (checkout/'deploy/server/git-access.yml').unlink()
        if args[:2] == ('git', 'ls-remote'):
            return self.staging + '\trefs/heads/staging\n'
        return ''
    def test_hold_keeps_the_poller_off_a_rollback_until_resume(self):
        self.staging = 'b'*40
        m.hold('b breaks compiles; rolled back to a')
        stamps = iter(range(100))  # one configuration backup per deployment
        with patch.object(m, 'compose') as activation, patch.object(m, 'wait_ready'), \
                patch.object(m.time, 'strftime', side_effect=lambda _: str(next(stamps))):
            m.deploy(SHA)
            self.assertEqual((m.STATE/'deployed-commit').read_text().strip(), SHA)
            activation.reset_mock(); self.calls.clear()
            for _ in range(3):
                m.deploy()
            activation.assert_not_called()
            self.assertEqual(self.calls, [])
            self.assertEqual(m.env(self.compose/'.env')['LATEX_IMAGE'], m.IMAGE+':'+SHA)
            m.resume()
            self.revision = self.staging
            m.deploy()
        self.assertFalse((m.STATE/'hold').exists())
        self.assertEqual((m.STATE/'deployed-commit').read_text().strip(), self.staging)
    def test_hold_placed_during_a_pull_or_fetch_stops_the_poll_before_any_change(self):
        self.staging = self.revision = 'b'*40
        fetches = {'image pull': lambda args: args == ('docker', 'pull', m.IMAGE+':'+self.staging),
                   'compile image pull': lambda args: args == ('docker', 'pull', BASE),
                   'source fetch': lambda args: args[:2] == ('git', '-C') and args[3] == 'fetch'}
        for name, during in fetches.items():
            with self.subTest(name):
                self.start_over('8080', self.status_url)
                def fetch_then_hold(*args, **kwargs):
                    if during(args):
                        m.hold('placed during the ' + name)
                    return self.fake_run(*args, **kwargs)
                with patch.object(m, 'run', side_effect=fetch_then_hold), patch.object(m, 'compose') as activation:
                    m.deploy()
                    activation.assert_not_called()
                self.assertTrue(any(during(args) for args in self.calls))
                self.assertEqual((self.compose/'.env').read_text(), 'LATEX_IMAGE=old-image\nLATEX_PORT=8080\n')
                self.assertFalse(any(args[:2] == ('docker', 'tag') for args in self.calls))
                self.assertEqual(list(m.STATE.glob('before-*')), [])
                self.assertFalse((m.STATE/'deployed-commit').exists())
    def at(self, clock):
        hour, minute = map(int, clock.split(':'))
        return patch.object(m, 'now_in_india', return_value=m.datetime.datetime(2026, 12, 24, hour, minute, tzinfo=m.INDIA))
    def test_hours_let_the_poller_deploy_only_between_the_two_times(self):
        for hours, clock, deploys in [('03:00-06:00', '02:59', False), ('03:00-06:00', '03:00', True),
                                      ('03:00-06:00', '05:59', True), ('03:00-06:00', '06:00', False),
                                      ('03:00-06:00', '15:00', False), ('23:00-05:00', '23:00', True),
                                      ('23:00-05:00', '00:00', True), ('23:00-05:00', '05:00', False),
                                      ('23:00-05:00', '12:00', False), ('any', '12:00', True)]:
            with self.subTest(hours=hours, clock=clock), self.at(clock), \
                    patch.object(m, 'compose') as activation, patch.object(m, 'wait_ready'):
                self.start_over('8080', self.status_url)
                m.set_hours(hours)
                m.deploy()
                self.assertEqual(activation.called, deploys)
                self.assertEqual((m.STATE/'deployed-commit').exists(), deploys)
                if not deploys:
                    self.assertEqual([args[:2] for args in self.calls], [('git', 'ls-remote')])
                    self.assertEqual((self.compose/'.env').read_text(), 'LATEX_IMAGE=old-image\nLATEX_PORT=8080\n')
    def test_hours_do_not_stop_an_explicit_deployment(self):
        m.set_hours('03:00-06:00')
        with self.at('15:00'), patch.object(m, 'compose') as activation, patch.object(m, 'wait_ready'):
            m.deploy(SHA)
            activation.assert_called()
        self.assertEqual((m.STATE/'deployed-commit').read_text().strip(), SHA)
    def test_hours_that_end_during_the_pull_stop_the_poll_before_any_change(self):
        m.set_hours('03:00-06:00')
        clocks = [m.datetime.datetime(2026, 12, 24, 5, 59, tzinfo=m.INDIA), m.datetime.datetime(2026, 12, 24, 6, 1, tzinfo=m.INDIA)]
        with patch.object(m, 'now_in_india', side_effect=clocks), patch.object(m, 'compose') as activation:
            m.deploy()
            activation.assert_not_called()
        self.assertIn(('docker', 'pull', BASE), self.calls)
        self.assertEqual(list(m.STATE.glob('before-*')), [])
    def test_hours_are_checked_when_they_are_set_and_when_they_are_read(self):
        for wrong in ('', '3-6', '03:00', '03:00-03:00', '0३:00-03:00', '0३:00-06:00',
                      '24:00-06:00', '03:00-06:60', '03:00-06:00 IST', 'never'):
            with self.subTest(wrong), self.assertRaisesRegex(ValueError, 'hours are written as'):
                m.set_hours(wrong)
        self.assertFalse((m.STATE/'hours').exists())
        m.STATE.mkdir(exist_ok=True)
        (m.STATE/'hours').write_text('at night\n')
        with patch.object(m, 'compose') as activation, self.assertRaisesRegex(ValueError, 'at night'):
            m.deploy()  # a file with a mistake must not mean any time
        activation.assert_not_called()
    def test_set_hours_replaces_the_file_atomically(self):
        m.set_hours('03:00-06:00')
        with patch.object(m.os, 'replace', wraps=m.os.replace) as replace:
            m.set_hours('23:00-05:00')
        replace.assert_called_once()
        self.assertEqual((m.STATE/'hours').read_text(), '23:00-05:00\n')
        self.assertEqual(list(m.STATE.glob('.hours-*')), [])
    def test_hours_are_those_of_india_whatever_the_server_is_set_to(self):
        self.assertEqual(m.now_in_india().utcoffset(), m.datetime.timedelta(hours=5, minutes=30))
    def online(self, *answers):
        """The answers of the service that holds the editors' connections, one per count."""
        answers = iter(answers)
        def docker(*args, **kwargs):
            if args[:3] == ('docker', 'exec', 'iitmandi-latex'):
                self.calls.append(args)
                answer = next(answers)
                if isinstance(answer, int):
                    raise m.subprocess.CalledProcessError(answer, args)
                return answer if isinstance(answer, str) else json.dumps(answer)
            return self.fake_run(*args, **kwargs)
        return patch.object(m, 'run', side_effect=docker)
    @staticmethod
    def editors(*users):
        return [{'client_id': f'c{i}', 'project_id': 'p', 'user_id': user, 'email': 'someone@example.com'}
                for i, user in enumerate(users)]
    def test_the_poller_waits_until_fewer_people_have_a_project_open(self):
        for users, deploys in [((), True), (('a', 'b'), True), (('a', 'b', 'c'), False),
                               (('a', 'a', 'a', 'b'), True),  # tabs of one person
                               (('a', 'anonymous-user', 'anonymous-user'), False)]:
            with self.subTest(users=users), self.online(self.editors(*users), self.editors(*users)), \
                    patch.object(m, 'compose') as activation, patch.object(m, 'wait_ready'), \
                    patch('builtins.print') as said:
                self.start_over('8080', self.status_url)
                m.set_fewer_than('3')
                m.deploy()
                self.assertEqual(activation.called, deploys)
                self.assertEqual((m.STATE/'deployed-commit').exists(), deploys)
                if not deploys:
                    self.assertFalse(any(args[:2] == ('docker', 'pull') for args in self.calls))
                    self.assertEqual((self.compose/'.env').read_text(), 'LATEX_IMAGE=old-image\nLATEX_PORT=8080\n')
                    self.assertIn('waits until fewer than 3 people have a project open; now 3', str(said.call_args_list))
                self.assertNotIn('someone@example.com', str(said.call_args_list))
    def test_people_who_come_during_the_pull_stop_the_poll_before_any_change(self):
        m.set_fewer_than('3')
        with self.online(self.editors('a'), self.editors('a', 'b', 'c')), patch.object(m, 'compose') as activation:
            m.deploy()
            activation.assert_not_called()
        self.assertIn(('docker', 'pull', BASE), self.calls)
        self.assertEqual(list(m.STATE.glob('before-*')), [])
    def test_an_unknown_number_of_people_is_not_taken_for_nobody(self):
        m.set_fewer_than('3')
        for answer in (28, 22, 'not json', {'error': 1}, [{'project_id': 'p'}]):
            with self.subTest(answer=answer), self.online(answer), patch.object(m, 'compose') as activation, \
                    self.assertRaisesRegex(RuntimeError, 'so nothing is installed'):
                m.deploy()
            activation.assert_not_called()
    def test_an_app_that_is_down_can_still_be_updated(self):
        for container, answers in [(None, ()), (self.container, (7, 7))]:
            with self.subTest(container=container), self.online(*answers), \
                    patch.object(m, 'compose') as activation, patch.object(m, 'wait_ready'):
                self.start_over('8080', self.status_url)
                self.container = container
                m.set_fewer_than('3')
                m.deploy()
                activation.assert_called()
    def test_people_online_do_not_stop_an_explicit_deployment(self):
        m.set_fewer_than('1')
        with self.online(), patch.object(m, 'compose') as activation, patch.object(m, 'wait_ready'):
            m.deploy(SHA)
            activation.assert_called()
    def test_the_number_of_people_is_checked_when_it_is_set_and_when_it_is_read(self):
        for wrong in ('', '0', '-1', '03', '2.5', 'three', '३', '3 people', '99999'):
            with self.subTest(wrong), self.assertRaisesRegex(ValueError, 'whole number'):
                m.set_fewer_than(wrong)
        m.set_fewer_than('3')
        self.assertEqual((m.STATE/'fewer-than').read_text(), '3\n')
        m.set_fewer_than('any')
        self.assertFalse((m.STATE/'fewer-than').exists())
        (m.STATE/'fewer-than').write_text('few\n')
        with patch.object(m, 'compose') as activation, self.assertRaisesRegex(ValueError, 'few'):
            m.deploy()  # a file with a mistake must not mean any number
        activation.assert_not_called()
    def test_explicit_rollback_waits_for_a_running_deployment(self):
        m.STATE.mkdir()
        with (m.STATE/'lock').open('w') as running, patch.object(m, 'compose'), patch.object(m, 'wait_ready'):
            fcntl.flock(running, fcntl.LOCK_EX)
            m.deploy()
            self.assertEqual(self.calls, [])
            rollback = threading.Thread(target=m.deploy, args=(SHA,))
            rollback.start()
            rollback.join(0.5)
            self.assertTrue(rollback.is_alive())
            self.assertEqual(self.calls, [])
            fcntl.flock(running, fcntl.LOCK_UN)
            rollback.join(30)
            self.assertFalse(rollback.is_alive())
        self.assertEqual((m.STATE/'deployed-commit').read_text().strip(), SHA)
    def test_service_skips_timer_runs_while_held(self):
        unit = SCRIPT.with_name('iitmandi-latex-deploy.service').read_text()
        self.assertIn('ConditionPathExists=!/srv/iitmandi-latex/deploy/hold\n', unit)
        self.assertIn('ExecStart=/usr/bin/python3 /srv/iitmandi-latex/deploy.py\n', unit)
    def test_timer_schedules_a_run_after_it_is_enabled_again(self):
        timer = SCRIPT.with_name('iitmandi-latex-deploy.timer').read_text()
        self.assertIn('OnActiveSec=120\n', timer)
        self.assertIn('OnUnitInactiveSec=60\n', timer)
    def fake_docker(self, mongo_state):
        """Docker in which `docker compose up` fails and MongoDB is in mongo_state."""
        def docker(*args, **kwargs):
            if args[:3] == ('docker', 'compose', 'up'):
                self.calls.append(args)
                raise subprocess.CalledProcessError(1, args)
            if args[:3] == ('docker', 'compose', 'ps'):
                return 'mongo-container\n'
            if args[:2] == ('docker', 'inspect'):
                return json.dumps(mongo_state)
            return self.fake_run(*args, **kwargs)
        return docker
    def test_unready_database_is_reported_instead_of_the_compose_exit_status(self):
        mongo = {'Status': 'running', 'Running': True, 'Health': {'Status': 'unhealthy', 'Log': [
            {'ExitCode': 1, 'Output': 'MongoNetworkError: connect ECONNREFUSED 127.0.0.1:27017\n'},
            {'ExitCode': 1, 'Output': NEVER_INITIATED + '\n'}]}}
        with patch.object(m, 'run', side_effect=self.fake_docker(mongo)):
            with self.assertRaises(RuntimeError) as failure:
                m.compose('up', '-d', '--remove-orphans')
        self.assertEqual(str(failure.exception), 'MongoDB is unhealthy, so the app was not started: ' + NEVER_INITIATED)
        self.assertTrue(failure.exception.__suppress_context__)
        for status, words in (('exited', 'stopped'), ('restarting', 'keeps restarting')):
            mongo = {'Status': status, 'Running': status == 'restarting', 'ExitCode': 14,
                     'Health': {'Status': 'starting', 'Log': []}}
            with self.subTest(status=status), patch.object(m, 'run', side_effect=self.fake_docker(mongo)):
                with self.assertRaisesRegex(RuntimeError, re.escape(f'MongoDB {words} (exit code 14), so the app was not started')):
                    m.compose('up', '-d', '--remove-orphans')
    def test_other_compose_failures_keep_their_own_error(self):
        for mongo in ({'Status': 'running', 'Running': True, 'Health': {'Status': 'healthy'}},
                      {'Status': 'running', 'Running': True, 'Health': {'Status': 'starting'}},
                      {'Status': 'created', 'Running': False, 'ExitCode': 0}):
            with self.subTest(mongo=mongo), patch.object(m, 'run', side_effect=self.fake_docker(mongo)):
                with self.assertRaises(subprocess.CalledProcessError):
                    m.compose('up', '-d', '--remove-orphans')
        with patch.object(m, 'run', side_effect=subprocess.CalledProcessError(1, 'stop')) as docker:
            with self.assertRaises(subprocess.CalledProcessError):
                m.compose('stop', 'sharelatex')
            docker.assert_called_once()
    def test_deployment_waiting_on_a_database_that_never_becomes_ready_fails_with_its_reason(self):
        reason = 'replica set overleaf has no writable primary yet (this member: mongo:27017, primary: none)'
        mongo = {'Status': 'running', 'Running': True,
                 'Health': {'Status': 'unhealthy', 'Log': [{'ExitCode': 1, 'Output': reason}]}}
        with patch.object(m, 'run', side_effect=self.fake_docker(mongo)), patch.object(m, 'wait_ready') as ready:
            with self.assertRaisesRegex(RuntimeError, re.escape('MongoDB is unhealthy, so the app was not started: ' + reason)):
                m.deploy(SHA)
            ready.assert_not_called()
        self.assertEqual(sum(call[:3] == ('docker', 'compose', 'up') for call in self.calls), 2)
        self.assertEqual((self.compose/'docker-compose.yml').read_text(), 'old configuration\n')
        self.assertEqual(m.env(self.compose/'.env')['LATEX_IMAGE'], 'old-image')
        self.assertFalse((m.STATE/'deployed-commit').exists())
    def signature_checks(self):
        return [args for args in self.calls if m.COSIGN in args]
    def test_poll_installs_only_what_the_staging_build_signed(self):
        with patch.object(m, 'compose'), patch.object(m, 'wait_ready'):
            m.deploy()
        [check] = self.signature_checks()
        self.assertEqual(check[-1], DIGEST)
        self.assertIn('https://github.com/AcadSecy/iitmandi-latex-deploy/.github/workflows/pi-image.yml@refs/heads/staging', check)
        self.assertLess(self.calls.index(check), self.calls.index(('docker', 'pull', BASE)))
        self.assertEqual((m.STATE/'deployed-commit').read_text().strip(), SHA)
    def test_unsigned_image_changes_nothing(self):
        def unsigned(*args, **kwargs):
            if m.COSIGN in args:
                raise m.subprocess.CalledProcessError(10, args)
            return self.fake_run(*args, **kwargs)
        with patch.object(m, 'run', side_effect=unsigned), patch.object(m, 'compose') as activation:
            with self.assertRaisesRegex(RuntimeError, 'not signed by the build of refs/heads/staging'):
                m.deploy()
            activation.assert_not_called()
        self.assertEqual((self.compose/'.env').read_text(), 'LATEX_IMAGE=old-image\nLATEX_PORT=8080\n')
        self.assertFalse((m.STATE/'deployed-commit').exists())
    def test_explicit_rollback_needs_no_signature(self):
        with patch.object(m, 'compose'), patch.object(m, 'wait_ready'):
            m.deploy(SHA)
        self.assertEqual(self.signature_checks(), [])
    def test_wrong_revision_does_not_touch_config_or_start_containers(self):
        self.revision = 'b'*40
        with patch.object(m, 'compose') as activation:
            with self.assertRaisesRegex(RuntimeError, 'source revision'):
                m.deploy(SHA)
            activation.assert_not_called()
        self.assertEqual((self.compose/'.env').read_text(), 'LATEX_IMAGE=old-image\nLATEX_PORT=8080\n')
    def test_failed_start_restores_config_compile_alias_and_keeps_secrets(self):
        calls=[]
        def activate(*args):
            calls.append(args)
            if len(calls)==2: raise RuntimeError('simulated failed app start')
        with patch.object(m, 'compose', side_effect=activate), patch.object(m, 'wait_ready') as ready:
            with self.assertRaisesRegex(RuntimeError, 'simulated failed'):
                m.deploy(SHA)
            ready.assert_called_once_with('old-image')
        self.assertEqual((self.compose/'docker-compose.yml').read_text(), 'old configuration\n')
        self.assertEqual((self.compose/'secrets.env').read_text(), 'invitation-secret-that-must-survive\n')
        self.assertEqual(m.env(self.compose/'.env')['LATEX_IMAGE'], 'old-image')
        self.assertIn(('docker','tag','sha256:oldbase','iitmandi/texlive-pi:2026.1'), self.calls)
        self.assertFalse((m.STATE/'deployed-commit').exists())

    def test_failed_first_deploy_cleans_up_and_can_retry_immediately(self):
        (self.compose / '.env').unlink()
        original_config = (self.compose / 'docker-compose.yml').read_text()
        image = f'{m.IMAGE}:{SHA}'

        def compose_call(*args):
            if args == ('stop', 'sharelatex'):
                self.assertEqual(m.env(self.compose / '.env')['LATEX_IMAGE'], image)

        def docker_call(args, **_kwargs):
            if args[:3] == ['docker', 'image', 'inspect']:
                return subprocess.CompletedProcess(args, 1, '', f'Error: No such image: {args[-1]}\n')
            return types.SimpleNamespace(returncode=0, stdout='')

        with patch.object(m.subprocess, 'run', side_effect=docker_call), \
                patch.object(m, 'compose', side_effect=compose_call) as activation, \
                patch.object(m, 'wait_ready', side_effect=[RuntimeError('failed readiness'), None]):
            with self.assertRaisesRegex(RuntimeError, 'failed readiness'):
                m.deploy(SHA)
            self.assertEqual(activation.call_args_list, [CONFIG, UP, STOP])
            self.assertFalse((self.compose / '.env').exists())
            self.assertFalse((self.compose / 'server.env').exists())
            self.assertFalse((self.compose / 'mongodb-init-replica-set.js').exists())
            self.assertEqual((self.compose / 'docker-compose.yml').read_text(), original_config)
            self.assertIn(('docker', 'image', 'rm', 'iitmandi/texlive-pi:2026.1'), self.calls)
            self.assertFalse((m.STATE / 'deployed-commit').exists())
            m.deploy(SHA)

        self.assertEqual(m.env(self.compose / '.env')['LATEX_IMAGE'], image)
        self.assertEqual((m.STATE / 'deployed-commit').read_text().strip(), SHA)

    def first_install(self):
        """Lay out compose/ as README steps 2-4 leave it before the first deploy.py run."""
        env_text = ('# written by the operator\n'
                    'LATEX_DATA=/srv/iitmandi-latex/data\n'
                    'LATEX_PORT=8080\n'
                    'LATEX_IMAGE=' + IMAGE + '\n')
        (self.compose / '.env').write_text(env_text)
        (self.compose / 'server.env').write_text('operator copy of server.env\n')
        return env_text

    def test_first_install_retries_stopping_the_app_before_restoring_files(self):
        (self.compose / '.env').unlink()
        stop_error = subprocess.TimeoutExpired(['docker', 'compose', 'stop'], 30)

        def fail_stop(*args):
            if args[0] == 'stop':
                raise stop_error
            self.fake_compose(*args)

        with patch.object(m, 'compose', side_effect=fail_stop), \
             patch.object(m, 'wait_ready', side_effect=RuntimeError('failed readiness')), \
             self.assertRaises(subprocess.TimeoutExpired):
            m.deploy(SHA)

        m.hold('checking')
        with patch.object(m, 'compose', side_effect=self.fake_compose) as activation:
            m.deploy()
        self.assertEqual(activation.call_args_list, [STOP])
        self.assertIsNone(self.container)
        self.assertFalse((self.compose / '.env').exists())
        self.assertFalse((m.STATE / 'attempt.json').exists())

    def test_a_bootstrap_env_does_not_make_an_interrupted_first_install_successful(self):
        for after_up in (False, True):
            with self.subTest(after_up=after_up):
                env_text = self.first_install()
                self.container = None

                def interrupt(*args):
                    if not after_up and args[0] == 'config':
                        raise _SimulatedKill()
                    self.fake_compose(*args)

                with patch.object(m, 'compose', side_effect=interrupt), \
                     patch.object(m, 'wait_ready', side_effect=_SimulatedKill), \
                     self.assertRaises(_SimulatedKill):
                    m.deploy(SHA)
                m.hold('checking')
                with patch.object(m, 'compose', side_effect=self.fake_compose) as activation:
                    m.deploy()
                self.assertEqual(activation.call_args_list, [STOP] if after_up else [])
                self.assertIsNone(self.container)
                self.assertEqual((self.compose / '.env').read_text(), env_text)
                self.assertFalse((m.STATE / 'attempt.json').exists())
                m.resume()

    def test_legacy_attempt_recovers_an_interrupted_first_install(self):
        env_text = self.first_install()
        self.container = None
        with patch.object(m, 'wait_ready', side_effect=_SimulatedKill), \
             self.assertRaises(_SimulatedKill):
            m.deploy(SHA)
        record = m.STATE / 'attempt.json'
        attempt = json.loads(record.read_text())
        attempt.pop('previous_image', None)
        attempt.pop('activating', None)
        record.write_text(json.dumps(attempt))

        m.hold('checking')
        with patch.object(m, 'compose', side_effect=self.fake_compose) as activation:
            m.deploy()
        self.assertEqual(activation.call_args_list, [STOP])
        self.assertIsNone(self.container)
        self.assertEqual((self.compose / '.env').read_text(), env_text)
        self.assertFalse(record.exists())

    def test_a_failed_new_candidate_does_not_start_an_unfinished_first_install(self):
        for legacy in (False, True):
            with self.subTest(legacy=legacy):
                self.start_over('8080', self.status_url)
                env_text = self.first_install()
                self.container = None
                self.revision = SHA
                with patch.object(m, 'compose', side_effect=self.fake_compose), \
                     patch.object(m, 'wait_ready', side_effect=_SimulatedKill), \
                     self.assertRaises(_SimulatedKill):
                    m.deploy(SHA)
                if legacy:
                    record = m.STATE / 'attempt.json'
                    attempt = json.loads(record.read_text())
                    attempt.pop('previous_image', None)
                    attempt.pop('activating', None)
                    record.write_text(json.dumps(attempt))

                self.revision = 'b' * 40
                with patch.object(m, 'compose', side_effect=self.fake_compose) as activation, \
                     patch.object(m, 'wait_ready', side_effect=[RuntimeError('failed readiness'), None]), \
                     self.assertRaisesRegex(RuntimeError, 'failed readiness'):
                    m.deploy(self.revision)
                self.assertEqual(activation.call_args_list, [STOP, CONFIG, UP, STOP])
                self.assertIsNone(self.container)
                self.assertEqual((self.compose / '.env').read_text(), env_text)
                self.assertFalse((m.STATE / 'last-success.json').exists())

    def candidate_pulled_alias_missing(self, args, **_kwargs):
        # deploy.py has already pulled the candidate; the compile-image alias does not exist.
        if args[:3] == ['docker', 'image', 'inspect'] and args[-1] == IMAGE:
            return types.SimpleNamespace(returncode=0, stdout='sha256:candidate\n')
        if args[:3] == ['docker', 'image', 'inspect']:
            return subprocess.CompletedProcess(args, 1, '', f'Error: No such image: {args[-1]}\n')
        return types.SimpleNamespace(returncode=0, stdout='')

    def test_failed_first_install_with_candidate_in_env_stops_app(self):
        env_text = self.first_install()
        with patch.object(m.subprocess, 'run', side_effect=self.candidate_pulled_alias_missing), \
                patch.object(m, 'compose') as activation, \
                patch.object(m, 'wait_ready', side_effect=RuntimeError('failed readiness')) as ready:
            with self.assertRaisesRegex(RuntimeError, 'failed readiness'):
                m.deploy(SHA)
        self.assertEqual(activation.call_args_list, [CONFIG, UP, STOP])
        self.assertEqual(ready.call_args_list, [call(IMAGE)])
        self.assertEqual((self.compose / '.env').read_text(), env_text)
        self.assertEqual((self.compose / 'server.env').read_text(), 'operator copy of server.env\n')
        self.assertEqual((self.compose / 'docker-compose.yml').read_text(), 'old configuration\n')
        self.assertFalse((self.compose / 'mongodb-init-replica-set.js').exists())
        self.assertIn(('docker', 'image', 'rm', ALIAS), self.calls)
        self.assertFalse((m.STATE / 'deployed-commit').exists())
        self.assertFalse((m.STATE / 'last-success.json').exists())

        # The next run starts from the operator's files and completes.
        with patch.object(m.subprocess, 'run', side_effect=self.candidate_pulled_alias_missing), \
                patch.object(m, 'compose') as activation, patch.object(m, 'wait_ready') as ready:
            m.deploy(SHA)
        self.assertEqual(activation.call_args_list, [CONFIG, UP])
        self.assertEqual(ready.call_args_list, [call(IMAGE)])
        self.assertEqual(m.env(self.compose / '.env'), {
            'LATEX_DATA': '/srv/iitmandi-latex/data', 'LATEX_PORT': '8080', 'LATEX_IMAGE': IMAGE})
        self.assertEqual((m.STATE / 'deployed-commit').read_text(), SHA + '\n')
        self.assertIsNone(json.loads((m.STATE / 'last-success.json').read_text())['previous_image'])

    def test_first_install_invalid_config_restores_files_without_stopping(self):
        env_text = self.first_install()
        (self.compose / 'server.env').unlink()

        def activate(*args):
            if args == ('config', '--quiet'):
                raise RuntimeError('simulated invalid configuration')

        with patch.object(m.subprocess, 'run', side_effect=self.candidate_pulled_alias_missing), \
                patch.object(m, 'compose', side_effect=activate) as activation, \
                patch.object(m, 'wait_ready') as ready:
            with self.assertRaisesRegex(RuntimeError, 'invalid configuration'):
                m.deploy(SHA)
        self.assertEqual(activation.call_args_list, [CONFIG])
        ready.assert_not_called()
        self.assertEqual((self.compose / '.env').read_text(), env_text)
        self.assertEqual((self.compose / 'docker-compose.yml').read_text(), 'old configuration\n')
        self.assertFalse((self.compose / 'server.env').exists())
        self.assertFalse((self.compose / 'mongodb-init-replica-set.js').exists())
        self.assertIn(('docker', 'image', 'rm', ALIAS), self.calls)
        self.assertFalse((m.STATE / 'deployed-commit').exists())

    def cut_off(self):
        """An attempt that ends while the app starts, as in a power cut: no clean-up runs."""
        with patch.object(m, 'wait_ready', side_effect=KeyboardInterrupt), \
                patch.object(m, 'compose', side_effect=self.fake_compose), \
                patch.object(m.shutil, 'rmtree'), self.assertRaises(KeyboardInterrupt):
            m.deploy(SHA)
        self.assertIn('LATEX_IMAGE=' + IMAGE, (self.compose/'.env').read_text())
    def test_a_deployment_after_one_that_was_cut_off_can_still_go_back(self):
        self.cut_off()
        with patch.object(m, 'compose', side_effect=self.fake_compose):
            m.deploy(SHA)
        self.assertEqual(self.container[0], IMAGE)
        success = json.loads((m.STATE/'last-success.json').read_text())
        self.assertEqual(success['previous_image'], 'old-image')
        self.assertIn('LATEX_IMAGE=old-image', (Path(success['config_backup'])/'.env').read_text())
        self.assertFalse((m.STATE/'attempt.json').exists())
    def test_a_bad_version_that_was_cut_off_does_not_stay(self):
        self.cut_off()
        with patch.object(m, 'compose', side_effect=self.fake_compose), \
                patch.object(m, 'wait_ready', side_effect=[RuntimeError('app keeps restarting'), None]), \
                self.assertRaisesRegex(RuntimeError, 'keeps restarting'):
            m.deploy(SHA)
        self.assertEqual(self.container[0], 'old-image')
        self.assertEqual((self.compose/'docker-compose.yml').read_text(), 'old configuration\n')
        self.assertIn(('docker', 'tag', 'sha256:oldbase', ALIAS), self.calls)
        self.assertFalse((m.STATE/'attempt.json').exists())
    def test_downloads_of_a_deployment_that_was_cut_off_are_cleared(self):
        left = m.STATE/'source-left'
        (left/'source').mkdir(parents=True)
        with patch.object(m, 'compose', side_effect=self.fake_compose):
            m.deploy(SHA)
        self.assertEqual(list(m.STATE.glob('source-*')), [])
    def test_downloads_of_a_cut_off_deployment_are_cleared_while_held(self):
        (m.STATE/'source-left'/'source').mkdir(parents=True)
        m.hold('checking')
        with patch.object(m, 'compose', side_effect=self.fake_compose):
            m.deploy()
        self.assertEqual(list(m.STATE.glob('source-*')), [])
    def test_a_version_set_up_by_hand_after_a_cut_off_is_kept(self):
        self.cut_off()
        (self.compose/'.env').write_text('LATEX_IMAGE=by-hand\nLATEX_PORT=8080\n')
        with patch.object(m, 'compose', side_effect=self.fake_compose):
            m.deploy(SHA)
        self.assertEqual(json.loads((m.STATE/'last-success.json').read_text())['previous_image'], 'by-hand')
    def test_a_completed_attempt_cut_off_before_cleanup_is_not_undone(self):
        with patch.object(m, 'compose', side_effect=self.fake_compose):
            m.deploy(SHA)
        success_a = json.loads((m.STATE/'last-success.json').read_text())
        # Simulate a cut-off between writing last-success.json and removing attempt.json.
        (m.STATE/'attempt.json').write_text(json.dumps({
            'commit': SHA, 'config_backup': success_a['config_backup'], 'compile_image': 'sha256:oldbase'}))
        sha_b = 'b' * 40
        self.revision = sha_b
        with patch.object(m, 'compose', side_effect=self.fake_compose), \
                patch.object(m, 'wait_ready', side_effect=[RuntimeError('bad candidate'), None]), \
                self.assertRaisesRegex(RuntimeError, 'bad candidate'):
            m.deploy(sha_b)
        self.assertEqual(self.container[0], IMAGE)
        self.assertEqual(m.env(self.compose/'.env')['LATEX_IMAGE'], IMAGE)
        self.assertFalse((m.STATE/'attempt.json').exists())
    def test_first_install_without_compile_alias_removes_it_after_cut_off_and_failure(self):
        self.first_install()
        with patch.object(m.subprocess, 'run', side_effect=self.candidate_pulled_alias_missing), \
                patch.object(m, 'compose', side_effect=self.fake_compose), \
                patch.object(m, 'wait_ready', side_effect=KeyboardInterrupt), \
                patch.object(m.shutil, 'rmtree'), self.assertRaises(KeyboardInterrupt):
            m.deploy(SHA)
        self.assertEqual(json.loads((m.STATE/'attempt.json').read_text())['compile_image'], '')
        # After the cut-off, docker tag has already created ALIAS pointing to the candidate base.
        with patch.object(m.subprocess, 'run', return_value=types.SimpleNamespace(returncode=0, stdout='sha256:newbase\n')), \
                patch.object(m, 'compose', side_effect=self.fake_compose), \
                patch.object(m, 'wait_ready', side_effect=RuntimeError('failed readiness')), \
                self.assertRaisesRegex(RuntimeError, 'failed readiness'):
            m.deploy(SHA)
        self.assertIn(('docker', 'image', 'rm', ALIAS), self.calls)
        self.assertNotIn(('docker', 'tag', 'sha256:newbase', ALIAS), self.calls)
        self.assertFalse((m.STATE/'attempt.json').exists())
    def test_first_install_without_env_is_undone_after_cut_off(self):
        (self.compose/'.env').unlink()
        original_config = (self.compose/'docker-compose.yml').read_text()
        with patch.object(m.subprocess, 'run', side_effect=self.candidate_pulled_alias_missing), \
                patch.object(m, 'compose', side_effect=self.fake_compose), \
                patch.object(m, 'wait_ready', side_effect=KeyboardInterrupt), \
                patch.object(m.shutil, 'rmtree'), self.assertRaises(KeyboardInterrupt):
            m.deploy(SHA)
        self.assertTrue((self.compose/'.env').exists())
        with patch.object(m.subprocess, 'run', side_effect=self.candidate_pulled_alias_missing), \
                patch.object(m, 'compose', side_effect=self.fake_compose), \
                patch.object(m, 'wait_ready', side_effect=RuntimeError('failed readiness')), \
                self.assertRaisesRegex(RuntimeError, 'failed readiness'):
            m.deploy(SHA)
        self.assertFalse((self.compose/'.env').exists())
        self.assertFalse((self.compose/'server.env').exists())
        self.assertFalse((self.compose/'mongodb-init-replica-set.js').exists())
        self.assertEqual((self.compose/'docker-compose.yml').read_text(), original_config)
        self.assertFalse((m.STATE/'attempt.json').exists())
    def test_configuration_backup_is_private_and_dated(self):
        with patch.object(m, 'compose'), patch.object(m, 'wait_ready'):
            m.deploy(SHA)
        backup = Path(json.loads((m.STATE / 'last-success.json').read_text())['config_backup'])
        self.assertEqual(backup.parent.parent, m.STATE)
        self.assertRegex(backup.parent.name, r'^before-\d{8}-\d{6}-')
        self.assertEqual(backup.parent.stat().st_mode & 0o777, 0o700)
        self.assertEqual((backup / 'docker-compose.yml').read_text(), 'old configuration\n')

    def test_old_configuration_copies_are_pruned_but_the_rollback_copy_is_kept(self):
        m.STATE.mkdir()
        old = [m.STATE / f'before-202611{day:02d}-120000-x' for day in range(1, 21)]
        for path in old:
            (path / 'compose').mkdir(parents=True)
        # The copy a manual rollback restores from is the oldest one here.
        (m.STATE / 'last-success.json').write_text(json.dumps({'config_backup': str(old[0] / 'compose')}))
        (m.STATE / 'before-not-a-directory').write_text('not a copy\n')
        with patch.object(m, 'compose'), patch.object(m, 'wait_ready'):
            m.deploy(SHA)
        new = Path(json.loads((m.STATE / 'last-success.json').read_text())['config_backup']).parent.name
        left = sorted(path.name for path in m.STATE.glob('before-*') if path.is_dir())
        self.assertEqual(left, sorted([old[0].name] + [path.name for path in old[7:]] + [new]))
        self.assertEqual(len(left), m.KEEP_CONFIG_COPIES + 1)
        self.assertTrue((m.STATE / 'before-not-a-directory').is_file())

    def test_success_keeps_secrets_and_records_exact_commit(self):
        with patch.object(m, 'compose'), patch.object(m, 'wait_ready') as ready:
            m.deploy(SHA)
            ready.assert_called_once_with(m.IMAGE+':'+SHA)
        self.assertEqual((self.compose/'secrets.env').read_text(), 'invitation-secret-that-must-survive\n')
        self.assertEqual((m.STATE/'deployed-commit').read_text().strip(), SHA)
        self.assertEqual(m.env(self.compose/'.env')['LATEX_IMAGE'], m.IMAGE+':'+SHA)
    def test_mongo_init_script_is_readable_by_the_mongo_container(self):
        # The mongo image runs it as uid 999 on an empty data directory.
        with patch.object(m, 'compose'), patch.object(m, 'wait_ready'):
            m.deploy(SHA)
        self.assertEqual((self.compose/'mongodb-init-replica-set.js').stat().st_mode & 0o777, 0o644)
        self.assertEqual((self.compose/'secrets.env').read_text(), 'invitation-secret-that-must-survive\n')

    # The deployment paths below run the real readiness check against the fake host.
    def test_new_deployment_is_checked_on_its_published_port(self):
        image = m.IMAGE+':'+SHA
        for latex_port, url in self.ports:
            with self.subTest(LATEX_PORT=latex_port):
                self.start_over(latex_port, url)
                with patch.object(m, 'compose', side_effect=self.fake_compose):
                    m.deploy(SHA)
                self.assertEqual(self.container, (image, self.published(latex_port)))
                self.assertEqual(self.probes, [url])
                self.assertEqual(m.env(self.compose/'.env').get('LATEX_PORT'), latex_port)
                self.assertEqual((m.STATE/'deployed-commit').read_text().strip(), SHA)
    def test_already_running_commit_is_checked_without_restarting(self):
        image = m.IMAGE+':'+SHA
        for latex_port, url in self.ports:
            with self.subTest(LATEX_PORT=latex_port):
                self.start_over(latex_port, url, image)
                m.STATE.mkdir()
                (m.STATE/'deployed-commit').write_text(SHA+'\n')
                with patch.object(m, 'compose') as activation:
                    m.deploy(SHA)
                    activation.assert_not_called()
                self.assertEqual(self.probes, [url])
                self.assertNotIn(('docker', 'pull', image), self.calls)
    def test_rollback_checks_the_restored_image_on_its_published_port(self):
        for latex_port, url in self.ports:
            with self.subTest(LATEX_PORT=latex_port):
                self.start_over(latex_port, url)
                old_env = (self.compose/'.env').read_text()
                activations = []
                def activate(*args):
                    activations.append(args)
                    if args[0] == 'up' and m.env(self.compose/'.env')['LATEX_IMAGE'] != 'old-image':
                        self.container = None  # the new image did not start
                        raise RuntimeError('simulated failed app start')
                    self.fake_compose(*args)
                with patch.object(m, 'compose', side_effect=activate):
                    with self.assertRaisesRegex(RuntimeError, 'simulated failed'):
                        m.deploy(SHA)
                self.assertEqual(activations[-1], ('up', '-d', '--remove-orphans'))
                self.assertEqual((self.compose/'.env').read_text(), old_env)
                self.assertEqual(self.container, ('old-image', self.published(latex_port)))
                self.assertEqual(self.probes, [url])
                self.assertFalse((m.STATE/'deployed-commit').exists())

    # Git access: a second image and a second compose file, only while it is on.
    def compose_files(self):
        return m.env(self.compose/'.env').get('COMPOSE_FILE')
    def git_pulls(self):
        return [args[2] for args in self.calls if args[:2] == ('docker', 'pull') and args[2].endswith('-git')]
    def install(self, commit=SHA, **how):
        """Run deploy.py; returns the compose calls and what it printed."""
        with patch.object(m, 'compose', side_effect=self.fake_compose) as activation, \
                patch('builtins.print') as printed:
            m.deploy(commit, **how)
        return activation.call_args_list, ' '.join(str(c.args[0]) for c in printed.call_args_list)
    def test_without_the_switch_nothing_of_git_is_downloaded_or_started(self):
        self.assertEqual(self.install()[0], [CONFIG, UP])
        self.assertEqual(self.git_pulls(), [])
        self.assertIsNone(self.compose_files())
        self.assertNotRegex((SCRIPT.with_name('docker-compose.yml')).read_text(), '(?i)git.?bridge|-git')
        self.assertNotRegex((SCRIPT.with_name('server.env')).read_text(), '(?im)^git_bridge')
    def test_git_is_switched_on_and_off_with_the_installed_version(self):
        self.install()
        success = (m.STATE/'last-success.json').read_text()
        (self.compose/'docker-compose.override.yml').write_text('services: {}\n')
        git_data = self.root/'data'/'git-bridge'/'000000000000000000000000'
        git_data.mkdir(parents=True)
        (git_data/'HEAD').write_text('ref: refs/heads/main\n')
        self.calls.clear()
        calls, printed = self.install(None, git=True)
        self.assertEqual(calls, [CONFIG, UP])
        self.assertIn('Git access is on', printed)
        self.assertEqual(self.git_pulls(), [IMAGE + '-git'])
        self.assertEqual(len(self.signature_checks()), 1)
        self.assertEqual(self.compose_files(), 'docker-compose.yml:docker-compose.override.yml:git-access.yml')
        self.assertTrue((self.compose/'git-access.yml').is_file())
        # The next poll leaves it alone, and the version to go back to is still known
        self.assertEqual(self.install(None)[0], [])
        self.assertEqual((m.STATE/'last-success.json').read_text(), success)
        self.assertFalse((m.STATE/'attempt.json').exists())
        self.calls.clear()
        calls_off, _ = self.install(None, git=False)
        self.assertEqual(calls_off, [CONFIG, UP])
        self.assertFalse(any(a in ('down', '-v', '--volumes') for c in calls_off for a in c.args))
        self.assertTrue((git_data/'HEAD').is_file())
        self.assertIsNone(self.compose_files())
        self.assertEqual(self.git_pulls(), [])
        self.assertEqual(self.install(None)[0], [])
        self.assertEqual((m.STATE/'last-success.json').read_text(), success)
    def test_git_stays_on_with_the_next_version_which_must_be_signed_too(self):
        self.install()
        self.install(None, git=True)
        self.staging = self.revision = 'b'*40
        self.calls.clear()
        self.assertEqual(self.install(None)[0], [CONFIG, UP])
        self.assertEqual(self.git_pulls(), [m.IMAGE + ':' + 'b'*40 + '-git'])
        self.assertEqual(len(self.signature_checks()), 2)
        self.assertEqual(self.compose_files(), 'docker-compose.yml:git-access.yml')
    def test_an_unsigned_git_image_is_never_started(self):
        self.install()
        before = (self.compose/'.env').read_text()
        with patch.object(m, 'verify_signature', side_effect=RuntimeError('not signed')), \
                self.assertRaisesRegex(RuntimeError, 'not signed'):
            self.install(None, git=True)
        self.assertEqual((self.compose/'.env').read_text(), before)
        self.assertFalse((m.STATE/'git-access').exists())
    def test_git_that_does_not_start_is_taken_away_again_and_the_app_stays(self):
        self.install()
        before = (self.compose/'.env').read_text()
        with patch.object(m, 'wait_git', side_effect=RuntimeError('the Git service is not healthy')), \
                patch.object(m, 'compose', side_effect=self.fake_compose) as activation, \
                self.assertRaisesRegex(RuntimeError, 'not healthy'):
            m.deploy(git=True)
        self.assertEqual(activation.call_args_list, [CONFIG, UP, UP])  # never stopped
        self.assertEqual((self.compose/'.env').read_text(), before)
        self.assertEqual(self.container[0], IMAGE)
        self.assertEqual(self.install(None)[0], [])
    def test_failed_git_start_rolls_back_both_app_and_git(self):
        self.install()
        self.install(None, git=True)
        before_env = (self.compose/'.env').read_text()
        self.staging = self.revision = 'b'*40
        waits = []
        def fail_first_wait_git():
            waits.append(self.container[0])
            if len(waits) == 1:
                raise RuntimeError('the Git service is not healthy')
        with patch.object(m, 'wait_git', side_effect=fail_first_wait_git), \
                patch.object(m, 'compose', side_effect=self.fake_compose) as activation, \
                self.assertRaisesRegex(RuntimeError, 'not healthy'):
            m.deploy(None)
        self.assertEqual(activation.call_args_list, [CONFIG, UP, UP])
        self.assertEqual((self.compose/'.env').read_text(), before_env)
        self.assertEqual(self.container[0], IMAGE)
        self.assertEqual(waits, [m.IMAGE + ':' + 'b'*40, IMAGE])
        self.assertEqual((m.STATE/'deployed-commit').read_text().strip(), SHA)
        self.assertEqual(self.compose_files(), 'docker-compose.yml:git-access.yml')
    def test_wrong_git_image_revision_changes_nothing(self):
        self.install()
        before = (self.compose/'.env').read_text()
        self.git_revision = 'c'*40
        with self.assertRaisesRegex(RuntimeError, 'revision does not match'):
            self.install(None, git=True)
        self.assertEqual((self.compose/'.env').read_text(), before)
        self.assertFalse((m.STATE/'git-access').exists())
    def test_git_switch_before_any_deploy_fails_clearly(self):
        with self.assertRaisesRegex(RuntimeError, 'no version is deployed yet'):
            self.install(None, git=True)
    def test_unpublished_git_image_waits_without_touching_compose(self):
        self.install()
        self.install(None, git=True)
        self.staging = self.revision = 'b'*40
        real_sub = m.subprocess.run
        def missing_git_manifest(args, *a, **kw):
            if args[:3] == ['docker', 'manifest', 'inspect'] and args[3].endswith('-git'):
                return types.SimpleNamespace(returncode=1)
            return real_sub(args, *a, **kw)
        with patch.object(m.subprocess, 'run', side_effect=missing_git_manifest):
            calls, printed = self.install(None)
        self.assertEqual(calls, [])
        self.assertIn('waiting for the checked Git image', printed)
        self.assertEqual((m.STATE/'deployed-commit').read_text().strip(), SHA)
    def test_pull_without_registry_digest_fails_clearly(self):
        self.install()
        with patch.object(m, 'run', side_effect=lambda *a, **kw:
                json.dumps([{'Architecture': 'amd64', 'RepoDigests': [], 'Config': {'Labels': {
                    'com.overleaf.ce.revision': SHA, 'org.iitmandi.compile-image': BASE}}}])
                if a[:3] == ('docker', 'image', 'inspect') else ''), \
                self.assertRaisesRegex(RuntimeError, 'no registry digest'):
            m.pull(IMAGE + '-git', SHA, signed=True)
    def test_git_health_is_waited_for(self):
        for health, expected in (('healthy', None), ('unhealthy', 'docker compose logs git')):
            self.git_health = health
            clock = iter(range(0, 1000, 60))
            with patch.object(m.time, 'monotonic', side_effect=lambda: next(clock)), patch.object(m.time, 'sleep'):
                if expected:
                    self.assertRaisesRegex(RuntimeError, expected, m.wait_git)
                else:
                    m.wait_git()
    def test_going_back_to_a_version_without_git_and_forward_again(self):
        self.install()
        self.install(None, git=True)
        old = self.revision = 'b'*40
        self.source_has_git = False
        self.calls.clear()
        calls, printed = self.install(old)
        self.assertEqual(calls, [CONFIG, UP])
        self.assertIn('no Git access', printed)
        self.assertEqual(self.git_pulls(), [])
        self.assertIsNone(self.compose_files())
        self.assertFalse((self.compose/'git-access.yml').exists())
        with self.assertRaisesRegex(RuntimeError, 'no Git access'):
            self.install(None, git=True)
        # The older deploy.py, which that version put in place, installs the newer
        # version as always: it knows neither the file nor the switch.
        (self.compose/'.env').write_text(f'LATEX_IMAGE={IMAGE}\nLATEX_PORT=8080\n')
        (m.STATE/'deployed-commit').write_text(SHA + '\n')
        self.container = (IMAGE, self.published('8080'))
        self.revision, self.source_has_git = SHA, True
        # Then the newer deploy.py is back and brings Git access back, at the set hours
        m.set_hours('03:00-06:00')
        with self.at('12:00'):
            self.assertEqual(self.install(None)[0], [])
        with self.at('04:00'):
            self.assertEqual(self.install(None)[0], [CONFIG, UP])
        self.assertEqual(self.compose_files(), 'docker-compose.yml:git-access.yml')
    def test_poll_on_older_version_without_git_does_not_restart_repeatedly(self):
        self.install()
        self.install(None, git=True)
        old = self.revision = 'b'*40
        self.source_has_git = False
        self.install(old)
        self.assertIsNone(self.compose_files())
        self.staging = old
        calls, printed = self.install(None)
        self.assertEqual(calls, [])
        self.assertIn('no Git access', printed)
    def test_a_cut_off_switch_is_undone_by_the_next_run(self):
        self.install()
        with patch.object(m, 'wait_ready', side_effect=KeyboardInterrupt), self.assertRaises(KeyboardInterrupt):
            self.install(None, git=True)
        self.assertEqual(self.compose_files(), 'docker-compose.yml:git-access.yml')
        self.assertEqual(self.install(None)[0], [CONFIG, UP])
        self.assertIsNone(self.compose_files())
        self.assertFalse((m.STATE/'attempt.json').exists())
    def test_a_cut_off_git_on_followed_by_git_on_records_the_switch(self):
        self.install()
        with patch.object(m, 'wait_ready', side_effect=KeyboardInterrupt), self.assertRaises(KeyboardInterrupt):
            self.install(None, git=True)
        self.assertTrue((m.STATE/'attempt.json').exists())
        self.assertFalse((m.STATE/'git-access').exists())
        self.assertEqual(self.install(None, git=True)[0], [CONFIG, UP])
        self.assertTrue((m.STATE/'git-access').exists())
        self.assertFalse((m.STATE/'attempt.json').exists())
        self.assertEqual(self.compose_files(), 'docker-compose.yml:git-access.yml')
    def test_compose_files_an_operator_named_are_kept(self):
        (self.compose/'docker-compose.override.yml').write_text('services: {}\n')
        both = 'docker-compose.yml:docker-compose.override.yml'
        for before, on, off in ((None, both + ':git-access.yml', None),
                                (both, both + ':git-access.yml', None),
                                ('docker-compose.yml:git-access.yml', both + ':git-access.yml', None),
                                ('docker-compose.yml:own.yml', 'docker-compose.yml:own.yml:git-access.yml',
                                 'docker-compose.yml:own.yml')):
            settings = {'COMPOSE_FILE': before} if before else {}
            m.use_git_file(settings, True)
            self.assertEqual(settings.get('COMPOSE_FILE'), on)
            m.use_git_file(settings, False)
            self.assertEqual(settings.get('COMPOSE_FILE'), off)


class AppLogs(unittest.TestCase):
    """The logs of a container that is replaced."""
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.logs = Path(folder.name)/'deploy'/'logs'
        self.text = 'one line\n'
        for p in (patch.object(m, 'STATE', self.logs.parent),
                  patch.object(m.subprocess, 'run', self.copy),
                  patch.object(m.shutil, 'disk_usage', return_value=types.SimpleNamespace(free=100*1024**3))):
            p.start()
            self.addCleanup(p.stop)

    def copy(self, args, **options):
        self.assertEqual(args[:3], ['docker', 'cp', 'iitmandi-latex:/var/log/overleaf/.'])
        self.assertLessEqual(options['timeout'], 60)
        (Path(args[3])/'web.log').write_text(self.text)

    def test_keeps_the_logs_for_its_own_user_only(self):
        m.save_app_logs('update')
        [kept] = self.logs.iterdir()
        self.assertRegex(kept.name, r'^\d{8}T\d{6}Z-update$')
        self.assertEqual((kept/'web.log').read_text(), 'one line\n')
        self.assertEqual(self.logs.stat().st_mode & 0o777, 0o700)
        self.assertEqual(kept.stat().st_mode & 0o777, 0o700)

    def test_a_failure_does_not_stop_the_update(self):
        for error in (m.subprocess.CalledProcessError(1, 'docker', stderr=b'No such container'),
                      m.subprocess.TimeoutExpired('docker', 60), OSError('disk')):
            with self.subTest(error=error), patch.object(m.subprocess, 'run', side_effect=error):
                m.save_app_logs('update')
            self.assertEqual(list(self.logs.iterdir()), [])
        with patch.object(m.shutil, 'disk_usage', return_value=types.SimpleNamespace(free=0)):
            m.save_app_logs('update')
        self.assertEqual(list(self.logs.iterdir()), [])

    def test_leaves_other_folders_alone(self):
        self.text = 'x'*300
        for name in ('00-keep', 'notes', '.partial-cut-off'):
            (self.logs/name).mkdir(parents=True)
        with patch.object(m, 'LOG_KEEP_BYTES', 200):
            m.save_app_logs('update')
        kept = sorted(p.name for p in self.logs.iterdir())
        self.assertEqual((kept[0], kept[2], len(kept)), ('00-keep', 'notes', 3))

    def test_deletes_old_and_too_large_copies_but_never_the_newest(self):
        self.logs.mkdir(parents=True)
        day = m.datetime.timedelta(days=1)
        today = m.datetime.datetime.now(m.datetime.timezone.utc)
        for age in (20, 3, 2, 1):
            old = self.logs/((today-age*day).strftime('%Y%m%dT%H%M%SZ')+'-update')
            old.mkdir()
            (old/'web.log').write_text('x'*100)
        self.text = 'x'*100
        with patch.object(m, 'LOG_KEEP_BYTES', 250):
            m.save_app_logs('update')
        kept = sorted(p.name for p in self.logs.iterdir())
        self.assertEqual(len(kept), 2)
        self.assertTrue(kept[0].startswith((today-day).strftime('%Y%m%d')))
        with patch.object(m, 'LOG_KEEP_BYTES', 10):
            m.prune_app_logs(self.logs)
        self.assertEqual(len(list(self.logs.iterdir())), 1)


class GitAccessYaml(unittest.TestCase):
    """Static YAML checks that run without Docker."""
    def test_git_access_service_limits_and_isolation(self):
        import yaml
        doc = yaml.safe_load(SCRIPT.with_name('git-access.yml').read_text())
        git = doc['services']['git']
        self.assertEqual(git['image'], '${LATEX_IMAGE}-git')
        self.assertNotIn('ports', git)
        self.assertEqual(list(git['networks']), ['git'])
        self.assertIs(doc['networks']['git']['internal'], True)
        self.assertEqual(git['restart'], 'unless-stopped')
        self.assertEqual(git['volumes'], ['${LATEX_DATA:-/srv/iitmandi-latex/data}/git-bridge:/data/git-bridge'])
        self.assertEqual(git['cap_drop'], ['ALL'])
        self.assertTrue(git['read_only'])
        for key in ('mem_limit', 'cpus', 'pids_limit', 'healthcheck', 'logging'):
            self.assertTrue(git.get(key), key)
        self.assertEqual(git['logging']['options']['max-size'], '10m')
        self.assertEqual(git['logging']['options']['max-file'], '3')
        self.assertEqual(list(doc['services']['sharelatex']['networks']), ['git'])

@unittest.skipUnless(shutil.which('docker'), 'docker compose reads the files')
class GitService(unittest.TestCase):
    """What Compose makes of the files, with Git access off and on."""
    def config(self, env_text):
        with tempfile.TemporaryDirectory() as folder:
            for name in m.MANAGED_FILES:
                shutil.copy2(SCRIPT.with_name(name), folder)
            (Path(folder)/'secrets.env').write_text('OVERLEAF_SESSION_SECRET=kept-from-the-git-service\n')
            (Path(folder)/'.env').write_text('LATEX_IMAGE=' + IMAGE + '\n' + env_text)
            result = subprocess.run(['docker', 'compose', 'config', '--format', 'json'], cwd=folder,
                                    capture_output=True, text=True, timeout=60)
        self.assertEqual(result.returncode, 0, result.stderr)
        # The folder differs from call to call
        return json.loads(result.stdout.replace(str(Path(folder).resolve()), '/compose').replace(Path(folder).name, 'compose'))
    def test_off_there_is_no_git_service_network_or_setting(self):
        config = self.config('')
        self.assertEqual(sorted(config['services']), ['ldap', 'mongo', 'redis', 'sharelatex'])
        self.assertEqual(list(config['networks']), ['default'])
        self.assertNotIn('GIT_BRIDGE_ENABLED', config['services']['sharelatex']['environment'])
    def test_on_the_service_is_shut_in_and_limited(self):
        off = self.config('')
        config = self.config('COMPOSE_FILE=docker-compose.yml:git-access.yml\n')
        git = config['services'].pop('git')
        self.assertEqual(git['image'], IMAGE + '-git')
        self.assertNotIn('ports', git)
        self.assertEqual(list(git['networks']), ['git'])
        self.assertIs(config['networks'].pop('git')['internal'], True)
        self.assertNotIn('kept-from-the-git-service', json.dumps(git))
        self.assertEqual(git['cap_drop'], ['ALL'])
        for limit in ('mem_limit', 'cpus', 'pids_limit', 'read_only', 'healthcheck'):
            self.assertTrue(git[limit], limit)
        # The app gets the switch and the network; everything else stays as it was
        app = config['services']['sharelatex']
        self.assertEqual(app['environment'].pop('GIT_BRIDGE_ENABLED'), 'true')
        for name in ('GIT_BRIDGE_HOST', 'V1_HISTORY_URL_FOR_GIT_BRIDGE'):
            app['environment'].pop(name)
        app['networks'].pop('git')
        self.assertEqual(config, off)

class Readiness(unittest.TestCase):
    def test_readiness_probes_the_published_http_port(self):
        image = f'{m.IMAGE}:{SHA}'
        both = ['0.0.0.0', '::']
        for target, hosts, port, url in [
            ('80/tcp', both, '8080', 'http://127.0.0.1:8080/status'),
            ('80/tcp', both, '8087', 'http://127.0.0.1:8087/status'),
            ('8081/tcp', both, '8087', 'http://127.0.0.1:8087/status'),
            ('80/tcp', [''], '8087', 'http://127.0.0.1:8087/status'),
            ('80/tcp', ['192.0.2.10'], '8087', 'http://192.0.2.10:8087/status'),
            ('80/tcp', ['::1'], '8087', 'http://[::1]:8087/status'),
        ]:
            with self.subTest(target=target, hosts=hosts, port=port):
                bindings = {'80/tcp': None, '53/udp': [{'HostIp': '0.0.0.0', 'HostPort': '53'}]}
                bindings[target] = [{'HostIp': host, 'HostPort': port} for host in hosts]
                inspection = f'0 {image} true {json.dumps(bindings)}\n'
                response = MagicMock()
                response.__enter__.return_value.status = 200
                with patch.object(m, 'run', return_value=inspection), \
                        patch.object(m.urllib.request, 'urlopen', return_value=response) as request, \
                        patch.object(m.time, 'sleep', side_effect=AssertionError('readiness looped')):
                    m.wait_ready(image)
                request.assert_called_once_with(url, timeout=5)
    def test_app_without_a_published_tcp_port_is_not_ready(self):
        image = f'{m.IMAGE}:{SHA}'
        bindings = {'80/tcp': None, '53/udp': [{'HostIp': '0.0.0.0', 'HostPort': '53'}]}
        with patch.object(m, 'run', return_value=f'0 {image} true {json.dumps(bindings)}\n'), \
                patch.object(m.urllib.request, 'urlopen') as request, \
                patch.object(m.time, 'sleep', side_effect=AssertionError('readiness looped')):
            with self.assertRaisesRegex(AssertionError, 'readiness looped'):
                m.wait_ready(image)
        request.assert_not_called()

class CrashLoop(unittest.TestCase):
    """A candidate that keeps crashing is reported after minutes, not 15 minutes."""
    image = f'{m.IMAGE}:{SHA}'
    bindings = json.dumps({'80/tcp': [{'HostIp': '0.0.0.0', 'HostPort': '8080'}]})
    def wait(self, restarts_at, ready_at=None):
        """Run wait_ready on a fake clock; return the time it ended and its error."""
        clock = [0.0]
        def urlopen(url, timeout):
            if ready_at is not None and clock[0] >= ready_at:
                response = MagicMock()
                response.__enter__.return_value.status = 200
                return response
            raise ConnectionRefusedError(111, 'Connection refused')
        def sleep(seconds):
            clock[0] += seconds
        logs = types.SimpleNamespace(stdout='*** Running /etc/my_init.d/500_check_db_access.sh...\n'
                                            'node: --bad is not allowed in NODE_OPTIONS\n')
        with patch.object(m, 'run', side_effect=lambda *a, **k: f'{restarts_at(clock[0])} {self.image} true {self.bindings}\n'), \
                patch.object(m.urllib.request, 'urlopen', side_effect=urlopen), \
                patch.object(m.time, 'monotonic', side_effect=lambda: clock[0]), \
                patch.object(m.time, 'sleep', side_effect=sleep), \
                patch.object(m.subprocess, 'run', return_value=logs) as docker:
            try:
                m.wait_ready(self.image)
            except RuntimeError as error:
                return clock[0], str(error), docker
            return clock[0], None, docker
    def test_crash_loop_fails_after_three_minutes_with_the_app_log(self):
        # As measured on the server image: 3 restarts within 5 s, 9 within a minute.
        ended, error, docker = self.wait(lambda t: 3 + int(t // 20))
        self.assertEqual(ended, m.CRASH_LOOP_AFTER)
        self.assertTrue(error.startswith('app keeps restarting (9 restarts in 180 s) and never answered /status'), error)
        self.assertIn('    node: --bad is not allowed in NODE_OPTIONS', error)
        docker.assert_called_once()
        self.assertEqual(docker.call_args.args[0], ['docker', 'logs', '--tail', '15', 'iitmandi-latex'])
    def test_restarts_until_the_database_is_up_are_not_a_failure(self):
        # After a reboot the app restarts until MongoDB has a primary, then answers.
        ended, error, docker = self.wait(lambda t: min(int(t // 10), 12), ready_at=150)
        self.assertEqual((ended, error), (150, None))
        docker.assert_not_called()
    def test_an_app_that_does_not_restart_still_gets_15_minutes(self):
        for restarts in (lambda t: 0, lambda t: min(int(t // 10), 2)):
            with self.subTest():
                ended, error, docker = self.wait(restarts)
                self.assertEqual(error, 'app did not become ready within 15 minutes')
                self.assertGreaterEqual(ended, 900)
                docker.assert_not_called()
    def test_a_new_container_starts_the_count_again(self):
        # Restarts counted on a replaced container do not carry over.
        ended, error, _ = self.wait(lambda t: 40 if t < 100 else 1, ready_at=400)
        self.assertEqual((ended, error), (400, None))

class _SimulatedKill(BaseException):
    """Models SIGKILL or sudden power loss: skips except Exception and finally."""

class _FaultHost:
    """In-memory Docker/remote simulator with real filesystem and step-level fault injection."""
    SHA_A = 'a' * 40
    SHA_B = 'b' * 40
    SHA_C = 'c' * 40
    SHA_OLD = 'd' * 40
    BASE_FOR = {
        SHA_A: 'ghcr.io/acadsecy/iitmandi-latex-server-base@sha256:' + '1' * 64,
        SHA_B: 'ghcr.io/acadsecy/iitmandi-latex-server-base@sha256:' + '2' * 64,
        SHA_C: 'ghcr.io/acadsecy/iitmandi-latex-server-base@sha256:' + '3' * 64,
        SHA_OLD: 'ghcr.io/acadsecy/iitmandi-latex-server-base@sha256:' + '4' * 64,
    }
    ID_FOR = {
        BASE_FOR[SHA_A]: 'sha256:baseA',
        BASE_FOR[SHA_B]: 'sha256:baseB',
        BASE_FOR[SHA_C]: 'sha256:baseC',
        BASE_FOR[SHA_OLD]: 'sha256:baseOLD',
    }
    SOURCE_TEXT = SCRIPT.read_text()

    def __init__(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.compose = self.root / 'compose'
        self.state = self.root / 'deploy'
        self.compose.mkdir()
        self.state.mkdir()
        (self.compose / 'secrets.env').write_text('INVITE_SECRET=keep-me\n')
        (self.compose / 'ldap.env').write_text('LDAP_SECRET=keep-me\n')
        (self.compose / 'docker-compose.override.yml').write_text('services: {}\n')
        (self.root / 'deploy.py').write_text(self.SOURCE_TEXT)

        self.staging = self.SHA_A
        self.network_down = False
        self.sigstore_down = False
        self.free_bytes = 100 * 1024 ** 3
        self.hour = 4
        self.online_users = []
        self.images = {}
        self.alias_target = None
        self.sharelatex = None
        self.git_container = None
        self.fail_wait_ready_on = set()
        self.partial_compose_up = False
        self.fail_rollback_compose_up = False
        self.compose_up_count = 0
        self.recording = False
        self.events = []
        self.event_idx = 0
        self.cut_at = None
        self.cut_kind = None
        self.fault_fired = False
        self.in_hook = False
        self.on_command = None
        self._pending_checkout = None
        self._pending_sha = None

    def close(self):
        self.tmp.cleanup()

    def _is_tracked(self, path):
        if path is None:
            return False
        try:
            return Path(path).is_relative_to(self.root)
        except TypeError:
            return False

    def _rel(self, path):
        return str(Path(path).relative_to(self.root))

    def _step(self, label, write_target=None, is_in_place=False):
        if self.in_hook:
            return
        idx = self.event_idx
        self.event_idx += 1
        if self.recording:
            self.events.append((idx, label))
            return
        if self.cut_at is not None and idx == self.cut_at and not self.fault_fired:
            self.fault_fired = True
            if self.cut_kind == 'kill':
                raise _SimulatedKill(f'kill at {idx}: {label}')
            if self.cut_kind == 'power':
                if write_target is not None and is_in_place:
                    Path(write_target).parent.mkdir(parents=True, exist_ok=True)
                    with open(write_target, 'w') as handle:
                        handle.write('TRUNC')
                raise _SimulatedKill(f'power loss at {idx}: {label}')
            if self.cut_kind == 'enospc':
                if write_target is not None and is_in_place:
                    Path(write_target).parent.mkdir(parents=True, exist_ok=True)
                    with open(write_target, 'w') as handle:
                        handle.write('')
                raise OSError(errno.ENOSPC, f'no space at {idx}: {label}')

    def _check_compose(self):
        env_path = self.compose / '.env'
        if not env_path.is_file():
            raise RuntimeError('missing compose/.env')
        settings = m.env(env_path)
        if 'LATEX_IMAGE' not in settings:
            raise RuntimeError('LATEX_IMAGE missing from compose/.env')
        if settings.get('LATEX_PORT') != '8080':
            raise RuntimeError(f'LATEX_PORT lost: {settings.get("LATEX_PORT")!r}')
        if settings.get('LATEX_DATA') != str(self.root / 'data'):
            raise RuntimeError(f'LATEX_DATA lost: {settings.get("LATEX_DATA")!r}')
        dc = (self.compose / 'docker-compose.yml').read_text()
        if not dc.startswith('# compose for '):
            raise RuntimeError(f'corrupt docker-compose.yml: {dc[:30]!r}')
        if not (self.compose / 'server.env').read_text().startswith('# server.env for '):
            raise RuntimeError('corrupt server.env')
        mi = self.compose / 'mongodb-init-replica-set.js'
        if not mi.read_text().startswith('// mongo init for '):
            raise RuntimeError('corrupt mongodb-init-replica-set.js')
        if (mi.stat().st_mode & 0o777) != 0o644:
            raise RuntimeError(f'bad mongodb-init-replica-set.js mode: {oct(mi.stat().st_mode & 0o777)}')
        git_on = m.reads_git_file(settings)
        if git_on and not (self.compose / 'git-access.yml').read_text().startswith('# git-access.yml for '):
            raise RuntimeError('corrupt git-access.yml')
        return settings, git_on

    def _fake_checkout(self, dest, sha):
        prev = self.in_hook
        self.in_hook = True
        try:
            srv = Path(dest) / 'deploy/server'
            srv.mkdir(parents=True, exist_ok=True)
            (srv / 'docker-compose.yml').write_text(f'# compose for {sha}\n')
            (srv / 'server.env').write_text(f'# server.env for {sha}\nTEX_LIVE_DOCKER_IMAGE={ALIAS}\n')
            (srv / 'mongodb-init-replica-set.js').write_text(f'// mongo init for {sha}\n')
            (srv / 'mongodb-init-replica-set.js').chmod(0o600)
            if sha != self.SHA_OLD:
                (srv / 'git-access.yml').write_text(f'# git-access.yml for {sha}\n')
            (srv / 'deploy.py').write_text(self.SOURCE_TEXT)
        finally:
            self.in_hook = prev

    def _fake_run(self, *args, cwd=None, capture=False):
        if self.on_command is not None:
            self.on_command(args)
        if args[:2] == ('git', 'ls-remote'):
            self._step('git ls-remote')
            if self.network_down:
                raise subprocess.CalledProcessError(128, args)
            return f'{self.staging}\trefs/heads/staging\n'
        if args[:2] == ('git', 'init'):
            self._step('git init')
            self._pending_checkout = Path(args[-1])
            self._pending_checkout.mkdir(parents=True, exist_ok=True)
            return ''
        if args[:2] == ('git', '-C') and args[3] == 'fetch':
            self._step('git fetch')
            if self.network_down:
                raise subprocess.CalledProcessError(128, args)
            self._pending_sha = args[-1]
            return ''
        if args[:2] == ('git', '-C') and args[3] == 'checkout':
            self._step('git checkout')
            self._fake_checkout(self._pending_checkout, self._pending_sha)
            return ''
        if args[:2] == ('docker', 'pull'):
            img = args[2]
            self._step(f'docker pull {img}')
            if self.network_down:
                raise subprocess.CalledProcessError(1, args)
            if img.startswith('ghcr.io/acadsecy/iitmandi-latex-server-base@'):
                self.images[img] = {'Id': self.ID_FOR[img]}
            elif img.endswith('-git'):
                sha = img.removeprefix(m.IMAGE + ':').removesuffix('-git')
                self.images[img] = {
                    'Architecture': 'amd64',
                    'RepoDigests': [f'{m.IMAGE}@sha256:' + sha[0] * 64],
                    'Config': {'Labels': {'com.overleaf.ce.revision': sha}},
                }
            else:
                sha = img.removeprefix(m.IMAGE + ':')
                self.images[img] = {
                    'Id': 'sha256:' + sha[0] * 64,
                    'Architecture': 'amd64',
                    'RepoDigests': [f'{m.IMAGE}@sha256:' + sha[0] * 64],
                    'Config': {'Labels': {'com.overleaf.ce.revision': sha, 'org.iitmandi.compile-image': self.BASE_FOR[sha]}},
                }
            return ''
        if args[:3] == ('docker', 'image', 'inspect'):
            img = args[-1]
            if img not in self.images:
                raise subprocess.CalledProcessError(1, args)
            return json.dumps([self.images[img]])
        if args[:2] == ('docker', 'run') and m.COSIGN in args:
            self._step('cosign verify')
            if self.sigstore_down or self.network_down:
                raise subprocess.CalledProcessError(1, args)
            return 'verified\n'
        if args[:2] == ('docker', 'tag'):
            src, dst = args[2], args[3]
            self._step(f'docker tag {dst}')
            self.alias_target = self.images[src]['Id'] if src in self.images else src
            return ''
        if args[:3] == ('docker', 'image', 'rm'):
            self._step(f'docker image rm {args[3]}')
            if args[3] == ALIAS:
                self.alias_target = None
            return ''
        if args[:3] == ('docker', 'compose', 'config'):
            self._step('docker compose config')
            self._check_compose()
            return ''
        if args[:3] == ('docker', 'compose', 'up'):
            self._step('docker compose up')
            settings, git_on = self._check_compose()
            img = settings['LATEX_IMAGE']
            self.compose_up_count += 1
            if self.fail_rollback_compose_up and self.compose_up_count >= 2:
                self.fail_rollback_compose_up = False
                raise subprocess.CalledProcessError(1, args)
            self.sharelatex = {'image': img, 'running': True, 'git_enabled': git_on}
            if self.partial_compose_up:
                self.partial_compose_up = False
                raise _SimulatedKill('cut between sharelatex and git')
            self.git_container = {'image': img + '-git', 'healthy': True} if git_on else None
            return ''
        if args[:3] == ('docker', 'compose', 'stop'):
            self._step('docker compose stop')
            if 'sharelatex' in args:
                self.sharelatex = None
            if 'git' in args:
                self.git_container = None
            return ''
        if args[:3] == ('docker', 'compose', 'ps'):
            return ''
        if args[:2] == ('docker', 'inspect'):
            target = args[-1]
            if target == 'iitmandi-latex-git':
                if not self.git_container:
                    raise subprocess.CalledProcessError(1, args)
                return ('healthy' if self.git_container['healthy'] else 'unhealthy') + '\n'
            if target == 'iitmandi-latex':
                if not self.sharelatex:
                    raise subprocess.CalledProcessError(1, args)
                return ('true' if self.sharelatex['running'] else 'false') + '\n'
            raise subprocess.CalledProcessError(1, args)
        if args[:3] == ('docker', 'exec', 'iitmandi-latex'):
            self._step('docker exec curl clients')
            return json.dumps(self.online_users)
        raise AssertionError(f'unhandled run: {args}')

    def _fake_subprocess_run(self, args, *a, **kw):
        if args[:3] == ['docker', 'manifest', 'inspect']:
            self._step(f'docker manifest inspect {args[3][-12:]}')
            if self.network_down:
                return types.SimpleNamespace(returncode=1, stdout='')
            img = args[3]
            if img.endswith('-git'):
                sha = img.removeprefix(m.IMAGE + ':').removesuffix('-git')
                return types.SimpleNamespace(returncode=1 if sha == self.SHA_OLD else 0, stdout='')
            return types.SimpleNamespace(returncode=0, stdout='')
        if args[:3] == ['docker', 'image', 'inspect']:
            target = args[-1]
            image_id = self.alias_target if target == ALIAS else self.images.get(target, {}).get('Id')
            if not image_id:
                return subprocess.CompletedProcess(args, 1, '', f'Error: No such image: {target}\n')
            return subprocess.CompletedProcess(args, 0, image_id + '\n', '')
        return types.SimpleNamespace(returncode=0, stdout='')

    def _fake_wait_ready(self, image):
        self._step(f'wait_ready {image[-8:]}')
        if image in self.fail_wait_ready_on or not self.sharelatex or self.sharelatex['image'] != image:
            raise RuntimeError('app did not become ready within 15 minutes')

    def _fake_wait_git(self):
        self._step('wait_git')
        if not self.git_container or not self.git_container['healthy']:
            raise RuntimeError('the Git service is not healthy after 3 minutes')

    def deploy(self, commit=None, git=None):
        orig_write_text = Path.write_text
        orig_unlink = Path.unlink
        orig_touch = Path.touch
        orig_copy2 = shutil.copy2
        orig_copytree = shutil.copytree
        orig_replace = os.replace
        orig_chmod = os.chmod
        orig_mkstemp = tempfile.mkstemp
        host = self

        def wrap_write_text(path_self, data, *a, **kw):
            if host._is_tracked(path_self):
                host._step(f'write_text {host._rel(path_self)}', path_self, True)
            host.in_hook = True
            try:
                return orig_write_text(path_self, data, *a, **kw)
            finally:
                host.in_hook = False

        def wrap_unlink(path_self, missing_ok=False):
            if host._is_tracked(path_self) and Path(path_self).name != 'lock':
                host._step(f'unlink {host._rel(path_self)}')
            host.in_hook = True
            try:
                return orig_unlink(path_self, missing_ok=missing_ok)
            finally:
                host.in_hook = False

        def wrap_touch(path_self, *a, **kw):
            if host._is_tracked(path_self):
                host._step(f'touch {host._rel(path_self)}')
            host.in_hook = True
            try:
                return orig_touch(path_self, *a, **kw)
            finally:
                host.in_hook = False

        def wrap_copy2(src, dst, *a, **kw):
            if host._is_tracked(dst) and not host._rel(dst).startswith('deploy/before-'):
                host._step(f'copy2 {host._rel(dst)}', dst, True)
            host.in_hook = True
            try:
                return orig_copy2(src, dst, *a, **kw)
            finally:
                host.in_hook = False

        def wrap_copytree(src, dst, *a, **kw):
            if host._is_tracked(dst):
                host._step(f'copytree {host._rel(dst)}')
            host.in_hook = True
            try:
                return orig_copytree(src, dst, *a, **kw)
            finally:
                host.in_hook = False

        def wrap_replace(src, dst):
            if host._is_tracked(dst):
                host._step(f'replace {host._rel(dst)}')
            host.in_hook = True
            try:
                return orig_replace(src, dst)
            finally:
                host.in_hook = False

        def wrap_chmod(path, mode, *a, **kw):
            if host._is_tracked(path):
                host._step(f'chmod {host._rel(path)}')
            host.in_hook = True
            try:
                return orig_chmod(path, mode, *a, **kw)
            finally:
                host.in_hook = False

        def wrap_mkstemp(*a, **kw):
            d = kw.get('dir')
            if d and host._is_tracked(d):
                host._step(f'mkstemp {host._rel(d)}/{kw.get("prefix", "")}')
            return orig_mkstemp(*a, **kw)

        patches = [
            patch.object(m, 'ROOT', self.root),
            patch.object(m, 'COMPOSE', self.compose),
            patch.object(m, 'STATE', self.state),
            patch.object(m, 'run', self._fake_run),
            patch.object(m.subprocess, 'run', self._fake_subprocess_run),
            patch.object(m.shutil, 'disk_usage', lambda _: types.SimpleNamespace(free=self.free_bytes)),
            patch.object(m, 'wait_ready', self._fake_wait_ready),
            patch.object(m, 'wait_git', self._fake_wait_git),
            patch.object(m, 'now_in_india', lambda: m.datetime.datetime(2026, 12, 26, self.hour, 0, tzinfo=m.INDIA)),
            patch.object(m.time, 'sleep', lambda _: None),
            patch('builtins.print'),
            patch.object(Path, 'write_text', wrap_write_text),
            patch.object(Path, 'unlink', wrap_unlink),
            patch.object(Path, 'touch', wrap_touch),
            patch.object(shutil, 'copy2', wrap_copy2),
            patch.object(shutil, 'copytree', wrap_copytree),
            patch.object(os, 'replace', wrap_replace),
            patch.object(os, 'chmod', wrap_chmod),
            patch.object(tempfile, 'mkstemp', wrap_mkstemp),
        ]
        for p in patches:
            p.start()
        try:
            return m.deploy(commit=commit, git=git)
        finally:
            for p in reversed(patches):
                p.stop()

    def seed(self, sha, git_on=False):
        self.staging = sha
        (self.compose / '.env').write_text(
            f'LATEX_DATA={self.root / "data"}\nLATEX_PORT=8080\nLATEX_IMAGE={m.IMAGE}:{sha}\n'
        )
        (self.compose / 'docker-compose.yml').write_text('# bootstrap\n')
        self.deploy(commit=sha)
        if git_on:
            self.deploy(git=True)

    def problems(self, expected_sha=None, expected_git=None):
        issues = []
        if (self.compose / 'secrets.env').read_text() != 'INVITE_SECRET=keep-me\n':
            issues.append('secrets.env modified')
        if (self.compose / 'ldap.env').read_text() != 'LDAP_SECRET=keep-me\n':
            issues.append('ldap.env modified')
        if (self.compose / 'docker-compose.override.yml').read_text() != 'services: {}\n':
            issues.append('override modified')
        deployed_py = self.root / 'deploy.py'
        if not deployed_py.is_file() or deployed_py.read_text() != self.SOURCE_TEXT:
            issues.append('deploy.py damaged')
        try:
            settings, git_in_env = self._check_compose()
        except Exception as error:
            return issues + [f'compose invalid: {error}']
        env_img = settings['LATEX_IMAGE']
        env_sha = env_img.removeprefix(m.IMAGE + ':')
        if expected_sha and env_sha != expected_sha:
            issues.append(f'.env {env_sha[:8]} != {expected_sha[:8]}')
        dep = self.state / 'deployed-commit'
        dep_sha = dep.read_text().strip() if dep.is_file() else None
        if dep_sha != env_sha:
            issues.append(f'deployed-commit {dep_sha} != {env_sha[:8]}')
        dc_sha = (self.compose / 'docker-compose.yml').read_text().splitlines()[0].removeprefix('# compose for ').strip()
        if dc_sha != env_sha:
            issues.append(f'docker-compose.yml {dc_sha[:8]} != {env_sha[:8]}')
        if not self.sharelatex or not self.sharelatex['running']:
            issues.append('sharelatex not running')
        elif self.sharelatex['image'] != env_img or self.sharelatex['git_enabled'] != git_in_env:
            issues.append('sharelatex image or git mode mismatched')
        if self.alias_target != self.ID_FOR[self.BASE_FOR[env_sha]]:
            issues.append(f'compile alias {self.alias_target} != {self.ID_FOR[self.BASE_FOR[env_sha]]}')
        git_marker = (self.state / 'git-access').exists()
        if env_sha == self.SHA_OLD:
            if git_in_env or self.git_container is not None:
                issues.append('git active on commit without git-access.yml')
        else:
            if git_in_env != git_marker:
                issues.append(f'COMPOSE_FILE git={git_in_env} != marker={git_marker}')
            if expected_git is not None and git_in_env != expected_git:
                issues.append(f'git={git_in_env} != expected {expected_git}')
            if git_in_env:
                if not self.git_container or not self.git_container['healthy']:
                    issues.append('git container missing or unhealthy')
                elif self.git_container['image'] != env_img + '-git':
                    issues.append('git container image mismatched')
            elif self.git_container is not None:
                issues.append('git container still running')
        if (self.state / 'attempt.json').exists():
            issues.append('attempt.json left behind')
        ls = self.state / 'last-success.json'
        if not ls.is_file():
            issues.append('last-success.json missing')
        else:
            try:
                record = json.loads(ls.read_text())
                if record.get('commit') != env_sha:
                    issues.append(f'last-success.json {record.get("commit")} != {env_sha[:8]}')
                if not Path(record.get('config_backup', '')).is_dir():
                    issues.append('last-success.json config_backup missing')
            except ValueError as error:
                issues.append(f'last-success.json corrupt: {error}')
        return issues

class FaultRecovery(unittest.TestCase):
    def test_unreadable_commit_marker_does_not_block_completed_attempt_cleanup(self):
        host = _FaultHost()
        self.addCleanup(host.close)
        host.seed(host.SHA_A)
        host.staging = host.SHA_B
        marker = host.state / 'deployed-commit'
        original_write = m.write_atomic

        def cut_before_marker(path, data, mode=None):
            if path == marker:
                raise _SimulatedKill()
            original_write(path, data, mode)

        with patch.object(m, 'write_atomic', side_effect=cut_before_marker), \
             self.assertRaises(_SimulatedKill):
            host.deploy()
        marker.write_bytes(b'\xff')
        host.network_down = True
        host.deploy(commit=host.SHA_B)
        self.assertEqual(host.problems(expected_sha=host.SHA_B), [])

    def test_failed_image_inspection_keeps_the_live_release(self):
        for inspect_name in (ALIAS, f'{m.IMAGE}:{_FaultHost.SHA_A}'):
            with self.subTest(inspect_name=inspect_name):
                host = _FaultHost()
                self.addCleanup(host.close)
                host.seed(host.SHA_A)
                host.staging = host.SHA_B
                original_run = host._fake_subprocess_run

                def unavailable(args, **kwargs):
                    if args[:3] == ['docker', 'image', 'inspect'] and args[-1] == inspect_name:
                        return subprocess.CompletedProcess(args, 1, '', 'Cannot connect to the Docker daemon\n')
                    return original_run(args, **kwargs)

                with patch.object(host, '_fake_subprocess_run', side_effect=unavailable), \
                     self.assertRaises(subprocess.CalledProcessError):
                    host.deploy()
                self.assertEqual(host.problems(expected_sha=host.SHA_A), [])

    def test_empty_or_partial_commit_record_keeps_the_last_successful_release(self):
        for damaged in ('', 'a' * 20):
            with self.subTest(damaged=damaged):
                host = _FaultHost()
                self.addCleanup(host.close)
                host.seed(host.SHA_A)
                success = host.state / 'last-success.json'
                previous = success.read_bytes()
                marker = host.state / 'deployed-commit'
                marker.write_text(damaged)
                host.network_down = True

                host.deploy(commit=host.SHA_A)

                self.assertEqual(marker.read_text(), host.SHA_A + '\n')
                self.assertEqual(success.read_bytes(), previous)
                self.assertEqual(host.problems(expected_sha=host.SHA_A), [])

    def test_failed_attempt_directory_sync_prevents_activation(self):
        host = _FaultHost()
        self.addCleanup(host.close)
        host.seed(host.SHA_A)
        host.staging = host.SHA_B
        real_fsync = os.fsync
        failed_once = False

        def fail_attempt_sync(fd):
            nonlocal failed_once
            if (not failed_once and (host.state / 'attempt.json').exists()
                    and os.fstat(fd).st_ino == host.state.stat().st_ino):
                failed_once = True
                raise OSError(errno.ENOSPC, 'no space to save the attempt')
            real_fsync(fd)

        with patch.object(m.os, 'fsync', side_effect=fail_attempt_sync), \
             self.assertRaisesRegex(OSError, 'no space to save the attempt'):
            host.deploy()
        self.assertEqual(host.problems(expected_sha=host.SHA_A), [])

    def test_tag_timeout_after_docker_changes_the_compile_alias(self):
        host = _FaultHost()
        self.addCleanup(host.close)
        host.seed(host.SHA_A)
        host.staging = host.SHA_B
        fake_run = host._fake_run

        def lose_tag_reply(*args, **kwargs):
            output = fake_run(*args, **kwargs)
            if args[:3] == ('docker', 'tag', host.BASE_FOR[host.SHA_B]):
                raise subprocess.TimeoutExpired(args, 1800)
            return output

        with patch.object(host, '_fake_run', side_effect=lose_tag_reply), \
             self.assertRaises(subprocess.TimeoutExpired):
            host.deploy()
        self.assertEqual(host.problems(expected_sha=host.SHA_A), [])

    def test_disk_full_flushing_the_rollback_copy_prevents_activation(self):
        host = _FaultHost()
        self.addCleanup(host.close)
        host.seed(host.SHA_A)
        host.staging = host.SHA_B
        real_fsync = os.fsync

        def fail_config_copy(fd):
            inode = os.fstat(fd).st_ino
            saved = host.state.glob('before-*/compose/server.env')
            if any(path.stat().st_ino == inode for path in saved):
                raise OSError(errno.ENOSPC, 'no space for the configuration copy')
            real_fsync(fd)

        with patch.object(m.os, 'fsync', side_effect=fail_config_copy), \
             self.assertRaisesRegex(OSError, 'no space for the configuration copy'):
            host.deploy()
        self.assertEqual(host.problems(expected_sha=host.SHA_A), [])

    def test_clock_rollback_keeps_the_configuration_needed_for_a_failed_update(self):
        host = _FaultHost()
        self.addCleanup(host.close)
        host.seed(host.SHA_A)
        for day in range(1, m.KEEP_CONFIG_COPIES + 1):
            (host.state / f'before-209901{day:02d}-000000-copy' / 'compose').mkdir(parents=True)
        host.staging = host.SHA_B
        host.fail_wait_ready_on.add(f'{m.IMAGE}:{host.SHA_B}')
        with self.assertRaisesRegex(RuntimeError, 'did not become ready'):
            host.deploy()
        self.assertEqual(host.problems(expected_sha=host.SHA_A), [])

    def test_deployer_is_replaced_only_after_success_is_recorded(self):
        host = _FaultHost()
        self.addCleanup(host.close)
        host.seed(host.SHA_A)
        installed_script = host.root / 'deploy.py'
        old_script = installed_script.read_text()
        new_script = '# different release\n' + old_script
        original_write = m.write_atomic

        def cut_before_success(path, data, mode=None):
            if path == host.state / 'last-success.json':
                self.assertEqual(installed_script.read_text(), old_script)
                raise _SimulatedKill()
            original_write(path, data, mode)

        host.staging = host.SHA_B
        with patch.object(host, 'SOURCE_TEXT', new_script), \
             patch.object(m, 'write_atomic', side_effect=cut_before_success), \
             self.assertRaises(_SimulatedKill):
            host.deploy()
        host.network_down = True
        with self.assertRaises(subprocess.CalledProcessError):
            host.deploy()
        self.assertEqual(host.problems(expected_sha=host.SHA_A), [])

    def test_failed_deployer_copy_is_retried_without_the_network(self):
        host = _FaultHost()
        self.addCleanup(host.close)
        host.seed(host.SHA_A)
        installed_script = host.root / 'deploy.py'
        new_script = '# different release\n' + host.SOURCE_TEXT
        original_write = m.write_atomic

        def fail_copy(path, data, mode=None):
            if path == installed_script:
                raise OSError(errno.ENOSPC, 'no space for deploy.py')
            original_write(path, data, mode)

        host.staging = host.SHA_B
        with patch.object(host, 'SOURCE_TEXT', new_script), \
             patch.object(m, 'write_atomic', side_effect=fail_copy), \
             self.assertRaises(OSError):
            host.deploy()
        host.network_down = True
        with self.assertRaises(subprocess.CalledProcessError):
            host.deploy()
        self.assertEqual(installed_script.read_text(), new_script)
        self.assertEqual((host.state / 'deployed-commit').read_text().strip(), host.SHA_B)

    def test_atomic_writes_leave_existing_files_intact_on_disk_full(self):
        host = _FaultHost()
        self.addCleanup(host.close)
        host.seed(host.SHA_A, git_on=True)
        orig_mkstemp = tempfile.mkstemp
        def fail_hold(*a, **kw):
            if kw.get('dir') == host.state and str(kw.get('prefix', '')).startswith('.hold-'):
                raise OSError(errno.ENOSPC, 'No space left on device')
            return orig_mkstemp(*a, **kw)
        with patch.object(m, 'STATE', host.state), patch.object(tempfile, 'mkstemp', fail_hold):
            with self.assertRaises(OSError):
                m.hold('reason')
        self.assertFalse((host.state / 'hold').exists())
        target = host.root / 'deploy.py'
        before = target.read_text()
        with patch.object(m.os, 'fsync', side_effect=OSError(errno.ENOSPC, 'No space left on device')):
            with self.assertRaises(OSError):
                m.write_atomic(target, 'partial')
        self.assertEqual(target.read_text(), before)
        self.assertEqual(list(host.root.glob('.deploy.py-*')), [])

    def test_cut_off_deployment_recovers_before_gates_network_or_sigstore(self):
        for reason in ('hours_closed', 'fewer_than', 'hold', 'network_down', 'sigstore_down'):
            with self.subTest(reason=reason):
                host = _FaultHost()
                self.addCleanup(host.close)
                host.seed(host.SHA_A, git_on=True)
                host.staging = host.SHA_B
                host.partial_compose_up = True
                with self.assertRaises(_SimulatedKill):
                    host.deploy()
                with patch.object(m, 'STATE', host.state):
                    if reason == 'hours_closed':
                        m.set_hours('03:00-06:00')
                        host.hour = 14
                    elif reason == 'fewer_than':
                        m.set_fewer_than('2')
                        host.online_users = [{'client_id': '1', 'project_id': 'p', 'user_id': 'u1'},
                                             {'client_id': '2', 'project_id': 'p', 'user_id': 'u2'}]
                    elif reason == 'hold':
                        m.hold('stop')
                    elif reason == 'network_down':
                        host.network_down = True
                    elif reason == 'sigstore_down':
                        host.sigstore_down = True
                try:
                    host.deploy()
                except (RuntimeError, subprocess.CalledProcessError):
                    pass
                self.assertEqual(host.problems(expected_sha=host.SHA_A, expected_git=True), [])
                with patch.object(m, 'STATE', host.state):
                    m.resume()
                    m.set_hours('any')
                    m.set_fewer_than('any')
                host.network_down = False
                host.sigstore_down = False
                host.staging = host.SHA_C
                host.deploy()
                self.assertEqual(host.problems(expected_sha=host.SHA_C, expected_git=True), [])

    def test_kill_between_compose_copy_and_env_write_recovers_on_revert(self):
        rec = _FaultHost()
        self.addCleanup(rec.close)
        rec.seed(rec.SHA_A, git_on=True)
        rec.staging = rec.SHA_B
        rec.recording = True
        rec.deploy()
        stop_at = next(i for i, lbl in rec.events if lbl == 'replace compose/server.env')
        host = _FaultHost()
        self.addCleanup(host.close)
        host.seed(host.SHA_A, git_on=True)
        host.staging = host.SHA_B
        host.cut_at = stop_at
        host.cut_kind = 'kill'
        with self.assertRaises(_SimulatedKill):
            host.deploy()
        host.cut_at = None
        host.staging = host.SHA_A
        host.deploy()
        self.assertEqual(host.problems(expected_sha=host.SHA_A, expected_git=True), [])

    def test_cut_between_last_success_and_deployed_commit_stays_consistent(self):
        rec = _FaultHost()
        self.addCleanup(rec.close)
        rec.seed(rec.SHA_A, git_on=True)
        rec.staging = rec.SHA_B
        rec.recording = True
        rec.deploy()
        cut_at = next(i for i, lbl in rec.events if lbl == 'replace deploy/deployed-commit')
        for next_staging, fail_c in ((rec.SHA_B, False), (rec.SHA_C, True)):
            with self.subTest(next_staging=next_staging[:8], fail_c=fail_c):
                host = _FaultHost()
                self.addCleanup(host.close)
                host.seed(host.SHA_A, git_on=True)
                host.staging = host.SHA_B
                host.cut_at = cut_at
                host.cut_kind = 'kill'
                with self.assertRaises(_SimulatedKill):
                    host.deploy()
                host.cut_at = None
                host.staging = next_staging
                if fail_c:
                    host.fail_wait_ready_on.add(f'{m.IMAGE}:{host.SHA_C}')
                    with self.assertRaises(RuntimeError):
                        host.deploy()
                else:
                    host.deploy()
                self.assertEqual(host.problems(expected_sha=host.SHA_B, expected_git=True), [])

    def test_failed_rollback_compose_up_keeps_attempt_and_next_run_heals(self):
        host = _FaultHost()
        self.addCleanup(host.close)
        host.seed(host.SHA_A, git_on=True)
        host.staging = host.SHA_B
        host.fail_wait_ready_on.add(f'{m.IMAGE}:{host.SHA_B}')
        host.compose_up_count = 0
        host.fail_rollback_compose_up = True
        with self.assertRaises(subprocess.CalledProcessError):
            host.deploy()
        self.assertTrue((host.state / 'attempt.json').exists())
        host.fail_wait_ready_on.clear()
        host.staging = host.SHA_A
        host.deploy()
        self.assertEqual(host.problems(expected_sha=host.SHA_A, expected_git=True), [])

    def test_cut_after_compile_tag_restores_alias_when_retry_fails_before_tag(self):
        rec = _FaultHost()
        self.addCleanup(rec.close)
        rec.seed(rec.SHA_A, git_on=False)
        rec.staging = rec.SHA_B
        rec.recording = True
        rec.event_idx = 0
        rec.deploy()
        after_tag = next(i for i, lbl in rec.events if lbl.startswith('docker tag ')) + 1
        host = _FaultHost()
        self.addCleanup(host.close)
        host.seed(host.SHA_A, git_on=False)
        host.staging = host.SHA_B
        host.event_idx = 0
        host.cut_at = after_tag
        host.cut_kind = 'kill'
        with self.assertRaises(_SimulatedKill):
            host.deploy()
        self.assertEqual(host.alias_target, host.ID_FOR[host.BASE_FOR[host.SHA_B]])
        host.cut_at = None
        orig_write_atomic = m.write_atomic
        def fail_env_write(path, data, mode=None):
            raw = data if isinstance(data, bytes) else data.encode()
            if Path(path) == host.compose / '.env' and f'LATEX_IMAGE={m.IMAGE}:{host.SHA_B}'.encode() in raw:
                raise OSError(errno.ENOSPC, 'No space left on device')
            return orig_write_atomic(path, data, mode=mode)
        with patch.object(m, 'write_atomic', side_effect=fail_env_write):
            with self.assertRaises(OSError):
                host.deploy()
        self.assertEqual(host.problems(expected_sha=host.SHA_A, expected_git=False), [])

    def test_rollback_commit_after_cut_off_does_not_stop_the_site(self):
        rec = _FaultHost()
        self.addCleanup(rec.close)
        rec.seed(rec.SHA_A, git_on=False)
        rec.staging = rec.SHA_B
        rec.recording = True
        rec.deploy()
        after_up = next(i for i, lbl in rec.events if lbl == 'docker compose up') + 1
        host = _FaultHost()
        self.addCleanup(host.close)
        host.seed(host.SHA_A, git_on=False)
        host.staging = host.SHA_B
        host.cut_at = after_up
        host.cut_kind = 'kill'
        with self.assertRaises(_SimulatedKill):
            host.deploy()
        host.cut_at = None
        host.fail_wait_ready_on.add(f'{m.IMAGE}:{host.SHA_A}')
        with self.assertRaises(RuntimeError):
            host.deploy(commit=host.SHA_A)
        self.assertIsNotNone(host.sharelatex)

    def test_gates_rechecked_after_git_pull_and_git_off_clears_marker_on_old_commit(self):
        for gate in ('hold', 'hours', 'fewer_than'):
            with self.subTest(gate=gate):
                host = _FaultHost()
                self.addCleanup(host.close)
                host.seed(host.SHA_A, git_on=True)
                host.staging = host.SHA_B
                with patch.object(m, 'STATE', host.state):
                    if gate == 'hours':
                        m.set_hours('03:00-06:00')
                        host.hour = 5
                    elif gate == 'fewer_than':
                        m.set_fewer_than('2')
                def flip(args):
                    if args == ('docker', 'pull', f'{m.IMAGE}:{host.SHA_B}-git'):
                        if gate == 'hold':
                            with patch.object(m, 'STATE', host.state):
                                m.hold('placed during git pull')
                        elif gate == 'hours':
                            host.hour = 6
                        else:
                            host.online_users = [{'client_id': '1', 'project_id': 'p', 'user_id': 'u1'},
                                                 {'client_id': '2', 'project_id': 'p', 'user_id': 'u2'}]
                host.on_command = flip
                host.deploy()
                self.assertEqual(host.problems(expected_sha=host.SHA_A, expected_git=True), [])

        host = _FaultHost()
        self.addCleanup(host.close)
        host.seed(host.SHA_A, git_on=True)
        host.deploy(commit=host.SHA_OLD)
        host.deploy(git=False)
        host.staging = host.SHA_C
        host.deploy()
        self.assertEqual(host.problems(expected_sha=host.SHA_C, expected_git=False), [])

    def test_clear_completed_attempt_rejects_malformed_records(self):
        host = _FaultHost()
        self.addCleanup(host.close)
        bad_records = [
            ({'commit': 123, 'config_backup': 'x'}, {'commit': 123, 'config_backup': 'x'}),
            ({'commit': host.SHA_A, 'config_backup': 456}, {'commit': host.SHA_A, 'config_backup': 456}),
            ({'commit': 'bad/../../sha', 'config_backup': 'x'}, {'commit': 'bad/../../sha', 'config_backup': 'x'}),
            (['not', 'a', 'dict'], ['not', 'a', 'dict']),
        ]
        with patch.object(m, 'STATE', host.state):
            for attempt, last in bad_records:
                with self.subTest(attempt=attempt):
                    (host.state / 'attempt.json').write_text(json.dumps(attempt))
                    (host.state / 'last-success.json').write_text(json.dumps(last))
                    self.assertFalse(m.clear_completed_attempt())
                    self.assertTrue((host.state / 'attempt.json').exists())
                    self.assertFalse((host.state / 'deployed-commit').exists())

    def test_hindi_hold_and_env_round_trip_under_ascii_locale(self):
        with tempfile.TemporaryDirectory() as tmp:
            state = Path(tmp) / 'deploy'
            compose = Path(tmp) / 'compose'
            compose.mkdir()
            env_vars = {**os.environ, 'LC_ALL': 'C', 'PYTHONUTF8': '0', 'PYTHONCOERCECLOCALE': '0'}
            code = (
                'import importlib.util, pathlib\n'
                f'spec = importlib.util.spec_from_file_location("d", {str(SCRIPT)!r})\n'
                'mod = importlib.util.module_from_spec(spec)\n'
                'spec.loader.exec_module(mod)\n'
                f'mod.STATE = pathlib.Path({str(state)!r})\n'
                f'mod.COMPOSE = pathlib.Path({str(compose)!r})\n'
                'mod.hold("\\u0930\\u0916\\u0930\\u0916\\u093e\\u0935")\n'
                'assert mod.held(None) is True\n'
                'mod.write_atomic(mod.COMPOSE / ".env", "NOTE=\\u0939\\u093f\\u0928\\u094d\\u0926\\u0940\\nLATEX_IMAGE=x\\n")\n'
                'assert mod.env(mod.COMPOSE / ".env")["NOTE"] == "\\u0939\\u093f\\u0928\\u094d\\u0926\\u0940"\n'
                'import json\n'
                'keep = mod.STATE / "before-0000" / "compose"\n'
                'keep.mkdir(parents=True)\n'
                'mod.write_atomic(mod.STATE / "last-success.json", json.dumps({"config_backup": str(keep), "note": "\\u0939\\u093f\\u0928\\u094d\\u0926\\u0940"}, ensure_ascii=False))\n'
                'for i in range(16):\n'
                '    (mod.STATE / f"before-2026-{i:02d}").mkdir()\n'
                'mod.prune_config_copies()\n'
                'assert keep.parent.is_dir()\n'
            )
            result = subprocess.run(['python3', '-c', code], env=env_vars, capture_output=True, text=True, timeout=30)
            self.assertEqual(result.returncode, 0, result.stderr)
            # Also confirm real subprocess decoding of raw Hindi + invalid UTF-8 bytes under LC_ALL=C.
            raw_code = (
                'import importlib.util, subprocess, sys\n'
                f'spec = importlib.util.spec_from_file_location("d", {str(SCRIPT)!r})\n'
                'mod = importlib.util.module_from_spec(spec)\n'
                'spec.loader.exec_module(mod)\n'
                'orig = subprocess.run\n'
                'def fake(args, **kw):\n'
                '    return orig([sys.executable, "-c", "import sys; sys.stdout.buffer.write(bytes([0xe0,0xa4,0xb9,0xe0,0xa4,0xbf,0x20,0xff,0x20,0x6f,0x6b]))"], **kw)\n'
                'subprocess.run = fake\n'
                'tail = mod.app_log_tail()\n'
                'assert "\\u0939\\u093f" in tail and "\\ufffd" in tail, repr(tail)\n'
            )
            raw_res = subprocess.run(['python3', '-c', raw_code], env=env_vars, capture_output=True, text=True, timeout=30)
            self.assertEqual(raw_res.returncode, 0, raw_res.stderr)

    def test_cut_off_git_off_recovers_when_next_git_image_is_unpublished(self):
        rec = _FaultHost()
        self.addCleanup(rec.close)
        rec.seed(rec.SHA_A, git_on=True)
        rec.recording = True
        rec.event_idx = 0
        rec.deploy(git=False)
        after_unlink = next(i for i, lbl in rec.events if lbl == 'unlink deploy/git-access') + 1
        host = _FaultHost()
        self.addCleanup(host.close)
        host.seed(host.SHA_A, git_on=True)
        host.event_idx = 0
        host.cut_at = after_unlink
        host.cut_kind = 'kill'
        with self.assertRaises(_SimulatedKill):
            host.deploy(git=False)
        host.cut_at = None
        host.staging = host.SHA_B
        orig_sub = host._fake_subprocess_run
        def hide_b_git(args, *a, **kw):
            if args[:3] == ['docker', 'manifest', 'inspect'] and args[3] == f'{m.IMAGE}:{host.SHA_B}-git':
                return types.SimpleNamespace(returncode=1, stdout='')
            return orig_sub(args, *a, **kw)
        with patch.object(host, '_fake_subprocess_run', side_effect=hide_b_git):
            host.deploy()
        self.assertEqual(host.problems(expected_sha=host.SHA_A, expected_git=True), [])

    def test_step_by_step_cuts_recover_and_allow_later_updates(self):
        scenarios = [
            ('poll_git_off', lambda h: (h.seed(h.SHA_A, git_on=False), setattr(h, 'staging', h.SHA_B)),
             lambda h: h.deploy(), lambda h: h.deploy(), None, False),
            ('poll_git_on', lambda h: (h.seed(h.SHA_A, git_on=True), setattr(h, 'staging', h.SHA_B)),
             lambda h: h.deploy(), lambda h: h.deploy(), None, True),
            ('poll_git_on_revert', lambda h: (h.seed(h.SHA_A, git_on=True), setattr(h, 'staging', h.SHA_B)),
             lambda h: h.deploy(), lambda h: (setattr(h, 'staging', h.SHA_A), h.deploy()), None, True),
            ('git_on', lambda h: h.seed(h.SHA_A, git_on=False),
             lambda h: h.deploy(git=True), lambda h: h.deploy(), _FaultHost.SHA_A, None),
            ('git_off', lambda h: h.seed(h.SHA_A, git_on=True),
             lambda h: h.deploy(git=False), lambda h: h.deploy(), _FaultHost.SHA_A, None),
            ('rollback_old_no_git', lambda h: (h.seed(h.SHA_A, git_on=True), setattr(h, 'staging', h.SHA_OLD)),
             lambda h: h.deploy(commit=h.SHA_OLD), lambda h: h.deploy(commit=h.SHA_OLD), _FaultHost.SHA_OLD, None),
            ('first_install', lambda h: (
                (h.compose / '.env').write_text(
                    f'LATEX_DATA={h.root / "data"}\nLATEX_PORT=8080\nLATEX_IMAGE={m.IMAGE}:{h.SHA_A}\n'),
                (h.compose / 'docker-compose.yml').write_text(f'# compose for {h.SHA_A}\n'),
                (h.compose / 'server.env').write_text(f'# server.env for {h.SHA_A}\nTEX_LIVE_DOCKER_IMAGE={ALIAS}\n'),
                (h.compose / 'mongodb-init-replica-set.js').write_text(f'// mongo init for {h.SHA_A}\n'),
                (h.compose / 'mongodb-init-replica-set.js').chmod(0o644),
                setattr(h, 'staging', h.SHA_A)),
             lambda h: h.deploy(commit=h.SHA_A), lambda h: h.deploy(commit=h.SHA_A), _FaultHost.SHA_A, False),
        ]
        for name, setup, action, recover, exp_sha, exp_git in scenarios:
            rec = _FaultHost()
            try:
                setup(rec)
                rec.recording = True
                rec.event_idx = 0
                action(rec)
                steps = list(rec.events)
            finally:
                rec.close()
            for idx, label in steps:
                # Test kill and enospc on every step; power truncation on in-place writes too.
                kinds = ('kill', 'enospc') if 'mkstemp' in label or 'inspect' in label else ('kill', 'power', 'enospc')
                for kind in kinds:
                    host = _FaultHost()
                    try:
                        setup(host)
                        host.event_idx = 0
                        host.cut_at = idx
                        host.cut_kind = kind
                        try:
                            action(host)
                        except BaseException:
                            pass
                        self.assertTrue(host.fault_fired, f'{name} step {idx} ({label}) did not fire')
                        host.cut_at = None
                        compile((host.root / 'deploy.py').read_text(), 'deploy.py', 'exec')
                        recover(host)
                        self.assertEqual(host.problems(expected_sha=exp_sha, expected_git=exp_git), [],
                                         f'{name} step={idx} ({label}) kind={kind}')
                        host.staging = host.SHA_C
                        host.deploy()
                        self.assertEqual(host.problems(expected_sha=host.SHA_C, expected_git=exp_git), [],
                                         f'{name} later update step={idx} ({label}) kind={kind}')
                    finally:
                        host.close()

if __name__ == '__main__':
    unittest.main(verbosity=2)
