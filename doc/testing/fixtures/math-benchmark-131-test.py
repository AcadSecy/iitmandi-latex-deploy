#!/usr/bin/env python3
"""Unit tests for math-benchmark-131.py. Standard library only; TeX Live is not needed.

Run: python3 doc/testing/fixtures/math-benchmark-131-test.py
"""

import importlib.util
import json
import shutil
import struct
import sys
import unittest
import zlib
from pathlib import Path
from tempfile import TemporaryDirectory

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
SPEC = importlib.util.spec_from_file_location('mathbenchmark', HERE / 'math-benchmark-131.py')
bench = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(bench)


def tiny_png(width, height):
    def chunk(kind, data):
        return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))
    raw = b''.join(b'\x00' + b'\xff' * width for _ in range(height))
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 0, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(raw)) + chunk(b'IEND', b''))


def write_manifest(directory, formulas):
    entries = []
    for index, (formula_id, category, tex) in enumerate(formulas):
        image = directory / f'{formula_id}.png'
        image.write_bytes(tiny_png(4 + index, 3))
        entries.append({'id': formula_id, 'category': category, 'dpi': 150, 'image': image.name, 'tex': tex})
    manifest = directory / 'manifest.json'
    manifest.write_text(json.dumps({'items': entries}))
    return manifest


class Normalisation(unittest.TestCase):
    def test_equivalent_spellings_match(self):
        pairs = [
            ('x^2', 'x^{2}'),
            (r'\frac{a}{b}', r'\dfrac ab'),
            (r'\left( x \right)', '(x)'),
            (r'a \le b', r'a\leq b'),
            ('$E=mc^2$', r'\[ E = mc^{2} \]'),
            (r'\operatorname{sin} x', r'\sin x'),
            (r'\int_0^1 f\,dx', r'\int_{0}^{1} f dx'),
            (r'\left. \frac{d}{dx} \right|', r'\frac{d}{dx} |'),
            (r'\begin{equation} a=b \end{equation}', 'a = b'),
            ('{{x}}', 'x'),
        ]
        for left, right in pairs:
            with self.subTest(left=left, right=right):
                self.assertEqual(bench.normalise(left), bench.normalise(right))

    def test_different_formulas_do_not_match(self):
        pairs = [
            ('x^2', 'x_2'),
            (r'\frac{a}{b}', r'\frac{b}{a}'),
            (r'\frac{12}{3}', r'\frac{1}{23}'),
            (r'\text{ if }', r'\text{if}'),
            (r'\operatorname{foo} x', r'\foo x'),
            ('a+b', 'a-b'),
        ]
        for left, right in pairs:
            with self.subTest(left=left, right=right):
                self.assertNotEqual(bench.normalise(left), bench.normalise(right))

    def test_tokens_keep_environment_names_and_text_groups(self):
        self.assertEqual(bench.tokenize(r'\begin {pmatrix} a \\ b \end{pmatrix} \text{ a  b }'),
                         [r'\begin{pmatrix}', 'a', '\\\\', 'b', r'\end{pmatrix}', r'\text{ a b }'])

    def test_every_builtin_respelling_is_equivalent_but_not_exact(self):
        for formula_id, _, tex in bench.FORMULAS:
            with self.subTest(formula=formula_id):
                result = bench.score(tex, bench.respell(tex))
                self.assertFalse(result['exact'])
                self.assertTrue(result['normalised'])

    def test_every_builtin_misspelling_differs(self):
        for formula_id, _, tex in bench.FORMULAS:
            with self.subTest(formula=formula_id):
                self.assertFalse(bench.score(tex, bench.misspell(tex))['normalised'])

    def test_score_counts_token_edits(self):
        result = bench.score('a+b=c', 'a-b=c')
        self.assertEqual((result['token_edits'], result['reference_tokens']), (1, 5))
        self.assertEqual(result['token_error_rate'], 0.2)
        self.assertEqual(bench.score('a+b', '')['token_error_rate'], 1.0)
        self.assertEqual(bench.levenshtein(list('kitten'), list('sitting')), 3)


