"""Draw #134 strokes ([[{"x", "y"}, ...], ...]) as a black-on-white image for an image recogniser (#90).

The ink is cropped to its bounding box, scaled so its height is HEIGHT px (an upright crop at about
150 DPI), padded and drawn with round joins.
"""
import json
import math

from PIL import Image, ImageDraw

HEIGHT, LINE_WIDTH, PAD = 64, 3, 16
# Limits for the stroke servers; a #106 case has a few hundred points
MAX_BODY, MAX_POINTS, MAX_ASPECT = 1_000_000, 20_000, 100


def read_strokes(handler):
    """The strokes of a POST {"strokes"} request, or ValueError saying why it is refused."""
    length = int(handler.headers.get('Content-Length') or 0)
    if not 0 < length <= MAX_BODY:
        raise ValueError(f'body must be 1 to {MAX_BODY} bytes')
    body = json.loads(handler.rfile.read(length))
    strokes = body.get('strokes') if isinstance(body, dict) else None
    if not isinstance(strokes, list) or not strokes:
        raise ValueError('strokes must be a non-empty list')
    points = 0
    for stroke in strokes:
        if not isinstance(stroke, list) or not stroke:
            raise ValueError('each stroke must be a non-empty list of points')
        for p in stroke:
            if not (isinstance(p, dict) and all(
                    type(p.get(k)) in (int, float) and math.isfinite(p[k]) for k in ('x', 'y'))):
                raise ValueError('each point must have numeric x and y')
        points += len(stroke)
    if points > MAX_POINTS:
        raise ValueError(f'at most {MAX_POINTS} points')
    xs = [p['x'] for s in strokes for p in s]
    ys = [p['y'] for s in strokes for p in s]
    if max(xs) - min(xs) > MAX_ASPECT * max(max(ys) - min(ys), 1):
        raise ValueError(f'ink more than {MAX_ASPECT} times wider than tall')
    return strokes


def reply(handler, code, payload):
    data = json.dumps(payload).encode()
    handler.send_response(code)
    handler.send_header('Content-Type', 'application/json')
    handler.send_header('Content-Length', str(len(data)))
    handler.end_headers()
    handler.wfile.write(data)


def render(strokes, height=HEIGHT, line_width=LINE_WIDTH, pad=PAD):
    xs = [p['x'] for s in strokes for p in s]
    ys = [p['y'] for s in strokes for p in s]
    x0, y0 = min(xs), min(ys)
    scale = height / max(max(ys) - y0, 1)
    img = Image.new('RGB', (round((max(xs) - x0) * scale) + 2 * pad, height + 2 * pad), 'white')
    draw = ImageDraw.Draw(img)
    for s in strokes:
        points = [((p['x'] - x0) * scale + pad, (p['y'] - y0) * scale + pad) for p in s]
        if len(points) == 1:
            x, y = points[0]
            r = line_width / 2
            draw.ellipse((x - r, y - r, x + r, y + r), fill='black')
        else:
            draw.line(points, fill='black', width=line_width, joint='curve')
    return img
