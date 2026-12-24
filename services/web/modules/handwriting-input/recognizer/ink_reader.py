"""Reads a handwritten formula, or a few lines of working, from pen strokes as LaTeX.

Runs an InkTeX v4-Mini ONNX bundle (encoder and decoder step) on the CPU with
onnxruntime, numpy and Pillow. Nothing is downloaded or sent anywhere.

The steps before the model (resampling, chunk features, drawing) have to give
the numbers the model was trained on. They are ported from InkTeX, https://github.com/Wosca/inktex
(ml/v2/ink_preprocess.py and ml/v2/vision_raster.py):

    MIT License, Copyright (c) 2026 Oscar Laredo
    Permission is hereby granted, free of charge, to any person obtaining a copy of this software
    and associated documentation files, to deal in the Software without restriction, subject to
    the above copyright notice and this permission notice being included in all copies or
    substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY.

The model files themselves are under CC BY-NC-SA 4.0 and are not part of this repository.
"""
import json
import math
import re
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

PAD, BOS_L2R, BOS_R2L, EOS, UNK = range(5)
HEIGHT, BUCKETS, MARGIN, GLYPH, SUPERSAMPLE = 192, (256, 512, 768, 1024, 1536), 12, 40.0, 3
SPACING, CHUNK, HOP, CHUNK_BUCKETS, CLIP = 0.05, 8, 7, (128, 256, 512, 768), 32.0
MOST_ROWS = 8
ALPHA, BEAMS, LENGTH_PENALTY = 0.4, 5, 0.6
FUNCTIONS = ('sin', 'cos', 'tan', 'cot', 'sec', 'log', 'ln', 'lim', 'max', 'min', 'exp')
PLAUSIBLE = 6  # leave out other readings that are e^6 times less likely than the best
# Below this, 4 of 5 misread formulas have a marked symbol, and 1 of 5 right ones (CROHME 2019 test)
UNSURE = 0.7
LAYOUT = {'{', '}', '^', '_', '&', r'\\', r'\begin', r'\end'}
LETTERS = {name: len(name) - 1 for name in (r'\sin', r'\cos', r'\tan', r'\cot', r'\sec', r'\csc', r'\log', r'\ln', r'\lim', r'\max',
                                            r'\min', r'\exp', r'\det', r'\sinh', r'\cosh', r'\tanh', r'\arcsin', r'\arccos',
                                            r'\arctan')} | {r'\ldots': 3, r'\cdots': 3}
NOTHING = {'latex': '', 'confidence': 0.0, 'others': [], 'tokens': []}
RELATIONS = {'=', '<', '>', r'\leq', r'\geq', r'\neq', r'\approx', r'\equiv', r'\sim', r'\simeq', r'\cong', r'\propto',
             r'\rightarrow', r'\Rightarrow', r'\Leftrightarrow', r'\in'}


def bucket(value, buckets):
    return next((b for b in buckets if value <= b), buckets[-1])


# ------------------------------------------------------------------ pen strokes

def clean(strokes):
    out = []
    for stroke in strokes:
        xy = np.asarray(stroke, dtype=np.float64).reshape(-1, 2)
        xy = xy[np.isfinite(xy).all(axis=1)]
        if len(xy):
            out.append(xy)
    return out


def glyph_height(strokes):
    xy = np.concatenate(strokes)
    width, height = np.ptp(xy, axis=0)
    largest = max(height, width, 1e-6)
    sizes = [max(np.ptp(s[:, 1]), 0.5 * np.ptp(s[:, 0])) for s in strokes]
    sizes = [s for s in sizes if s > 1e-6 * largest]
    if not sizes:
        return float(largest)
    low = max(0.08 * height if height > 1e-6 else 1e-6, 1e-6)
    return float(np.clip(np.median(sizes), low, max(height, largest * 0.5, low)))


