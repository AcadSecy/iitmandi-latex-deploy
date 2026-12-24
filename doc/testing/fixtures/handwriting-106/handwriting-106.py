#!/usr/bin/env python3
"""Synthetic stroke cases for scoring live handwriting recognition (issue #106).

  build   Write cases.json next to this file.
  check   Validate cases.json (default). Exit 1 on any problem.
  body N  Print the recognizer request body for case id N.

The strokes are geometric stand-ins drawn from a tiny glyph table, sampled the way a pen, a
touch screen and a mouse would sample them. They are not human handwriting. Real recordings
from several devices must be added as further cases in the same format.

The request and response shapes match the handwriting-input module:
POST { strokes: [[{x, y}, ...], ...] } answers { latex, confidence }.
Matching reuses normalise() and UNSAFE from math-benchmark-131.py (issue #131).
Standard library only; TeX Live is not needed.
"""

import hashlib
import importlib.util
import json
import math
import random
import re
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
CASES = HERE / 'cases.json'

# Same limits as HandwritingController.mjs.
MAX_STROKES, MAX_POINTS, MAX_LATEX = 200, 20000, 2000

DEVICES = {
    'pen': {'sample_spacing_px': 1.5, 'jitter_px': 0.15},
    'touch': {'sample_spacing_px': 4.0, 'jitter_px': 0.8},
    'mouse': {'sample_spacing_px': 3.0, 'jitter_px': 0.4},
}
CATEGORIES = ('root', 'fraction', 'superscript', 'greek', 'multiline', 'correction')

S = 60.0  # full glyph height in px

# name: (height factor, strokes as waypoints in a unit box, y grows downwards)
GLYPHS = {
    '1': (1, [[(0.3, 0.2), (0.55, 0), (0.55, 1)]]),
    '2': (1, [[(0.1, 0.2), (0.3, 0.02), (0.7, 0.02), (0.9, 0.25), (0.7, 0.55), (0.1, 1), (0.95, 1)]]),
    '3': (1, [[(0.1, 0.1), (0.5, 0), (0.85, 0.25), (0.4, 0.5), (0.85, 0.75), (0.5, 1), (0.1, 0.9)]]),
    'x': (.5, [[(0, 0), (1, 1)], [(1, 0), (0, 1)]]),
    'y': (.5, [[(0, 0), (0.5, 1)], [(1, 0), (0.3, 1.6)]]),
    'a': (.5, [[(0.9, 0.1), (0.5, 0), (0.1, 0.3), (0.1, 0.8), (0.5, 1), (0.9, 0.8), (0.9, 0), (0.9, 1)]]),
    'b': (1, [[(0.1, 0), (0.1, 1)], [(0.1, 0.5), (0.5, 0.4), (0.9, 0.65), (0.5, 1), (0.1, 0.9)]]),
    'n': (.5, [[(0.1, 0), (0.1, 1)], [(0.1, 0.3), (0.5, 0), (0.9, 0.3), (0.9, 1)]]),
    'e': (.5, [[(0.1, 0.5), (0.9, 0.5), (0.8, 0.1), (0.5, 0), (0.1, 0.3), (0.1, 0.8), (0.5, 1), (0.9, 0.85)]]),
    'r': (.5, [[(0.1, 0), (0.1, 1)], [(0.1, 0.4), (0.5, 0), (0.9, 0.1)]]),
    '+': (.6, [[(0, 0.5), (1, 0.5)], [(0.5, 0), (0.5, 1)]]),
    '=': (.6, [[(0, 0.25), (1, 0.25)], [(0, 0.75), (1, 0.75)]]),
    '-': (.6, [[(0, 0.5), (1, 0.5)]]),
    'alpha': (.5, [[(0.9, 0.2), (0.6, 0), (0.2, 0.2), (0.1, 0.7), (0.4, 1), (0.8, 0.7), (0.95, 0), (0.9, 1)]]),
    'beta': (1, [[(0.1, 1.5), (0.1, 0.3), (0.4, 0), (0.8, 0.2), (0.45, 0.5), (0.9, 0.75), (0.5, 1), (0.1, 0.9)]]),
    'pi': (.5, [[(0, 0.1), (1, 0.1)], [(0.3, 0.1), (0.25, 1)], [(0.7, 0.1), (0.75, 1)]]),
    'theta': (1, [[(0.5, 0), (0.85, 0.2), (0.9, 0.5), (0.85, 0.8), (0.5, 1), (0.15, 0.8), (0.1, 0.5),
                   (0.15, 0.2), (0.5, 0)], [(0.25, 0.5), (0.75, 0.5)]]),
}


