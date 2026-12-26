#!/usr/bin/env python3
"""Unit tests for page_routing.py that need no PDF tools or network."""

import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import page_routing as pr  # noqa: E402


def make_line(words, box):
    return {
        'box': box,
        'words': [{'text': text, 'box': wbox} for text, wbox in words],
    }


def make_block(lines, box):
    return {'box': box, 'lines': lines}


def make_raster(width, height, ink_coords=()):
    pixels = bytearray([255] * (width * height))
    for x, y in ink_coords:
        if 0 <= x < width and 0 <= y < height:
            pixels[y * width + x] = 0
    return width, height, pixels


class DocumentInfoTests(unittest.TestCase):
    def write_temp(self, content):
        tmp = tempfile.NamedTemporaryFile(delete=False)
        tmp.write(content)
        tmp.close()
        self.addCleanup(lambda: Path(tmp.name).unlink(missing_ok=True))
        return tmp.name

    def test_refuses_non_pdf_header(self):
        path = self.write_temp(b'not a pdf at all')
        with self.assertRaises(pr.RouteError) as caught:
            pr.document_info(path, 10)
        self.assertEqual(caught.exception.code, 'not-pdf')

    def test_refuses_oversized_file(self):
        path = self.write_temp(b'%PDF-1.7')
        with mock.patch('os.path.getsize', return_value=pr.MAX_BYTES + 1):
            with self.assertRaises(pr.RouteError) as caught:
                pr.document_info(path, 10)
        self.assertEqual(caught.exception.code, 'too-large')

    def test_refuses_encrypted_pdf(self):
        path = self.write_temp(b'%PDF-1.7')
        with mock.patch.object(
            pr, 'run', return_value=b'Encrypted:      yes (print:yes copy:no)\nPages:          1\n'
        ):
            with self.assertRaises(pr.RouteError) as caught:
                pr.document_info(path, 10)
        self.assertEqual(caught.exception.code, 'encrypted')

    def test_refuses_zero_or_too_many_pages(self):
        path = self.write_temp(b'%PDF-1.7')
        with mock.patch.object(pr, 'run', return_value=b'Pages: 0\n'):
            with self.assertRaises(pr.RouteError) as caught:
                pr.document_info(path, 10)
        self.assertEqual(caught.exception.code, 'no-pages')

        with mock.patch.object(pr, 'run', return_value=b'Pages: 11\n'):
            with self.assertRaises(pr.RouteError) as caught:
                pr.document_info(path, 10)
        self.assertEqual(caught.exception.code, 'too-many-pages')

    def test_refuses_non_numeric_page_count_as_route_error(self):
        path = self.write_temp(b'%PDF-1.7')
        with mock.patch.object(pr, 'run', return_value=b'Pages: invalid\n'):
            with self.assertRaises(pr.RouteError) as caught:
                pr.document_info(path, 10)
        self.assertEqual(caught.exception.code, 'unreadable')

    def test_refuses_oversized_page_and_reads_rotations(self):
        path = self.write_temp(b'%PDF-1.7')
        with mock.patch.object(
            pr,
            'run',
            side_effect=[
                b'Pages: 2\n',
                b'Page    1 size: 612 x 1800 pts\nPage    1 rot:  90\n',
            ],
        ):
            with self.assertRaises(pr.RouteError) as caught:
                pr.document_info(path, 10)
        self.assertEqual(caught.exception.code, 'page-too-large')

        with mock.patch.object(
            pr,
            'run',
            side_effect=[
                b'Pages: 2\n',
                b'Page    1 size: 595 x 842 pts\nPage    1 rot:  90\nPage    2 size: 595 x 842 pts\nPage    2 rot:  0\n',
            ],
        ):
            self.assertEqual(pr.document_info(path, 10), (2, {1: 90, 2: 0}))


