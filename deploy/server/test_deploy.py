import importlib.util
import json
from pathlib import Path
import shutil
import tempfile
import types
import unittest
from unittest.mock import patch

SCRIPT = Path(__file__).with_name('deploy.py')
spec = importlib.util.spec_from_file_location('latex_deploy', SCRIPT)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
SHA = 'a' * 40
BASE = 'ghcr.io/acadsecy/iitmandi-latex-server-base@sha256:' + 'c' * 64
IMAGE = 'ghcr.io/acadsecy/iitmandi-latex-server:' + SHA
call = unittest.mock.call
ALIAS = 'iitmandi/texlive-pi:2026.1'
CONFIG = call('config', '--quiet')
UP = call('up', '-d', '--remove-orphans')
STOP = call('stop', 'sharelatex')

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

    def test_configuration_backup_is_private_and_dated(self):
        with patch.object(m, 'compose'), patch.object(m, 'wait_ready'):
            m.deploy(SHA)
        backup = Path(json.loads((m.STATE / 'last-success.json').read_text())['config_backup'])
        self.assertEqual(backup.parent.parent, m.STATE)
        self.assertRegex(backup.parent.name, r'^before-\d{8}-\d{6}-')
        self.assertEqual(backup.parent.stat().st_mode & 0o777, 0o700)
        self.assertEqual((backup / 'docker-compose.yml').read_text(), 'old configuration\n')

    def test_success_keeps_secrets_and_records_exact_commit(self):
        with patch.object(m, 'compose'), patch.object(m, 'wait_ready') as ready:
            m.deploy(SHA)
            ready.assert_called_once_with(m.IMAGE+':'+SHA)
        self.assertEqual((self.compose/'secrets.env').read_text(), 'invitation-secret-that-must-survive\n')
        self.assertEqual((m.STATE/'deployed-commit').read_text().strip(), SHA)
        self.assertEqual(m.env(self.compose/'.env')['LATEX_IMAGE'], m.IMAGE+':'+SHA)

if __name__ == '__main__':
    unittest.main(verbosity=2)
