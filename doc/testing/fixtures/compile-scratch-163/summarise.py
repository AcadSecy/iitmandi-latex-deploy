#!/usr/bin/env python3
"""Summarise samples.csv and events.jsonl per phase: peaks, settled values, cleanup timing."""
import csv
import json
import sys

results = sys.argv[1]
rows = [{k: float(v) for k, v in r.items() if k != 'utc'} for r in csv.DictReader(open(f'{results}/samples.csv'))]
events = [json.loads(l) for l in open(f'{results}/events.jsonl')]
MiB = 1024 * 1024
t0 = rows[0]['t']


def total(r, kind='disk'):
    return r[f'compiles_{kind}'] + r[f'output_{kind}'] + max(r[f'container_{kind}'], 0)


def window(a, b):
    return [r for r in rows if a <= r['t'] <= b]


def show(label, rs):
    if not rs:
        print(label, 'no samples')
        return
    pk = max(rs, key=total)
    last = rs[-1]
    print(f'{label:28s} peak total {total(pk)/MiB:8.1f} MiB on disk ({total(pk, "apparent")/MiB:8.1f} apparent) '
          f'at +{pk["t"]-t0:6.0f}s: compiles {pk["compiles_disk"]/MiB:7.1f} output {pk["output_disk"]/MiB:7.1f} '
          f'containers {pk["container_disk"]/MiB:7.1f} | end: total {total(last)/MiB:8.1f} '
          f'(compiles {last["compiles_disk"]/MiB:.1f}, output {last["output_disk"]/MiB:.1f}, '
          f'containers {last["container_disk"]/MiB:.1f}) dirs {int(last["compile_dirs"])} builds {int(last["build_dirs"])} '
          f'ctrs {int(last["containers"])} running-peak {int(max(r["running"] for r in rs))}')


phases = [e for e in events if e['event'] == 'phase'] + [e for e in events if e['event'] == 'done']
for i, p in enumerate(phases[:-1]):
    show(p.get('name', '?'), window(p['t'], phases[i + 1]['t']))
show('after done', [r for r in rows if r['t'] >= phases[-1]['t']])

print()
for e in events:
    if e['event'] == 'compile-end':
        print(f"{e['phase']:13s} user{e['user']:<3d} {e['kind']:9s} http {e['http']} {str(e['status']):10s} "
              f"{e['seconds']:6.1f}s files {e['output_files']:2d} pdf {e.get('pdf_bytes', 0):>9} {e.get('engine_switch') or ''}")
    elif e['event'] in ('stop', 'clear-cache', 'project-failed'):
        print(e)

# Cleanup timing: first sample after clear-cache where compiles and output are back to baseline
clears = [e['t'] for e in events if e['event'] == 'clear-cache']
if clears:
    start, end = min(clears), max(clears)
    before = [r for r in rows if r['t'] < start][-1]
    print('\nbefore clear: compiles %.1f MiB output %.1f MiB dirs %d builds %d containers %d (%.1f MiB)' % (
        before['compiles_disk'] / MiB, before['output_disk'] / MiB, before['compile_dirs'], before['build_dirs'],
        before['containers'], before['container_disk'] / MiB))
    for r in rows:
        if r['t'] >= start and r['compiles_disk'] + r['output_disk'] < 1 * MiB:
            print('compiles+output under 1 MiB %.1fs after first clear request (%.1fs after last)' % (
                r['t'] - start, r['t'] - end))
            break
    last = rows[-1]
    print('last sample +%.0fs: compiles %.1f MiB output %.1f MiB dirs %d builds %d containers %d (%.1f MiB)' % (
        last['t'] - t0, last['compiles_disk'] / MiB, last['output_disk'] / MiB, last['compile_dirs'],
        last['build_dirs'], last['containers'], last['container_disk'] / MiB))