class TextLayerAndImagesTests(unittest.TestCase):
    def test_replaces_xml_control_chars_and_parses_layout(self):
        xml = (
            b'<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "x">'
            b'<html xmlns="http://www.w3.org/1999/xhtml"><body><doc>'
            b'<page width="600" height="800">'
            b'<block xMin="10" yMin="20" xMax="100" yMax="40">'
            b'<line xMin="10" yMin="20" xMax="100" yMax="40">'
            b'<word xMin="10" yMin="20" xMax="50" yMax="40">Hi\x01</word>'
            b'<word xMin="55" yMin="20" xMax="100" yMax="40">there</word>'
            b'</line></block></page></doc></body></html>'
        )
        with mock.patch.object(pr, 'run', return_value=xml):
            pages = pr.text_layer('x.pdf', 1)
        self.assertEqual(len(pages), 1)
        self.assertEqual(pages[0]['size'], (600.0, 800.0))
        self.assertEqual(pages[0]['blocks'][0]['lines'][0]['words'][0]['text'], 'Hi\ufffd')

    def test_rejects_mismatched_page_count_from_pdftotext(self):
        xml = (
            b'<html xmlns="http://www.w3.org/1999/xhtml"><body><doc>'
            b'<page width="600" height="800"></page></doc></body></html>'
        )
        with mock.patch.object(pr, 'run', return_value=xml):
            with self.assertRaises(pr.RouteError):
                pr.text_layer('x.pdf', 2)

    def test_page_images_enforces_pixel_budget_before_pdftohtml(self):
        listing = (
            b'page   num  type   width height color comp bpc  enc interp  object ID x-ppi y-ppi size ratio\n'
            b'--------------------------------------------------------------------------------------------\n'
            b'   1     0 image   20000 10000  rgb     3   8  jpeg   no         5  0   300   300  1MB   1%\n'
        )
        calls = []

        def fake_run(args):
            calls.append(args[0])
            return listing

        with tempfile.TemporaryDirectory() as work, mock.patch.object(pr, 'run', side_effect=fake_run):
            with self.assertRaises(pr.RouteError) as caught:
                pr.page_images('x.pdf', 1, Path(work))
        self.assertEqual(caught.exception.code, 'too-many-pixels')
        self.assertEqual(calls, ['pdfimages'])

    def test_page_images_normalizes_negative_dimensions_from_rotated_page(self):
        listing = (
            b'page   num  type   width height color comp bpc  enc interp  object ID x-ppi y-ppi size ratio\n'
            b'--------------------------------------------------------------------------------------------\n'
            b'   1     0 image    1000   500  rgb     3   8  jpeg   no         5  0   150   220  10K   1%\n'
        )
        xml = '<pdf2xml><page number="1"><image top="100" left="80" width="-40" height="-20"/></page></pdf2xml>'

        def fake_run(args):
            if args[0] == 'pdfimages':
                return listing
            Path(f'{args[-1]}.xml').write_text(xml, 'utf-8')
            return b''

        with tempfile.TemporaryDirectory() as work, mock.patch.object(pr, 'run', side_effect=fake_run):
            images = pr.page_images('x.pdf', 1, Path(work))
        self.assertEqual(images[1]['ppi'], [150])
        self.assertEqual(images[1]['boxes'], [[40.0, 80.0, 80.0, 100.0]])

    def test_unmapped_counts_replacement_private_use_and_control_only(self):
        self.assertEqual(pr.unmapped('ok\t\n\ufffd\ue010\x07'), 3)


class RasterAndInkTests(unittest.TestCase):
    def test_read_pgm_valid_and_short(self):
        with tempfile.TemporaryDirectory() as work:
            good = Path(work, 'good.pgm')
            good.write_bytes(b'P5\n2 2\n255\n\x00\x7f\x80\xff')
            self.assertEqual(pr.read_pgm(good), (2, 2, bytearray(b'\x00\x7f\x80\xff')))

            short = Path(work, 'short.pgm')
            short.write_bytes(b'P5\n2 2\n255\n\x00\x7f')
            with self.assertRaises(pr.RouteError):
                pr.read_pgm(short)

            bad = Path(work, 'bad.pgm')
            bad.write_bytes(b'P6\n2 2\n255\n')
            with self.assertRaises(pr.RouteError):
                pr.read_pgm(bad)

    def test_uncovered_ink_ignores_word_boxes_rules_and_specks(self):
        ink = []
        # Inside covered word box (10..30, 10..20)
        for y in range(10, 21):
            for x in range(10, 31):
                ink.append((x, y))
        # Thin horizontal rule (height 2 <= RULE_THICKNESS)
        for y in range(40, 42):
            for x in range(10, 60):
                ink.append((x, y))
        # Small speck (< MIN_AREA_INK)
        for y in range(60, 65):
            for x in range(10, 15):
                ink.append((x, y))
        # Real uncovered block (10x10 = 100 pixels)
        for y in range(80, 90):
            for x in range(50, 60):
                ink.append((x, y))

        raster = make_raster(120, 120, ink)
        words = [{'text': 'hello', 'box': (10.0, 10.0, 30.0, 20.0)}]
        outside, areas = pr.uncovered_ink(raster, words, scale=1.0)
        self.assertEqual(outside, 100 + 25 + 100)
        self.assertEqual(len(areas), 1)
        self.assertEqual(areas[0]['box'], [50.0, 80.0, 60.0, 90.0])
        self.assertEqual(areas[0]['ink'], 100)

    def test_skew_returns_none_for_sparse_ink_and_detects_tilt(self):
        self.assertIsNone(pr.skew(make_raster(50, 50, [(1, 1)] * 10)))
        import math

        angle = -3.0
        slope = math.tan(math.radians(angle))
        ink = []
        for row in (30, 60, 90, 120):
            for x in range(20, 180):
                y = round(row - x * slope)
                ink.append((x, y))
                ink.append((x, y + 1))
        measured = pr.skew(make_raster(200, 180, ink))
        self.assertIsNotNone(measured)
        self.assertAlmostEqual(measured, angle, delta=0.3)


