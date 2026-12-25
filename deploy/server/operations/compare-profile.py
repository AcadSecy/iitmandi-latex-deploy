#!/usr/bin/env python3
"""Compare the running server profile with its versioned Compose inputs.

Read-only. Reads the live Compose directory, `docker inspect` of the project's
containers and the versioned deploy/server files, then reports key names,
where each key is set, how it compares and what the next deploy.py run does
to it. Environment values and private file contents are compared in memory
and never printed. Ports, mounts, CPU and memory limits are not secret and are
shown. Flags mark keys that change capacity, proxy ports or the login profile.
"""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys

try:
    import yaml
except ImportError:
    yaml = None

ROOT = Path(os.environ.get('LATEX_ROOT', '/srv/iitmandi-latex'))
VERSIONED = Path(__file__).resolve().parents[1]
UNITS = Path('/etc/systemd/system')
APP = 'iitmandi-latex'
PROJECT = 'iitmandi-latex'  # `name:` in docker-compose.yml
SERVICE = 'sharelatex'
# deploy.py installs these from the deployed commit; local edits are lost.
REPLACED = ('docker-compose.yml', 'server.env', 'mongodb-init-replica-set.js',
            'git-access.yml')
OVERRIDE = 'docker-compose.override.yml'
VERSIONED_OVERRIDE = 'operations/capacity.override.yml'
# Compose keys whose values are not secret and are worth showing.
SHOWN = {'ports', 'volumes', 'cpus', 'mem_limit', 'image'}
FLAGS = (
    ('secret', re.compile(r'SECRET|PASSWORD|PASSWD|PASSPHRASE|_PASS$|TOKEN|CREDENTIAL|PRIVATE|_PVK$|_KEY$')),
    ('capacity', re.compile(
        r'^(EDITOR_SESSION_|STORAGE_|COMPILE_|MAX_UPLOAD|RATE_LIMIT_|PROJECT_UPLOAD_TIMEOUT$'
        r'|LATEX_APP_CPUS$|(cpus|mem_limit|memswap_limit|mem_reservation|shm_size|pids_limit|tmpfs|deploy)$)')),
    ('proxy', re.compile(
        r'(_SITE_URL|BEHIND_PROXY|SECURE_COOKIE|TRUSTED_PROXY_IPS|COOKIE_DOMAIN|ALLOWED_ORIGINS|_PORT)$'
        r'|^(ports|expose)$')),
    ('login', re.compile(
        r'^(EXTERNAL_AUTH$|OVERLEAF_(LDAP|SAML|OIDC|LOGIN)_|OVERLEAF_ENABLE_REGISTRATION'
        r'|OVERLEAF_ALLOWED_REGISTRATION|OVERLEAF_ALLOW_|SHARE_LINKS_|ADMIN_ONLY_LOGIN$|ADMIN_DOMAINS$'
        r'|EMAIL_CONFIRMATION|COOKIE_NAME$|(OVERLEAF_)?SESSION_SECRET)')),
)


class Tagged:
    """A Compose `!override` or `!reset` value."""
    def __init__(self, tag, value):
        self.tag, self.value = tag, value

    def __eq__(self, other):
        return isinstance(other, Tagged) and (self.tag, self.value) == (other.tag, other.value)


def load_yaml(path, unreadable):
    if not Path(path).is_file():
        return {}
    if yaml is None:
        raise SystemExit('python3-yaml is required to read Compose files')

    class Loader(yaml.SafeLoader):
        pass

    def tagged(loader, node):
        if isinstance(node, yaml.MappingNode):
            value = loader.construct_mapping(node, deep=True)
        elif isinstance(node, yaml.SequenceNode):
            value = loader.construct_sequence(node, deep=True)
        else:
            value = loader.construct_scalar(node)
        return Tagged(node.tag, value)

    for tag in ('!override', '!reset'):
        Loader.add_constructor(tag, tagged)
    try:
        with open(path) as handle:
            return yaml.load(handle, Loader=Loader) or {}
    except PermissionError:
        unreadable.add(str(path))
        return {}


def unquote(value):
    """Compose env-file value rules: single quotes literal, double quotes escaped."""
    value = value.strip()
    if value.startswith("'"):
        end = value.find("'", 1)
        return value[1:end] if end > 0 else value
    if value.startswith('"'):
        out, i = [], 1
        while i < len(value):
            if value[i] == '\\' and i + 1 < len(value):
                out.append({'n': '\n', 't': '\t', 'r': '\r'}.get(value[i + 1], value[i + 1]))
                i += 2
            elif value[i] == '"':
                return ''.join(out)
            else:
                out.append(value[i])
                i += 1
        return value
    comment = re.search(r'\s#', value)
    return (value[:comment.start()] if comment else value).rstrip()


