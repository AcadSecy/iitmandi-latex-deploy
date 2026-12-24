"""Get the picture of a printed page ready for Tesseract.

A page may be photographed at an angle, lie turned on its side, be badly lit
or be small. straighten() returns an even, upright picture of it, and the way
back, so that anything cut out later comes from the original picture.
"""

import math

import numpy as np
from PIL import Image, ImageFilter, ImageOps

MAX_PIXELS = 12_000_000
WANTED_WIDTH = 2100  # pixels across the shorter side; Tesseract likes capitals about 30 high
MAX_SKEW = 20.0  # degrees
BLOCK = 24  # pixels; the lighting is taken to be even over a few of these

Image.MAX_IMAGE_PIXELS = None  # the sizes are checked before a picture is opened


class Straight:
    """An upright picture of a page, and where each point of it is in the original."""

    def __init__(self, grey, matrix, size, turn):
        self.grey = grey  # numpy array, 0 is black
        self.matrix = matrix  # from its pixels to those of the original
        self.size = size  # (width, height) of the original in pixels
        self.turn = turn  # degrees to turn the original anticlockwise: 0, 90, 180 or 270
        self.text = grey  # the same picture with even lighting, for reading

    def back(self, box):
        """The box in the original, as shares of its width and height, around a box in this picture."""
        x0, y0, x1, y1 = box
        points = self.matrix @ np.array([[x0, x1, x1, x0], [y0, y0, y1, y1], [1.0, 1.0, 1.0, 1.0]])
        xs, ys = points[0] / points[2] / self.size[0], points[1] / points[2] / self.size[1]
        return tuple(float(min(1.0, max(0.0, v))) for v in (xs.min(), ys.min(), xs.max(), ys.max()))

    def turned(self, quarter):
        """The same picture turned anticlockwise by quarter * 90 degrees."""
        height, width = self.grey.shape
        grey = np.rot90(self.grey, quarter)
        # From the pixels of the turned picture to the pixels of this one
        step = {0: [[1, 0, 0], [0, 1, 0]], 1: [[0, -1, width], [1, 0, 0]], 2: [[-1, 0, width], [0, -1, height]],
                3: [[0, 1, 0], [-1, 0, height]]}[quarter % 4]
        result = Straight(grey, self.matrix @ np.array([*step, [0, 0, 1]], float), self.size, (self.turn + 90 * quarter) % 360)
        result.text = np.rot90(self.text, quarter)
        return result


def load(path):
    """(grey picture, degrees to turn it anticlockwise to stand as the camera meant it)."""
    with Image.open(path) as image:
        turn = {3: 180, 6: 270, 8: 90}.get(image.getexif().get(0x0112, 1), 0) if image.format == 'JPEG' else 0
        width, height = image.size
        if image.format == 'JPEG' and width * height > 2 * MAX_PIXELS:
            image.draft('L', (int(width / 2), int(height / 2)))
        if image.mode in ('RGBA', 'LA', 'PA') or 'transparency' in image.info:
            image = image.convert('RGBA')
            paper = Image.new('RGBA', image.size, 'white')
            paper.alpha_composite(image)
            image = paper
        grey = image.convert('L')
        if grey.size[0] * grey.size[1] > MAX_PIXELS:
            factor = math.sqrt(MAX_PIXELS / (grey.size[0] * grey.size[1]))
            grey = grey.resize((max(1, int(grey.size[0] * factor)), max(1, int(grey.size[1] * factor))), Image.BILINEAR)
        return grey, (width, height), turn


# --------------------------------------------------------------------------
# Light


def paper_light(grey, block=BLOCK):
    """The brightness of the paper at every pixel, without what is printed on it."""
    height, width = grey.shape
    rows, columns = max(1, height // block), max(1, width // block)
    cut = grey[:rows * block, :columns * block] if height >= block and width >= block else grey[:1, :1]
    if cut.size == 1:
        return np.full(grey.shape, max(1, int(np.percentile(grey, 90))), np.float32)
    tiles = cut.reshape(rows, block, columns, block).transpose(0, 2, 1, 3).reshape(rows, columns, -1)
    light = np.percentile(tiles[:, :, ::3], 85, axis=2).astype(np.uint8)
    # A tile full of ink takes the light of the tiles around it
    picture = Image.fromarray(light)
    if min(picture.size) >= 5:
        picture = picture.filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.MedianFilter(5)).filter(ImageFilter.GaussianBlur(1.5))
    smooth = picture.resize((width, height), Image.BICUBIC)
    return np.maximum(np.asarray(smooth, np.float32), 1.0)


