#!/usr/bin/env python3
"""#120: long and short compiles under contention, through the web API.

    contention-120.py BASE OUTDIR CREDS_FILE... (one file per test user, at least slots + 2)

The queue runs one compile per user, so each job is a different user. Round "turns": every slot
gets a long compile, then two short documents arrive 5 s later; they must start within about one
turn (the long ones are paused at the turn end) and none may time out in the queue. Round "stop":
the slots fill with long compiles again, one short document waits, and one long compile is stopped
10 s later; the short one must start within seconds. Each job's queue state is polled every
second through GET /project/:id/compile/queue. Writes OUTDIR/events.jsonl, timeline.md, summary.json.
"""
import json
import os
import sys
import threading
import time

sys.path.insert(0, os.path.dirname(__file__))
from app import Session, creds  # noqa: E402

base, out, cred_files = sys.argv[1], sys.argv[2], sys.argv[3:]
os.makedirs(out, exist_ok=True)
EVENTS = open(f'{out}/events.jsonl', 'a')
LOCK = threading.Lock()
T0 = time.time()

LONG = r"""\documentclass{article}
\newcount\pageno
\newcount\spin
\begin{document}
\loop
\section{Section \the\pageno}
Text of section \the\pageno.
{\spin=0 \loop\advance\spin by 1 \ifnum\spin<2000000 \repeat}
\newpage
\advance\pageno by 1
\ifnum\pageno<1000 \repeat
\end{document}
"""
SHORT = '\\documentclass{article}\n\\begin{document}\nOne short page.\n\\end{document}\n'


def event(_ev, **kw):
    rec = {'t': round(time.time() - T0, 2), 'event': _ev, **kw}
    with LOCK:
        EVENTS.write(json.dumps(rec) + '\n')
        EVENTS.flush()
    print(json.dumps(rec), flush=True)


class Job:
    def __init__(self, label, session, pid):
        self.label, self.s, self.pid = label, session, pid
        self.states, self.result, self.done = [], None, threading.Event()

    def run(self):
        event('submit', job=self.label)
        t0 = time.time()
        try:
            self.result = self.s.compile(self.pid, timeout=900)
        except OSError as e:  # URLError and socket timeouts: record them, do not hang the rounds
            self.result = {'status': 'network-error', 'error': str(e), '_seconds': round(time.time() - t0, 2)}
        finally:
            if self.result is None:
                self.result = {'status': 'driver-error', '_seconds': round(time.time() - t0, 2)}
            event('end', job=self.label, status=self.result.get('status'), seconds=self.result['_seconds'])
            self.done.set()

    def poll(self):
        last = None
        while not self.done.is_set():
            try:
                code, body = self.s.call('GET', f'/project/{self.pid}/compile/queue', timeout=10)
            except OSError as e:
                event('poll-error', job=self.label, error=str(e))
                time.sleep(1)
                continue
            if code == 200:
                st = json.loads(body)
                now = (st['state'], st['paused'], st['position'])
                if now != last:
                    self.states.append({'t': round(time.time() - T0, 2), 'state': st['state'], 'paused': st['paused'],
                                        'position': st['position'], 'running': st['running'], 'waiting': st['waiting']})
                    event('state', job=self.label, **self.states[-1])
                    last = now
            time.sleep(1)

    def start(self):
        threading.Thread(target=self.run, daemon=True).start()
        threading.Thread(target=self.poll, daemon=True).start()

    def first(self, state, paused=None):
        return next((x['t'] for x in self.states if x['state'] == state
                     and (paused is None or x['paused'] == paused)), None)


sessions = []
for f in cred_files:
    sessions.append(Session(base, *creds(f)))
    time.sleep(2)
projects = {}
for i, s in enumerate(sessions):
    projects[i] = {'long': s.upload_project(f'Contention 120 long u{i}', {'main.tex': LONG}),
                   'short': s.upload_project(f'Contention 120 short u{i}', {'main.tex': SHORT})}
code, body = sessions[0].call('GET', f"/project/{projects[0]['short']}/compile/queue")
queue = json.loads(body)
slots, turn = queue['slots'], queue['turnSeconds']
event('settings', slots=slots, turn_seconds=turn)
assert len(sessions) >= slots + 2, f'need at least {slots + 2} users for {slots} slots'

summary = {'slots': slots, 'turn_seconds': turn, 'rounds': {}}

# Round 1: turns
longs = [Job(f'turns-long-u{i}', sessions[i], projects[i]['long']) for i in range(slots)]
shorts = [Job(f'turns-short-u{i}', sessions[i], projects[i]['short']) for i in range(slots, slots + 2)]
event('round', name='turns')
for j in longs:
    j.start()
time.sleep(5)
for j in shorts:
    j.start()
for j in longs + shorts:
    j.done.wait()
summary['rounds']['turns'] = [{
    'job': j.label, 'status': j.result.get('status'),
    'first_running': j.first('running'), 'first_paused': j.first('waiting', True), 'end': j.result['_seconds'],
    'states': j.states} for j in longs + shorts]
time.sleep(10)

# Round 2: stop frees a slot
longs = [Job(f'stop-long-u{i}', sessions[i], projects[i]['long']) for i in range(slots)]
short = Job(f'stop-short-u{slots}', sessions[slots], projects[slots]['short'])
event('round', name='stop')
for j in longs:
    j.start()
time.sleep(5)
short.start()
time.sleep(10)
stopped_at = round(time.time() - T0, 2)
event('stop', job=longs[0].label, http=longs[0].s.stop(longs[0].pid))
short.done.wait()
short_end = round(time.time() - T0, 2)
for j in longs[1:]:
    event('stop', job=j.label, http=j.s.stop(j.pid))
for j in longs:
    j.done.wait()
summary['rounds']['stop'] = {'stopped_at': stopped_at, 'short_running_at': short.first('running'), 'short_done_at': short_end,
                             'short_compile_s': short.result['_seconds'],
                             'short_status': short.result.get('status'),
                             'longs': [{'job': j.label, 'status': j.result.get('status')} for j in longs]}
json.dump(summary, open(f'{out}/summary.json', 'w'), indent=1)

lines = [f'Slots {slots}, turn {turn} s', '', '| job | status | first running (s) | first paused (s) | states |',
         '| --- | --- | --- | --- | --- |']
for r in summary['rounds']['turns']:
    states = '; '.join(f"{x['t']} {x['state']}{' paused' if x['paused'] else ''}"
                       f"{' #' + str(x['position']) if x['position'] else ''}" for x in r['states'])
    lines.append(f"| {r['job']} | {r['status']} | {r['first_running']} | {r['first_paused']} | {states} |")
st = summary['rounds']['stop']
lines += ['', f"Stop round: stop sent at {st['stopped_at']} s, waiting short compile running at "
          f"{st['short_running_at']} s (poll every 1 s), done at {st['short_done_at']} s, status {st['short_status']}; "
          f"other long compiles still running until then; longs {st['longs']}"]
open(f'{out}/timeline.md', 'w').write('\n'.join(lines) + '\n')
print('\n'.join(lines))