def read_env(path, unreadable=None):
    """Keys of a Compose env file. A file that cannot be read is added to `unreadable`."""
    values = {}
    try:
        lines = Path(path).read_text().splitlines()
    except (FileNotFoundError, NotADirectoryError):
        return values
    except PermissionError:
        if unreadable is None:
            raise
        unreadable.add(str(path))
        return values
    for line in lines:
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        if line.startswith('export '):
            line = line[7:].lstrip()
        key, sep, value = line.partition('=')
        values[key.strip()] = unquote(value) if sep else None
    return values


VAR = re.compile(r'\$(?:(\$)|\{([A-Za-z_]\w*)(?:(:?[-?+])([^}]*))?\}|([A-Za-z_]\w*))')


def interpolate(text, variables):
    if not isinstance(text, str):
        return text

    def sub(match):
        if match.group(1):
            return '$'
        name = match.group(2) or match.group(5)
        op, arg = match.group(3), match.group(4) or ''
        value = variables.get(name)
        unset = value is None
        empty = unset or value == ''
        if op in (':-', '-'):
            return arg if (empty if op == ':-' else unset) else value
        if op in (':+', '+'):
            return '' if (empty if op == ':+' else unset) else arg
        return value or ''
    return VAR.sub(sub, text)


def compose_defaults(text):
    """{VAR: default or None} for each variable a Compose file reads."""
    found = {}
    for match in VAR.finditer(text):
        name = match.group(2) or match.group(5)
        if name:
            op = match.group(3) or ''
            found.setdefault(name, match.group(4) if op.endswith('-') else None)
    return found


def peel(value):
    return (value.tag, value.value) if isinstance(value, Tagged) else (None, value)


def scalar(value):
    if value is None or isinstance(value, str):
        return value
    if isinstance(value, bool):
        return 'true' if value else 'false'
    return str(value)


def env_map(value):
    out = {}
    if isinstance(value, dict):
        out = {str(k): scalar(v) for k, v in value.items()}
    elif isinstance(value, list):
        for item in value:
            key, sep, val = str(item).partition('=')
            out[key] = val if sep else None
    return out


def env_file_entries(base, over):
    """{name: required} for a service's env_file list after the override is merged."""
    def entries(value):
        for item in value if isinstance(value, list) else [value] if value else []:
            if isinstance(item, dict):
                yield str(item['path']), str(item.get('required', True)).lower() != 'false'
            else:
                yield str(item), True
    tag, over = peel(over)
    out = {} if tag else dict(entries(base))
    out.update(entries(over))
    return out


def service(doc, name):
    return ((doc or {}).get('services') or {}).get(name) or {}


def compose_env_files(compose, override):
    """(service, env file, required) for each env file of every service once the override is merged."""
    for name, svc in sorted(((compose or {}).get('services') or {}).items()):
        entries = env_file_entries((svc or {}).get('env_file'), service(override, name).get('env_file'))
        for env_file, required in entries.items():
            yield name, env_file, required


def merged_list(base, over):
    tag, over = peel(over)
    if tag == '!reset':
        return []
    if tag == '!override':
        return list(over or [])
    return list(base or []) + [i for i in (over or []) if i not in (base or [])]


def port_label(ip, host, target, proto):
    ip = '' if ip in ('0.0.0.0', '::') else ip
    return (ip + ':' if ip else '') + (str(host) + '->' if host else '') + f'{target}/{proto or "tcp"}'


def ports(items, variables):
    out = set()
    for item in items:
        if isinstance(item, dict):
            out.add(port_label(item.get('host_ip', ''), item.get('published', ''),
                               item['target'], item.get('protocol')))
            continue
        spec, _, proto = interpolate(str(item), variables).partition('/')
        parts = spec.rsplit(':', 2)
        out.add(port_label(parts[0] if len(parts) == 3 else '', parts[-2] if len(parts) > 1 else '',
                           parts[-1], proto))
    return out


def mounts(items, variables, compose_dir):
    out = {}
    for item in items:
        if isinstance(item, dict):
            source, target = item.get('source', ''), item['target']
        else:
            parts = interpolate(str(item), variables).split(':')
            source, target = (parts[0], parts[1]) if len(parts) > 1 else ('', parts[0])
        if source.startswith(('.', '/', '~')):
            source = os.path.normpath(os.path.join(compose_dir, os.path.expanduser(source)))
        out[target] = source
    return out


def mem_bytes(value):
    match = re.fullmatch(r'(\d+(?:\.\d+)?)([bkmg]?)b?', str(value or '').strip().lower())
    return int(float(match.group(1)) * 1024 ** 'bkmg'.index(match.group(2) or 'b')) if match else 0