def without_crossed_out(strokes):
    """Leave out what the writer crossed out, and the strokes that cross it out.

    Only two clear marks count: a scribble back and forth over earlier strokes, and one long flat
    line through at least three of them. A fraction bar touches nothing, and the bar of a + or an H
    touches fewer strokes, so formulas keep theirs.
    """
    if len(strokes) < 2:
        return strokes
    height = glyph_height(strokes)
    boxes = [(*s.min(axis=0), *s.max(axis=0)) for s in strokes]
    gone = set()
    for i, stroke in enumerate(strokes):
        x0, y0, x1, y1 = boxes[i]
        wide, high = x1 - x0, y1 - y0
        if len(stroke) < 2:
            continue
        length = float(np.linalg.norm(np.diff(stroke, axis=0), axis=1).sum())
        earlier = [j for j in range(i) if j not in gone]
        smooth, _ = resample(stroke, max(0.12 * height, 1e-6))
        turns = [np.sign(d) for d in np.diff(smooth[:, 0]) if abs(d) > 0.04 * height]
        turns = sum(a != b for a, b in zip(turns, turns[1:]))
        if turns >= 4 and length > 2.8 * math.hypot(wide, high):
            pad = 0.15 * height
            under = [j for j in earlier if x0 - pad <= boxes[j][0] and boxes[j][2] <= x1 + pad
                     and y0 - 2 * pad <= (boxes[j][1] + boxes[j][3]) / 2 <= y1 + 2 * pad]
            under = [j for j in under if boxes[j][3] - boxes[j][1] > 0.3 * height or len(under) > 1]
        elif high < 0.25 * wide and length < 1.3 * wide and wide > 1.2 * height:
            under = []
            for j in earlier:
                a, b, c, d = boxes[j]
                at = float(np.interp((a + c) / 2, *zip(*sorted(map(tuple, stroke)))))
                if x0 <= a and c <= x1 and (d - b < 0.25 * height and abs(at - b) < 0.2 * height
                                            or b + 0.2 * (d - b) < at < d - 0.2 * (d - b)):
                    under.append(j)
            tall = [j for j in under if boxes[j][3] - boxes[j][1] >= 0.4 * height]
            if len(under) < 3 or len(tall) < 2:
                under = []
        else:
            under = []
        if under:
            gone.update(under, [i])
    return [s for i, s in enumerate(strokes) if i not in gone]


def rows(strokes):
    """The strokes in groups parted by a clear gap across the whole drawing, top to bottom."""
    height = glyph_height(strokes)
    spans = sorted((float(s[:, 1].min()), float(s[:, 1].max()), i) for i, s in enumerate(strokes))
    groups, bottom = [], None
    for top, low, i in spans:
        if bottom is None or top - bottom > 0.25 * height:
            groups.append([])
            bottom = low
        groups[-1].append(i)
        bottom = max(bottom, low)
    return [[strokes[i] for i in sorted(g)] for g in groups]


def resample(xy, spacing):
    if len(xy) <= 1:
        return xy.copy(), 0.0
    along = np.concatenate(([0.0], np.cumsum(np.linalg.norm(np.diff(xy, axis=0), axis=1))))
    total = float(along[-1])
    if total <= 1e-9:
        return xy[:1].copy(), 0.0
    steps = math.floor(total / spacing)
    at = np.array([0.0, total])
    if steps > 0:
        at = np.arange(steps + 1) * spacing
        if total - at[-1] > 1e-6 * max(1.0, total):
            at = np.append(at, total)
        else:
            at[-1] = total
    return np.stack([np.interp(at, along, xy[:, 0]), np.interp(at, along, xy[:, 1])], axis=1), total


def dedupe(xy):
    if len(xy) <= 2:
        return xy
    keep = [0]
    for i in range(1, len(xy) - 1):
        if np.linalg.norm(xy[i] - xy[keep[-1]]) >= 1e-3:
            keep.append(i)
    return xy[[*keep, len(xy) - 1]]


def chunk_count(resampled):
    return sum(1 if len(s) <= CHUNK else 1 + math.ceil((len(s) - CHUNK) / HOP) for s, _ in resampled)