def put(name, x, base, size=S):
    """Waypoint strokes for one glyph with its left edge at x and baseline at base; returns (strokes, width)."""
    factor, strokes = GLYPHS[name]
    height, width = factor * size, (0.5 if name in '+=-' else 0.6) * size
    top = base - height
    return [[(x + u * width, top + v * height) for u, v in stroke] for stroke in strokes], width


def row(names, x, base, size=S, gap=0.25):
    """Place glyphs left to right. Returns (strokes, right edge)."""
    out = []
    for name in names:
        strokes, width = put(name, x, base, size)
        out += strokes
        x += width + gap * size * 0.5
    return out, x


def width_of(names, size=S, gap=0.25):
    return row(names, 0, 0, size, gap)[1]


def radical(x, base, w, h=S):
    return [(x, base - .45 * h), (x + .1 * h, base - .5 * h), (x + .25 * h, base + .05 * h),
            (x + .4 * h, base - h), (x + .4 * h + w, base - h)]


def fraction(top, bottom, x, mid, bar=True):
    """Numerator over denominator around the line y = mid; the bar is left out for a plain stack."""
    w = max(width_of(top), width_of(bottom)) + 12
    strokes = [[(x, mid), (x + w, mid)]] if bar else []
    t, _ = row(top, x + (w - width_of(top)) / 2, mid - 10)
    b, _ = row(bottom, x + (w - width_of(bottom)) / 2, mid + 10 + S)
    return strokes + t + b


def scribble(x, y, w, h):
    """A zigzag that scores out the box at (x, y)."""
    return [(x + (i % 2) * w, y + h * i / 6) for i in range(7)]


BASE = 200.0


def case_root_x():
    s, _ = row(['x'], 70, BASE)
    return [radical(20, BASE, 50)] + s


def case_root_sum():
    names = ['x', '+', '1']
    s, _ = row(names, 70, BASE)
    return [radical(20, BASE, width_of(names) + 6)] + s


def case_root_cube():
    s, _ = row(['x'], 90, BASE)
    small, _ = put('3', 22, BASE - 40, S * .4)
    return small + [radical(40, BASE, 50)] + s


def case_frac(top, bottom):
    return lambda: fraction(top, bottom, 30, BASE - 30)


def case_sup(names, sup, sub=False):
    def build():
        s, x = row(names, 30, BASE)
        raised, _ = row(sup, x, BASE + (.15 if sub else -.5) * S, S * .6)
        return s + raised
    return build


def case_row(names, size=S):
    return lambda: row(names, 30, BASE, size)[0]


def case_aligned():
    first, _ = row(['a', '=', '1'], 30, BASE)
    second, _ = row(['b', '=', '2'], 30, BASE + 1.5 * S)
    return first + second


def case_scratch_out():
    head, x = row(['x', '+'], 30, BASE)
    two, width = put('2', x, BASE)
    x2 = x + width
    tail, _ = row(['3'], x2 + 14, BASE)
    return head + two + [scribble(x - 4, BASE - S, x2 - x + 8, S)] + tail


def case_strike_term():
    head, x = row(['x', '=', '2'], 30, BASE)
    term, x2 = row(['+', '1'], x, BASE)
    return head + term + [[(x - 6, BASE - S / 3), (x2 + 6, BASE - S / 3)]]


