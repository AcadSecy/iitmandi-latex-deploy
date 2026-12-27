#!/usr/bin/env python3
"""Restore snapshot into isolated temporary containers, never the live database.
Verify all archive hashes, file readability, MongoDB oplog replay, Redis RDB,
and read restored document content. Delete only this test's containers afterward.
Compare owners and modes of the saved Compose configuration with what the
deploy unit and the containers need, so a restore starts under systemd.

    verify-backup.py                 scheduled check of the last successful snapshot
    verify-backup.py --config PATH   only the configuration check, for a restored
                                     compose directory or a compose.tar.gz
"""
import argparse
import grp
import hashlib
import json
import os
from pathlib import Path
import pwd
import signal
import stat
import subprocess as sp
import sys
import tarfile
import time

ROOT = Path(os.environ.get('LATEX_ROOT', '/srv/iitmandi-latex'))
DEPLOY_UNIT = Path(os.environ.get('LATEX_DEPLOY_UNIT', '/etc/systemd/system/iitmandi-latex-deploy.service'))
# Compose cannot start the stack without these; ldap.env and site-url.env are optional.
REQUIRED_CONFIG = ('.env', 'docker-compose.yml', 'server.env', 'secrets.env', 'ldap.cfg',
                   'mongodb-init-replica-set.js')
# deploy.py rewrites these on every deployment, after copying the whole directory
# to deploy/before-*: it must be able to write these and read everything else.
REWRITTEN = ('.env', 'docker-compose.yml', 'server.env', 'mongodb-init-replica-set.js',
             'git-access.yml')
# Credentials stay readable by the deploy user only, as the unit's UMask=0077 creates them.
CREDENTIALS = ('secrets.env', 'ldap.env', 'ldap.cfg', 'campus-ldap.env', 'google-signin.env')
# Bind-mounted files that a container reads as a user other than root. The mongo
# image runs first-start scripts as mongodb (999:999); without them the replica
# set is never initiated and the app never starts. glauth and nginx read as root.
CONTAINER_READERS = {'mongodb-init-replica-set.js': (999, 999)}
REQUIRED_BACKUP = ('counts.json', 'mongo.archive.gz', 'redis.rdb', 'app.tar.gz', 'compose.tar.gz')

def run(*args, **kw):
    return sp.run(args, check=True, timeout=kw.pop('timeout',120), **kw)

def sha256_file(path):
    """Hash snapshot data without Python 3.11-only hashlib.file_digest."""
    digest = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(block)
    return digest.hexdigest()


def deploy_service(unit=None):
    """The account the deploy unit runs as (User=, drop-ins included), resolved on this host."""
    unit = Path(unit or DEPLOY_UNIT)
    if not unit.is_file():
        raise RuntimeError(f'deploy unit not found: {unit}')
    settings = {}
    for path in [unit, *sorted(Path(str(unit) + '.d').glob('*.conf'))]:
        section = None
        for line in path.read_text().splitlines():
            line = line.strip()
            if line.startswith('['):
                section = line
            elif section == '[Service]' and '=' in line and not line.startswith(('#', ';')):
                key, value = line.split('=', 1)
                settings[key.strip()] = value.strip()
    name = settings.get('User') or 'root'
    try:
        account = pwd.getpwnam(name)
    except KeyError:
        raise RuntimeError(f'deploy unit user {name} does not exist on this host') from None
    try:
        group = grp.getgrgid(account.pw_gid).gr_name
    except KeyError:
        group = None
    return {'user': name, 'uid': account.pw_uid, 'gid': account.pw_gid, 'group': group,
            'umask': settings.get('UMask')}

def _kind(mode):
    return 'dir' if stat.S_ISDIR(mode) else 'file' if stat.S_ISREG(mode) else 'link' if stat.S_ISLNK(mode) else 'other'