def point_features(xy, index, first, total, spacing, previous):
    n = len(xy)
    step = np.zeros((n, 2))
    step[1:] = np.diff(xy, axis=0)
    length = np.hypot(step[:, 0], step[:, 1])
    sin, cos = np.zeros(n), np.ones(n)
    last = (0.0, 1.0)
    for i in range(1, n):
        if length[i] > 1e-9:
            angle = math.atan2(step[i, 1], step[i, 0])
            last = (math.sin(angle), math.cos(angle))
        sin[i], cos[i] = last
    if n > 1:
        sin[0], cos[0] = sin[1], cos[1]
    turn_sin, turn_cos = np.zeros(n), np.ones(n)
    turn_cos[2:] = cos[2:] * cos[1:-1] + sin[2:] * sin[1:-1]
    turn_sin[2:] = sin[2:] * cos[1:-1] - cos[2:] * sin[1:-1]
    low, high = xy.min(axis=0), xy.max(axis=0)
    f = np.zeros((n, 20), dtype=np.float32)
    f[:, 0:2] = np.clip(xy, -CLIP, CLIP)
    f[:, 2:4] = (xy - 0.5 * (low + high)) / max(float((high - low).max()), 1e-4)
    f[:, 4:6] = np.clip(step, -CLIP, CLIP)
    f[:, 6], f[:, 7], f[:, 8], f[:, 9] = sin, cos, turn_sin, turn_cos
    f[:, 10] = np.log1p(length / spacing)
    f[:, 11] = np.linspace(0.0, 1.0, n) if n > 1 else 0.0
    f[:, 12] = math.log1p(index) / 5.0
    f[:, 13] = (first + np.arange(n)) / max(total - 1, 1)
    f[0, 14] = f[-1, 15] = 1.0
    if previous is not None:
        f[0, 18:20] = np.clip(xy[0] - previous, -CLIP, CLIP)
    return f


def ink_features(strokes):
    """The four chunk inputs of the encoder for one drawing."""
    scale = glyph_height(strokes)
    xy = np.concatenate(strokes)
    middle = np.array([0.5 * (xy[:, 0].min() + xy[:, 0].max()),
                       np.median([0.5 * (s[:, 1].min() + s[:, 1].max()) for s in strokes])])
    strokes = [dedupe((s - middle) / scale) for s in strokes]
    for factor in (1, 1.35, 1.8, 2.5, 3.5, 5.0, 7.5):
        spacing = SPACING * factor
        resampled = [resample(s, spacing) for s in strokes]
        if chunk_count(resampled) <= CHUNK_BUCKETS[-1]:
            break
    total, first, previous = max(sum(len(s) for s, _ in resampled), 1), 0, None
    points, masks, metas = [], [], []
    for index, (s, arc) in enumerate(resampled):
        f = point_features(s, index, first, total, spacing, previous)
        first, previous, n = first + len(s), s[-1], len(s)
        dot = n == 1 or (float(np.ptp(s, axis=0).max()) < 0.22 and arc < 0.30)
        starts = [0]
        if n > CHUNK:
            starts = list(range(0, n - CHUNK, HOP))
            if starts[-1] + HOP < n:
                starts.append(starts[-1] + HOP)
        for local, a in enumerate(starts):
            b = min(a + CHUNK, n)
            part = s[a:b]
            p, m = np.zeros((CHUNK, 20), np.float32), np.ones(CHUNK, bool)
            p[:b - a], m[:b - a] = f[a:b], False
            size = np.ptp(part, axis=0)
            points.append(p)
            masks.append(m)
            metas.append([*np.clip(part.mean(axis=0), -CLIP, CLIP), math.log1p(size[0]), math.log1p(size[1]),
                          math.log1p(np.linalg.norm(np.diff(part, axis=0), axis=1).sum()), f[a, 11], f[b - 1, 11],
                          math.log1p(index) / 5.0, math.log1p(local) / 4.0, float(dot)])
    n = min(len(points), CHUNK_BUCKETS[-1])
    size = bucket(n, CHUNK_BUCKETS)
    out = {'chunk_points': np.zeros((1, size, CHUNK, 20), np.float32), 'chunk_point_mask': np.ones((1, size, CHUNK), bool),
           'chunk_meta': np.zeros((1, size, 10), np.float32), 'chunk_mask': np.ones((1, size), bool)}
    out['chunk_points'][0, :n], out['chunk_point_mask'][0, :n] = points[:n], masks[:n]
    out['chunk_meta'][0, :n], out['chunk_mask'][0, :n] = metas[:n], False
    return out


