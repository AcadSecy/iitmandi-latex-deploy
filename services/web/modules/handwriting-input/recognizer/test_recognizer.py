#!/usr/bin/env python3
"""Tests of the handwriting reader and its service. Needs numpy and Pillow.

With HANDWRITING_MODEL set to a model directory (and onnxruntime installed) the drawn cases of
doc/testing/fixtures/handwriting-106 are read too.
"""
import base64
import importlib.util
import json
import math
import os
import sys
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import numpy as np  # noqa: E402

import ink_reader  # noqa: E402
import picture_reader  # noqa: E402
import server  # noqa: E402

FIXTURES = HERE.parents[4] / 'doc/testing/fixtures'


def line(x0, y0, x1, y1, steps=20):
    return np.linspace((x0, y0), (x1, y1), steps)


def plus(x, y, size=20):
    return [line(x, y + size / 2, x + size, y + size / 2), line(x + size / 2, y, x + size / 2, y + size)]


def zigzag(x, y, wide, high):
    corners = [(x + (i % 2) * wide, y + high * i / 6) for i in range(7)]
    return np.concatenate([line(*a, *b) for a, b in zip(corners, corners[1:])])


def one(x, y, high=40):
    return [line(x, y, x, y + high)]


class CrossedOut(unittest.TestCase):
    def left(self, strokes):
        kept = ink_reader.without_crossed_out(strokes)
        return [next(i for i, s in enumerate(strokes) if s is k) for k in kept]

    def test_a_scribble_takes_what_it_covers_and_itself(self):
        strokes = [*plus(0, 10), *one(60, 0), zigzag(50, 0, 24, 40), *one(100, 0)]
        self.assertEqual(self.left(strokes), [0, 1, 4])

    def test_a_long_line_takes_the_term_it_runs_through(self):
        strokes = [*one(0, 0), *plus(40, 10), *one(90, 0), line(34, 21, 100, 22)]
        self.assertEqual(self.left(strokes), [0])

    def test_bars_that_belong_to_symbols_stay(self):
        fraction = [*one(20, 0), *one(40, 0), *one(60, 0), line(10, 50, 70, 50), *one(40, 60)]
        letter_h = [line(0, 0, 0, 40), line(25, 0, 25, 40), line(0, 20, 25, 20)]
        overline = [*one(20, 10), *one(40, 10), *one(60, 10), line(10, 2, 70, 2)]
        for strokes in (fraction, letter_h, overline, plus(0, 0)):
            self.assertEqual(self.left(strokes), list(range(len(strokes))))


class Rows(unittest.TestCase):
    def test_a_clear_gap_parts_lines_and_keeps_writing_order(self):
        strokes = [*plus(0, 0, 40), *plus(0, 80, 40), *one(60, 0), *one(60, 80)]
        parts = ink_reader.rows(strokes)
        self.assertEqual([[next(i for i, s in enumerate(strokes) if s is p) for p in part] for part in parts],
                         [[0, 1, 4], [2, 3, 5]])

    def test_lines_are_aligned_at_their_first_relation(self):
        def read(*tokens):
            return {'latex': ''.join(tokens), 'confidence': 0.9, 'tokens': [(t, 0.9) for t in tokens]}
        both = ink_reader.stack([read('a', '=', '1'), read(r'\frac', '{', '=', '}', '{', 'b', '}', '=', '2')])
        self.assertEqual(both['latex'], r'\begin{aligned}a&=1\\\frac{=}{b}&=2\end{aligned}')
        plain = ink_reader.stack([read('x'), read('y')])
        self.assertEqual(plain['latex'], r'\begin{aligned}x\\y\end{aligned}')


class FakeModel(ink_reader.Reader):
    """Stands in for the model: `answers` maps the number of strokes shown to (latex, confidence)."""

    def __init__(self, answers):
        self.answers, self.asked = answers, []

    def formula(self, strokes):
        self.asked.append(len(strokes))
        latex, confidence = self.answers.get(len(strokes), ('', 0.0))
        return {'latex': latex, 'confidence': confidence, 'others': [], 'tokens': [(t, confidence) for t in latex]}