def archive_entries(path):
    """Owners and modes recorded in compose.tar.gz, as a restore would apply them.

    tar run as root restores owners and groups by name when the name exists,
    so the recorded user and group names count as well as the ids (see the README).
    """
    with tarfile.open(path) as archive:
        for member in archive:
            name = member.name.split('/', 1)[1] if '/' in member.name else '.'
            kind = ('dir' if member.isdir() else 'file' if member.isfile()
                    else 'link' if member.issym() or member.islnk() else 'other')
            yield {'path': name, 'type': kind, 'mode': stat.S_IMODE(member.mode),
                   'uid': member.uid, 'gid': member.gid, 'user': member.uname or None,
                   'group': member.gname or None}

def directory_entries(root):
    """Owners and modes of a restored compose directory."""
    root = Path(root)
    for path in [root, *sorted(root.rglob('*'))]:
        info = path.lstat()
        yield {'path': str(path.relative_to(root)), 'type': _kind(info.st_mode),
               'mode': stat.S_IMODE(info.st_mode), 'uid': info.st_uid, 'gid': info.st_gid}

def _readable(entry, uid, gid):
    mode = entry['mode']
    return bool((entry['uid'] == uid and mode & 0o400) or (entry['gid'] == gid and mode & 0o040)
                or mode & 0o004)

def config_problems(entries, service):
    """Compare restored configuration with the deploy unit and the containers.

    deploy.py runs as the unit's User=, copies the directory and rewrites .env
    and the compose files, so that user must own everything. Nobody else may
    change what it starts. Problems name the file and the rule, never its contents.
    """
    problems = []
    entries = list(entries)
    present = {entry['path'] for entry in entries}
    for name in REQUIRED_CONFIG:
        if name not in present:
            problems.append(f'compose/{name}: missing; the stack needs it to start')
    for entry in entries:
        rel, mode, kind = entry['path'], entry['mode'], entry['type']
        shown = 'compose' if rel == '.' else 'compose/' + rel
        if kind not in ('dir', 'file'):
            problems.append(f'{shown}: {kind}, expected a regular file or directory')
            continue
        if rel in REQUIRED_CONFIG and kind != 'file':
            problems.append(f'{shown}: expected a regular file')
        if entry['uid'] != service['uid'] and entry.get('user') != service['user']:
            owner = f"{entry['user']} (uid {entry['uid']})" if entry.get('user') else f"uid {entry['uid']}"
            problems.append(f"{shown}: owner {owner}, but the deploy unit runs as "
                            f"{service['user']} (uid {service['uid']})")
        if kind == 'dir':
            needed = 0o700 if rel == '.' else 0o500
        else:
            needed = 0o600 if rel in REWRITTEN else 0o400
        if mode & needed != needed:
            problems.append(f'{shown}: mode {mode:04o}, the owner needs {needed:04o} for deploy.py')
        deploy_group = (entry['gid'] == service['gid']
                        or (entry.get('group') is not None and entry.get('group') == service.get('group')))
        if mode & 0o002 or (mode & 0o020 and not deploy_group):
            problems.append(f'{shown}: mode {mode:04o} lets other users change what the deploy unit starts')
        if rel == '.' and mode & 0o077:
            problems.append(f'{shown}: mode {mode:04o}, it holds credentials, expected 0700')
        if (rel in CREDENTIALS or rel.endswith('.key')) and mode & 0o077:
            problems.append(f'{shown}: mode {mode:04o}, credentials must be 0600 (or 0400)')
        reader = CONTAINER_READERS.get(rel)
        if reader and not _readable(entry, *reader):
            problems.append(f'{shown}: mode {mode:04o}, the container reads it as uid {reader[0]}; '
                            'expected 0644')
    return problems