def profile(base, over, env_path, variables, compose_dir, unreadable, override_name=OVERRIDE):
    """Effective app settings under Compose precedence, with the source of each key.

    env_path(name) gives the file an env_file entry is read from. Later env
    files win, `environment:` wins over env files and the override wins last.
    """
    names = list(env_file_entries(base.get('env_file'), over.get('env_file')))
    env = {}
    for name in names:
        for key, value in read_env(env_path(name), unreadable).items():
            if value is not None:
                env[key] = (value, name)
    tag, override_env = peel(over.get('environment'))
    if tag is None:
        for key, value in env_map(base.get('environment')).items():
            if value is not None:
                env[key] = (interpolate(value, variables), 'docker-compose.yml')
    for key, value in env_map(override_env).items():
        if value is not None:
            env[key] = (interpolate(value, variables), override_name)
    volumes = mounts(base.get('volumes') or [], variables, compose_dir)
    tag, over_volumes = peel(over.get('volumes'))
    if tag:
        volumes = {}
    volumes.update(mounts(over_volumes or [], variables, compose_dir))

    def pick(key):
        return interpolate(scalar(peel(over.get(key, base.get(key)))[1]), variables)
    return {
        'env': env,
        'ports': ports(merged_list(base.get('ports'), over.get('ports')), variables),
        'mounts': volumes,
        'memory': mem_bytes(pick('mem_limit')),
        'nano_cpus': int(float(pick('cpus') or 0) * 1e9),
    }


def key_flags(name):
    return [flag for flag, pattern in FLAGS if pattern.search(name)]


def flatten(node, path=(), out=None):
    """Key paths of a Compose override, each with its tag and value."""
    out = {} if out is None else out
    tag, node = peel(node)
    if path and path[-1] == 'environment':
        node = env_map(node)
    if isinstance(node, dict):
        if tag:
            out[path] = (tag, None)
        for key, value in node.items():
            flatten(value, path + (str(key),), out)
    else:
        out[path] = (tag, node)
    return out


def override_flags(path, value):
    flags = key_flags(path[-1])
    if path[-1] == 'volumes' and any('/etc/nginx' in str(v) for v in value or []):
        flags.append('proxy')
    return flags


def compare_override(live, versioned):
    a, b = flatten(live), flatten(versioned)
    rows = []
    for path in sorted(set(a) | set(b)):
        status = ('same' if a.get(path) == b.get(path) else 'live only' if path not in b
                  else 'versioned only' if path not in a else 'differs')
        tag, value = a.get(path, b.get(path))
        row = {'key': '.'.join(path), 'status': status, 'tag': tag,
               'flags': override_flags(path, value)}
        if 'environment' not in path and path[-1] in SHOWN and value is not None:
            row['value'] = value
        rows.append(row)
    return rows


def compare_env(live, versioned, nxt, container, image_env):
    """Environment keys by source. `container` is None when the app container does not exist."""
    rows = []
    for key in sorted(set(live) | set(versioned) | set(nxt) | set(container or {})):
        if not (key in live or key in versioned or key in nxt) and image_env.get(key) == container.get(key):
            continue  # image default
        value, source = live.get(key, (None, None))
        v_value, v_source = versioned.get(key, (None, None))
        n_value, n_source = nxt.get(key, (None, None))
        if key not in live:
            versus = 'not set locally'
        elif key not in versioned:
            versus = 'local only'
        else:
            versus = 'same' if value == v_value else 'differs'
        if container is None:
            running = 'no container'
        elif key not in container:
            running = 'not applied' if key in live else 'absent'
        elif key not in live:
            running = 'image default' if image_env.get(key) == container[key] else 'container only'
        else:
            running = 'in sync' if container[key] == value else 'stale'
        if key not in live:
            after = 'added' if key in nxt else '-'
        else:
            after = 'kept' if n_value == value else 'removed' if key not in nxt else 'changes'
        flags = key_flags(key)
        if 'secret' in (source or n_source or '') and 'secret' not in flags:
            flags.append('secret')
        rows.append({'key': key, 'source': source or '-', 'versioned_source': v_source or '-',
                     'next_source': n_source or '-', 'versioned': versus, 'running': running,
                     'next_deploy': after, 'flags': flags, 'local': bool(source) and source not in REPLACED})
    return rows


def read_bytes(path, unreadable):
    """File contents, or None when it is missing. A file that cannot be read is added to `unreadable`."""
    try:
        return Path(path).read_bytes()
    except PermissionError:
        unreadable.add(str(path))
    except (FileNotFoundError, NotADirectoryError, IsADirectoryError):
        pass
    return None


def files_under(top, unreadable):
    def failed(error):
        unreadable.add(error.filename)
    for folder, _, names in os.walk(top, onerror=failed):
        for name in names:
            path = Path(folder) / name
            if path.is_file():
                yield path