# id, category, devices, description, expected, accepted alternatives, forbidden tokens, builder
BASES = [
    ('root-x', 'root', ('pen', 'touch'), 'square root of one letter', r'\sqrt{x}', [], [], case_root_x),
    ('root-sum', 'root', ('pen', 'mouse'), 'radical over a sum', r'\sqrt{x + 1}', [], [], case_root_sum),
    ('root-cube', 'root', ('pen',), 'cube root with an index', r'\sqrt[3]{x}', [], [], case_root_cube),
    ('frac-1-2', 'fraction', ('pen', 'touch', 'mouse'), 'one half', r'\frac{1}{2}', [], [],
     case_frac(['1'], ['2'])),
    ('frac-a-b', 'fraction', ('pen', 'touch'), 'fraction of two letters', r'\frac{a}{b}', [], [],
     case_frac(['a'], ['b'])),
    ('frac-sum-2', 'fraction', ('pen',), 'sum over a number; the bar is drawn',
     r'\frac{x + 1}{2}', [], [], case_frac(['x', '+', '1'], ['2'])),
    ('sup-x2', 'superscript', ('pen', 'touch', 'mouse'), 'raised small 2', r'x^2', [], [],
     case_sup(['x'], ['2'])),
    ('sup-x12', 'superscript', ('pen',), 'two-glyph exponent needs braces', r'x^{12}', [], [],
     case_sup(['x'], ['1', '2'])),
    ('sub-x2', 'superscript', ('pen', 'touch'), 'lowered small 2', r'x_2', [], [],
     case_sup(['x'], ['2'], sub=True)),
    ('sup-e-x', 'superscript', ('pen',), 'e to the x', r'e^x', [], [], case_sup(['e'], ['x'])),
    ('plain-x2', 'superscript', ('pen',), 'a same-size 2 on the baseline is not an exponent',
     r'x2', [], [], case_row(['x', '2'])),
    ('greek-alpha-beta', 'greek', ('pen', 'touch'), 'alpha plus beta', r'\alpha + \beta', [], [],
     case_row(['alpha', '+', 'beta'])),
    ('greek-pi-r2', 'greek', ('pen',), 'pi r squared', r'\pi r^2', [], [],
     lambda: case_sup(['pi', 'r'], ['2'])()),
    ('greek-theta', 'greek', ('pen', 'mouse'), 'theta equals two pi', r'\theta = 2 \pi', [], [],
     case_row(['theta', '=', '2', 'pi'])),
    ('stack-sum-2', 'multiline', ('pen',), 'same ink as frac-sum-2 without the bar: two lines',
     r'\begin{aligned} x + 1 \\ 2 \end{aligned}',
     [r'\begin{gathered} x + 1 \\ 2 \end{gathered}', r'x + 1 \\ 2'], [],
     lambda: fraction(['x', '+', '1'], ['2'], 30, BASE - 30, bar=False)),
    ('aligned-two-rows', 'multiline', ('pen', 'touch'), 'two equations, one under the other',
     r'\begin{aligned} a &= 1 \\ b &= 2 \end{aligned}',
     [r'\begin{aligned} a = 1 \\ b = 2 \end{aligned}', r'\begin{gathered} a = 1 \\ b = 2 \end{gathered}',
      r'a = 1 \\ b = 2'], [], case_aligned),
    ('fix-scratch-out', 'correction', ('pen', 'touch'), 'a 2 is scored out and a 3 written after it',
     r'x + 3', [], ['2'], case_scratch_out),
    ('fix-strike-term', 'correction', ('pen',), 'a struck-through term must be left out',
     r'x = 2', [], ['+', '1'], case_strike_term),
]
# Cases that share ink but differ in the answer, so a recogniser must read the layout.
AMBIGUOUS = {
    'frac-sum-2-pen': ['stack-sum-2-pen'], 'stack-sum-2-pen': ['frac-sum-2-pen'],
    'sup-x2-pen': ['plain-x2-pen', 'sub-x2-pen'], 'sub-x2-pen': ['sup-x2-pen', 'plain-x2-pen'],
    'plain-x2-pen': ['sup-x2-pen', 'sub-x2-pen'],
}