def even_light(grey):
    """Paper white and ink dark all over the page."""
    result = grey.astype(np.float32) / paper_light(grey)
    dark = float(np.percentile(result[::4, ::4], 0.7))
    dark = min(dark, 0.72)  # an empty or nearly empty page has no ink to go by
    result = (result - dark) / max(0.05, 0.94 - dark)
    return (np.clip(result, 0, 1) * 255).astype(np.uint8)


def clear_edges(text):
    """Make the rim white: the table beside the sheet and the black edges of copies are no writing."""
    text = text.copy()
    for picture in (text, text.T):  # columns from the left and right, then rows from the top and bottom
        width = picture.shape[1]
        dark = (picture < 128).mean(axis=0)
        rim = max(2, int(0.008 * width))
        for step in (1, -1):
            shares = dark[::step][:int(0.12 * width)]
            deep = np.flatnonzero(shares > 0.3)
            end = int(deep[-1]) + 1 if len(deep) and deep[0] < 0.03 * width and len(deep) > 0.5 * (deep[-1] - deep[0] + 1) else 0
            end = max(rim, end + rim if end else 0)
            picture[:, slice(0, end) if step == 1 else slice(width - end, width)] = 255
    return text


def is_speckled(text):
    """Whether single dark pixels are all over the paper, as in a bad copy."""
    ink = text[::1, ::1] < 110
    if ink.size == 0 or not ink.any():
        return False
    middle = ink[1:-1, 1:-1]
    around = ink[:-2, 1:-1] | ink[2:, 1:-1] | ink[1:-1, :-2] | ink[1:-1, 2:]
    single = np.count_nonzero(middle & ~around)
    return single > 0.0012 * middle.size


# --------------------------------------------------------------------------
# The sheet in a photo


def fit_line(positions, values):
    """a, b of value = a * position + b through most of the points, and the share of points on it."""
    if len(positions) < 12:
        return None
    random = np.random.default_rng(1)
    span = max(2.0, 0.006 * (positions.max() - positions.min() + 1))
    best = None
    for _ in range(120):
        i, j = random.choice(len(positions), 2, replace=False)
        if abs(positions[i] - positions[j]) < 0.2 * (positions.max() - positions.min()):
            continue
        a = (values[i] - values[j]) / (positions[i] - positions[j])
        b = values[i] - a * positions[i]
        near = np.abs(a * positions + b - values) < span
        count = np.count_nonzero(near)
        if best is None or count > best[0]:
            best = (count, near)
    if best is None:
        return None
    near = best[1]
    a, b = np.polyfit(positions[near], values[near], 1)
    return a, b, best[0] / len(positions)


def threshold(values):
    """Otsu's threshold, and how far apart the two sides are."""
    counts = np.bincount(values.ravel(), minlength=256).astype(float)
    total, levels = counts.sum(), np.arange(256)
    weight = np.cumsum(counts)
    mean = np.cumsum(counts * levels)
    with np.errstate(divide='ignore', invalid='ignore'):
        between = (mean[-1] * weight / total - mean) ** 2 / (weight * (total - weight))
    best = int(np.nanargmax(np.where(np.isfinite(between), between, -1)))
    low = mean[best] / max(1, weight[best])
    high = (mean[-1] - mean[best]) / max(1, total - weight[best])
    return best, high - low


