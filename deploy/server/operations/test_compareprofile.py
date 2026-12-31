import ast
import contextlib
import importlib.util
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest import mock

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('compare_profile', HERE / 'compare-profile.py')
cp = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cp)

IMAGE = 'ghcr.io/acadsecy/iitmandi-latex-server:' + 'a' * 40
# Values that must never appear in any output.
SECRETS = {
    'secrets.env': {'OVERLEAF_SESSION_SECRET': 'session-secret-7f3a91',
                    'OVERLEAF_INVITE_TOKEN_SECRET': 'invite-secret-c40e22'},
    'ldap.env': {'OVERLEAF_LDAP_BIND_CREDENTIALS': 'bind-password-51d0e8',
                 'OVERLEAF_LDAP_SEARCH_FILTER': '(uid=private-filter-9b2c)'},
    'site-url.env': {'OVERLEAF_SITE_URL': 'https://latex.private-host-4d1a.test',
                     'OVERLEAF_BEHIND_PROXY': 'true', 'OVERLEAF_SECURE_COOKIE': 'true'},
}
LIVE_OVERRIDE = '''services:
  sharelatex:
    ports: !override
      - ${LATEX_PORT:-8080}:8081
    # The proxy terminates TLS and forwards HTTP.
    volumes:
      - ./origin-http.conf:/etc/nginx/conf.d/origin-http.conf:ro
    environment:
      EDITOR_SESSION_LIMIT: "600"
      EDITOR_SESSION_MAX: "600"
      STORAGE_QUOTA_MB: "500"
      STORAGE_MAX_MB: "5000"
      STORAGE_DISK_RESERVE_PERCENT: "15"
      COMPILE_QUEUE_SLOTS: "32"
      COMPILE_QUEUE_MAX_PAUSED: "2"
      COMPILE_WARM_CONTAINERS: "1000"
      COMPILE_READY_CONTAINERS: "600"
'''


def copied_into_compose(source):
    """Names deploy.py copies from the checked-out commit into COMPOSE."""
    tree = ast.parse(source)
    constants = {}
    for node in ast.walk(tree):
        if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
            try:
                constants[node.targets[0].id] = ast.literal_eval(node.value)
            except ValueError:
                pass
    names = set()
    for loop in ast.walk(tree):
        if not (isinstance(loop, ast.For) and isinstance(loop.target, ast.Name)):
            continue
        for call in ast.walk(loop):
            if (isinstance(call, ast.Call) and ast.unparse(call.func) in ('shutil.copy2', 'copy_atomic')
                    and ast.unparse(call.args[0]) == f'source / {loop.target.id}'
                    and ast.unparse(call.args[1]) == f'COMPOSE / {loop.target.id}'):
                names.update(constants[loop.iter.id] if isinstance(loop.iter, ast.Name)
                             else ast.literal_eval(loop.iter))
    return names


class DeployDryRun(unittest.TestCase):
    def test_replaced_files_match_what_deploy_py_copies(self):
        # The next-deployment column is only right while REPLACED follows deploy.py.
        self.assertEqual(copied_into_compose((HERE.parent / 'deploy.py').read_text()), set(cp.REPLACED))

    def test_parser_follows_a_named_tuple(self):
        source = ('managed = ("a.yml", "b.env")\nfor name in managed:\n'
                  '    shutil.copy2(source / name, COMPOSE / name)\n'
                  'for name in (*managed, ".env"):\n    shutil.copy2(backup / name, COMPOSE / name)\n')
        self.assertEqual(copied_into_compose(source), {'a.yml', 'b.env'})