MATCHING = {
    'rules': [
        'normalised: normalise() of the answer equals normalise() of expected_latex or of any accept entry. '
        'It ignores spacing commands, \\left and \\right sizing, \\dfrac for \\frac, and braces round a '
        'single token; it keeps token order and every exponent, index and brace group.',
        'rendered: where TeX Live is present, typeset the answer and expected_latex and compare the '
        'bitmaps (math-benchmark-131.py run --render). This decides over normalised when they disagree.',
        'forbid: no token of a correction case may appear in the normalised answer.',
        'safe: the answer must not match UNSAFE in math-benchmark-131.py and must be 1 to %d characters.' % MAX_LATEX,
        'confidence: recorded, never scored.',
        'supported: a category is supported when its match rate is at least 0.95 and the warm p90 '
        'latency is at most 3 s (issue #131).',
    ],
    'min_match_rate': 0.95,
    'max_warm_p90_s': 3,
}


def rng_for(case_id):
    return random.Random(int(hashlib.sha256(case_id.encode()).hexdigest()[:12], 16))


def sample(waypoints, device, rng):
    """Resample a waypoint polyline at the device's spacing, then jitter every point."""
    spacing, jitter = device['sample_spacing_px'], device['jitter_px']
    points = []
    for (x0, y0), (x1, y1) in zip(waypoints, waypoints[1:]):
        steps = max(1, round(math.hypot(x1 - x0, y1 - y0) / spacing))
        points += [(x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps) for i in range(steps)]
    points.append(waypoints[-1])
    return [{'x': round(x + rng.gauss(0, jitter), 1), 'y': round(y + rng.gauss(0, jitter), 1)} for x, y in points]


def build_cases():
    cases = []
    for base, category, devices, description, expected, accept, forbid, builder in BASES:
        for name in devices:
            case_id = f'{base}-{name}'
            rng = rng_for(case_id)
            dx, dy = rng.uniform(0, 40), rng.uniform(0, 40)
            strokes = [sample([(x + dx, y + dy) for x, y in s], DEVICES[name], rng) for s in builder()]
            case = {
                'id': case_id, 'category': category, 'device': {'name': name, **DEVICES[name]},
                'description': description, 'expected_latex': expected, 'accept': accept,
                'forbid': forbid, 'ambiguous_with': AMBIGUOUS.get(case_id, []), 'strokes': strokes,
            }
            if category == 'correction':
                case['correction'] = 'scratch-out' if 'scratch' in base else 'strike-through'
            cases.append(case)
    return cases


def dumps(doc):
    """JSON with one stroke per line, so a diff of a changed case stays readable."""
    holder = []
    for case in doc['cases']:
        holder.append(case['strokes'])
        case['strokes'] = f'@@{len(holder) - 1}@@'
    text = json.dumps(doc, indent=1, ensure_ascii=False)
    for i, strokes in enumerate(holder):
        lines = ',\n   '.join(json.dumps(s, separators=(',', ':')) for s in strokes)
        text = text.replace(json.dumps(f'@@{i}@@'), '[\n   ' + lines + '\n  ]')
    return text + '\n'


def document():
    return {
        'version': 1,
        'provenance': 'synthetic: generated by handwriting-106.py from geometric glyph stand-ins; '
                      'not human handwriting',
        'request': 'POST { strokes: [[{x, y}, ...], ...] } answers { latex, confidence }; y grows downwards',
        'limits': {'max_strokes': MAX_STROKES, 'max_points': MAX_POINTS, 'max_latex_length': MAX_LATEX},
        'categories': list(CATEGORIES),
        'matching': MATCHING,
        'cases': build_cases(),
    }


# ---------------------------------------------------------------- scoring and validation