def find_sheet(grey):
    """The corners of a bright sheet on a darker table, clockwise from the top left, or None."""
    height, width = grey.shape
    factor = 500 / max(width, height)
    small = Image.fromarray(grey).resize((max(8, int(width * factor)), max(8, int(height * factor))), Image.BOX)
    # Close the text: only the sheet and the table are left
    small = small.filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.MinFilter(9)).filter(ImageFilter.MedianFilter(5))
    values = np.asarray(small)
    level, apart = threshold(values)
    if apart < 45:
        return None
    bright = values > level
    rows, columns = bright.shape
    if not bright[rows // 2 - 3:rows // 2 + 4, columns // 2 - 3:columns // 2 + 4].mean() > 0.5:
        return None
    edges = []
    for mask in (bright, bright.T):
        lines, across = mask.shape
        middle = across // 2
        first, last, at = [], [], []
        for index in range(lines):
            row = mask[index]
            if row[middle - across // 8:middle + across // 8].mean() < 0.8:
                continue
            dark = np.flatnonzero(~row)
            before, after = dark[dark < middle], dark[dark > middle]
            at.append(index)
            first.append(before[-1] + 1 if len(before) else 0)
            last.append(after[0] - 1 if len(after) else across - 1)
        if len(at) < 0.3 * lines:
            return None
        at, first, last = np.array(at, float), np.array(first, float), np.array(last, float)
        for values_, border in ((first, 0), (last, across - 1)):
            if np.mean(np.abs(values_ - border) < 3) > 0.5:
                edges.append((0.0, float(border), 1.0, True))
                continue
            inner = np.abs(values_ - border) >= 3
            line = fit_line(at[inner], values_[inner])
            if line is None or line[2] < 0.6 or abs(line[0]) > 0.6:
                return None
            edges.append((*line, False))
    left, right, top, bottom = edges
    if all(edge[3] for edge in edges):
        return None  # the sheet fills the picture

    def corner(side, level_):
        # x = a*y + b on the side, y = c*x + d on the top or bottom
        a, b, c, d = side[0], side[1], level_[0], level_[1]
        y = (c * b + d) / (1 - a * c)
        return a * y + b, y

    corners = np.array([corner(left, top), corner(right, top), corner(right, bottom), corner(left, bottom)]) / [columns, rows] * [width, height]
    x, y = corners[:, 0], corners[:, 1]
    covered = 0.5 * abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1)))
    if covered < 0.25 * width * height or (corners < -0.08 * max(width, height)).any() or (corners > 1.08 * max(width, height)).any():
        return None
    return corners


def homography(source, target):
    """The matrix that takes the four points source to target."""
    rows, right = [], []
    for (x, y), (u, v) in zip(source, target):
        rows += [[x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]]
        right += [u, v]
    return np.append(np.linalg.solve(np.array(rows, float), np.array(right, float)), 1.0).reshape(3, 3)


# --------------------------------------------------------------------------
# Lines of text


def ink_points(text, limit=160_000):
    """Where the ink is, without large dark areas, from a picture about 1000 pixels wide."""
    factor = max(1, round(max(text.shape) / 1300))
    small = np.asarray(Image.fromarray(text).reduce(factor)) if factor > 1 else text
    ink = small < 150
    # Pictures and black edges say nothing about the lines
    tile = 16
    rows, columns = ink.shape[0] // tile, ink.shape[1] // tile
    if rows and columns:
        share = ink[:rows * tile, :columns * tile].reshape(rows, tile, columns, tile).mean(axis=(1, 3))
        heavy = np.kron(share > 0.6, np.ones((tile, tile), bool))
        ink = ink.copy()
        ink[:rows * tile, :columns * tile] &= ~heavy
    y, x = np.nonzero(ink)
    if len(y) > limit:
        keep = np.linspace(0, len(y) - 1, limit).astype(int)
        y, x = y[keep], x[keep]
    return x.astype(np.float32), y.astype(np.float32)


def sharpness(along, across, angle):
    """How clearly the ink falls into lines when the picture is turned by angle degrees."""
    slope = math.tan(math.radians(angle))
    level = across - along * slope
    level -= level.min()
    counts = np.bincount(level.astype(np.int64))
    steps = np.diff(counts.astype(np.float64))
    return float(np.dot(steps, steps)) / max(1, len(along))


