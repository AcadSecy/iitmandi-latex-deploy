#!/usr/bin/env python3
"""Tests for post-recognition disambiguation (readings.py). Standard library only."""
import math
import random
import sys
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))

import readings  # noqa: E402


def toks(*items, sure=0.8):
    return [(t, sure) for t in items]


def box(x, y, w, h, strokes=1):
    """Simple vertical/crossing strokes spanning [x, x+w] x [y, y+h]."""
    if strokes == 2:
        return [[(x, y), (x + w, y + h)], [(x + w, y), (x, y + h)]]
    return [[(x + w / 2, y), (x + w / 2, y + h)]]


def row(specs):
    """Build strokes left-to-right from (width, height, stroke_count[, top]) tuples."""
    out, x = [], 10.0
    for spec in specs:
        if len(spec) == 3:
            w, h, count = spec
            top = 100.0 - h
        else:
            w, h, count, top = spec
        out.extend(box(x, top, w, h, count))
        x += w + 25.0
    return out


class DisambiguateX(unittest.TestCase):
    def test_large_x_same_height_as_digits_and_y_becomes_lowercase(self):
        # Matches doc/testing/fixtures/browser-checks/handwriting.mjs for y=x+7
        strokes = row([
            (30, 69, 2, 10),   # y (with descender)
            (25, 18, 2, 35),   # =
            (30, 60, 2, 10),   # x drawn tall
            (25, 48, 2, 16),   # +
            (30, 60, 1, 10),   # 7
        ])
        got = readings.refine(toks('y', '=', 'X', '+', '7'), strokes)
        self.assertEqual(readings.join(t for t, _ in got), 'y=x+7')

    def test_large_x_same_height_as_digits_only_becomes_lowercase(self):
        strokes = row([
            (30, 60, 2, 10),   # X drawn same height as 1 and 2
            (25, 48, 2, 16),   # +
            (20, 60, 1, 10),   # 1
            (25, 18, 2, 35),   # =
            (30, 60, 1, 10),   # 2
        ])
        got = readings.refine(toks('X', '+', '1', '=', '2'), strokes)
        self.assertEqual(readings.join(t for t, _ in got), 'x+1=2')

    def test_x_clearly_taller_than_lowercase_neighbour_stays_uppercase(self):
        strokes = row([
            (25, 30, 1, 40),   # a
            (25, 24, 2, 43),   # +
            (30, 56, 2, 14),   # X much taller than a
        ])
        got = readings.refine(toks('a', '+', 'X'), strokes)
        self.assertEqual(readings.join(t for t, _ in got), 'a+X')

    def test_x_same_height_as_lowercase_neighbour_becomes_lowercase(self):
        strokes = row([
            (25, 30, 1, 40),   # a
            (25, 24, 2, 43),   # +
            (30, 32, 2, 38),   # X same height as a
        ])
        got = readings.refine(toks('a', '+', 'X'), strokes)
        self.assertEqual(readings.join(t for t, _ in got), 'a+x')

    def test_x_clearly_taller_than_digits_stays_uppercase(self):
        strokes = row([
            (40, 90, 2, 0),    # deliberate big X
            (25, 40, 2, 30),   # +
            (20, 60, 1, 30),   # 1
            (25, 18, 2, 50),   # =
            (30, 60, 1, 30),   # 2
        ])
        got = readings.refine(toks('X', '+', '1', '=', '2'), strokes)
        self.assertEqual(readings.join(t for t, _ in got), 'X+1=2')

    def test_uppercase_probability_matrix_and_set_contexts_stay_uppercase(self):
        strokes = row([(30, 60, 1)] * 5)
        cases = [
            toks('P', '(', 'X', '=', '1', ')'),
            toks('E', '[', 'X', ']'),
            toks('X', '+', 'Y', '=', 'Z'),
            toks('X', '^', 'T', 'X'),
            toks('X', '^', '{', '-', '1', '}', '+', '2', 'X'),
            toks('x', r'\in', 'X'),
            toks(r'\mathbf', '{', 'X', '}'),
            toks('X', '_', '1', '+', 'X', '_', '2'),
            toks('X'),
        ]
        for tokens in cases:
            got = readings.refine(tokens, strokes if len(tokens) == 5 else None)
            self.assertEqual(got, tokens, msg=f'changed {tokens}')

    def test_context_only_without_strokes_fixes_lowercase_and_func_args(self):
        self.assertEqual(
            readings.join(t for t, _ in readings.refine(toks('y', '=', 'X', '+', '7'))),
            'y=x+7',
        )
        self.assertEqual(
            readings.join(t for t, _ in readings.refine(toks(r'\sin', '(', 'X', ')'))),
            r'\sin(x)',
        )
        self.assertEqual(
            readings.join(t for t, _ in readings.refine(toks('X', '+', '1', '=', '2'))),
            'X+1=2',
        )

    def test_polynomial_x_same_size_as_digits_becomes_lowercase(self):
        strokes = row([
            (30, 60, 2, 20),   # X
            (18, 30, 1, 0),    # superscript 2
            (25, 45, 2, 28),   # +
            (25, 60, 1, 20),   # 2
            (30, 60, 2, 20),   # X
            (25, 45, 2, 28),   # +
            (20, 60, 1, 20),   # 1
        ])
        got = readings.refine(toks('X', '^', '{', '2', '}', '+', '2', 'X', '+', '1'), strokes)
        self.assertEqual(readings.join(t for t, _ in got), 'x^{2}+2x+1')