def load_131():
    spec = importlib.util.spec_from_file_location('mathbenchmark', HERE.parent / 'math-benchmark-131.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def match(bench, case, answer):
    """Rules normalised, forbid and safe. Returns (ok, reason)."""
    if not 0 < len(answer) <= MAX_LATEX:
        return False, 'length'
    if bench.UNSAFE.search(answer):
        return False, 'unsafe'
    got = bench.normalise(answer)
    if any(token in got for token in case['forbid']):
        return False, 'forbidden token'
    if any(got == bench.normalise(want) for want in [case['expected_latex'], *case['accept']]):
        return True, 'match'
    return False, 'differs'


def valid_strokes(strokes):
    """The controller's isValidStrokes()."""
    if not isinstance(strokes, list) or not 0 < len(strokes) <= MAX_STROKES:
        return False
    total = 0
    for stroke in strokes:
        if not isinstance(stroke, list) or not stroke:
            return False
        total += len(stroke)
        if total > MAX_POINTS:
            return False
        for p in stroke:
            if not all(isinstance(p.get(k), (int, float)) and math.isfinite(p[k]) for k in ('x', 'y')):
                return False
    return True


def check():
    bench = load_131()
    problems = []
    try:
        doc = json.loads(CASES.read_text(encoding='utf-8'))
    except (OSError, ValueError) as err:
        return [f'cannot read {CASES.name}: {err}']
    if CASES.read_text(encoding='utf-8') != dumps(document()):
        problems.append('cases.json differs from what `build` writes; run build or revert the edit')
    cases = doc.get('cases', [])
    ids = [c['id'] for c in cases]
    if len(set(ids)) != len(ids):
        problems.append('duplicate case ids')
    for category in CATEGORIES:
        if not any(c['category'] == category for c in cases):
            problems.append(f'no case in category {category}')
    if len({c['device']['name'] for c in cases}) < 3:
        problems.append('fewer than 3 devices')
    for c in cases:
        cid = c['id']
        if not valid_strokes(c['strokes']):
            problems.append(f'{cid}: strokes rejected by the controller rules')
        for key in ('expected_latex', *c['accept']):
            text = c['expected_latex'] if key == 'expected_latex' else key
            if not bench.normalise(text) or bench.UNSAFE.search(text) or len(text) > MAX_LATEX:
                problems.append(f'{cid}: unusable LaTeX {text!r}')
        for other in c['ambiguous_with']:
            peer = next((p for p in cases if p['id'] == other), None)
            if not peer or bench.normalise(peer['expected_latex']) == bench.normalise(c['expected_latex']):
                problems.append(f'{cid}: ambiguous_with {other} is missing or has the same answer')
        if c['category'] == 'correction':
            if not c['forbid'] or not c.get('correction'):
                problems.append(f'{cid}: correction case needs forbid and correction')
            if any(t in bench.normalise(c['expected_latex']) for t in c['forbid']):
                problems.append(f'{cid}: expected answer holds a forbidden token')
        # the matcher itself
        ok = match(bench, c, c['expected_latex'])[0] and all(match(bench, c, a)[0] for a in c['accept'])
        if not ok:
            problems.append(f'{cid}: expected or accepted answer does not match itself')
        if match(bench, c, '')[0] or match(bench, c, r'\input{/etc/passwd}')[0]:
            problems.append(f'{cid}: matcher accepts an empty or unsafe answer')
        if match(bench, c, c['expected_latex'] + ' + 7')[0]:
            problems.append(f'{cid}: matcher accepts a changed answer')
        for token in c['forbid']:
            if match(bench, c, c['expected_latex'] + ' ' + token)[0]:
                problems.append(f'{cid}: matcher accepts forbidden token {token}')
    return problems


def main(argv):
    command = argv[1] if len(argv) > 1 else 'check'
    if command == 'build':
        CASES.write_text(dumps(document()), encoding='utf-8')
        print(f'wrote {CASES.name}')
        return 0
    if command == 'body':
        case = next(c for c in json.loads(CASES.read_text(encoding='utf-8'))['cases'] if c['id'] == argv[2])
        print(json.dumps({'strokes': case['strokes']}))
        return 0
    problems = check()
    cases = json.loads(CASES.read_text(encoding='utf-8'))['cases'] if not problems else []
    for problem in problems:
        print('FAIL', problem)
    if not problems:
        by_cat = {c: sum(x['category'] == c for x in cases) for c in CATEGORIES}
        points = sum(len(s) for c in cases for s in c['strokes'])
        print(f'OK {len(cases)} cases, {points} points, by category {by_cat}')
    return 1 if problems else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