def config_report(entries, service):
    """Redacted inventory: names, types, modes and owners only."""
    entries = list(entries)
    problems = config_problems(entries, service)
    def owner(e):
        names = f" ({e['user']}:{e.get('group') or e['gid']})" if e.get('user') else ''
        return f"{e['uid']}:{e['gid']}" + names
    inventory = [{'path': e['path'], 'type': e['type'], 'mode': f"{e['mode']:04o}", 'owner': owner(e)}
                 for e in entries]
    return {'ok': not problems, 'service_user': service['user'], 'service_uid': service['uid'],
            'service_umask': service['umask'], 'files': inventory, 'problems': problems}

def check_config(path, unit=None):
    """Print the inventory and problems for a restored directory or a compose.tar.gz."""
    path = Path(path)
    entries = directory_entries(path) if path.is_dir() else archive_entries(path)
    report = config_report(entries, deploy_service(unit))
    print(f"deploy unit user: {report['service_user']} (uid {report['service_uid']}), "
          f"UMask={report['service_umask']}")
    for item in report['files']:
        print(f"{item['mode']}  {item['type']:<4}  {item['path']:<32}  {item['owner']}")
    for problem in report['problems']:
        print('PROBLEM: ' + problem)
    print('configuration matches the deploy unit' if report['ok'] else
          f"{len(report['problems'])} problem(s); fix them before starting the restored copy")
    return report['ok']