def private(path, flags):
    """Whether a file in the Compose directory must not be accessible to group or others."""
    return path.name not in REPLACED and (path.name == '.env' or path.suffix in ('.env', '.cfg', '.key', '.pem')
                                          or 'secret' in flags)


def gather_docker(docker):
    """The project's containers and the app image's environment. The app container may be missing."""
    try:
        app = json.loads(docker('inspect', APP))[0]
    except subprocess.CalledProcessError as error:
        if 'no such' not in (error.stderr or '').lower():
            raise
        app = None
    project = ((app or {}).get('Config', {}).get('Labels') or {}).get('com.docker.compose.project') or PROJECT
    ids = docker('ps', '-aq', '--filter', 'label=com.docker.compose.project=' + project).split()
    containers = json.loads(docker('inspect', *ids)) if ids else []
    if app and all(c['Name'] != app['Name'] for c in containers):
        containers.append(app)
    if app is None:
        return containers, {}
    image = json.loads(docker('image', 'inspect', app['Image']))[0]
    return containers, dict(e.split('=', 1) for e in image['Config'].get('Env') or [])


def git_head(path):
    try:
        result = subprocess.run(['git', '-C', str(path), 'rev-parse', 'HEAD'],
                                capture_output=True, text=True, timeout=10)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return result.stdout.strip() if result.returncode == 0 else None


class Findings:
    """Items that need attention and informational notes."""
    def __init__(self):
        self.attention, self.notes = [], []


def compare_files(ctx, found):
    """Each file in the live Compose directory, its counterpart and deployment fate."""
    compose_dir, variables = ctx['compose_dir'], ctx['variables']
    referenced = {str(compose_dir / n) for n in ('.env', 'docker-compose.yml', OVERRIDE)}
    referenced.update(str(compose_dir / n) for _, n, _ in compose_env_files(ctx['l_compose'], ctx['l_override']))
    for doc in (ctx['l_compose'], ctx['l_override']):
        for svc in (doc.get('services') or {}).values():
            referenced.update(mounts(peel((svc or {}).get('volumes'))[1] or [], variables, compose_dir).values())
    users = {}
    for name, info in ctx['containers'].items():
        for mount in info.get('Mounts') or []:
            users[mount.get('Source', '')] = (name, mount.get('Destination', ''))
    referenced |= set(users)
    # Local files that only the next docker-compose.yml (with the installed override) reads.
    upcoming = {str(compose_dir / n) for _, n, _ in compose_env_files(ctx['v_compose'], ctx['l_override'])}
    for svc in (ctx['v_compose'].get('services') or {}).values():
        upcoming.update(mounts(peel((svc or {}).get('volumes'))[1] or [], variables, compose_dir).values())
    upcoming -= referenced
    if not compose_dir.is_dir():
        found.attention.append(f'{compose_dir} does not exist')
        return []
    owner, unreadable = compose_dir.stat().st_uid, ctx['unreadable']
    files = []
    for path in sorted(files_under(compose_dir, unreadable)):
        name = str(path.relative_to(compose_dir))
        counterpart = name if name in REPLACED else VERSIONED_OVERRIDE if name == OVERRIDE else None
        if counterpart:
            data = read_bytes(path, unreadable)
            other = read_bytes(ctx['versioned_dir'] / counterpart, unreadable)
            status = ('could not be read' if str(path) in unreadable else 'missing in versioned' if other is None
                      else 'same' if data == other else 'differs')
        else:
            status = 'local only'
        flags = set()
        if path.suffix == '.env' or name == '.env':
            for key in read_env(path, unreadable):
                flags.update(key_flags(key))
            if 'secret' in name:
                flags.add('secret')
        if name == OVERRIDE:
            for row in compare_override(ctx['l_override'], {}):
                flags.update(row['flags'])
        if path.suffix in ('.key', '.pem'):
            flags.add('secret')
        user = users.get(str(path))
        if user and 'ldap' in user[0]:
            flags.update(('login', 'secret'))
        if user and user[1].startswith('/etc/nginx'):
            flags.add('proxy')
        info = path.stat()
        mode = info.st_mode & 0o777
        used = str(path) in referenced
        files.append({
            'name': name, 'counterpart': counterpart or '-', 'status': status,
            'next_deploy': ('replaced from the commit' if name in REPLACED else
                            'rewritten: LATEX_IMAGE set, other keys kept' if name == '.env' else 'kept'),
            'mode': oct(mode)[2:].rjust(4, '0'),
            'used': ('mounted by ' + user[0] if user else 'yes' if used else
                     'by the next deployment' if str(path) in upcoming else 'not referenced'),
            'flags': sorted(flags)})
        if name in REPLACED and status not in ('same', 'could not be read'):
            found.attention.append(f'{name} differs from the versioned file; the next deployment replaces it')
        if private(path, flags) and mode & 0o077:
            found.attention.append(f'{name} is accessible to group or others (mode {oct(mode)[2:]})')
        elif mode & 0o002:
            found.attention.append(f'{name} is writable by others')
        elif mode & 0o020:
            found.notes.append(f'{name} is group-writable (mode {oct(mode)[2:]})')
        if info.st_uid != owner:
            found.attention.append(f'{name} is not owned by the owner of the Compose directory')
        if not used and str(path) not in upcoming:
            found.notes.append(f'{name} is not referenced by the Compose files or running containers')
    return files


