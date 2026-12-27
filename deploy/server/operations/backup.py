#!/usr/bin/env python3
"""Private local snapshots; freeze app writes while Mongo, Redis and files are captured.
Redis is included because it holds recent edits not yet flushed to MongoDB.
No raw Mongo database directory is copied. A separate watchdog unpauses the app
within five minutes even if this process is killed. Failed snapshots are never
published or counted as successful: they stay as STAMP.partial with failure.json
for review. Local snapshots are NOT off-host recovery.
"""
import datetime as dt
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess as sp
import tarfile
import time

ROOT = Path(os.environ.get('LATEX_ROOT', '/srv/iitmandi-latex'))
STORE = ROOT / 'backups' / 'scheduled'
APP = 'iitmandi-latex'
MONGO = APP + '-mongo'
REDIS = APP + '-redis'
KEEP = 14
# Only directories this script created count as snapshots; anything else in the
# store (copies made by hand, .partial attempts) is never rotated or deleted.
STAMP = re.compile(r'\d{8}T\d{6}Z')

def run(*args, **kw):
    return sp.run(args, check=True, timeout=kw.pop('timeout', 180), **kw)

def sha256_file(path):
    """Hash large snapshots in bounded memory, compatible with Python 3.10."""
    digest = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(block)
    return digest.hexdigest()

def capture(path, *cmd):
    with path.open('wb') as out:
        run(*cmd, stdout=out)
    if not path.stat().st_size:
        raise RuntimeError(f'empty backup: {path.name}')

def sync_dir(path):
    fd = os.open(path, os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)

def write_json(path, data):
    """Replace a state file atomically, so a crash never leaves it half-written."""
    tmp = path.with_name(path.name + '.tmp')
    with tmp.open('w') as stream:
        stream.write(json.dumps(data, indent=2) + '\n')
        stream.flush()
        os.fsync(stream.fileno())
    tmp.replace(path)
    sync_dir(path.parent)

def record_failure(work, error):
    """Leave a diagnostic next to what a failed attempt captured. No file contents."""
    try:
        files = {p.name: p.stat().st_size for p in sorted(work.iterdir()) if p.is_file()}
        write_json(work/'failure.json', {'at': time.time(), 'error': f'{type(error).__name__}: {error}',
                                         'files': files})
    except OSError:
        pass  # the original error is what gets reported

def rotate(store, newest, keep=KEEP):
    """Keep the one just published and the keep-1 completed snapshots named before it.

    Ordering is by name (UTC stamp). Snapshots named after the one just published
    were taken while the clock was ahead (or copied in by hand): they are never
    deleted here, so they cannot crowd real snapshots out of the retention set.
    The health monitor reports them for review.
    """
    snapshots = sorted(p for p in store.iterdir()
                       if p.name < newest.name and p.is_dir() and STAMP.fullmatch(p.name)
                       and (p/'manifest.json').is_file())
    expired = snapshots[:max(len(snapshots) - (keep - 1), 0)]
    for old in expired:
        shutil.rmtree(old)
    return [p.name for p in expired]

def main():
    os.umask(0o077)
    STORE.mkdir(parents=True, exist_ok=True, mode=0o700)
    with (ROOT / 'deploy' / 'lock').open('a') as lock:
        deadline = time.monotonic() + 180
        while True:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                if time.monotonic() >= deadline:
                    raise RuntimeError('deployment/backup lock busy for three minutes')
                time.sleep(1)
        if shutil.disk_usage(ROOT).free < 20 * 1024**3:
            raise RuntimeError('backup refused: less than 20 GiB free')
        stamp = dt.datetime.now(dt.timezone.utc).strftime('%Y%m%dT%H%M%SZ')
        work = STORE / (stamp + '.partial')
        work.mkdir(mode=0o700)
        try:
            final = snapshot(work, stamp, lock.fileno())
        except Exception as error:
            record_failure(work, error)
            raise
        manifest = json.loads((final/'manifest.json').read_text()) | {'snapshot': str(final)}
        write_json(STORE/'last-success.json', manifest)
        # Retain fourteen completed snapshots; never delete partials silently.
        deleted = rotate(STORE, final)
        print(json.dumps(manifest | {'deleted': deleted}))