def main():
    os.umask(0o077)
    info=json.loads((ROOT/'backups/scheduled/last-success.json').read_text())
    snapshot=info.get('snapshot') if isinstance(info,dict) else None
    if not isinstance(snapshot,str) or not snapshot:
        raise RuntimeError('last-success.json has no snapshot path')
    snap=Path(snapshot)
    if not snap.is_dir():
        raise RuntimeError(f'snapshot directory not found: {snap}')
    hashes=info.get('sha256')
    if not isinstance(hashes,dict):
        raise RuntimeError('last-success.json has no sha256 map')
    missing=[name for name in REQUIRED_BACKUP if name not in hashes]
    if missing:
        raise RuntimeError('snapshot record missing required files: '+', '.join(missing))
    manifest_path=snap/'manifest.json'
    if manifest_path.is_file():
        manifest=json.loads(manifest_path.read_text())
        if not isinstance(manifest,dict) or manifest.get('sha256')!=hashes:
            raise RuntimeError('snapshot manifest.json does not match last-success.json')
    for name,digest in hashes.items():
        if not isinstance(name,str) or not name or Path(name).name!=name or name in ('.','..'):
            raise RuntimeError(f'invalid backup file name: {name!r}')
        if sha256_file(snap / name) != digest:
            raise RuntimeError(f'hash mismatch: {name}')
    for name in ['app.tar.gz','compose.tar.gz']:
        with tarfile.open(snap/name) as t:
            for m in t:
                if m.isfile():
                    with t.extractfile(m) as f:
                        while f.read(1024*1024):
                            pass
    try:
        config=config_report(archive_entries(snap/'compose.tar.gz'),deploy_service())
    except RuntimeError as error:
        config={'ok':False,'service_user':None,'problems':[str(error)]}
    suffix=str(os.getpid())
    mongo='latex-restore-check-'+suffix
    redis='latex-redis-check-'+suffix
    redis_check=redis+'-rdb'

    def handle_term(signum, frame):
        raise RuntimeError('interrupted by SIGTERM')

    previous_term=signal.signal(signal.SIGTERM,handle_term)
    cleanup_failed=False
    try:
        run('docker','run','-d','--rm','--network','none','--memory','1g','--cpus','1',
            '--name',mongo,'--tmpfs','/data/db:size=2g','mongo:8.0',
            'mongod','--bind_ip','127.0.0.1','--wiredTigerCacheSizeGB','0.25', stdout=sp.DEVNULL)
        for _ in range(30):
            if sp.run(['docker','exec',mongo,'mongosh','--quiet','--eval','db.adminCommand({ping:1})'],stdout=sp.DEVNULL,stderr=sp.DEVNULL).returncode==0:
                break
            time.sleep(1)
        else:
            raise RuntimeError('isolated restore database did not start')
        with (snap/'mongo.archive.gz').open('rb') as data:
            run('docker','exec','-i',mongo,'mongorestore','--quiet','--oplogReplay','--gzip','--archive',stdin=data)
        counts=sp.check_output(['docker','exec',mongo,'mongosh','--quiet','sharelatex','--eval',
            'print(JSON.stringify({users:db.users.countDocuments({}),projects:db.projects.countDocuments({}),docs:db.docs.countDocuments({})}))'],text=True)
        run('docker','run','--rm','--network','none','--memory','128m','--cpus','0.5',
            '--name',redis_check,'--mount',f'type=bind,src={snap},dst=/backup,readonly',
            '--entrypoint','redis-check-rdb','redis:7.4-alpine','/backup/redis.rdb',stdout=sp.DEVNULL)
        restored_counts=json.loads(counts)
        expected_counts=json.loads((snap/'counts.json').read_text())
        if restored_counts!=expected_counts:
            raise RuntimeError('Restored collection counts differ from snapshot')
        run('docker','run','-d','--rm','--network','none','--memory','128m',
            '--name',redis,'--mount',f'type=bind,src={snap},dst=/backup,readonly',
            '--user','0:0','--entrypoint','redis-server','redis:7.4-alpine',
            '--dir','/backup','--dbfilename','redis.rdb','--appendonly','no','--save','',
            stdout=sp.DEVNULL)
        for _ in range(20):
            ping=sp.run(['docker','exec',redis,'redis-cli','PING'],capture_output=True,text=True,timeout=10)
            if ping.returncode==0 and ping.stdout.strip()=='PONG':
                break
            time.sleep(1)
        else:
            raise RuntimeError('isolated Redis did not load backup')
        redis_keys=int(sp.check_output(['docker','exec',redis,'redis-cli','DBSIZE'],text=True))
        result={'ok':config['ok'],'at':time.time(),'snapshot':str(snap),'restored_counts':restored_counts,
                'redis_keys':redis_keys,'config':{k:config[k] for k in ('service_user','problems')}}
    finally:
        signal.signal(signal.SIGTERM,signal.SIG_IGN)
        try:
            for container in [mongo,redis,redis_check]:
                try:
                    removed=sp.run(['docker','rm','-f',container],stdout=sp.DEVNULL,stderr=sp.PIPE,
                                   encoding='utf-8',errors='replace',timeout=10)
                    if removed.returncode and not removed.stderr.rstrip().endswith(f'No such container: {container}'):
                        cleanup_failed=True
                        print(f'could not remove {container}',file=sys.stderr)
                except sp.TimeoutExpired:
                    cleanup_failed=True
                    print(f'timed out removing {container}',file=sys.stderr)
        finally:
            signal.signal(signal.SIGTERM,previous_term)
    if cleanup_failed:
        raise RuntimeError('could not finish removing the restore containers')
    result_path=ROOT/'operations/last-restore-test.json'
    tmp_path=result_path.with_name(result_path.name+'.'+suffix+'.tmp')
    try:
        tmp_path.write_text(json.dumps(result,indent=2)+'\n')
        tmp_path.replace(result_path)
    finally:
        tmp_path.unlink(missing_ok=True)
    print(json.dumps(result))
    if not config['ok']:
        raise RuntimeError('saved configuration would not start under the deploy unit: '
                           + '; '.join(config['problems']))

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__,formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--config',metavar='PATH',help='check a restored compose directory or a compose.tar.gz only')
    parser.add_argument('--unit',metavar='FILE',help='deploy unit to compare with (default: the installed one)')
    args=parser.parse_args()
    if args.config:
        try:
            sys.exit(0 if check_config(args.config,args.unit) else 1)
        except (RuntimeError,OSError,tarfile.TarError) as error:
            sys.exit(f'PROBLEM: {error}')
    main()