class DisambiguateZeroAndOne(unittest.TestCase):
    def test_small_o_read_as_zero_uses_neighbour_height(self):
        strokes = row([
            (25, 30, 1, 40),   # small o
            (25, 40, 2, 30),   # +
            (20, 60, 1, 10),   # 1
            (25, 18, 2, 35),   # =
            (30, 60, 1, 10),   # 2
        ])
        got = readings.refine(toks('0', '+', '1', '=', '2'), strokes)
        self.assertEqual(readings.join(t for t, _ in got), 'o+1=2')

    def test_normal_zero_and_numbers_and_scripts_stay_zero(self):
        normal = row([(30, 58, 1), (25, 40, 2), (20, 60, 1)])
        self.assertEqual(
            readings.join(t for t, _ in readings.refine(toks('0', '+', '1'), normal)),
            '0+1',
        )
        small_in_num = row([(20, 60, 1), (20, 30, 1)])
        self.assertEqual(
            readings.join(t for t, _ in readings.refine(toks('1', '0'), small_in_num)),
            '10',
        )
        small_in_sup = row([(30, 60, 2), (18, 28, 1), (25, 40, 2), (20, 60, 1)])
        self.assertEqual(
            readings.join(t for t, _ in readings.refine(toks('x', '^', '0', '+', '1'), small_in_sup)),
            'x^0+1',
        )
        small_in_sub = row([(30, 30, 1), (18, 22, 1), (25, 40, 2), (20, 60, 1)])
        self.assertEqual(
            readings.join(t for t, _ in readings.refine(toks('a', '_', '0', '+', '1'), small_in_sub)),
            'a_0+1',
        )
        # Descender y alone must not make a normal 0 look small
        with_y = row([(30, 90, 2), (25, 18, 2), (30, 58, 1)])
        self.assertEqual(
            readings.join(t for t, _ in readings.refine(toks('y', '=', '0'), with_y)),
            'y=0',
        )

    def test_tall_l_read_as_one_uses_neighbour_height(self):
        strokes = row([
            (15, 92, 1, 0),    # tall l
            (25, 40, 2, 35),   # +
            (30, 60, 1, 30),   # 2
            (25, 18, 2, 50),   # =
            (30, 60, 1, 30),   # 3
        ])
        got = readings.refine(toks('1', '+', '2', '=', '3'), strokes)
        self.assertEqual(readings.join(t for t, _ in got), 'l+2=3')

        tall_vs_one = row([(15, 90, 1, 0), (25, 40, 2, 35), (15, 60, 1, 30)])
        got_pair = readings.refine(toks('1', '+', '1'), tall_vs_one)
        self.assertEqual(readings.join(t for t, _ in got_pair), 'l+1')

    def test_normal_one_and_multi_digit_numbers_stay_one(self):
        normal = row([(20, 60, 1), (25, 40, 2), (30, 60, 1)])
        self.assertEqual(
            readings.join(t for t, _ in readings.refine(toks('1', '+', '2'), normal)),
            '1+2',
        )
        tall_in_num = row([(20, 90, 1), (30, 60, 1)])
        self.assertEqual(
            readings.join(t for t, _ in readings.refine(toks('1', '2'), tall_in_num)),
            '12',
        )

    def test_misread_functions_and_differentials(self):
        cases = [
            (toks('c', '0', 's', 'x'), r'\cos x'),
            (toks('c', '0', 't', 'x'), r'\cot x'),
            (toks('l', '0', 'g', 'x'), r'\log x'),
            (toks('1', 'o', 'g', 'x'), r'\log x'),
            (toks('1', '0', 'g', '_', '2', '(', '8', ')'), r'\log_2(8)'),
            (toks('1', 'i', 'm', '_', '{', 'x', r'\to', '0', '}'), r'\lim_{x\to0}'),
            (toks('y', '=', '1', 'n', '(', 'x', ')'), r'y=\ln(x)'),
            (toks('1', 'n', 'x'), r'\ln x'),
            (toks('2', '1', 'n', '+', '1'), '21n+1'),
            (toks('2', '1', '0', 'g'), '210g'),
            (toks('f', '(', '1', 'n', ')'), 'f(1n)'),
            (toks(r'\frac', '{', 'd', '}', '{', 'd', '1', '}'), r'\frac{d}{dl}'),
            (toks(r'\int', 'x', 'd', '1'), r'\int xdl'),
            (toks(r'\int', '_', '{', 'a', '=', '0', '}', '^', '{', '1', '}', 'x', 'd', '1'), r'\int_{a=0}^{1}xdl'),
            (toks(r'\int', '_', '{', 'k', '=', '1', '}', '^', '{', 'n', '}', r'\text', '{', 'हिन्दी', '}', 'd', '1'), r'\int_{k=1}^{n}\text{हिन्दी}dl'),
            (toks(r'\int', 'x', 'd', 'x', '=', 'd', '1'), r'\int xdx=d1'),
            (toks(r'\int', 'x', 'd', '1', r'\\', 'd', '1'), r'\int xdl\\d1'),
            (toks(r'\begin', '{', 'cases', '}', r'\int', 'x', 'd', '1', r'\end', '{', 'cases', '}', 'd', '1'), r'\begin{cases}\int xdl\end{cases}d1'),
            (toks(r'\int', *(['x', '+'] * 100), 'x', 'd', 'x', '=', 'd', '1'), r'\int ' + 'x+' * 100 + 'xdx=d1'),
            (toks(r'\frac', '{', '1', '}', '{', '1', '}'), r'\frac{1}{1}'),
            (toks(r'\frac', '{', '1', '}', '{', '0', '}'), r'\frac{1}{0}'),
        ]
        for tokens, want in cases:
            got = readings.refine(tokens)
            self.assertEqual(readings.join(t for t, _ in got), want, msg=f'for {tokens}')