def draw(strokes):
    """Ink and stroke order as the two image channels, and the width in use."""
    xy = np.concatenate(strokes)
    low = xy.min(axis=0)
    size = xy.max(axis=0) - low
    inner = np.array([BUCKETS[-1] - 2 * MARGIN, HEIGHT - 2 * MARGIN], dtype=float)
    scale = min([GLYPH / glyph_height(strokes)] + [inner[i] / size[i] for i in (0, 1) if size[i] > 1e-9])
    used = math.ceil(size[0] * scale + 2 * MARGIN)
    wide = bucket(used, BUCKETS)
    offset = np.array([MARGIN - low[0] * scale, (HEIGHT - size[1] * scale) / 2 - low[1] * scale])
    ss = SUPERSAMPLE
    line = max(1, round(max(1.6, min(3.6, GLYPH / 14.0)) * ss))
    r = line / 2
    ink, order = (Image.new('L', (wide * ss, HEIGHT * ss), 0) for _ in range(2))
    pens = ImageDraw.Draw(ink), ImageDraw.Draw(order)
    last, start = max(sum(map(len, strokes)) - 1, 1), 0
    for stroke in strokes:
        points = (stroke * scale + offset) * ss
        progress = 1 + np.rint(254.0 * (start + np.arange(len(points))) / last).astype(int)
        start += len(points)
        keep = [0]
        for i in range(1, len(points)):
            if i == len(points) - 1 or np.abs(points[i] - points[keep[-1]]).max() >= 1.0:
                keep.append(i)
        before = None
        for i in keep:
            x, y = map(float, points[i])
            for pen, fill in zip(pens, (255, int(progress[i]))):
                if before is not None:
                    pen.line([before, (x, y)], fill=fill, width=line)
                pen.ellipse((x - r, y - r, x + r, y + r), fill=fill)
            before = (x, y)
    ink = np.asarray(ink.resize((wide, HEIGHT), Image.Resampling.BOX))
    order = np.asarray(order).reshape(HEIGHT, ss, wide, ss).max(axis=(1, 3))
    order = np.where(ink > 0, np.maximum(order, 1), 0)
    return np.stack([ink, order]).astype(np.float32) / 255, int(min(wide, max(16, used)))


# ------------------------------------------------------------------------ model

def log_softmax(x):
    x = x.astype(np.float64)
    x = x - x.max(axis=-1, keepdims=True)
    return x - np.log(np.exp(x).sum(axis=-1, keepdims=True))


def join(tokens):
    out, before = '', ''
    for token in tokens:
        if re.fullmatch(r'\\[A-Za-z]+', before) and token[:1].isalpha():
            out += ' '
        out += token
        before = token
    return out


def named(tokens):
    """(token, sureness) pairs with functions spelled out in letters (c, o, s) as one command."""
    out = []
    for token in tokens:
        out.append(token)
        for name in FUNCTIONS:
            last = out[-len(name):]
            if ''.join(t for t, _ in last) == name and all(len(t) == 1 for t, _ in last):
                out[-len(name):] = [('\\' + name, min(p for _, p in last))]
    return out


def balanced(tokens):
    depth, environments = 0, 0
    for token in tokens:
        depth += (token == '{') - (token == '}')
        environments += (token == r'\begin') - (token == r'\end')
        if depth < 0 or environments < 0:
            return False
    return depth == 0 and environments == 0


def stack(found):
    """Lines of working as one aligned block, lined up at each line's first relation."""
    if len(found) == 1:
        return found[0]
    marks = []
    for line in found:
        depth, mark = 0, None
        for k, (token, _) in enumerate(line['tokens']):
            depth += (token == '{') - (token == '}')
            if depth == 0 and token in RELATIONS:
                mark = k
                break
        marks.append(mark)
    tokens = [(r'\begin{aligned}', 1.0)]
    for i, (line, mark) in enumerate(zip(found, marks)):
        body = list(line['tokens'])
        if any(m is not None for m in marks):
            body.insert(mark or 0, ('&', 1.0))
        tokens += ([(r'\\', 1.0)] if i else []) + body
    tokens.append((r'\end{aligned}', 1.0))
    return {'latex': join(t for t, _ in tokens), 'confidence': min(line['confidence'] for line in found), 'others': [], 'tokens': tokens}