def compare_dotenv(ctx, found):
    """.env keys against the defaults in the versioned docker-compose.yml."""
    path = ctx['versioned_dir'] / 'docker-compose.yml'
    defaults = compose_defaults(path.read_text() if path.is_file() else '')
    variables, rows = ctx['variables'], []
    for key in sorted(set(variables) | set(defaults)):
        if key not in variables:
            status = 'compose default applies' if defaults[key] is not None else 'required, not set'
        elif key not in defaults:
            status = 'not used by the versioned Compose file'
        elif defaults[key] is None:
            status = 'required, set'
        else:
            status = 'same as compose default' if variables[key] == defaults[key] else 'differs from compose default'
        rows.append({'key': key, 'status': status, 'flags': key_flags(key),
                     'next_deploy': 'set by deploy.py' if key == 'LATEX_IMAGE' else 'kept' if key in variables else '-'})
        if status == 'required, not set':
            found.attention.append(f'.env does not set the required {key}')
    return rows


def compare_runtime(ctx, found):
    """The app container against the effective live, versioned and next Compose settings."""
    compose_dir, app = ctx['compose_dir'], ctx['app']
    live, vers, nxt = ctx['live'], ctx['vers'], ctx['next']
    if app is None:
        found.attention.append(f'container {APP} does not exist')
    expected = [str(compose_dir / 'docker-compose.yml')] + (
        [str(compose_dir / OVERRIDE)] if (compose_dir / OVERRIDE).is_file() else [])
    for name, info in sorted(ctx['containers'].items()):
        labels = info['Config'].get('Labels') or {}
        if labels.get('com.docker.compose.oneoff') == 'True':
            continue
        if not (info.get('State') or {}).get('Running'):
            found.attention.append(f'{name} exists but is not running')
        used = labels.get('com.docker.compose.project.config_files', '').split(',')
        svc = labels.get('com.docker.compose.service', '')
        if used == expected:
            continue
        text = f'{name} was created from {", ".join(Path(u).name for u in used if u)}'
        if name == APP or service(ctx['l_override'], svc):
            found.attention.append(text)
        else:
            found.notes.append(text + '; the override does not change this service')
    image, deployed = (app or {}).get('Config', {}).get('Image'), ctx['deployed_commit']
    rows = [{'item': 'image',
             'running': 'no container' if app is None else 'in sync' if image == ctx['variables'].get('LATEX_IMAGE')
             else 'differs from .env',
             'versioned': '-' if image is None else 'tag matches deployed-commit'
             if deployed and image.endswith(':' + deployed) else 'tag does not match deployed-commit',
             'next_deploy': 'set by deploy.py', 'value': image}]
    if rows[0]['running'] == 'differs from .env':
        found.attention.append('running image differs from LATEX_IMAGE in .env')
    host = (app or {}).get('HostConfig') or {}
    c_ports = set()
    for spec, binds in (host.get('PortBindings') or {}).items():
        target, _, proto = spec.partition('/')
        for bind in binds or [{}]:
            c_ports.add(port_label(bind.get('HostIp', ''), bind.get('HostPort', ''), target, proto))
    c_mounts = {m['Destination']: m.get('Source', '') for m in (app or {}).get('Mounts') or []}

    def short(source):
        inside = source.startswith(str(compose_dir) + os.sep)
        return './' + os.path.relpath(source, compose_dir) if inside else source

    def show_mounts(found_mounts):
        return sorted(f'{t} <- {short(s)}' for t, s in found_mounts.items())

    def mount_changes(before, after):
        return show_mounts({t: s for t, s in after.items() if before.get(t) != s}) + sorted(
            f'{t} (removed)' for t in before if t not in after)

    def gib(value):
        return f'{value / 1024 ** 3:g} GiB' if value else 'none'

    def cpus(value):
        return f'{value / 1e9:g}' if value else 'none'

    # item, Compose key, running, live inputs, versioned, next deployment, display, flags
    facts = (
        ('published ports', 'ports', c_ports, live['ports'], vers['ports'], nxt['ports'], sorted, ['proxy']),
        ('mounts', 'volumes', c_mounts, live['mounts'], vers['mounts'], nxt['mounts'], show_mounts, []),
        ('memory limit', 'mem_limit', host.get('Memory', 0), live['memory'], vers['memory'], nxt['memory'],
         gib, ['capacity']),
        ('CPU limit', 'cpus', host.get('NanoCpus', 0), live['nano_cpus'], vers['nano_cpus'], nxt['nano_cpus'],
         cpus, ['capacity']),
    )
    for item, key, running, effective, versioned, upcoming, show, flags in facts:
        # A local override is a difference the installed override makes; anything
        # else comes from a docker-compose.yml that differs from the versioned one.
        overridden = key in service(ctx['l_override'], SERVICE) and upcoming != versioned
        row = {'item': item,
               'running': 'no container' if app is None else 'in sync' if running == effective else 'stale',
               'versioned': 'same' if effective == versioned else 'local override' if overridden else 'differs',
               'next_deploy': 'kept' if upcoming == effective else 'changes',
               'value': show(running) if app else None, 'flags': list(flags)}
        if item == 'mounts':
            extra = {t: s for t, s in effective.items() if versioned.get(t) != s}
            row['local'] = show(extra)
            if any(t.startswith('/etc/nginx') for t in extra):
                row['flags'].append('proxy')
            if row['next_deploy'] == 'changes':
                row['next_value'] = mount_changes(effective, upcoming)
        else:
            if row['versioned'] != 'same':
                row['versioned_value'] = show(versioned)
            if row['next_deploy'] == 'changes':
                row['next_value'] = show(upcoming)
        rows.append(row)
        if row['running'] == 'stale':
            found.attention.append(f'{APP}: {item} not in sync with the current Compose inputs')
        if row['next_deploy'] == 'changes':
            found.attention.append(f'{APP}: the next deployment changes the {item}')
    return rows


