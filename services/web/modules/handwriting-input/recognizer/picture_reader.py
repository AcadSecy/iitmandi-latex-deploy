"""Reads a handwritten formula, or a few lines of working, from a photo or scan as LaTeX.

The steps from grey pixels to the picture the model takes are ported from InkTeX, as ink_reader.py
says, where its MIT licence stands too. Taking out ruled lines and cutting lines apart is added here.
"""
import math

import numpy as np
from PIL import Image, ImageFilter

from ink_reader import BUCKETS, GLYPH, HEIGHT, MARGIN, NOTHING, bucket, Reader
import readings


def ink_of(gray):
    """How much ink each pixel of a grey picture holds, 0 to 1, or None for an empty picture."""
    gray = np.asarray(gray, dtype=np.float32)
    band = max(1, min(gray.shape) // 20)
    border = np.concatenate([gray[:band].ravel(), gray[-band:].ravel(), gray[:, :band].ravel(), gray[:, -band:].ravel()])
    low, median, high = np.percentile(gray, [0.5, 50, 99.5])
    if (median - low) - (high - median) + 0.25 * (float(np.median(border)) - 127.5) > 0:
        gray = 255.0 - gray
    if min(gray.shape) >= 24:
        gray = np.asarray(Image.fromarray(gray.astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.6)), dtype=np.float32)
    picture = Image.fromarray(gray.astype(np.uint8))
    factor = max(1, round(min(gray.shape) / 32))
    small = picture.reduce(factor) if factor > 1 else picture
    size = 5 if min(small.size) >= 10 else 3
    small = small.filter(ImageFilter.MinFilter(size)).filter(ImageFilter.MaxFilter(size)).filter(ImageFilter.GaussianBlur(2))
    paper = np.asarray(small.resize(picture.size, Image.Resampling.BILINEAR), dtype=np.float32)
    left = np.clip(gray - np.minimum(paper, gray), 0, 255)
    top = float(np.percentile(left, 99.5))
    if top < 24:
        top = float(left.max())
    if top < 8:
        return None
    middle = float(np.median(left))
    noise = middle + 3.0 * 1.4826 * float(np.median(np.abs(left - middle)))
    low = max(6.0, 0.12 * top, min(noise, 0.5 * top))
    return np.clip((left - low) / (max(low + 8.0, 0.7 * top) - low), 0.0, 1.0)


def without_rules(ink):
    """Take out the printed lines of ruled or squared paper.

    A printed line runs from one edge of the picture to the other, thin and nearly level (or
    upright). Handwriting does not, but for a long fraction bar in a close crop: so a line that is
    alone and as dark as the writing stays. Where writing crosses a line, the writing stays.
    """
    for _ in range(2):
        ink = without_level_rules(ink).T
    return ink