class ReadingOrderAndSideBySideTests(unittest.TestCase):
    def test_leave_out_margins_only_drops_short_edge_blocks(self):
        header = make_block([make_line([('Page', (0, 0, 10, 10)), ('1', (12, 0, 18, 10))], (0, 0, 20, 10))], (0, 0, 20, 10))
        long_top = make_block([make_line([(f'w{i}', (i * 5, 0, i * 5 + 4, 10)) for i in range(11)], (0, 0, 60, 10))], (0, 0, 60, 10))
        body = make_block([make_line([('Body', (0, 200, 40, 212))], (0, 200, 40, 212))], (0, 200, 40, 212))
        footer = make_block([make_line([('9', (0, 760, 10, 770))], (0, 760, 10, 770))], (0, 760, 10, 770))
        kept, left_out = pr.leave_out_margins([header, long_top, body, footer], 800)
        self.assertEqual(kept, [long_top, body])
        self.assertEqual(left_out, [header, footer])

    def test_two_column_reading_order_respects_full_width_boundaries(self):
        def words_at(prefix, count, x0, x1, y0, y1):
            return make_line([(f'{prefix}{i}', (x0 + i, y0, x0 + i + 1, y1)) for i in range(count)], (x0, y0, x1, y1))

        title = make_block([words_at('t', 6, 50, 550, 40, 60)], (50, 40, 550, 60))
        left_top = make_block([words_at('lt', 10, 50, 260, 100, 120)], (50, 100, 260, 120))
        right_top = make_block([words_at('rt', 10, 340, 550, 100, 120)], (340, 100, 550, 120))
        mid = make_block([words_at('m', 6, 50, 550, 200, 220)], (50, 200, 550, 220))
        left_bot = make_block([words_at('lb', 10, 50, 260, 260, 280)], (50, 260, 260, 280))
        right_bot = make_block([words_at('rb', 10, 340, 550, 260, 280)], (340, 260, 550, 280))
        ordered, cols = pr.reading_order([title, right_top, left_top, mid, right_bot, left_bot], 600)
        self.assertEqual(cols, 2)
        first_words = [row[0]['words'][0]['text'] for row in ordered]
        self.assertEqual(first_words, ['t0', 'lt0', 'rt0', 'm0', 'lb0', 'rb0'])

    def test_parts_splits_around_ocr_and_separates_blocks(self):
        l1 = {'box': (10, 10, 80, 20), 'words': [{'text': 'A', 'box': (10, 10, 20, 20)}], 'block': 0, 'blockBox': (10, 10, 80, 20)}
        l2 = {'box': (10, 40, 80, 50), 'words': [{'text': 'B', 'box': (10, 40, 20, 50)}], 'block': 1, 'blockBox': (10, 40, 80, 50)}
        ocr = {'box': (10, 60, 80, 90), 'words': [], 'ocr': 1}
        l3 = {'box': (10, 100, 80, 110), 'words': [{'text': 'C', 'box': (10, 100, 20, 110)}], 'block': 2, 'blockBox': (10, 100, 80, 110)}
        result = pr.parts([[l1], [l2], [ocr], [l3]])
        self.assertEqual(result[0]['text'], 'A\n\nB')
        self.assertEqual(result[1]['ocr'], 1)
        self.assertEqual(result[2]['text'], 'C')

    def test_side_by_side_requires_aligned_gaps_or_multiple_lines(self):
        row1 = [make_line([('a', (10, 10, 30, 20))], (10, 10, 30, 20)), make_line([('b', (90, 10, 110, 20))], (90, 10, 110, 20))]
        row2 = [make_line([('c', (10, 24, 30, 34))], (10, 24, 30, 34)), make_line([('d', (90, 24, 110, 34))], (90, 24, 110, 34))]
        self.assertEqual(pr.side_by_side([row1, row2]), [[10, 10, 110, 34]])

        # Two single-line rows each with only one wide gap are ignored
        wide1 = [make_line([('a', (10, 10, 20, 20)), ('b', (80, 10, 90, 20))], (10, 10, 90, 20))]
        wide2 = [make_line([('c', (10, 24, 20, 34)), ('d', (80, 24, 90, 34))], (10, 24, 90, 34))]
        self.assertEqual(pr.side_by_side([wide1, wide2]), [])