def snapshot(work, stamp, lock_fd):
    """Capture into work (STAMP.partial), then publish it as STAMP. Raises on any failure."""
    image = sp.check_output(['docker', 'inspect', '-f', '{{.Config.Image}}', APP], text=True).strip()
    pause_attempted = False
    watchdog = None
    start_mono = time.monotonic()

    def handle_term(signum, frame):
        raise RuntimeError('interrupted by SIGTERM')

    previous_term = signal.signal(signal.SIGTERM, handle_term)
    try:
        # Keep the lock until the watchdog exits, even if this process is killed.
        watchdog = sp.Popen(['sh', '-c', 'sleep 300; timeout --foreground -k 5s 30s docker unpause "$1"',
                             'sh', APP],
                            pass_fds=(lock_fd,), start_new_session=True, stdout=sp.DEVNULL, stderr=sp.DEVNULL)
        # A timed-out pause call may still have paused the container.
        # Always attempt the matching unpause, even if pause raised.
        pause_attempted = True
        run('docker', 'pause', APP, stdout=sp.DEVNULL)
        capture(work/'counts.json', 'docker', 'exec', MONGO, 'mongosh', '--quiet', 'sharelatex',
                '--eval', 'print(JSON.stringify({users:db.users.countDocuments({}),projects:db.projects.countDocuments({}),docs:db.docs.countDocuments({})}))')
        capture(work/'mongo.archive.gz', 'docker', 'exec', MONGO,
                'mongodump', '--quiet', '--oplog', '--gzip', '--archive')
        save = run('docker', 'exec', REDIS, 'redis-cli', 'SAVE', capture_output=True, text=True, errors='replace')
        if save.stdout.strip() != 'OK':
            detail = (save.stdout.strip() or save.stderr.strip() or 'empty reply')[:200]
            raise RuntimeError(f'redis SAVE failed: {detail}')
        capture(work/'redis.rdb', 'docker', 'exec', REDIS, 'cat', '/data/dump.rdb')
        capture(work/'app.tar.gz', 'docker', 'run', '--rm', '--network', 'none', '--read-only',
                '--user', '33:33', '--volumes-from', APP + ':ro', '--entrypoint', 'tar', image,
                '-czf', '-', '--exclude=./data/compiles', '--exclude=./data/output',
                '--exclude=./data/cache', '--exclude=./tmp', '-C', '/var/lib/overleaf', '.')
        with tarfile.open(work/'compose.tar.gz', 'w:gz') as archive:
            archive.add(ROOT/'compose', arcname='compose')
        if watchdog.poll() is not None or time.monotonic()-start_mono >= 290:
            raise RuntimeError('snapshot exceeded safe freeze window')
    finally:
        # Do not let a second SIGTERM interrupt unpause or disarming the watchdog.
        signal.signal(signal.SIGTERM, signal.SIG_IGN)
        try:
            # Do not disarm the independent watchdog until Docker has actually
            # confirmed the app is unpaused. If this call fails (for example,
            # because the daemon briefly stops responding), the detached
            # watchdog must remain alive as a second chance to unpause.
            if pause_attempted:
                run('docker', 'unpause', APP, timeout=30, stdout=sp.DEVNULL)
            if watchdog is not None:
                # Unpause was confirmed, or no pause was attempted.
                # Terminate the whole process group, including sleep.
                try:
                    os.killpg(watchdog.pid, signal.SIGTERM)
                except ProcessLookupError:
                    pass
        finally:
            signal.signal(signal.SIGTERM, previous_term)
    freeze_seconds = round(time.monotonic()-start_mono, 2)
    files = {}
    for path in work.iterdir():
        if path.is_file():
            with path.open('rb') as stream:
                os.fsync(stream.fileno())
            files[path.name] = sha256_file(path)
    manifest = {'created_at': time.time(), 'freeze_seconds': freeze_seconds,
                'image': image, 'sha256': files, 'off_host': False}
    write_json(work/'manifest.json', manifest)
    final = work.with_name(stamp)
    work.rename(final)
    sync_dir(final.parent)
    return final

if __name__ == '__main__':
    main()
