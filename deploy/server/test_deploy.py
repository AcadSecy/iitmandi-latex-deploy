import importlib.util
import json
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import textwrap
import types
import unittest
from unittest.mock import patch

SCRIPT = Path(__file__).with_name('deploy.py')
spec = importlib.util.spec_from_file_location('latex_deploy', SCRIPT)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
SHA = 'a' * 40
BASE = 'ghcr.io/acadsecy/iitmandi-latex-server-base@sha256:' + 'c' * 64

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
        self.arch = 'amd64'
        self.revision = SHA
        self.patches = [patch.object(m, 'ROOT', self.root), patch.object(m, 'COMPOSE', self.compose),
                        patch.object(m, 'STATE', self.root/'deploy'), patch.object(m, 'run', self.fake_run),
                        patch.object(m.subprocess, 'run', return_value=types.SimpleNamespace(returncode=0, stdout='sha256:oldbase\n')),
                        patch.object(m.shutil, 'disk_usage', return_value=types.SimpleNamespace(free=100*1024**3))]
        for p in self.patches: p.start()
    def tearDown(self):
        for p in reversed(self.patches): p.stop()
        self.tmp.cleanup()
    def fake_run(self, *args, **kwargs):
        self.calls.append(args)
        if args[:3] == ('docker', 'image', 'inspect'):
            return json.dumps([{'Architecture':self.arch, 'Config':{'Labels':{
                'com.overleaf.ce.revision':self.revision, 'org.iitmandi.compile-image':BASE}}}])
        if args[:2] == ('git', 'init'):
            checkout = Path(args[-1]); checkout.mkdir()
            shutil.copytree(SCRIPT.parent, checkout/'deploy/server', ignore=shutil.ignore_patterns('__pycache__'))
        return ''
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
    def test_success_keeps_secrets_and_records_exact_commit(self):
        with patch.object(m, 'compose'), patch.object(m, 'wait_ready') as ready:
            m.deploy(SHA)
            ready.assert_called_once_with(m.IMAGE+':'+SHA)
        self.assertEqual((self.compose/'secrets.env').read_text(), 'invitation-secret-that-must-survive\n')
        self.assertEqual((m.STATE/'deployed-commit').read_text().strip(), SHA)
        self.assertEqual(m.env(self.compose/'.env')['LATEX_IMAGE'], m.IMAGE+':'+SHA)

if __name__ == '__main__':
    unittest.main(verbosity=2)