class ComparePageTests(unittest.TestCase):
    def test_compare_page_handles_zero_size_boxes_and_blank_reference_text(self):
        result = {
            'parts': [{'text': 'hi', 'box': [0, 0, 50, 10]}, {'ocr': 1, 'box': [0, 20, 50, 20]}],
            'words': [{'text': 'hi', 'box': [10, 2, 20, 8], 'part': 0}],
            'leftOut': [],
        }
        page = {
            'textLayer': 'full',
            'readingOrder': ['r1'],
            'regions': [
                {'id': 'r1', 'kind': 'paragraph', 'layer': 'text', 'transcribe': True, 'bbox': [0, 0, 50, 10], 'text': '   \ufe02  '},
            ],
        }
        regions, order = pr.compare_page(result, page)
        self.assertEqual(regions[0]['routed'], 'text')
        self.assertEqual(order['expected'], ['r1'])

    def test_hindi_text_and_distance_and_empty_inputs(self):
        hindi = 'नमस्ते\u200dदुनिया'
        self.assertEqual(pr.unmapped(hindi), 0)
        self.assertEqual(pr.distance('नमस्ते', 'नमस्ते'), 0)
        self.assertEqual(pr.distance('नमस्ते', 'नमस्ता'), 1)
        self.assertEqual(pr.normalized('  हिन्दी\ufe02  पाठ  '), 'हिन्दी पाठ')
        self.assertEqual(pr.leave_out_margins([], 800), ([], []))
        self.assertEqual(pr.rows([]), [])
        self.assertEqual(pr.parts([]), [])
        self.assertEqual(pr.side_by_side([]), [])
        self.assertIsNone(pr.find_gutter([], 600))

    def test_document_info_empty_and_negative_pages(self):
        tmp = tempfile.NamedTemporaryFile(delete=False)
        tmp.write(b'%PDF-1.7')
        tmp.close()
        self.addCleanup(lambda: Path(tmp.name).unlink(missing_ok=True))
        for raw, code in ((b'Pages: \n', 'unreadable'), (b'Pages: -3\n', 'no-pages')):
            with self.subTest(raw=raw), mock.patch.object(pr, 'run', return_value=raw):
                with self.assertRaises(pr.RouteError) as caught:
                    pr.document_info(tmp.name, 10)
                self.assertEqual(caught.exception.code, code)

    def test_uncovered_ink_with_out_of_bounds_words_and_random_layout(self):
        import random

        raster = make_raster(40, 40, [(5, 5), (35, 35)])
        words = [
            {'text': 'far-right', 'box': (200.0, 0.0, 220.0, 20.0)},
            {'text': 'far-left', 'box': (-50.0, 0.0, -10.0, 20.0)},
        ]
        outside, areas = pr.uncovered_ink(raster, words, scale=1.0)
        self.assertEqual(outside, 2)
        self.assertEqual(areas, [])

        # Random blocks preserve word count across reading_order + parts
        rng = random.Random(7)
        for _ in range(30):
            blocks = []
            expected_words = 0
            for i in range(rng.randint(0, 12)):
                x0 = rng.uniform(0, 500)
                y0 = rng.uniform(0, 700)
                x1 = x0 + rng.uniform(5, 100)
                y1 = y0 + rng.uniform(5, 25)
                nwords = rng.randint(1, 5)
                expected_words += nwords
                words = [(f'w{i}_{k}', (x0 + k, y0, x0 + k + 1, y1)) for k in range(nwords)]
                blocks.append(make_block([make_line(words, (x0, y0, x1, y1))], (x0, y0, x1, y1)))
            ordered, cols = pr.reading_order(blocks, 600)
            self.assertIn(cols, (1, 2))
            got_parts = pr.parts(ordered)
            self.assertEqual(sum(len(p['words']) for p in got_parts), expected_words)
            pr.side_by_side(ordered)


if __name__ == '__main__':
    unittest.main()