def without_level_rules(ink):
    high, wide = ink.shape
    if high < 40 or wide < 80:
        return ink
    # Follow each candidate from the left edge to the right one, moving at most a pixel up or down a step
    strips = max(8, wide // 40)
    edges = np.linspace(0, wide, strips + 1).astype(int)
    filled = np.stack([(ink[:, a:b] > 0.15).mean(axis=1) for a, b in zip(edges, edges[1:])], axis=1)
    lines, used = [], np.zeros(high, bool)
    for start in np.flatnonzero(filled[:, 0] > 0.5):
        if used[start]:
            continue
        path, y, missed = [start], start, 0
        for k in range(1, strips):
            low, top = max(0, y - 2), min(high, y + 3)
            best = low + int(np.argmax(filled[low:top, k] - 0.01 * np.abs(np.arange(low, top) - y)))
            missed += filled[best, k] < 0.4
            y = best if filled[best, k] >= 0.4 else y
            path.append(y)
        used[max(0, start - 4):start + 5] = True
        if missed <= 0.2 * strips:
            lines.append(np.interp(np.arange(wide), (edges[:-1] + edges[1:]) / 2, path))
    if not lines:
        return ink
    out, columns = ink.copy(), np.arange(wide)
    if len(lines) == 1:
        at = np.rint(lines[0]).astype(int)
        line = np.median(np.max([ink[np.clip(at + d, 0, high - 1), columns] for d in (-1, 0, 1)], axis=0))
        away = np.abs(np.arange(high)[:, None] - at) > 4
        writing = ink[away & (ink > 0.25)]
        if len(writing) and line > 0.8 * np.median(writing):
            return ink
    for path in lines:
        at = np.rint(path).astype(int)
        # The line is as thick as its usual column; thicker columns hold writing too
        near = np.stack([ink[np.clip(at + d, 0, high - 1), columns] > 0.15 for d in range(-6, 7)])
        reach = 1
        while reach < 4 and near[6 - reach].mean() + near[6 + reach].mean() > 0.8:
            reach += 1
        above = ink[np.clip(at - reach - 1, 0, high - 1), columns] > 0.4
        below = ink[np.clip(at + reach + 1, 0, high - 1), columns] > 0.4
        clear = columns[~(above | below)]
        for d in range(-reach, reach + 1):
            out[np.clip(at[clear] + d, 0, high - 1), clear] = 0
    return out


def picture_rows(ink):
    """The ink map cut at the clear gaps between lines, top to bottom."""
    mask = ink > 0.25
    glyph = picture_glyph_height(mask) or ink.shape[0]
    rows_used = np.flatnonzero(mask.sum(axis=1) > 0.002 * ink.shape[1])
    if not len(rows_used):
        return [ink]
    breaks = np.flatnonzero(np.diff(rows_used) > max(3, 0.25 * glyph))
    cuts = [0, *((rows_used[i] + rows_used[i + 1]) // 2 for i in breaks), ink.shape[0]]
    parts = [ink[a:b] for a, b in zip(cuts, cuts[1:])]
    return [p for p in parts if (p > 0.25).sum() > 0.02 * glyph * glyph]


def components(mask):
    """Bounding boxes (top, left, bottom, right) of the 4-connected parts of a mask."""
    boxes, seen = [], ~mask
    for sy, sx in zip(*np.nonzero(mask)):
        if seen[sy, sx]:
            continue
        seen[sy, sx] = True
        stack, top, left, bottom, right = [(sy, sx)], sy, sx, sy, sx
        while stack:
            r, c = stack.pop()
            top, bottom, left, right = min(top, r), max(bottom, r), min(left, c), max(right, c)
            for y, x in ((r - 1, c), (r + 1, c), (r, c - 1), (r, c + 1)):
                if 0 <= y < mask.shape[0] and 0 <= x < mask.shape[1] and not seen[y, x]:
                    seen[y, x] = True
                    stack.append((y, x))
        boxes.append((top, left, bottom, right))
    return boxes


def picture_glyph_height(mask):
    h, w = mask.shape
    if h < 4 or w < 4:
        return None
    by = max(1, math.ceil(h / 128))
    if by > 1:
        if h // by < 4 or w // by < 4:
            return None
        mask = mask[:h // by * by, :w // by * by].reshape(h // by, by, w // by, by).any(axis=(1, 3))
    least = max(2, int(0.05 * mask.shape[0]))
    sizes = []
    for top, left, bottom, right in components(mask):
        high, wide = bottom - top + 1, right - left + 1
        if max(high, wide) >= least:
            sizes.append(max(high, 0.5 * wide) * by)
    return float(np.median(sizes)) if sizes else None


def fit(ink, widest=BUCKETS[-1]):
    """An ink map as the model's image, at most `widest` wide, and the width in use; None when nothing is written."""
    mask = ink > 0.25
    rows, cols = np.flatnonzero(mask.any(axis=1)), np.flatnonzero(mask.any(axis=0))
    if not len(rows):
        return None
    ink = ink[max(0, rows[0] - 2):rows[-1] + 3, max(0, cols[0] - 2):cols[-1] + 3]
    h, w = ink.shape
    glyph = picture_glyph_height(ink > 0.25)
    scale = min((HEIGHT - 2 * MARGIN) / h, (widest - 2 * MARGIN) / w, *([GLYPH / max(glyph, 1.0)] if glyph else []))
    to = max(1, round(w * scale)), max(1, round(h * scale))
    part = np.asarray(Image.fromarray(np.rint(ink * 255).astype(np.uint8)).resize(to, Image.Resampling.LANCZOS)).copy()
    part[part < 6] = 0
    used = to[0] + 2 * MARGIN
    wide = bucket(used, BUCKETS)
    image = np.zeros((2, HEIGHT, wide), np.float32)
    top = max(0, (HEIGHT - to[1]) // 2)
    part = part[:HEIGHT - top, :wide - MARGIN]
    image[0, top:top + part.shape[0], MARGIN:MARGIN + part.shape[1]] = part / 255.0
    return image, int(min(wide, max(16, used)))


class PictureReader(Reader):
    """A Reader that also takes pictures: `picture(grey array)` answers as `strokes` does."""

    widest = BUCKETS[-1]  # a wide picture costs memory: 350 MB for this width, 120 MB for 1024

    def picture(self, gray, seconds=6):
        """Reads a grey picture (rows of 0 to 255) of a formula, or of a few lines of working."""
        ink = ink_of(gray)
        if ink is None:
            return NOTHING
        ink = without_rules(ink)
        return self.lines(self.ink(ink), picture_rows(ink), lambda some: self.ink(np.concatenate(some)), seconds)

    def ink(self, ink):
        fitted = fit(ink, self.widest)
        return NOTHING if fitted is None else readings.apply(self.decode(self.encode(*fitted, None)))