class Rendering(unittest.TestCase):
    def test_unsafe_tex_is_rejected_before_typesetting(self):
        for tex in (r'\input{/etc/passwd}', r'\write18{ls}', r'\end{document}', r'\pdfprimitive', r'\def\x{1}',
                    '^^5cinput{secret}'):
            with self.subTest(tex=tex):
                self.assertIsNotNone(bench.UNSAFE.search(tex))
        for tex in (r'\left( x \right)', r'\int_0^1 \delta x', r'\readable', r'\lim_{x \to 0}'):
            with self.subTest(tex=tex):
                self.assertIsNone(bench.UNSAFE.search(tex))

    def test_ink_bitmaps_ignore_margins(self):
        with TemporaryDirectory() as work:
            path = Path(work) / 'sample.pgm'
            pixels = bytearray(b'\xff' * 30)
            pixels[7], pixels[8], pixels[13] = 0, 10, 100
            path.write_bytes(b'P5\n# comment\n6 5\n255\n' + bytes(pixels))
            rows = bench.ink_rows(*bench.read_pgm(path))
        self.assertEqual(rows, (b'\x01\x01', b'\x01\x00'))
        self.assertEqual(bench.bitmap_difference(rows, rows), 0.0)
        self.assertEqual(bench.bitmap_difference(rows, (b'\x01\x01', b'\x01\x01')), 0.25)
        self.assertIsNone(bench.bitmap_difference(rows, (b'\x01',)))

    def test_png_size(self):
        with TemporaryDirectory() as work:
            path = Path(work) / 'tiny.png'
            path.write_bytes(tiny_png(7, 3))
            self.assertEqual(bench.png_size(path), (7, 3))


TEX = shutil.which('pdflatex') and shutil.which('pdftoppm')


@unittest.skipUnless(TEX, 'needs pdflatex and pdftoppm')
class TypesetCrops(unittest.TestCase):
    def test_crops_and_rendered_comparison(self):
        with TemporaryDirectory() as work:
            directory = Path(work) / 'crops'
            bench.main(['crops', str(directory), '--dpi', '100', '--rotate', '2.5', '--formula', 'quadratic',
                        '--formula', 'matrix'])
            manifest = json.loads((directory / 'manifest.json').read_text())
            self.assertEqual([item['id'] for item in manifest['items']],
                             ['quadratic-100', 'quadratic-150-rot2.5', 'matrix-100', 'matrix-150-rot2.5'])
            for item in manifest['items']:
                self.assertEqual(bench.png_size(directory / item['image']), (item['width'], item['height']))
            out = Path(work) / 'report.json'
            bench.main(['run', str(directory / 'manifest.json'), '--recogniser', 'stub', '--option', 'mode=mixed',
                        '--passes', '1', '--render', '--out', str(out)])
            rows = {row['id']: row for row in json.loads(out.read_text())['items']}
        # mixed mode cycles oracle, equivalent, wrong, empty over the four crops in order
        self.assertTrue(rows['quadratic-100']['render_match'])
        self.assertEqual(rows['quadratic-150-rot2.5']['ink_difference'], 0.0)
        self.assertTrue(rows['quadratic-150-rot2.5']['render_match'])
        self.assertFalse(rows['quadratic-150-rot2.5']['exact'])
        self.assertTrue(rows['matrix-100']['compiles'])
        self.assertFalse(rows['matrix-100']['render_match'])
        self.assertEqual(rows['matrix-150-rot2.5']['render_status'], 'empty')

    def test_every_builtin_respelling_renders_identically(self):
        renderer = bench.Renderer(dpi=100)
        try:
            for formula_id, _, tex in bench.FORMULAS:
                with self.subTest(formula=formula_id):
                    self.assertTrue(renderer.compare(tex, bench.respell(tex))['render_match'])
                    self.assertFalse(renderer.compare(tex, bench.misspell(tex))['render_match'])
            # The normalised score treats \dfrac and \frac alike; the rendering shows they differ when nested.
            nested = (r'\frac{1}{1 + \frac{1}{x}}', r'\frac{1}{1 + \dfrac{1}{x}}')
            self.assertTrue(bench.score(*nested)['normalised'])
            self.assertFalse(renderer.compare(*nested)['render_match'])
        finally:
            renderer.close()

    def test_unbalanced_and_unsafe_predictions_do_not_typeset(self):
        renderer = bench.Renderer(dpi=100)
        try:
            self.assertEqual(renderer.compare('x^2', '{x^2')['render_status'], 'failed')
            self.assertEqual(renderer.compare('x^2', r'\input{x}')['render_status'], 'rejected')
            self.assertTrue(renderer.compare('x^2', 'x^{2}')['render_match'])
        finally:
            renderer.close()


