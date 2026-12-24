#!/usr/bin/env python3
"""Tests of the reader for handwritten pages. Needs numpy and Pillow.

With HANDWRITING_HOME set to what handwriting-input/recognizer/install.sh made, the models are tried too.
"""
import gzip
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import numpy as np  # noqa: E402
from PIL import Image, ImageDraw, ImageFont  # noqa: E402

import handwriting  # noqa: E402

COMMON = {'given': -3.6, 'open': -3.5, 'sets': -4.0, 'the': -1.3, 'is': -2.0, 'when': -2.7}


class Lines(unittest.TestCase):
    def test_a_mask_falls_into_its_connected_parts(self):
        mask = np.array([[1, 0, 1, 0, 0], [1, 1, 1, 0, 1], [0, 0, 0, 0, 1]], bool)
        parts = sorted(int((part[:, 2] - part[:, 1]).sum()) for part in handwriting.blobs(mask))
        self.assertEqual(parts, [2, 5])

    def test_a_sloping_line_is_cut_out_level(self):
        picture = Image.new('L', (400, 200), 255)
        ImageDraw.Draw(picture).line((50, 60, 350, 120), fill=0, width=9)
        with tempfile.TemporaryDirectory() as folder:
            picture.save(f'{folder}/page.pgm')
            page = handwriting.Page(f'{folder}/page.pgm')
        ys, xs = np.nonzero(np.asarray(picture) < 128)
        cut = handwriting.Line(xs.astype(float), ys.astype(float)).cut(page)
        dark = np.flatnonzero((cut < 128).any(axis=1))
        self.assertLess(np.ptp(dark), 14)
        self.assertGreater((cut < 128).any(axis=0).sum(), 290)


class Words(unittest.TestCase):
    def reader(self):
        words = handwriting.Words.__new__(handwriting.Words)
        words.symbols = ['', *'abcdefghijklmnopqrstuvwxyz', ' ']
        words.places = {s: i for i, s in enumerate(words.symbols)}
        words.common = COMMON
        lengths = {}
        for word in COMMON:
            lengths.setdefault(len(word), []).append(word)
        words.sorted = {n: (w, np.array([list(x.encode()) for x in w], np.uint8)) for n, w in lengths.items()}
        return words

    def columns(self, words, text, doubt):
        """One column for each letter, where `doubt` gives another letter 45% of the chance."""
        chance = np.full((2 * len(text), len(words.symbols)), 1e-4)
        for i, letter in enumerate(text):
            chance[2 * i, words.places[letter]] = 0.5 if i in doubt else 0.9
            chance[2 * i + 1, 0] = 0.9
            if i in doubt:
                chance[2 * i, words.places[doubt[i]]] = 0.45
        return np.log(chance)

    def test_a_commoner_word_wins_when_the_shape_allows_it(self):
        words = self.reader()
        self.assertEqual(words.better('ohen', self.columns(words, 'ohen', {1: 'p'}))[0], 'open')

    def test_a_clear_word_that_is_not_listed_stays(self):
        words = self.reader()
        self.assertEqual(words.better('zqxj', self.columns(words, 'zqxj', {}))[0], 'zqxj')

    def test_the_words_near_one_are_found(self):
        self.assertEqual(sorted(self.reader().near('ohen', 1)), ['open', 'when'])
        self.assertEqual(sorted(self.reader().near('ohen', 2)), ['open', 'the', 'when'])

    def test_reads_the_list_of_common_words(self):
        # msgpack: [{"format": "cB"}, [], ["the"], ["is", "naïve"]]
        data = b'\x94\x81\xa6format\xa2cB' + b'\x90' + b'\x91\xa3the' + b'\x92\xa2is\xa6na\xc3\xafve'
        with tempfile.TemporaryDirectory() as folder:
            Path(folder, 'list.gz').write_bytes(gzip.compress(data))
            self.assertEqual(handwriting.word_list(Path(folder,'list.gz')), {'the': -0.01, 'is': -0.02})


