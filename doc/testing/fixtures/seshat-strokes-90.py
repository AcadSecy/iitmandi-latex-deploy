#!/usr/bin/env python3
"""Stroke endpoint for #90: give the pen trajectories to Seshat (github.com/falvaro/seshat, GPLv3).

    python3 doc/testing/fixtures/seshat-strokes-90.py SESHAT_DIR [--port 8098]

SESHAT_DIR holds a built `seshat` binary, its Config/ (the pretrained parameters) and, if the
system lacks them, its shared libraries in lib/. Seshat is single-threaded and starts, loading its
models, once per request. Answers {"latex"} to POST {"strokes"} on 127.0.0.1.
"""
import argparse
import importlib.util
import os
import subprocess
import tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

TIMEOUT = 30


def load(name):
    spec = importlib.util.spec_from_file_location(name[:-3].replace('-', '_'), Path(__file__).with_name(name))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


shared = load('stroke-render-90.py')


def inkml(strokes):
    # Seshat's number parser does not read exponents, hence fixed-point coordinates
    traces = ''.join(
        f'<trace id="{i}">\n' + ', '.join(f"{p['x']:.3f} {p['y']:.3f}" for p in stroke) + '\n</trace>\n'
        for i, stroke in enumerate(strokes))
    return f'<ink xmlns="http://www.w3.org/2003/InkML">\n{traces}</ink>\n'


def recognise(root, strokes):
    with tempfile.NamedTemporaryFile('w', suffix='.inkml') as ink:
        ink.write(inkml(strokes))
        ink.flush()
        out = subprocess.run(
            [str(root / 'seshat'), '-c', 'Config/CONFIG', '-i', ink.name], cwd=root, capture_output=True,
            text=True, errors='replace', timeout=TIMEOUT, env={**os.environ, 'LD_LIBRARY_PATH': str(root / 'lib')})
    _, marker, latex = out.stdout.partition('\nLaTeX:\n')
    if out.returncode or not marker:
        raise RuntimeError(f'seshat exited {out.returncode} without LaTeX')
    return latex.split('\n', 1)[0].strip()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('seshat_dir', type=Path)
    parser.add_argument('--port', type=int, default=8098)
    args = parser.parse_args()
    root = args.seshat_dir.resolve()

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            try:
                strokes = shared.read_strokes(self)
            except ValueError as error:
                return shared.reply(self, 400, {'error': str(error)})
            try:
                latex = recognise(root, strokes)
            except (OSError, RuntimeError, subprocess.TimeoutExpired) as error:
                return shared.reply(self, 500, {'error': str(error)})
            shared.reply(self, 200, {'latex': latex})

    ThreadingHTTPServer(('127.0.0.1', args.port), Handler).serve_forever()


if __name__ == '__main__':
    main()