def compare_next_env_files(ctx, found):
    """Env files the next docker-compose.yml requires but the Compose directory lacks."""
    for name, env_file, required in compose_env_files(ctx['v_compose'], ctx['l_override']):
        source = (ctx['versioned_dir'] if env_file in REPLACED else ctx['compose_dir']) / env_file
        if required and not source.is_file():
            found.attention.append(f'the next docker-compose.yml requires {env_file} for {name}, which is '
                                   'missing from the Compose directory; deploy.py would fail and roll back')


def compare_tooling(ctx, found):
    """Deployment scripts installed outside the Compose directory."""
    root, versioned_dir = ctx['root'], ctx['versioned_dir']
    # deploy.py installs its own commit's copy after a successful deployment, so
    # a candidate checkout's deploy.py is expected to differ from the installed one.
    commit, deployed = ctx['versioned_commit'], ctx['deployed_commit']
    candidate = bool(commit and deployed) and commit != deployed
    pairs = [(root / 'deploy.py', versioned_dir / 'deploy.py')]
    pairs += [(ctx['units'] / n, versioned_dir / n) for n in
              ('iitmandi-latex-deploy.service', 'iitmandi-latex-deploy.timer')]
    # This script runs from a checkout and is not installed.
    pairs += [(root / 'operations' / p.name, p) for p in sorted((versioned_dir / 'operations').glob('*.py'))
              if not p.name.startswith('test_') and p.name != Path(__file__).name]
    rows = []
    for installed, source in pairs:
        data = read_bytes(installed, ctx['unreadable'])
        status = ('could not be read' if str(installed) in ctx['unreadable'] else 'not installed' if data is None
                  else 'same' if data == read_bytes(source, ctx['unreadable']) else 'differs')
        rows.append({'name': str(installed), 'status': status,
                     'next_deploy': 'replaced from the commit' if installed.name == 'deploy.py' else 'kept'})
        if installed.name == 'deploy.py' and status == 'differs' and candidate:
            found.notes.append(f'{installed} differs from the deploy.py of {commit[:10]}, which a deployment of '
                               f'that commit installs after it succeeds; run this script from the deployed commit '
                               f'{deployed[:10]} to check the installed copy for hand edits')
        elif installed.name == 'deploy.py' and status in ('not installed', 'differs'):
            found.attention.append(f'{installed}: {status} against the versioned deploy.py')
        elif status == 'differs':
            found.notes.append(f'{installed} differs from the versioned {source.name}; deploy.py does not install it')
    return rows


def persisted(env, override, dotenv, files):
    """Local overrides that deploy.py keeps and a replacement deployment must carry over."""
    keep = {}

    def add(source, key, flags):
        entry = keep.setdefault(source, {'keys': [], 'flags': set()})
        if key:
            entry['keys'].append(key)
        entry['flags'].update(flags)
    for row in env:
        if row['local'] and row['running'] != 'absent':
            add(row['source'], row['key'], row['flags'])
    for row in override:
        if row['status'] in ('live only', 'differs') and 'environment' not in row['key']:
            add(OVERRIDE, row['key'] + (' ' + row['tag'] if row['tag'] else ''), row['flags'])
    for row in dotenv:
        if row['key'] != 'LATEX_IMAGE' and row['next_deploy'] == 'kept':
            add('.env', row['key'], row['flags'])
    for item in files:
        if item['status'] == 'local only' and item['used'] != 'not referenced' and item['name'] not in keep:
            add(item['name'], None, item['flags'])
    return [{'source': s, 'keys': e['keys'], 'flags': sorted(e['flags'])} for s, e in sorted(keep.items())]