class ApplyAndEdgeCases(unittest.TestCase):
    def test_apply_preserves_original_reading_in_others_and_deduplicates(self):
        found = {
            'latex': 'y=X+7',
            'confidence': 0.8,
            'tokens': toks('y', '=', 'X', '+', '7'),
            'others': ['y=x+7', 'y=k+7'],
        }
        updated = readings.apply(found)
        self.assertEqual(updated['latex'], 'y=x+7')
        self.assertEqual(updated['others'], ['y=X+7', 'y=k+7'])

    def test_apply_returns_same_dict_when_unchanged(self):
        found = {
            'latex': 'x+1=2',
            'confidence': 0.9,
            'tokens': toks('x', '+', '1', '=', '2'),
            'others': [],
        }
        self.assertIs(readings.apply(found), found)

    def test_handles_empty_malformed_and_misaligned_strokes(self):
        self.assertEqual(readings.refine([]), [])
        self.assertEqual(
            readings.refine(toks('X', '+', '1'), [[(math.nan, 1)], []]),
            toks('X', '+', '1'),
        )
        # More clusters than tokens: skips height alignment without error
        extra = row([(30, 90, 1)] * 6)
        self.assertEqual(
            readings.refine(toks('X', '+', '1'), extra),
            toks('X', '+', '1'),
        )

    def test_merges_touching_two_stroke_letter_and_crossing_x(self):
        # Stem at x=10 and loop starting at x=10 for b, plus crossing x and tall 2
        strokes = [
            [(10, 10), (10, 70)],
            [(10, 40), (35, 55), (10, 70)],
            [(55, 45), (80, 70)],
            [(80, 45), (55, 70)],
            [(105, 10), (130, 10), (105, 70), (130, 70)],
        ]
        got = readings.refine(toks('b', 'X', '2'), strokes)
        self.assertEqual(readings.join(t for t, _ in got), 'bx2')

    def test_leaves_text_mode_units_and_zero_height_x_alone(self):
        cases = [
            toks(r'\text', '{', 'c', '0', 's', '}'),
            toks(r'\text', '{', '1', 'n', 'x', '}'),
            toks(r'\text', '{', 'a', 'X', '}'),
            toks(r'\text', '{', 'd', '1', '}'),
            toks(r'\mathrm', '{', '1', '0', 'g', '}'),
            toks('m', '=', '1', '0', 'g'),
            toks('1', '0', 'g', '+', '5', 'g'),
            toks('1', 'o', 'g'),
            toks('X', '=', r'\text', '{', 'a', 'r', 'e', 'a', '}'),
        ]
        for tokens in cases:
            self.assertEqual(readings.refine(tokens), tokens, msg=f'changed {tokens}')
        # Text-mode A must not block lowercase conversion of X in math mode
        mixed = toks(r'\text', '{', 'A', '}', '+', 'y', '=', 'X')
        self.assertEqual(
            readings.join(t for t, _ in readings.refine(mixed)),
            r'\text{A}+y=x',
        )
        # Degenerate zero-height X must not be treated as small lowercase x
        flat_x = [[(10, 50), (30, 50)], [(50, 40), (70, 40)], [(90, 10), (90, 70)]]
        self.assertEqual(
            readings.join(t for t, _ in readings.refine(toks('X', '+', '1'), flat_x)),
            'X+1',
        )

    def test_handles_hindi_empty_very_long_and_random_inputs(self):
        # Hindi tokens and combining marks pass through without corruption
        hindi = toks('क', '=', 'X', '+', '1', 'ा', 'न')
        self.assertEqual(readings.refine(hindi), hindi)
        hindi_text = toks(r'\text', '{', 'न', 'म', 'स', '्', 'त', 'े', '}')
        self.assertEqual(readings.refine(hindi_text), hindi_text)

        # Limits: 200 strokes, 20000 points (100 points each)
        long_tokens = toks(*(['1', '+'] * 99), '1')
        long_strokes = [
            [(i * 20.0, float(j % 60)) for j in range(100)]
            for i in range(len(long_tokens))
        ]
        self.assertEqual(len(readings.refine(long_tokens, long_strokes)), len(long_tokens))

        # Malformed points and None inputs
        self.assertEqual(readings.apply({'latex': '', 'tokens': None})['latex'], '')
        self.assertEqual(
            readings.refine(toks('X', '+', '1'), [[('bad', 1), (math.inf, 2), (1,)]]),
            toks('X', '+', '1'),
        )

        # Fuzz 500 random formulas and stroke sets for invariants
        vocab = [
            'x', 'X', 'y', 'Y', 'a', 'b', 'c', 'd', 'g', 'i', 'l', 'm', 'n', 'o', 's', 't',
            '0', '1', '2', '7', '+', '-', '=', '.', '^', '_', '{', '}', '(', ')',
            r'\int', r'\frac', r'\sin', r'\cos', r'\in', r'\text', r'\mathbf', 'क', 'ा',
        ]
        rng = random.Random(42)
        for _ in range(500):
            length = rng.randint(0, 25)
            tokens = [(rng.choice(vocab), rng.random()) for _ in range(length)]
            n_strokes = rng.randint(0, 30)
            strokes = [
                [(rng.uniform(-100, 1000), rng.uniform(-100, 500)) for _ in range(rng.randint(0, 5))]
                for _ in range(n_strokes)
            ]
            if rng.random() < 0.2:
                strokes = None
            snapshot = list(tokens)
            found = {'latex': readings.join(t for t, _ in tokens), 'tokens': tokens, 'others': ['x', 'X']}
            out = readings.apply(found, strokes)
            self.assertEqual(tokens, snapshot)
            self.assertEqual(readings.join(t for t, _ in out['tokens']), out['latex'])
            if out is not found:
                self.assertNotIn(out['latex'], out['others'])


if __name__ == '__main__':
    unittest.main()
