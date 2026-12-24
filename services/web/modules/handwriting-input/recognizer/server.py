#!/usr/bin/env python3
"""Answers the handwriting panel. POST {"strokes": [[{"x", "y"}, ...], ...]} or
{"picture": {"width", "height", "pixels"}} (one grey byte for each pixel, as base64) gives
{"latex", "confidence", "unsure", "others"}: "unsure" lists [start, end] of doubtful symbols in
"latex", and "others" the next readings.

    python3 server.py MODEL_DIR [--port 3067] [--threads 2]

It listens on this machine only, reads one drawing at a time, opens no image files, and keeps and
logs nothing of what it is sent.
"""
import argparse
import base64
import json
import math
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

MAX_BODY, MAX_STROKES, MAX_POINTS = 2_000_000, 200, 20_000
MAX_PIXELS, MAX_SIDE = 1_200_000, 4000
WAIT_SECONDS, MOST_WAITING = 6, 16


def parse(body):
    """('strokes', lists of (x, y)) or ('picture', (width, height, bytes)), or ValueError."""
    data = json.loads(body)
    if not isinstance(data, dict):
        raise ValueError('the body must be an object')
    if 'picture' in data and 'strokes' in data:
        raise ValueError('send either strokes or picture')
    return ('picture', parse_picture(data['picture'])) if 'picture' in data else ('strokes', parse_strokes(data.get('strokes')))


def parse_picture(picture):
    width, height, pixels = (picture.get(k) for k in ('width', 'height', 'pixels')) if isinstance(picture, dict) else (None,) * 3
    if not (type(width) is int and type(height) is int and 8 <= width <= MAX_SIDE and 8 <= height <= MAX_SIDE
            and width * height <= MAX_PIXELS and isinstance(pixels, str)):
        raise ValueError(f'a picture needs a width and a height of 8 to {MAX_SIDE}, and at most {MAX_PIXELS} pixels')
    pixels = base64.b64decode(pixels, validate=True)
    if len(pixels) != width * height:
        raise ValueError('a picture needs one byte for each pixel')
    return width, height, pixels


def parse_strokes(strokes):
    if not isinstance(strokes, list) or not 0 < len(strokes) <= MAX_STROKES:
        raise ValueError(f'strokes must be a list of 1 to {MAX_STROKES}')
    out, points = [], 0
    for stroke in strokes:
        if not isinstance(stroke, list) or not stroke:
            raise ValueError('each stroke must be a list of points')
        points += len(stroke)
        if points > MAX_POINTS:
            raise ValueError(f'at most {MAX_POINTS} points')
        for p in stroke:
            if not (isinstance(p, dict) and all(type(p.get(k)) in (int, float) and math.isfinite(p[k]) and abs(p[k]) < 1e6
                                                for k in ('x', 'y'))):
                raise ValueError('each point must have numeric x and y')
        out.append([(p['x'], p['y']) for p in stroke])
    return out


def make_handler(read):
    turn, waiting = threading.Lock(), threading.Semaphore(MOST_WAITING)

    class Handler(BaseHTTPRequestHandler):
        timeout = 15

        def reply(self, status, payload):
            body = json.dumps(payload).encode()
            self.send_response(status)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            self.reply(200 if self.path == '/health' else 404, {'ok': self.path == '/health'})

        def do_POST(self):
            try:
                length = int(self.headers.get('Content-Length') or 0)
                if not 0 < length <= MAX_BODY:
                    raise ValueError(f'the body must be 1 to {MAX_BODY} bytes')
                kind, ink = parse(self.rfile.read(length))
            except (ValueError, RecursionError) as error:
                return self.reply(400, {'error': str(error)})
            if not waiting.acquire(blocking=False):
                return self.reply(503, {'error': 'busy'})
            try:
                if not turn.acquire(timeout=WAIT_SECONDS):
                    return self.reply(503, {'error': 'busy'})
                try:
                    answer = read(kind, ink)
                finally:
                    turn.release()
            except Exception as error:  # one bad drawing must not stop the service
                print(f'reading failed: {type(error).__name__}', file=sys.stderr, flush=True)
                return self.reply(500, {'error': 'reading failed'})
            finally:
                waiting.release()
            self.reply(200, answer)

        def log_message(self, *args):
            pass

    return Handler


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('model', type=Path)
    parser.add_argument('--port', type=int, default=3067)
    parser.add_argument('--threads', type=int, default=2)
    args = parser.parse_args()
    import numpy as np

    import ink_reader
    import picture_reader
    reader = picture_reader.PictureReader(args.model, args.threads)

    def read(kind, ink):
        if kind == 'strokes':
            found = reader.strokes(ink)
        else:
            width, height, pixels = ink
            found = reader.picture(np.frombuffer(pixels, np.uint8).reshape(height, width))
        return {'latex': found['latex'], 'confidence': round(found['confidence'], 3),
                'unsure': ink_reader.unsure(found['tokens']), 'others': found['others']}

    read('strokes', [[(0, 0), (20, 20)], [(20, 0), (0, 20)]])  # the first reading is slower: take it now
    server = ThreadingHTTPServer(('127.0.0.1', args.port), make_handler(read))
    server.daemon_threads = True
    print(f'handwriting reader on 127.0.0.1:{args.port}', flush=True)
    server.serve_forever()


if __name__ == '__main__':
    main()