class EnvFiles(unittest.TestCase):
    def test_compose_quoting_rules(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'x.env'
            path.write_text('# comment\n\nA="IIT Mandi LaTeX"\nB=\'<a href="x">#1</a>=y\'\n'
                            'export C=plain # trailing comment\nD="line\\nnext \\"q\\""\nE=a#b\n'
                            'F={"k":1}\nG\nH=\n')
            self.assertEqual(cp.read_env(path), {
                'A': 'IIT Mandi LaTeX', 'B': '<a href="x">#1</a>=y', 'C': 'plain',
                'D': 'line\nnext "q"', 'E': 'a#b', 'F': '{"k":1}', 'G': None, 'H': ''})
            self.assertEqual(cp.read_env(Path(tmp) / 'missing.env'), {})

    def test_interpolation_and_defaults(self):
        variables = {'LATEX_PORT': '9090', 'EMPTY': ''}
        self.assertEqual(cp.interpolate('${LATEX_PORT:-8080}:80', variables), '9090:80')
        self.assertEqual(cp.interpolate('${LATEX_DATA:-/srv/x}/app', variables), '/srv/x/app')
        self.assertEqual(cp.interpolate('${EMPTY:-d} ${EMPTY-d} $$HOME', variables), 'd  $HOME')
        self.assertEqual(cp.compose_defaults('${A:-1} ${B:?required} $C ${D-}'),
                         {'A': '1', 'B': None, 'C': None, 'D': ''})
        self.assertEqual(cp.mem_bytes('8g'), 8 * 1024 ** 3)
        self.assertEqual(cp.mem_bytes('64m'), 64 * 1024 ** 2)
        self.assertEqual(cp.ports(['127.0.0.1:8080:80/udp', '80', '${P:-1}:2'], {}),
                         {'127.0.0.1:8080->80/udp', '80/tcp', '1->2/tcp'})


@unittest.skipIf(cp.yaml is None, 'python3-yaml is not installed')
class ProfileComparison(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        base = Path(self.tmp.name)
        self.versioned = base / 'versioned'
        (self.versioned / 'operations').mkdir(parents=True)
        for name in ('docker-compose.yml', 'server.env', 'mongodb-init-replica-set.js', 'deploy.py',
                     'iitmandi-latex-deploy.service', 'iitmandi-latex-deploy.timer'):
            shutil.copy2(HERE.parent / name, self.versioned / name)
        shutil.copy2(HERE / 'capacity.override.yml', self.versioned / 'operations/capacity.override.yml')
        for script in HERE.glob('*.py'):
            shutil.copy2(script, self.versioned / 'operations' / script.name)
        self.root = base / 'root'
        self.compose = self.root / 'compose'
        (self.compose / 'backend-tls').mkdir(parents=True)
        (self.root / 'deploy').mkdir()
        (self.root / 'deploy/deployed-commit').write_text('a' * 40 + '\n')
        shutil.copy2(HERE.parent / 'deploy.py', self.root / 'deploy.py')
        self.units = base / 'units'
        self.units.mkdir()
        for name in ('iitmandi-latex-deploy.service', 'iitmandi-latex-deploy.timer'):
            shutil.copy2(HERE.parent / name, self.units / name)
        for name in ('docker-compose.yml', 'server.env', 'mongodb-init-replica-set.js'):
            shutil.copy2(HERE.parent / name, self.compose / name)
            os.chmod(self.compose / name, 0o600)
        self.data = base / 'data'
        self.write('.env', f'LATEX_DATA={self.data}\nLATEX_PORT=8080\nLATEX_IMAGE={IMAGE}\n')
        for name, values in SECRETS.items():
            self.write(name, ''.join(f'{k}={v}\n' for k, v in values.items()))
        self.write(cp.OVERRIDE, LIVE_OVERRIDE, 0o664)
        self.write('origin-http.conf', 'server { listen 8081; }\n')
        self.write('ldap.cfg', '[backend]\n')
        self.write('backend-tls/backend.key', 'not a real key\n')
        # The running container matches the live inputs.
        env = {'PATH': '/usr/bin', 'OVERLEAF_CONFIG': 'image-default'}
        for name in ('server.env', 'secrets.env', 'site-url.env', 'ldap.env'):
            env.update(cp.read_env(self.compose / name))
        env.update({
            'OVERLEAF_MONGO_URL': 'mongodb://mongo/sharelatex', 'OVERLEAF_REDIS_HOST': 'redis',
            'REDIS_HOST': 'redis', 'SANDBOXED_COMPILES': 'true', 'SANDBOXED_COMPILES_SIBLING_CONTAINERS': 'true',
            'SANDBOXED_COMPILES_HOST_DIR_COMPILES': f'{self.data}/app/data/compiles',
            'SANDBOXED_COMPILES_HOST_DIR_OUTPUT': f'{self.data}/app/data/output',
            'CONVERSION_PILOT_IMAGE': IMAGE,
            'EDITOR_SESSION_LIMIT': '600', 'EDITOR_SESSION_MAX': '600', 'STORAGE_QUOTA_MB': '500',
            'STORAGE_MAX_MB': '5000', 'STORAGE_DISK_RESERVE_PERCENT': '15', 'COMPILE_QUEUE_SLOTS': '32',
            'COMPILE_QUEUE_MAX_PAUSED': '2', 'COMPILE_WARM_CONTAINERS': '1000',
            'COMPILE_READY_CONTAINERS': '600'})
        self.env = env
        files = f'{self.compose}/docker-compose.yml,{self.compose}/{cp.OVERRIDE}'
        self.app = {
            'Name': '/iitmandi-latex', 'Image': 'sha256:app', 'State': {'Running': True},
            'Config': {'Image': IMAGE, 'Env': None, 'Labels': {
                'com.docker.compose.project': 'iitmandi-latex', 'com.docker.compose.service': 'sharelatex',
                'com.docker.compose.project.config_files': files}},
            'HostConfig': {'PortBindings': {'8081/tcp': [{'HostIp': '', 'HostPort': '8080'}]},
                           'Memory': 8 * 1024 ** 3, 'NanoCpus': 8 * 10 ** 9},
            'Mounts': [
                {'Source': f'{self.data}/app', 'Destination': '/var/lib/overleaf'},
                {'Source': '/var/run/docker.sock', 'Destination': '/var/run/docker.sock'},
                {'Source': f'{self.compose}/origin-http.conf', 'Destination': '/etc/nginx/conf.d/origin-http.conf'}]}
        self.ldap = {
            'Name': '/iitmandi-latex-ldap', 'Image': 'sha256:ldap', 'State': {'Running': True},
            'Config': {'Image': 'glauth/glauth:v2.5.4', 'Env': [], 'Labels': {
                'com.docker.compose.project': 'iitmandi-latex', 'com.docker.compose.service': 'ldap',
                'com.docker.compose.project.config_files': f'{self.compose}/docker-compose.yml'}},
            'HostConfig': {}, 'Mounts': [{'Source': f'{self.compose}/ldap.cfg', 'Destination': '/app/config/config.cfg'}]}

    def tearDown(self):
        self.tmp.cleanup()

    def write(self, name, text, mode=0o600):
        path = self.compose / name
        path.write_text(text)
        os.chmod(path, mode)

    def docker(self, *args):
        containers = {'app': self.app, 'ldap': self.ldap}
        if self.app:
            self.app['Config']['Env'] = [f'{k}={v}' for k, v in self.env.items()]
        if args[:2] == ('image', 'inspect'):
            return json.dumps([{'Config': {'Env': ['PATH=/usr/bin', 'OVERLEAF_CONFIG=image-default']}}])
        if args == ('ps', '-aq', '--filter', 'label=com.docker.compose.project=iitmandi-latex'):
            return ''.join(name + '\n' for name, info in containers.items() if info)
        if args == ('inspect', 'iitmandi-latex'):
            if not self.app:
                raise subprocess.CalledProcessError(1, ['docker', *args], '', 'Error: No such object: iitmandi-latex\n')
            return json.dumps([self.app])
        if args[0] == 'inspect':
            return json.dumps([containers[name] for name in args[1:]])
        raise AssertionError(args)

    def run_main(self, *extra):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = cp.main(['--versioned', str(self.versioned), '--root', str(self.root),
                            '--units', str(self.units), *extra], docker=self.docker)
        return code, out.getvalue()

    def report(self):
        code, out = self.run_main('--json')
        return code, json.loads(out)

    def assert_no_values(self, text):
        for values in SECRETS.values():
            for key, value in values.items():
                if value != 'true':
                    self.assertNotIn(value, text)

    def test_live_profile_lists_overrides_by_key_without_values(self):
        code, text = self.run_main('--all', '--strict')
        _, json_text = self.run_main('--json', '--all')
        self.assertEqual(code, 0, text)
        self.assert_no_values(text)
        self.assert_no_values(json_text)
        report = json.loads(json_text)
        self.assertEqual(report['attention'], [])
        env = {r['key']: r for r in report['environment']}
        self.assertNotIn('PATH', env)
        self.assertNotIn('OVERLEAF_CONFIG', env)
        site = env['OVERLEAF_SITE_URL']
        self.assertEqual((site['source'], site['versioned'], site['running'], site['next_deploy']),
                         ('site-url.env', 'differs', 'in sync', 'kept'))
        self.assertIn('proxy', site['flags'])
        self.assertEqual(env['OVERLEAF_SESSION_SECRET']['versioned'], 'local only')
        self.assertIn('secret', env['OVERLEAF_INVITE_TOKEN_SECRET']['flags'])
        self.assertIn('login', env['OVERLEAF_LDAP_SEARCH_FILTER']['flags'])
        limit = env['EDITOR_SESSION_LIMIT']
        self.assertEqual((limit['source'], limit['versioned'], limit['versioned_source']),
                         (cp.OVERRIDE, 'same', cp.VERSIONED_OVERRIDE))
        self.assertIn('capacity', limit['flags'])
        self.assertEqual(env['EXTERNAL_AUTH']['source'], 'server.env')
        self.assertFalse(env['EXTERNAL_AUTH']['local'])
        override = {r['key']: r for r in report['override']}
        ports = override['services.sharelatex.ports']
        self.assertEqual((ports['status'], ports['tag'], ports['value']),
                         ('live only', '!override', ['${LATEX_PORT:-8080}:8081']))
        self.assertIn('proxy', ports['flags'])
        self.assertIn('proxy', override['services.sharelatex.volumes']['flags'])
        self.assertEqual(override['services.sharelatex.environment.STORAGE_MAX_MB']['status'], 'same')
        self.assertNotIn('value', override['services.sharelatex.environment.STORAGE_MAX_MB'])
        runtime = {r['item']: r for r in report['runtime']}
        self.assertEqual(runtime['published ports']['value'], ['8080->8081/tcp'])
        self.assertEqual(runtime['published ports']['versioned_value'], ['8080->80/tcp'])
        self.assertEqual(runtime['published ports']['running'], 'in sync')
        self.assertEqual(runtime['published ports']['versioned'], 'local override')
        self.assertEqual(runtime['mounts']['versioned'], 'local override')
        self.assertEqual(runtime['memory limit']['versioned'], 'same')
        self.assertEqual({r['item']: r['next_deploy'] for r in report['runtime']},
                         {'image': 'set by deploy.py', 'published ports': 'kept', 'mounts': 'kept',
                          'memory limit': 'kept', 'CPU limit': 'kept'})
        self.assertEqual(runtime['CPU limit']['value'], '8')
        self.assertEqual(runtime['memory limit']['value'], '8 GiB')
        preserve = {p['source']: p for p in report['preserve']}
        self.assertEqual(set(preserve), {'.env', cp.OVERRIDE, 'ldap.cfg', 'ldap.env', 'origin-http.conf',
                                         'secrets.env', 'site-url.env'})
        self.assertEqual(preserve['.env']['keys'], ['LATEX_DATA', 'LATEX_PORT'])
        self.assertIn('services.sharelatex.ports !override', preserve[cp.OVERRIDE]['keys'])
        self.assertIn('EDITOR_SESSION_LIMIT', preserve[cp.OVERRIDE]['keys'])
        self.assertTrue({'capacity', 'proxy'} <= set(preserve[cp.OVERRIDE]['flags']))
        files = {f['name']: f for f in report['files']}
        self.assertEqual(files['server.env']['next_deploy'], 'replaced from the commit')
        self.assertEqual(files['ldap.cfg']['used'], 'mounted by iitmandi-latex-ldap')
        self.assertEqual(files['backend-tls/backend.key']['used'], 'not referenced')
        self.assertIn('backend-tls/backend.key is not referenced by the Compose files or running containers',
                      report['notes'])
        self.assertIn(f'{cp.OVERRIDE} is group-writable (mode 664)', report['notes'])
        self.assertIn('OVERLEAF_BEHIND_PROXY in site-url.env repeats the server.env value and would hide a '
                      'later change to it', report['notes'])
        dotenv = {r['key']: r for r in report['dotenv']}
        self.assertEqual(dotenv['LATEX_PORT']['status'], 'same as compose default')
        self.assertEqual(dotenv['LATEX_DATA']['status'], 'differs from compose default')
        self.assertEqual(dotenv['LATEX_IMAGE']['next_deploy'], 'set by deploy.py')
        self.assertEqual(dotenv['LATEX_APP_CPUS']['status'], 'compose default applies')
        tooling = {Path(t['name']).name: t['status'] for t in report['tooling']}
        self.assertEqual(tooling['deploy.py'], 'same')
        self.assertEqual(tooling['iitmandi-latex-deploy.timer'], 'same')
        self.assertEqual(tooling['backup.py'], 'not installed')
        self.assertNotIn('test_compareprofile.py', tooling)
        self.assertNotIn('compare-profile.py', tooling)
        self.assertIn('Persisted local overrides an automated deployment must keep', text)

    def test_local_edit_to_a_replaced_file_is_lost_on_the_next_deployment(self):
        server = self.compose / 'server.env'
        server.write_text(server.read_text().replace('COMPILE_TIMEOUT=120', 'COMPILE_TIMEOUT=240'))
        self.env['COMPILE_TIMEOUT'] = '240'
        code, report = self.report()
        self.assertEqual(code, 0)
        row = {r['key']: r for r in report['environment']}['COMPILE_TIMEOUT']
        self.assertEqual((row['versioned'], row['running'], row['next_deploy']), ('differs', 'in sync', 'changes'))
        self.assertIn('capacity', row['flags'])
        self.assertIn('server.env differs from the versioned file; the next deployment replaces it',
                      report['attention'])
        self.assertIn('COMPILE_TIMEOUT: the next deployment changes it', report['attention'])
        self.assertEqual(self.run_main('--strict')[0], 1)

    def test_container_created_without_the_override_is_stale(self):
        self.env.update({'EDITOR_SESSION_LIMIT': '15', 'OVERLEAF_LDAP_BIND_CREDENTIALS': 'old-value-0c1d'})
        self.env['MANUAL_SETTING'] = 'set-by-hand-77aa'
        self.app['Config']['Labels']['com.docker.compose.project.config_files'] = f'{self.compose}/docker-compose.yml'
        self.app['HostConfig']['PortBindings'] = {'80/tcp': [{'HostIp': '', 'HostPort': '8080'}]}
        _, text = self.run_main()
        self.assertNotIn('old-value-0c1d', text)
        self.assertNotIn('set-by-hand-77aa', text)
        _, report = self.report()
        env = {r['key']: r for r in report['environment']}
        self.assertEqual(env['EDITOR_SESSION_LIMIT']['running'], 'stale')
        self.assertEqual(env['OVERLEAF_LDAP_BIND_CREDENTIALS']['running'], 'stale')
        self.assertEqual(env['MANUAL_SETTING']['running'], 'container only')
        self.assertIn('iitmandi-latex was created from docker-compose.yml', report['attention'])
        self.assertIn('iitmandi-latex: published ports not in sync with the current Compose inputs', report['attention'])
        self.assertIn('iitmandi-latex-ldap was created from docker-compose.yml; the override does not change '
                      'this service', report['notes'])

    def test_capacity_change_in_the_repository_is_not_followed_by_the_installed_override(self):
        capacity = self.versioned / 'operations/capacity.override.yml'
        capacity.write_text(capacity.read_text().replace('EDITOR_SESSION_LIMIT: "600"', 'EDITOR_SESSION_LIMIT: "650"'))
        _, report = self.report()
        override = {r['key']: r for r in report['override']}
        self.assertEqual(override['services.sharelatex.environment.EDITOR_SESSION_LIMIT']['status'], 'differs')
        self.assertIn('services.sharelatex.environment.EDITOR_SESSION_LIMIT: differs against '
                      'operations/capacity.override.yml; deploy.py never updates the installed override',
                      report['attention'])
        row = {r['key']: r for r in report['environment']}['EDITOR_SESSION_LIMIT']
        self.assertEqual((row['versioned'], row['next_deploy']), ('differs', 'kept'))

    def test_installed_scripts_are_compared_with_the_versioned_copies(self):
        (self.root / 'operations').mkdir()
        shutil.copy2(HERE / 'monitor.py', self.root / 'operations/monitor.py')
        (self.root / 'operations/backup.py').write_text('# older copy\n')
        (self.root / 'deploy.py').write_text('# edited by hand\n')
        # Run from a checkout of the deployed commit.
        with mock.patch.object(cp, 'git_head', return_value='a' * 40):
            _, report = self.report()
        tooling = {Path(t['name']).name: t for t in report['tooling']}
        self.assertEqual((tooling['monitor.py']['status'], tooling['backup.py']['status']), ('same', 'differs'))
        self.assertEqual((tooling['deploy.py']['next_deploy'], tooling['backup.py']['next_deploy']),
                         ('replaced from the commit', 'kept'))
        self.assertIn(f'{self.root}/deploy.py: differs against the versioned deploy.py', report['attention'])
        self.assertIn(f'{self.root}/operations/backup.py differs from the versioned backup.py; '
                      'deploy.py does not install it', report['notes'])

    def test_candidate_deploy_py_is_installed_by_the_next_deployment(self):
        deploy = self.versioned / 'deploy.py'
        deploy.write_text(deploy.read_text() + '# a later revision\n')
        with mock.patch.object(cp, 'git_head', return_value='b' * 40):
            code, report = self.report()
            self.assertEqual(self.run_main('--strict')[0], 0)
        tooling = {Path(t['name']).name: t for t in report['tooling']}
        self.assertEqual((tooling['deploy.py']['status'], tooling['deploy.py']['next_deploy']),
                         ('differs', 'replaced from the commit'))
        self.assertEqual(report['attention'], [])
        self.assertEqual(report['versioned_commit'], 'b' * 40)
        self.assertIn(f'{self.root}/deploy.py differs from the deploy.py of bbbbbbbbbb, which a deployment of that '
                      'commit installs after it succeeds; run this script from the deployed commit aaaaaaaaaa to '
                      'check the installed copy for hand edits', report['notes'])
        # Without the checkout's commit, or without a recorded deployed commit, it may be a hand edit.
        with mock.patch.object(cp, 'git_head', return_value=None):
            self.assertIn(f'{self.root}/deploy.py: differs against the versioned deploy.py', self.report()[1]['attention'])
        (self.root / 'deploy/deployed-commit').unlink()
        with mock.patch.object(cp, 'git_head', return_value='b' * 40):
            self.assertIn(f'{self.root}/deploy.py: differs against the versioned deploy.py', self.report()[1]['attention'])

    def test_private_files_must_not_be_readable_by_others(self):
        os.chmod(self.compose / 'secrets.env', 0o644)
        _, report = self.report()
        self.assertIn('secrets.env is accessible to group or others (mode 644)', report['attention'])
        self.assertNotIn(f'{cp.OVERRIDE} is accessible to group or others (mode 664)', report['attention'])

    def test_override_holding_a_secret_must_be_private(self):
        self.write(cp.OVERRIDE, LIVE_OVERRIDE + '      OVERLEAF_EMAIL_SMTP_PASS: "smtp-pass-e5f218"\n', 0o644)
        self.env['OVERLEAF_EMAIL_SMTP_PASS'] = 'smtp-pass-e5f218'
        code, text = self.run_main('--all', '--strict')
        self.assertEqual(code, 1)
        self.assertNotIn('smtp-pass-e5f218', text)
        self.assertNotIn('smtp-pass-e5f218', self.run_main('--json', '--all')[1])
        _, report = self.report()
        self.assertIn(f'{cp.OVERRIDE} is accessible to group or others (mode 644)', report['attention'])
        self.assertIn('secret', {r['key']: r for r in report['environment']}['OVERLEAF_EMAIL_SMTP_PASS']['flags'])

    def test_candidate_compose_changes_to_ports_memory_and_env_files_are_previewed(self):
        compose = self.versioned / 'docker-compose.yml'
        text = compose.read_text()
        for old, new in (('    mem_limit: 8g\n', '    mem_limit: 12g\n'),
                         ('      - ${LATEX_PORT:-8080}:80\n', '      - ${LATEX_PORT:-8080}:80\n      - 127.0.0.1:8443:443\n'),
                         ('      - path: ldap.env\n        required: false\n',
                          '      - path: ldap.env\n        required: false\n      - path: smtp.env\n')):
            self.assertIn(old, text)
            text = text.replace(old, new, 1)
        compose.write_text(text)
        code, report = self.report()
        self.assertEqual(code, 0)
        runtime = {r['item']: r for r in report['runtime']}
        memory = runtime['memory limit']
        self.assertEqual((memory['running'], memory['versioned'], memory['next_deploy'], memory['value'],
                          memory['versioned_value'], memory['next_value']),
                         ('in sync', 'differs', 'changes', '8 GiB', '12 GiB', '12 GiB'))
        self.assertIn('iitmandi-latex: the next deployment changes the memory limit', report['attention'])
        self.assertIn('the next docker-compose.yml requires smtp.env for sharelatex, which is missing from the '
                      'Compose directory; deploy.py would fail and roll back', report['attention'])
        # The installed override replaces the ports list, so the new port is not published.
        ports = runtime['published ports']
        self.assertEqual((ports['versioned'], ports['next_deploy']), ('local override', 'kept'))
        self.assertEqual(self.run_main('--strict')[0], 1)

        # Without a ports override the candidate's port is published by the next deployment.
        # smtp.env is created first, as the missing-file item asks; its keys are added.
        shutil.copy2(self.versioned / 'operations/capacity.override.yml', self.compose / cp.OVERRIDE)
        self.app['HostConfig']['PortBindings'] = {'80/tcp': [{'HostIp': '', 'HostPort': '8080'}]}
        self.app['Mounts'] = self.app['Mounts'][:2]
        self.write('smtp.env', 'OVERLEAF_EMAIL_SMTP_HOST=smtp.private-host-3e7b.test\n'
                               'OVERLEAF_EMAIL_SMTP_PASS=smtp-pass-90c4d1\n')
        _, report = self.report()
        ports = {r['item']: r for r in report['runtime']}['published ports']
        self.assertEqual((ports['running'], ports['versioned'], ports['next_deploy'], ports['next_value']),
                         ('in sync', 'differs', 'changes', ['127.0.0.1:8443->443/tcp', '8080->80/tcp']))
        self.assertIn('iitmandi-latex: the next deployment changes the published ports', report['attention'])
        self.assertFalse([a for a in report['attention'] if 'requires smtp.env' in a])
        env = {r['key']: r for r in report['environment']}
        for key in ('OVERLEAF_EMAIL_SMTP_HOST', 'OVERLEAF_EMAIL_SMTP_PASS'):
            self.assertEqual((env[key]['source'], env[key]['next_source'], env[key]['running'],
                              env[key]['next_deploy']), ('-', 'smtp.env', 'absent', 'added'))
            self.assertIn(f'{key}: the next deployment adds it from smtp.env', report['attention'])
        self.assertIn('secret', env['OVERLEAF_EMAIL_SMTP_PASS']['flags'])
        smtp = {f['name']: f for f in report['files']}['smtp.env']
        self.assertEqual(smtp['used'], 'by the next deployment')
        self.assertFalse([n for n in report['notes'] if n.startswith('smtp.env')])
        _, text = self.run_main()
        self.assertRegex(text, r'\n  published ports +in sync +differs +changes +8080->80/tcp ')
        self.assertRegex(text, r'\n  OVERLEAF_EMAIL_SMTP_PASS +- +not set locally +- +absent +added ')
        for output in (text, self.run_main('--json', '--all')[1]):
            self.assertNotIn('smtp-pass-90c4d1', output)
            self.assertNotIn('smtp.private-host-3e7b.test', output)
        # Without a container the added keys are still listed.
        self.app = None
        _, report = self.report()
        row = {r['key']: r for r in report['environment']}['OVERLEAF_EMAIL_SMTP_HOST']
        self.assertEqual((row['running'], row['next_deploy']), ('no container', 'added'))

    def test_stopped_app_container_needs_attention(self):
        self.app['State'] = {'Running': False, 'Status': 'exited'}
        code, report = self.report()
        self.assertIn('iitmandi-latex exists but is not running', report['attention'])
        self.assertEqual(self.run_main('--strict')[0], 1)

    def test_missing_app_container_is_reported(self):
        self.app = None
        code, text = self.run_main('--strict')
        self.assertEqual(code, 1)
        self.assertIn('container iitmandi-latex does not exist', text)
        self.assert_no_values(text)
        _, report = self.report()
        self.assertEqual(report['attention'], ['container iitmandi-latex does not exist'])
        env = {r['key']: r for r in report['environment']}
        self.assertEqual(env['OVERLEAF_SITE_URL']['running'], 'no container')
        runtime = {r['item']: r for r in report['runtime']}
        self.assertEqual({r['running'] for r in report['runtime']}, {'no container'})
        self.assertEqual(runtime['memory limit']['next_deploy'], 'kept')
        self.assertIsNone(runtime['image']['value'])

    def test_docker_failure_is_reported_without_a_traceback(self):
        def docker(*args):
            raise subprocess.CalledProcessError(1, ['docker', *args], '', 'permission denied while trying to '
                                                'connect to the Docker daemon socket\n')
        with self.assertRaises(SystemExit) as raised:
            cp.main(['--versioned', str(self.versioned), '--root', str(self.root)], docker=docker)
        self.assertIn('docker inspect iitmandi-latex failed: permission denied', str(raised.exception))

    @unittest.skipIf(os.geteuid() == 0, 'root can read every file')
    def test_unreadable_files_are_reported(self):
        for name in ('secrets.env', 'mongodb-init-replica-set.js'):
            os.chmod(self.compose / name, 0)
        code, report = self.report()
        files = {f['name']: f for f in report['files']}
        self.assertEqual(files['mongodb-init-replica-set.js']['status'], 'could not be read')
        self.assertIn('secrets.env could not be read', report['attention'])
        self.assertIn('mongodb-init-replica-set.js could not be read', report['attention'])
        self.assertFalse([a for a in report['attention'] if 'differs from the versioned file' in a])

    @unittest.skipIf(os.geteuid() == 0, 'root can read every directory')
    def test_unreadable_compose_directory_is_an_error(self):
        os.chmod(self.compose, 0o300)
        try:
            with self.assertRaises(SystemExit) as raised:
                self.run_main()
        finally:
            os.chmod(self.compose, 0o700)
        self.assertIn('run the script as the owner of the Compose directory', str(raised.exception))

    def test_versioned_profile_alone_needs_no_local_overrides(self):
        # A fresh install: the versioned files and the required .env and secrets.env.
        for name in ('ldap.env', 'site-url.env', 'origin-http.conf', 'ldap.cfg', 'backend-tls/backend.key'):
            (self.compose / name).unlink()
        shutil.copy2(self.versioned / 'operations/capacity.override.yml', self.compose / cp.OVERRIDE)
        for name in ('ldap.env', 'site-url.env'):
            for key in SECRETS[name]:
                self.env.pop(key)
        self.env.update({k: v for k, v in cp.read_env(self.compose / 'server.env').items()
                         if k in ('OVERLEAF_SITE_URL', 'OVERLEAF_BEHIND_PROXY')})
        self.app['HostConfig']['PortBindings'] = {'80/tcp': [{'HostIp': '', 'HostPort': '8080'}]}
        self.app['Mounts'] = self.app['Mounts'][:2]
        self.ldap['Mounts'] = []
        _, report = self.report()
        self.assertEqual(report['attention'], [])
        # The installed capacity override is still a local file that deploy.py never updates.
        self.assertEqual([p['source'] for p in report['preserve']], ['.env', cp.OVERRIDE, 'secrets.env'])
        runtime = {r['item']: r for r in report['runtime']}
        self.assertEqual(runtime['published ports']['versioned'], 'same')
        self.assertEqual(runtime['mounts']['local'], [])


if __name__ == '__main__':
    unittest.main()