def find_skew(x, y, reach=MAX_SKEW):
    """(slope of the lines in degrees, how clear they are)."""
    if len(x) < 200:
        return 0.0, 0.0
    step, middle, best = 1.0, 0.0, (0.0, 0.0)
    thin = slice(None, None, max(1, len(x) // 40_000))
    angles = np.arange(-reach, reach + 0.01, 0.5)
    scores = [sharpness(x[thin], y[thin], angle) for angle in angles]
    middle = float(angles[int(np.argmax(scores))])
    for step in (0.2, 0.05):
        angles = middle + np.arange(-4, 5) * step
        scores = [sharpness(x, y, angle) for angle in angles]
        middle = float(angles[int(np.argmax(scores))])
        best = (middle, max(scores))
    flat = sharpness(x, y, middle + (7.0 if middle < 0 else -7.0))
    return best[0], best[1] / max(flat, 1e-6)


def warp(grey, matrix, width, height):
    """The picture of width x height whose pixels come from grey at matrix * pixel."""
    data = (matrix / matrix[2, 2]).ravel()[:8]
    picture = Image.fromarray(np.ascontiguousarray(grey))
    fill = int(np.percentile(grey[::8, ::8], 80))
    return np.asarray(picture.transform((width, height), Image.PERSPECTIVE, tuple(data), Image.BICUBIC, fillcolor=fill))


# --------------------------------------------------------------------------


def straighten(path, find_edges=True):
    """A Straight for the picture in path. It may still stand on its head: see convert.py."""
    image, size, turn = load(path)
    grey = np.asarray(image)
    scale_x, scale_y = size[0] / grey.shape[1], size[1] / grey.shape[0]
    straight = Straight(grey, np.diag([scale_x, scale_y, 1.0]), size, 0)
    if turn:
        straight = straight.turned(turn // 90)
    grey, matrix = straight.grey, straight.matrix

    corners = find_sheet(grey) if find_edges else None
    if corners is not None:
        a, b, c, d = corners
        width = max(np.hypot(*(b - a)), np.hypot(*(c - d)))
        height = max(np.hypot(*(d - a)), np.hypot(*(c - b)))
        shrink = min(1.0, math.sqrt(MAX_PIXELS / (width * height)))
        width, height = max(16, int(width * shrink)), max(16, int(height * shrink))
        step = homography([(0, 0), (width, 0), (width, height), (0, height)], corners)
        grey, matrix = warp(grey, step, width, height), matrix @ step

    # Which way the lines run, and how far from level
    text = even_light(grey)
    x, y = ink_points(text)
    level, clear = find_skew(x, y)
    upright, clear_upright = find_skew(y, x)
    sideways = clear_upright > 1.6 * clear and clear_upright > 2
    if sideways:
        straight = Straight(grey, matrix, size, straight.turn).turned(1)
        grey, matrix = straight.grey, straight.matrix
        level = -upright
    if max(clear, clear_upright) < 1.5:
        level = 0.0  # no lines to go by
    height, width = grey.shape
    enlarge = 1.0
    if min(width, height) < 0.8 * WANTED_WIDTH and width * height < 0.4 * MAX_PIXELS:
        enlarge = min(3.0, WANTED_WIDTH / min(width, height), math.sqrt(MAX_PIXELS / (width * height)))
    if abs(level) > 0.12 or enlarge > 1.05:
        angle = math.radians(level) if abs(level) > 0.12 else 0.0
        cos, sin = math.cos(angle), math.sin(angle)
        new_width = int((width * abs(cos) + height * abs(sin)) * enlarge)
        new_height = int((height * abs(cos) + width * abs(sin)) * enlarge)
        shrink = min(1.0, math.sqrt(1.15 * MAX_PIXELS / (new_width * new_height)))
        new_width, new_height, factor = int(new_width * shrink), int(new_height * shrink), enlarge * shrink
        centre = np.array([[1, 0, width / 2], [0, 1, height / 2], [0, 0, 1.0]])
        turn_ = np.array([[cos, -sin, 0], [sin, cos, 0], [0, 0, 1.0]])
        start = np.array([[1 / factor, 0, -new_width / 2 / factor], [0, 1 / factor, -new_height / 2 / factor], [0, 0, 1.0]])
        step = centre @ turn_ @ start
        grey, matrix = warp(grey, step, new_width, new_height), matrix @ step
    result = Straight(grey, matrix, size, straight.turn)
    text = even_light(grey)
    if is_speckled(text):
        text = np.asarray(Image.fromarray(text).filter(ImageFilter.MedianFilter(3)))
    result.text = clear_edges(text)
    return result


def save(array, path):
    Image.fromarray(np.ascontiguousarray(array)).save(path)


def is_empty(straight):
    """Whether there is no writing on the page at all."""
    text = straight.text[straight.text.shape[0] // 40:-(straight.text.shape[0] // 40) or None, straight.text.shape[1] // 40:-(straight.text.shape[1] // 40) or None]
    return np.count_nonzero(text < 120) < 0.0002 * text.size
