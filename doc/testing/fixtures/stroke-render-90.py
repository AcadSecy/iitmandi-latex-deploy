"""Draw #134 strokes ([[{"x", "y"}, ...], ...]) as a black-on-white image for an image recogniser (#90).

The ink is cropped to its bounding box, scaled so its height is HEIGHT px (an upright crop at about
150 DPI), padded and drawn with round joins.
"""
from PIL import Image, ImageDraw

HEIGHT, LINE_WIDTH, PAD = 64, 3, 16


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