class Lines(unittest.TestCase):
    two_lines = [s.tolist() for s in [*plus(0, 0, 40), *one(60, 0), *plus(0, 100, 40), *one(60, 100), *one(80, 100)]]

    def test_an_unsure_whole_is_read_line_by_line(self):
        found = FakeModel({7: ('zz', 0.01), 3: ('ab', 0.9), 4: ('cde', 0.9)}).strokes(self.two_lines)
        self.assertEqual(found['latex'], r'\begin{aligned}ab\\cde\end{aligned}')

    def test_a_sure_whole_stays_one_formula(self):
        found = FakeModel({7: ('abcde', 0.9), 3: ('ab', 0.9), 4: ('cde', 0.9)}).strokes(self.two_lines)
        self.assertEqual(found['latex'], 'abcde')

    def test_a_whole_that_skips_a_line_is_not_trusted(self):
        found = FakeModel({7: ('cde', 0.99), 3: ('abf', 0.8), 4: ('cde', 0.8)}).strokes(self.two_lines)
        self.assertEqual(found['latex'], r'\begin{aligned}abf\\cde\end{aligned}')

    def test_no_time_left_means_no_more_grouping(self):
        model = FakeModel({7: ('zz', 0.01), 3: ('ab', 0.9), 4: ('cde', 0.9)})
        model.strokes(self.two_lines, seconds=0)
        self.assertEqual(model.asked, [7, 3, 4])

    def test_nothing_written(self):
        self.assertEqual(FakeModel({}).strokes([[(math.nan, 1)]])['latex'], '')


class Unsure(unittest.TestCase):
    def test_marks_the_doubtful_symbols_in_the_joined_latex(self):
        tokens = [(r'\alpha', 0.99), ('x', 0.4), ('^', 0.1), ('{', 0.1), (r'\beta', 0.5), ('}', 0.9)]
        latex = ink_reader.join(t for t, _ in tokens)
        self.assertEqual(latex, r'\alpha x^{\beta}')
        self.assertEqual([latex[a:b] for a, b in ink_reader.unsure(tokens)], ['x', r'\beta'])


class Named(unittest.TestCase):
    def test_a_function_spelled_in_letters_is_its_command(self):
        tokens = ink_reader.named(zip(['2', 'c', 'o', 's', 'x', 's', 'i'], [0.9, 0.8, 0.6, 0.7, 0.9, 0.9, 0.9]))
        self.assertEqual(tokens, [('2', 0.9), (r'\cos', 0.6), ('x', 0.9), ('s', 0.9), ('i', 0.9)])


class Pictures(unittest.TestCase):
    def test_dark_and_light_paper_give_the_same_ink(self):
        gray = np.full((80, 160), 230.0)
        gray[38:42, 20:140] = 30
        dark = picture_reader.ink_of(255 - gray)
        self.assertGreater(picture_reader.ink_of(gray)[40, 80], 0.9)
        self.assertTrue(np.allclose(picture_reader.ink_of(gray), dark, atol=0.05))

    def ruled(self):
        gray = np.full((300, 600), 235.0)
        for y in range(40, 300, 60):
            for x in range(600):
                gray[round(y + x * 0.01), x] = 150
        return gray

    def test_ruled_lines_go_and_the_writing_on_them_stays(self):
        gray = self.ruled()
        gray[95:180, 300:306] = 30
        ink = picture_reader.without_rules(picture_reader.ink_of(gray))
        self.assertGreater((ink[97:178, 301:305] > 0.5).mean(), 0.95)
        ink[90:185, 294:312] = 0
        self.assertLess((ink > 0.3).mean(), 0.002)

    def test_a_fraction_bar_is_no_ruled_line(self):
        gray = np.full((120, 300), 235.0)
        gray[58:62, 30:270] = 30
        ink = picture_reader.ink_of(gray)
        self.assertTrue(np.array_equal(picture_reader.without_rules(ink), ink))

    def test_a_close_crop_keeps_its_fraction_bar_and_loses_a_faint_rule(self):
        for bar, stays in ((30, True), (175, False)):
            gray = np.full((120, 300), 235.0)
            gray[58:61] = bar
            for top in (15, 80):
                gray[top:top + 30, 140:145] = gray[top + 13:top + 17, 125:160] = 30
            ink = picture_reader.without_rules(picture_reader.ink_of(gray))
            self.assertEqual((ink[58:61, 10:100] > 0.2).mean() > 0.9, stays)

    def test_lines_of_working_are_cut_apart(self):
        ink = np.zeros((300, 400))
        for top in (20, 130, 240):
            for x in range(40, 360, 40):
                ink[top:top + 40, x:x + 5] = 1
        self.assertEqual([p.shape[0] for p in picture_reader.picture_rows(ink)], [94, 110, 96])

    def test_an_empty_picture_has_no_ink(self):
        self.assertIsNone(picture_reader.ink_of(np.full((60, 60), 240.0)))