def compare(versioned_dir, root, containers, image_env, units_dir=UNITS):
    versioned_dir, root = Path(versioned_dir), Path(root)
    compose_dir = root / 'compose'
    if os.path.isdir(compose_dir) and not os.access(compose_dir, os.R_OK | os.X_OK):
        raise SystemExit(f'{compose_dir} cannot be read by this user; run the script as the owner of the '
                         'Compose directory (the User= of iitmandi-latex-deploy.service)')
    unreadable = set()
    variables = {k: v for k, v in read_env(compose_dir / '.env', unreadable).items() if v is not None}
    v_compose = load_yaml(versioned_dir / 'docker-compose.yml', unreadable)
    v_override = load_yaml(versioned_dir / VERSIONED_OVERRIDE, unreadable)
    l_compose = load_yaml(compose_dir / 'docker-compose.yml', unreadable)
    l_override = load_yaml(compose_dir / OVERRIDE, unreadable)
    by_name = {c['Name'].lstrip('/'): c for c in containers}
    deployed = read_bytes(root / 'deploy/deployed-commit', unreadable)
    ctx = {
        'root': root, 'versioned_dir': versioned_dir, 'compose_dir': compose_dir, 'units': Path(units_dir),
        'variables': variables, 'v_compose': v_compose, 'l_compose': l_compose, 'l_override': l_override,
        'containers': by_name, 'app': by_name.get(APP), 'unreadable': unreadable,
        'deployed_commit': deployed.decode().strip() if deployed else None,
        'versioned_commit': git_head(versioned_dir),
        # A fresh install from the repository, without private env files.
        'vers': profile(service(v_compose, SERVICE), service(v_override, SERVICE), lambda n: versioned_dir / n,
                        variables, compose_dir, unreadable, VERSIONED_OVERRIDE),
        'live': profile(service(l_compose, SERVICE), service(l_override, SERVICE), lambda n: compose_dir / n,
                        variables, compose_dir, unreadable),
        # Dry run of deploy.py: it replaces only REPLACED files and keeps the rest.
        'next': profile(service(v_compose, SERVICE), service(l_override, SERVICE),
                        lambda n: (versioned_dir if n in REPLACED else compose_dir) / n, variables, compose_dir,
                        unreadable),
    }
    found = Findings()
    files = compare_files(ctx, found)
    dotenv = compare_dotenv(ctx, found)
    override = compare_override(l_override, v_override)
    for row in override:
        if row['status'] in ('differs', 'versioned only'):
            found.attention.append(f'{row["key"]}: {row["status"]} against {VERSIONED_OVERRIDE}; '
                                   'deploy.py never updates the installed override')
    c_env = None if ctx['app'] is None else dict(e.split('=', 1) for e in ctx['app']['Config'].get('Env') or [])
    env = compare_env(ctx['live']['env'], ctx['vers']['env'], ctx['next']['env'], c_env, image_env)
    verbs = {'changes': 'changes', 'removed': 'removes', 'added': 'adds'}
    for row in env:
        if row['local'] and row['versioned'] == 'same' and row['versioned_source'] in REPLACED:
            found.notes.append(f'{row["key"]} in {row["source"]} repeats the {row["versioned_source"]} value '
                               'and would hide a later change to it')
        if row['running'] in ('stale', 'not applied', 'container only'):
            found.attention.append(f'{row["key"]}: the running container is {row["running"]} '
                                   'against the current inputs')
        if row['next_deploy'] in verbs:
            found.attention.append(f'{row["key"]}: the next deployment {verbs[row["next_deploy"]]} it'
                                   + (f' from {row["next_source"]}' if row['next_deploy'] == 'added' else ''))
    runtime = compare_runtime(ctx, found)
    compare_next_env_files(ctx, found)
    tooling = compare_tooling(ctx, found)
    for path in sorted(unreadable):
        inside = path.startswith(str(compose_dir) + os.sep)
        found.attention.append(f'{os.path.relpath(path, compose_dir) if inside else path} could not be read')
    return {
        'versioned': str(versioned_dir), 'versioned_commit': ctx['versioned_commit'],
        'compose_dir': str(compose_dir), 'deployed_commit': ctx['deployed_commit'],
        'files': files, 'dotenv': dotenv, 'override': override, 'environment': env,
        'runtime': runtime, 'tooling': tooling, 'preserve': persisted(env, override, dotenv, files),
        'attention': found.attention, 'notes': found.notes,
    }


