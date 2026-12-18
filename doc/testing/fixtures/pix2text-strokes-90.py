#!/usr/bin/env python3
"""Stroke endpoint for #90: render the ink to an image and read it with Pix2Text MFR 1.5.

    python3 doc/testing/fixtures/pix2text-strokes-90.py WEIGHTS_DIR [--port 8098] [--threads 6] [--line-width 3] [--save DIR]

Answers POST {"strokes": [[{"x", "y"}, ...], ...]} with {"latex", "confidence": null}, the request
and response shape of the #134 recognizer, so `math-benchmark-131.py strokes` can score it.
The ink is drawn by stroke-render-90.py. --save keeps each image.
"""
import argparse
import importlib.util
import io
import json
import pathlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

parser = argparse.ArgumentParser()
parser.add_argument('weights')
parser.add_argument('--port', type=int, default=8098)
parser.add_argument('--threads', default='6')
parser.add_argument('--line-width', type=int, default=3)
parser.add_argument('--height', type=int, default=64)
parser.add_argument('--save', type=pathlib.Path)
args = parser.parse_args()

def load(name):
    spec = importlib.util.spec_from_file_location(name.replace('-', '_'), pathlib.Path(__file__).with_name(name))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


strokes = load('stroke-render-90.py')
model = load('pix2text-90.py').Recogniser(args.weights, threads=args.threads)
model.load()
count = 0


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        global count
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        img = strokes.render(body['strokes'], height=args.height, line_width=args.line_width)
        buf = io.BytesIO()
        img.save(buf, 'PNG')
        count += 1
        if args.save:
            args.save.mkdir(parents=True, exist_ok=True)
            img.save(args.save / f'{count:03d}.png')
        buf.seek(0)
        data = json.dumps({'latex': model.recognise(buf), 'confidence': None}).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *_):
        pass


print(json.dumps({'ready': True, **model.describe()}), flush=True)
ThreadingHTTPServer(('127.0.0.1', args.port), Handler).serve_forever()