class Formulas(unittest.TestCase):
    def test_what_goes_to_the_formula_reader(self):
        for text, wanted in (('2K-1', True), ('(X)', True), ('n', True), ('a = b', True), ('(i)', False), ('(ii)', False), ('1.', False), ('i.e.', False), ('i-e.', False), ('basis', False), (')', False), ('&', False)):
            self.assertEqual(handwriting.is_formula(text), wanted, text)

    def test_only_commands_a_draft_may_hold(self):
        self.assertEqual(handwriting.allowed(r'a\leq b\rightarrow\varnothing'), r'a\le b\to\emptyset')
        self.assertEqual(handwriting.allowed(r'\lbrack x\rbrack'), '[ x]')
        for latex in (r'\mbox{x}', 'a$b', 'a%b', 'é'):
            self.assertIsNone(handwriting.allowed(latex))

    def test_lines_of_working_become_rows(self):
        self.assertEqual(handwriting.rows_of(r'\begin{aligned}a&=b\\c&=d\end{aligned}'), ['a=b', 'c=d'])
        self.assertEqual(handwriting.rows_of('a=b'), ['a=b'])

    def test_lines_that_run_on_become_one_paragraph(self):
        line = lambda y, right, text: {'type': 'paragraph', 'box': [50, y, right, y + 20], 'runs': [{'t': text}]}
        blocks = [line(0, 500, 'one'), line(25, 300, 'two'), line(50, 500, 'three'), line(75, 480, '(ii) four'), line(200, 500, 'five')]
        out = [''.join(run['t'] for run in block['runs']) for block in handwriting.joined(blocks)]
        self.assertEqual(out, ['one two', 'three', '(ii) four', 'five'])


@unittest.skipUnless(os.environ.get('HANDWRITING_HOME'), 'HANDWRITING_HOME is not set')
class Models(unittest.TestCase):
    def test_reads_words_and_a_formula_drawn_on_one_page(self):
        cases = json.loads((HERE.parents[4] / 'doc/testing/fixtures/handwriting-106/cases.json').read_text(encoding='utf-8'))['cases']
        strokes = next(case['strokes'] for case in cases if case['id'] == 'root-sum-pen')
        page = Image.new('L', (1240, 700), 245)
        pen = ImageDraw.Draw(page)
        pen.text((100, 80), 'The sum of the open sets is given below', fill=40, font=ImageFont.load_default(44))
        for stroke in strokes:
            pen.line([(400 + 1.5 * p['x'], 300 + 1.5 * p['y']) for p in stroke], fill=40, width=6, joint='curve')
        pen.ellipse((900, 400, 1150, 600), outline=40, width=6)
        pen.line((880, 620, 1170, 380), fill=40, width=6)
        with tempfile.TemporaryDirectory() as folder:
            page.save(f'{folder}/page.pgm')
            blocks = handwriting.read(f'{folder}/page.pgm', 620, 350, 60, 2)
        self.assertEqual([block['type'] for block in blocks], ['paragraph', 'figure', 'equation'])
        self.assertEqual(blocks[0]['runs'], [{'t': 'The sum of the open sets is given below'}])
        self.assertEqual(blocks[2]['tex'], [r'\sqrt{x+1}'])
        drawn = np.array([(400 + 1.5 * p['x'], 300 + 1.5 * p['y']) for stroke in strokes for p in stroke]) / 2
        box = np.array(blocks[2]['box'])
        self.assertTrue((box[:2] < drawn.min(axis=0) + 4).all() and (box[2:] > drawn.max(axis=0) - 4).all(), box)
        self.assertLess(np.abs(box - [*drawn.min(axis=0), *drawn.max(axis=0)]).max(), 30)

    def test_an_empty_page_is_not_read(self):
        with tempfile.TemporaryDirectory() as folder:
            Image.new('L', (1240, 1754), 245).save(f'{folder}/page.pgm')
            self.assertIsNone(handwriting.read(f'{folder}/page.pgm', 595, 842, 60, 2))


if __name__ == '__main__':
    unittest.main()
