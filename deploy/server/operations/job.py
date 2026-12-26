#!/usr/bin/env python3
"""Record scheduled job failures for the health monitor, retaining journal logs."""
import fcntl
import json
from pathlib import Path
import signal
import subprocess
import sys
import time

ROOT=Path('/srv/iitmandi-latex/operations')
TIMEOUT=900
TERM_GRACE=35
name=sys.argv[1]
script={'backup':'backup.py','restore':'verify-backup.py'}[name]
path=ROOT/(name+'-attempt.json')
def record(state,code=None):
    tmp=path.with_suffix('.tmp')
    tmp.write_text(json.dumps({'at':time.time(),'state':state,'exit_code':code})+'\n')
    tmp.replace(path)
def stop_child(proc):
    if proc.poll() is not None:
        return proc.returncode
    try:
        proc.terminate()
    except ProcessLookupError:
        rc=proc.poll()
        return 143 if rc is None else rc
    try:
        return proc.wait(timeout=TERM_GRACE)
    except subprocess.TimeoutExpired:
        proc.kill()
        return proc.wait()
def main():
    with (ROOT/(name+'-job.lock')).open('a') as lock:
        try:
            fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:
            print(f'{name} job is already running',file=sys.stderr)
            raise SystemExit(1)
        record('running')
        proc=None
        interrupted=False
        def handle_term(signum,frame):
            nonlocal interrupted
            signal.signal(signal.SIGTERM,signal.SIG_IGN)
            if proc is None or proc.poll() is None:
                interrupted=True
            raise SystemExit(128+signum)
        previous=signal.signal(signal.SIGTERM,handle_term)
        code=1
        try:
            proc=subprocess.Popen([sys.executable,str(ROOT/script)])
            try:
                code=proc.wait(timeout=TIMEOUT)
            except subprocess.TimeoutExpired:
                print(f'{name} job timed out after {TIMEOUT} s; stopping it',file=sys.stderr)
                stop_child(proc)
                code=1
        except SystemExit as exc:
            code=exc.code if isinstance(exc.code,int) else 1
        except Exception as e:
            print(str(e),file=sys.stderr)
            code=1
        finally:
            signal.signal(signal.SIGTERM,signal.SIG_IGN)
            if proc is not None and proc.poll() is None:
                stop_child(proc)
            record('failed' if interrupted or code!=0 else 'success',code)
            signal.signal(signal.SIGTERM,previous)
        raise SystemExit(code)
if __name__=='__main__':
    main()