def table(rows, columns):
    cells = [[str(c[1]) for c in columns]] + [[fmt(r.get(c[0], '')) for c in columns] for r in rows]
    widths = [max(len(row[i]) for row in cells) for i in range(len(columns))]
    return '\n'.join('  ' + '  '.join(v.ljust(w) for v, w in zip(row, widths)).rstrip() for row in cells)


def fmt(value):
    if isinstance(value, list):
        return ', '.join(str(v) for v in value) or '-'
    return '-' if value is None else str(value)


def render(report, show_all=False):
    out = ['Server profile comparison (read-only; environment values and private file contents are never printed)',
           f'Versioned inputs: {report["versioned"]} (commit {report["versioned_commit"] or "unknown"})',
           f'Deployed commit:  {report["deployed_commit"] or "not recorded"}',
           f'Live Compose dir: {report["compose_dir"]}', '',
           'Files in the live Compose directory',
           table(report['files'], [('name', 'file'), ('counterpart', 'versioned as'), ('status', 'status'),
                                   ('next_deploy', 'next deployment'), ('mode', 'mode'), ('used', 'used'),
                                   ('flags', 'flags')]), '',
           '.env keys (against defaults in the versioned docker-compose.yml)',
           table(report['dotenv'], [('key', 'key'), ('status', 'status'), ('next_deploy', 'next deployment'),
                                    ('flags', 'flags')]), '',
           f'Override keys ({OVERRIDE} against {VERSIONED_OVERRIDE})',
           table(report['override'], [('key', 'key'), ('status', 'status'), ('tag', 'tag'),
                                      ('value', 'value'), ('flags', 'flags')]), '']
    rows = report['environment']
    plain = [r for r in rows if not r['local'] and r['versioned'] == 'same'
             and r['running'] in ('in sync', 'no container') and r['next_deploy'] == 'kept']
    shown = rows if show_all else [r for r in rows if r not in plain]
    out += [f'App environment ({APP}): {len(rows)} keys; {len(plain)} come from versioned files unchanged'
            + ('' if show_all else ' and are not listed (use --all)'),
            table(shown, [('key', 'key'), ('source', 'set by'), ('versioned', 'vs versioned'),
                          ('versioned_source', 'versioned in'), ('running', 'container'),
                          ('next_deploy', 'next deployment'), ('flags', 'flags')]), '',
            'Running app container',
            table(report['runtime'], [('item', 'item'), ('running', 'vs inputs'), ('versioned', 'vs versioned'),
                                      ('next_deploy', 'next deployment'), ('value', 'running value'),
                                      ('versioned_value', 'versioned value'), ('next_value', 'next value'),
                                      ('local', 'local additions'), ('flags', 'flags')]), '',
            'Installed deployment scripts',
            table(report['tooling'], [('name', 'path'), ('status', 'vs versioned'),
                                      ('next_deploy', 'next deployment')]), '',
            'Persisted local overrides an automated deployment must keep']
    out += [f'  {p["source"]}: {fmt(p["keys"]) if p["keys"] else "whole file"}'
            + (f' [{", ".join(p["flags"])}]' if p['flags'] else '') for p in report['preserve']] or ['  none']
    out += ['', 'Attention'] + ([f'  - {a}' for a in report['attention']] or ['  none'])
    out += ['', 'Notes'] + ([f'  - {n}' for n in report['notes']] or ['  none'])
    return '\n'.join(out)


def docker_cli(*args):
    return subprocess.run(['docker', *args], check=True, capture_output=True, text=True, timeout=60).stdout


def main(argv=None, docker=docker_cli):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--versioned', type=Path, default=VERSIONED,
                        help='versioned deploy/server directory (default: the one holding this script)')
    parser.add_argument('--root', type=Path, default=ROOT, help='server root (default: %(default)s)')
    parser.add_argument('--units', type=Path, default=UNITS, help=argparse.SUPPRESS)
    parser.add_argument('--all', action='store_true', help='list every environment key')
    parser.add_argument('--json', action='store_true', help='print the report as JSON')
    parser.add_argument('--strict', action='store_true', help='exit 1 when anything needs attention')
    args = parser.parse_args(argv)
    try:
        containers, image_env = gather_docker(docker)
    except subprocess.CalledProcessError as error:
        raise SystemExit(f'{" ".join(map(str, error.cmd))} failed: {(error.stderr or "").strip()}')
    report = compare(args.versioned, args.root, containers, image_env, args.units)
    print(json.dumps(report, indent=2, default=sorted) if args.json else render(report, args.all))
    return 1 if args.strict and report['attention'] else 0


if __name__ == '__main__':
    sys.exit(main())
