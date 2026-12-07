#!/usr/bin/env python3
"""Sample compile scratch every second inside the private Docker daemon's container.

Writes /results/samples.csv until /results/stop-sampler exists. Sizes are
on-disk bytes (st_blocks * 512, after any filesystem compression) and
apparent bytes (st_size). Only sizes and counts are recorded.
"""
import csv
import json
import os
import subprocess
import sys
import time

APP = sys.argv[1]
COMPILES = os.path.join(APP, 'data', 'compiles')
OUTPUT = os.path.join(APP, 'data', 'output')
DOCKER = ['docker', '-H', 'unix:///sock/docker.sock']
OUT = '/results/samples.csv'
STOP = '/results/stop-sampler'


def walk(path):
    disk = apparent = files = 0
    for root, dirs, names in os.walk(path):
        for name in dirs + names:
            try:
                st = os.lstat(os.path.join(root, name))
            except FileNotFoundError:
                continue
            disk += st.st_blocks * 512
            apparent += st.st_size
            if name in names:
                files += 1
    return disk, apparent, files


def count_builds():
    builds = 0
    try:
        for project in os.listdir(OUTPUT):
            generated = os.path.join(OUTPUT, project, 'generated-files')
            if os.path.isdir(generated):
                builds += len(os.listdir(generated))
    except FileNotFoundError:
        pass
    return builds


upper = {}


def containers():
    out = subprocess.run(DOCKER + ['ps', '-a', '--filter', 'name=project-', '--format', '{{.ID}} {{.State}}'],
                         capture_output=True, text=True, timeout=20).stdout.split()
    pairs = list(zip(out[0::2], out[1::2]))
    disk = apparent = 0
    running = 0
    for cid, state in pairs:
        if state == 'running':
            running += 1
        if cid not in upper:
            info = json.loads(subprocess.run(DOCKER + ['inspect', cid], capture_output=True, text=True,
                                             timeout=20).stdout or '[{}]')[0]
            upper[cid] = [info.get('GraphDriver', {}).get('Data', {}).get('UpperDir', ''),
                          os.path.join('/var/lib/docker/containers', info.get('Id', cid))]
        for path in upper[cid]:
            if path and os.path.isdir(path):
                d, a, _ = walk(path)
                disk += d
                apparent += a
    return len(pairs), running, disk, apparent


with open(OUT, 'w', newline='') as fh:
    w = csv.writer(fh)
    w.writerow(['t', 'compiles_disk', 'compiles_apparent', 'compiles_files', 'compile_dirs',
                'output_disk', 'output_apparent', 'output_files', 'build_dirs',
                'containers', 'running', 'container_disk', 'container_apparent'])
    while not os.path.exists(STOP):
        t = time.time()
        cd, ca, cf = walk(COMPILES)
        od, oa, of = walk(OUTPUT)
        try:
            ndirs = len(os.listdir(COMPILES))
        except FileNotFoundError:
            ndirs = 0
        try:
            n, running, kd, ka = containers()
        except Exception:
            n = running = kd = ka = -1
        w.writerow([round(t, 2), cd, ca, cf, ndirs, od, oa, of, count_builds(), n, running, kd, ka])
        fh.flush()
        time.sleep(max(0, 1 - (time.time() - t)))