class Harness(unittest.TestCase):
    def setUp(self):
        self.work = TemporaryDirectory()
        self.directory = Path(self.work.name)
        self.manifest = write_manifest(self.directory, bench.FORMULAS[:5])

    def tearDown(self):
        self.work.cleanup()

    def run_harness(self, *args):
        out = self.directory / 'report.json'
        bench.main(['run', str(self.manifest), '--out', str(out), '--sample-interval', '0.01', *args])
        return json.loads(out.read_text())

    def test_mixed_stub_exercises_each_scoring_branch(self):
        report = self.run_harness('--recogniser', 'stub', '--option', 'mode=mixed', '--passes', '2')
        summary = report['summary']
        self.assertEqual((summary['crops'], summary['errors'], summary['unstable']), (5, 0, 0))
        self.assertEqual((summary['exact'], summary['normalised']), (1, 2))
        self.assertIsNone(summary['render_match'])
        self.assertEqual(summary['latency']['warm']['n'], 9)
        self.assertEqual([len(row['latency_s']) for row in report['items']], [2] * 5)
        self.assertEqual(summary['supported_categories'], ['inline'])

    def test_cold_and_warm_latency_are_separate(self):
        report = self.run_harness('--recogniser', 'stub', '--option', 'mode=oracle',
                                  '--option', 'load-delay=0.2', '--option', 'delay=0.01', '--passes', '1')
        latency = report['summary']['latency']
        self.assertGreaterEqual(latency['load_s'], 0.2)
        self.assertGreaterEqual(latency['cold_start_s'], latency['load_s'])
        self.assertLess(latency['warm']['max_s'], 0.2)
        self.assertEqual(report['summary']['normalised'], 5)

    def test_in_process_memory_is_sampled(self):
        report = self.run_harness('--recogniser', 'stub', '--option', 'mode=oracle', '--option', 'ballast-mib=64')
        self.assertGreater(report['phases']['warm']['peak_rss_mib'], report['memory']['baseline_rss_mib'] + 60)

    def test_worker_protocol_and_child_resources(self):
        argv = (f'{sys.executable} {HERE / "math-benchmark-131.py"} serve-stub --manifest {self.manifest} '
                '--mode equivalent --ballast-mib 64 --delay 0.02')
        report = self.run_harness('--recogniser', 'worker', '--option', f'argv={argv}', '--passes', '2')
        summary = report['summary']
        self.assertEqual((summary['errors'], summary['exact'], summary['normalised']), (0, 0, 5))
        self.assertEqual(report['recogniser']['worker'], {'name': 'stub-worker', 'mode': 'equivalent'})
        self.assertGreater(report['phases']['warm']['peak_rss_mib'], 64)
        self.assertGreater(report['phases']['load']['cpu_s'], 0)

    def test_command_recogniser_and_errors(self):
        argv = f'{sys.executable} -c "import sys; print(\'x^{{2}}\' if \'pythagoras\' in sys.argv[1] else 1/0)" {{image}}'
        report = self.run_harness('--recogniser', 'command', '--option', f'argv={argv}', '--passes', '1')
        by_id = {row['id']: row for row in report['items']}
        self.assertIsNone(by_id['pythagoras']['error'])
        self.assertEqual(by_id['pythagoras']['predicted'], 'x^{2}')
        self.assertFalse(by_id['pythagoras']['normalised'])
        self.assertIn('ZeroDivisionError', by_id['energy']['error'])
        self.assertEqual(report['summary']['errors'], 4)

    def test_plugin_file(self):
        plugin = self.directory / 'plugin.py'
        plugin.write_text('class Echo:\n'
                          '    def __init__(self, answer="E = mc^2"):\n        self.answer = answer\n'
                          '    def describe(self):\n        return {"name": "echo"}\n'
                          '    def load(self):\n        pass\n'
                          '    def recognise(self, image):\n        return self.answer\n'
                          '    def close(self):\n        pass\n')
        report = self.run_harness('--recogniser', f'{plugin}:Echo', '--passes', '1')
        self.assertEqual(report['recogniser'], {'name': 'echo'})
        self.assertEqual(report['summary']['exact'], 1)

    def test_latency_stats(self):
        stats = bench.latency_stats([0.1 * value for value in range(1, 11)])
        self.assertEqual((stats['n'], stats['median_s'], stats['p90_s'], stats['max_s']), (10, 0.55, 0.9, 1.0))
        self.assertIsNone(bench.latency_stats([]))


if __name__ == '__main__':
    unittest.main(verbosity=2)