def unsure(tokens, below=UNSURE):
    """Where the joined LaTeX holds symbols the model is not sure of, as [start, end] pairs."""
    spans, done = [], []
    for token, sure in tokens:
        start = len(join([*done, token])) - len(token)
        done.append(token)
        if sure < below and token not in LAYOUT:
            spans.append([start, start + len(token)])
    return spans


class Reader:
    """`strokes([[(x, y), ...], ...])` gives {'latex', 'confidence', 'others', 'tokens'}.

    `confidence` is the model's own estimate for the least sure symbol, 0 to 1. `others` are its
    next readings, best first, and `tokens` holds every symbol with its estimate.
    """

    def __init__(self, bundle, threads=2):
        import onnxruntime as ort
        ort.disable_telemetry_events()
        bundle = Path(bundle)
        manifest = json.loads((bundle / 'manifest.json').read_text(encoding='utf-8'))
        if manifest['format'] != 'inktex-onnx-v3':
            raise ValueError(f"unknown bundle format {manifest['format']!r}")
        options = ort.SessionOptions()
        options.intra_op_num_threads, options.inter_op_num_threads = threads, 1
        options.enable_cpu_mem_arena = False
        files = next(iter(manifest['files'].values()))
        self.sessions = {name: ort.InferenceSession(str(bundle / files[name]['file']), options, providers=['CPUExecutionProvider'])
                         for name in ('encoder', 'decoder_step')}
        self.config, self.vocabulary = manifest['model_config'], manifest['tokenizer']['tokens']
        self.layers = self.config['decoder_layers']
        kinds = {i.name: i.type for i in self.sessions['decoder_step'].get_inputs()}
        self.cache_type = np.float16 if kinds['past_k_0'] == 'tensor(float16)' else np.float32

    def encode(self, image, width, ink):
        feed = {'images': image[None], 'image_widths': np.array([width], np.int64),
                'writer_style': np.zeros((1, self.config['style_dim']), np.float32)}
        feed.update(ink or {
            'chunk_points': np.zeros((1, 1, CHUNK, 20), np.float32), 'chunk_point_mask': np.ones((1, 1, CHUNK), bool),
            'chunk_meta': np.zeros((1, 1, 10), np.float32), 'chunk_mask': np.ones((1, 1), bool)})
        session = self.sessions['encoder']
        out = dict(zip((o.name for o in session.get_outputs()), session.run(None, feed)))
        out.pop('memory')
        return out

    def step(self, tokens, position, cache, encoded):
        """Log probabilities [rows, tokens, vocabulary] after `tokens` [rows, tokens], and the grown cache."""
        if cache is None:
            heads = self.config['decoder_heads']
            empty = np.zeros((len(tokens), heads, 0, self.config['d_model'] // heads), self.cache_type)
            cache = [empty] * (2 * self.layers)
        names = [f'past_{kind}_{i}' for kind in 'kv' for i in range(self.layers)]
        logits, *cache = self.sessions['decoder_step'].run(None, {
            'token_ids': np.asarray(tokens, np.int64), 'position': np.array([position], np.int64), **dict(zip(names, cache)), **encoded})
        return log_softmax(logits), cache

    def beams(self, encoded, most):
        scores, rows, done, cache = np.zeros(1), [[]], [False], None
        for position in range(most):
            last = [[row[-1] if row else BOS_L2R] for row in rows]
            logp, cache = self.step([[PAD if d else t for t in l] for l, d in zip(last, done)], position, cache, encoded)
            logp = logp[:, -1]
            logp[:, [PAD, BOS_L2R, BOS_R2L, UNK]] = -1e9
            for i, d in enumerate(done):
                if d:
                    logp[i] = -1e9
                    logp[i, PAD] = 0.0
            total = scores[:, None] + logp
            lengths = np.array([len(row) + (not d) for row, d in zip(rows, done)])
            best = np.argsort(-(total / (lengths ** LENGTH_PENALTY)[:, None]).ravel(), kind='stable')[:BEAMS]
            parents, tokens = best // logp.shape[1], best % logp.shape[1]
            scores = total[parents, tokens]
            rows = [rows[p] if done[p] else [*rows[p], int(t)] for p, t in zip(parents, tokens)]
            done = [done[p] or t == EOS for p, t in zip(parents, tokens)]
            cache = [c[parents] for c in cache]
            if all(done):
                break
        return [row[:-1] for row, d in zip(rows, done) if d]

    def score(self, bodies, encoded, start):
        """Log probability of each token of each body, and of its end, read from `start`'s side."""
        longest = max(map(len, bodies)) + 1
        ids = np.full((len(bodies), longest), PAD)
        for i, body in enumerate(bodies):
            ids[i, :len(body) + 1] = [start, *body]
        logp, _ = self.step(ids, 0, None, encoded)
        return [logp[i, np.arange(len(body) + 1), [*body, EOS]] for i, body in enumerate(bodies)]

    def decode(self, encoded):
        bodies = self.beams(encoded, self.config['max_tokens'] - 1)
        bodies = [b for b in bodies if b and balanced([self.vocabulary[t] for t in b])]
        if not bodies:
            return NOTHING
        forward = self.score(bodies, encoded, BOS_L2R)
        backward = self.score([b[::-1] for b in bodies], encoded, BOS_R2L)
        chances = [(1 - ALPHA) * f.sum() + ALPHA * b.sum() for f, b in zip(forward, backward)]
        totals = [chance / len(f) ** LENGTH_PENALTY for chance, f in zip(chances, forward)]
        pick = int(np.argmax(totals))
        # A symbol is only as sure as the less sure of the two reading directions
        sure = np.exp(np.minimum(forward[pick][:-1], backward[pick][:-1][::-1]))
        tokens = named((self.vocabulary[t], float(p)) for t, p in zip(bodies[pick], sure))
        others = [join(t for t, _ in named((self.vocabulary[t], 1.0) for t in bodies[i])) for i in np.argsort(totals)[::-1]
                  if i != pick and chances[i] > chances[pick] - PLAUSIBLE]
        return {'latex': join(t for t, _ in tokens), 'confidence': float(sure.min()), 'others': others, 'tokens': tokens}

    def strokes(self, strokes, seconds=6):
        strokes = without_crossed_out(clean(strokes))
        if not strokes:
            return NOTHING
        parts = rows(strokes)
        return self.lines(self.formula(strokes), parts, lambda some: self.formula(sum(some, [])), seconds)

    def lines(self, whole, parts, read, seconds):
        """`whole`, or the lines of working in `parts` when those are what was written."""
        until = time.monotonic() + seconds
        if not 1 < len(parts) <= MOST_ROWS:
            return whole
        alone = [read([part]) for part in parts]

        def sureness(found, start, end):
            # A reading with far fewer symbols than its parts has skipped a line
            least = 0.7 * sum(len(line['tokens']) for line in alone[start:end])
            return found['confidence'] * (0.05 if len(found['tokens']) < least else 1)

        if sureness(whole, 0, len(parts)) >= 0.5:
            return whole
        # The model reads one formula. Several lines at once leave it unsure, while a formula with a
        # gap in it (a fraction, a limit) is surer whole than in pieces. So try every way to group
        # up to three neighbouring parts, and keep the surest.
        best = [(1.0, [])]
        for end in range(1, len(parts) + 1):
            options = []
            for start in range(max(0, end - 3) if time.monotonic() < until else end - 1, end):
                line = alone[start] if end - start == 1 else read(parts[start:end])
                options.append((best[start][0] * max(sureness(line, start, end), 1e-6) * 0.7, [*best[start][1], line]))
            best.append(max(options, key=lambda o: o[0]))
        lines = [line for line in best[-1][1] if line['latex']]
        return stack(lines) if len(lines) > 1 else whole

    def formula(self, strokes):
        image, width = draw(strokes)
        found = self.decode(self.encode(image, width, ink_features(strokes)))
        # Real writers need 1 to 2.3 strokes a symbol. Many more means that part of the ink was skipped
        symbols = sum(LETTERS.get(token, 0 if token in LAYOUT else 1) for token, _ in found['tokens'])
        if len(strokes) > 2.5 * symbols + 2:
            found['confidence'] *= 0.05
        return found
