import fcntl
import importlib.util
import json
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
                return types.SimpleNamespace(returncode=1, stdout='')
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

    def candidate_pulled_alias_missing(self, args, **_kwargs):
        # deploy.py has already pulled the candidate; the compile-image alias does not exist.
        if args[:3] == ['docker', 'image', 'inspect'] and args[-1] == IMAGE:
            return types.SimpleNamespace(returncode=0, stdout='')
        if args[:3] == ['docker', 'image', 'inspect']:
            return types.SimpleNamespace(returncode=1, stdout='')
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

if __name__ == '__main__':
    unittest.main(verbosity=2)