class Service(unittest.TestCase):
    def setUp(self):
        self.read = lambda kind, ink: {'latex': f'{kind} {len(ink)}'}
        self.http = ThreadingHTTPServer(('127.0.0.1', 0), server.make_handler(lambda *a: self.read(*a)))
        threading.Thread(target=self.http.serve_forever, daemon=True).start()
        self.url = f'http://127.0.0.1:{self.http.server_port}/'

    def tearDown(self):
        self.http.shutdown()
        self.http.server_close()

    def post(self, body):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        try:
            with urllib.request.urlopen(urllib.request.Request(self.url, data), timeout=10) as answer:
                return answer.status, json.load(answer)
        except urllib.error.HTTPError as error:
            with error:
                return error.code, json.load(error)

    def test_answers_a_drawing(self):
        self.assertEqual(self.post({'strokes': [[{'x': 1, 'y': 2}]]}), (200, {'latex': 'strokes 1'}))

    def test_answers_a_picture(self):
        pixels = base64.b64encode(bytes(range(200))).decode()
        seen = []
        self.read = lambda kind, ink: seen.append((kind, ink)) or {}
        self.assertEqual(self.post({'picture': {'width': 20, 'height': 10, 'pixels': pixels}})[0], 200)
        self.assertEqual(seen, [('picture', (20, 10, bytes(range(200))))])

    def test_refuses_what_is_not_a_drawing(self):
        point = {'x': 1, 'y': 2}
        for body in (b'{', b'[]', {'strokes': []}, {'strokes': [[]]}, {'strokes': [[{'x': True, 'y': 1}]]},
                     b'{"strokes": [[{"x": NaN, "y": 1}]]}', {'strokes': [[{'x': 1e9, 'y': 1}]]},
                     {'strokes': [[point]] * 201}, {'strokes': [[point] * 20001]}, b'[' * 100000,
                     {'picture': None}, {'picture': {'width': 20, 'height': 10, 'pixels': 'AAAA'}},
                     {'picture': {'width': 20, 'height': 10, 'pixels': '*' * 268}},
                     {'picture': {'width': 4000, 'height': 4000, 'pixels': ''}}, {'picture': {'width': 2.0, 'height': 10, 'pixels': ''}},
                     {'strokes': [[point]], 'picture': {'width': 20, 'height': 10, 'pixels': base64.b64encode(bytes(200)).decode()}}):
            self.assertEqual(self.post(body)[0], 400)

    def test_one_failed_drawing_does_not_stop_the_service(self):
        works, self.read = self.read, lambda kind, ink: 1 / 0
        with open(os.devnull, 'w') as quiet:
            stderr, sys.stderr = sys.stderr, quiet
            try:
                self.assertEqual(self.post({'strokes': [[{'x': 1, 'y': 2}]]})[0], 500)
            finally:
                sys.stderr = stderr
        self.read = works
        self.assertEqual(self.post({'strokes': [[{'x': 1, 'y': 2}]]})[0], 200)


@unittest.skipUnless(os.environ.get('HANDWRITING_MODEL'), 'HANDWRITING_MODEL is not set')
class DrawnCases(unittest.TestCase):
    def test_reads_most_of_the_drawn_cases(self):
        def load(path):
            spec = importlib.util.spec_from_file_location(path.stem.replace('-', '_'), path)
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
            return module
        cases = load(FIXTURES / 'handwriting-106/handwriting-106.py')
        bench = load(FIXTURES / 'math-benchmark-131.py')
        reader = ink_reader.Reader(os.environ['HANDWRITING_MODEL'])
        document = json.loads((FIXTURES / 'handwriting-106/cases.json').read_text(encoding='utf-8'))
        wrong = []
        for case in document['cases']:
            latex = reader.strokes([[(p['x'], p['y']) for p in stroke] for stroke in case['strokes']])['latex']
            if not cases.match(bench, case, latex)[0]:
                wrong.append(f"{case['id']}: {latex}")
        self.assertLessEqual(len(wrong), 4, wrong)


if __name__ == '__main__':
    unittest.main()
