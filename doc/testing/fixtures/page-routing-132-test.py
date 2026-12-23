#!/usr/bin/env python3
"""Unit tests for page-routing-132.py. Standard library only.

The tests that run Poppler are skipped when pdftotext is missing. The others
need nothing beyond Python.

Run: python3 doc/testing/fixtures/page-routing-132-test.py
"""

import importlib.util
import json
import shutil
import subprocess
import sys
import unittest
from unittest import mock
import zlib
from pathlib import Path
from tempfile import TemporaryDirectory

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
SCRIPT = HERE / 'page-routing-132.py'
FIXTURES = HERE / 'recognition-105'
SPEC = importlib.util.spec_from_file_location('pagerouting', SCRIPT)
router = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(router)
POPPLER = all(shutil.which(tool) for tool in ('pdfinfo', 'pdftotext', 'pdftohtml', 'pdfimages', 'pdffonts', 'pdftoppm'))
needs_poppler = unittest.skipUnless(POPPLER, 'Poppler command-line tools are not installed')


# --------------------------------------------------------------------------
# Synthetic PDFs written by hand, so the tests need no TeX


def bars(width, height, rows, word=60, gap=20, thickness=20):
    """A white greyscale image with rows of dark bars that look like lines of words to an ink detector."""
    pixels = bytearray(b'\xff' * (width * height))
    for top in rows:
        for y in range(top, top + thickness):
            for left in range(20, width - word, word + gap):
                pixels[y * width + left:y * width + left + word] = b'\x00' * word
    return width, height, bytes(pixels)


def text(lines, invisible=False):
    """Helvetica lines at (x, y) in PDF coordinates, y measured from the bottom of the page."""
    mode = b'3 Tr ' if invisible else b''
    return b''.join(b'BT %s/F1 12 Tf %d %d Td (%s) Tj ET\n' % (mode, x, y, words.encode()) for x, y, words in lines)


def make_pdf(path, pages):
    """Write a PDF. Each page is a dict with 'content' and optionally 'image' (width, height, pixels) and 'rotate'."""
    objects = {3: b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'}
    kids, number = [], 4
    for page in pages:
        resources = b'/Font << /F1 3 0 R >>'
        if 'image' in page:
            width, height, pixels = page['image']
            data = zlib.compress(pixels)
            objects[number] = (b'<< /Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace /DeviceGray '
                               b'/BitsPerComponent 8 /Filter /FlateDecode /Length %d >>\nstream\n'
                               % (width, height, len(data)) + data + b'\nendstream')
            resources += b' /XObject << /Im1 %d 0 R >>' % number
            number += 1
        content = page.get('content', b'')
        objects[number] = b'<< /Length %d >>\nstream\n' % len(content) + content + b'\nendstream'
        rotate = b' /Rotate %d' % page['rotate'] if page.get('rotate') else b''
        objects[number + 1] = (b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << %s >> '
                               b'/Contents %d 0 R%s >>' % (resources, number, rotate))
        kids.append(number + 1)
        number += 2
    objects[1] = b'<< /Type /Catalog /Pages 2 0 R >>'
    objects[2] = b'<< /Type /Pages /Kids [%s] /Count %d >>' % (b' '.join(b'%d 0 R' % kid for kid in kids), len(kids))
    out = bytearray(b'%PDF-1.4\n')
    offsets = {}
    for key in sorted(objects):
        offsets[key] = len(out)
        out += b'%d 0 obj\n' % key + objects[key] + b'\nendobj\n'
    start = len(out)
    out += b'xref\n0 %d\n0000000000 65535 f \n' % number
    out += b''.join(b'%010d 00000 n \n' % offsets[key] for key in range(1, number))
    out += b'trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n' % (number, start)
    Path(path).write_bytes(bytes(out))
    return Path(path)


ABOVE = 'This line of the handout comes before the pasted image.'
BELOW = 'This line comes after it and ends the page.'
# Content that a viewer shows upright once the page's /Rotate is applied, as on a landscape page.
UPRIGHT = {0: b'', 90: b'0 1 -1 0 595 0 cm', 180: b'-1 0 0 -1 595 842 cm', 270: b'0 -1 1 0 0 842 cm'}


def mixed_page(rotate=0):
    """A line of text, a pasted image with two rows of bars and no text layer, and another line.

    However the page is rotated, the image is shown at x 100 to 500 pt and 242 to 342 pt from the top.
    """
    top = (595 if rotate % 180 else 842) - 142
    content = (b'q %s\n' % UPRIGHT[rotate] + text([(72, top, ABOVE)])
               + b'q 400 0 0 100 100 %d cm /Im1 Do Q\n' % (top - 200) + text([(72, top - 260, BELOW)]) + b'Q\n')
    page = {'image': bars(800, 200, (40, 120)), 'content': content}
    if rotate:
        page['rotate'] = rotate
    return page


def line(x0, y0, x1, y1, words, block=0):
    return {'box': (x0, y0, x1, y1), 'words': [{'text': word, 'box': (x0, y0, x1, y1)} for word in words.split()],
            'block': block, 'blockBox': (x0, y0, x1, y1)}


# --------------------------------------------------------------------------
# Layout and ink, without Poppler


class Layout(unittest.TestCase):
    def test_rows_join_table_cells_and_keep_paragraph_lines_apart(self):
        cells = [line(300, 100, 320, 110, '1'), line(200, 100, 240, 110, 'n'), line(400, 101, 450, 111, '0.25')]
        paragraph = [line(72, 130, 500, 140, 'first line'), line(72, 142, 500, 152, 'second line')]
        ordered = router.rows(paragraph + cells)
        self.assertEqual([[item['words'][0]['text'] for item in row] for row in ordered],
                         [['n', '1', '0.25'], ['first'], ['second']])

    def test_an_area_for_recognition_is_a_row_of_its_own(self):
        area = {'box': (72, 98, 200, 112), 'words': [], 'ocr': 1, 'block': 1}
        ordered = router.rows([line(250, 100, 300, 110, 'beside'), area])
        self.assertEqual(len(ordered), 2)

    def test_gutter_found_between_two_columns_only(self):
        columns = [line(50, y, 280, y + 9, 'left column words here') for y in range(100, 300, 12)]
        columns += [line(310, y, 540, y + 9, 'right column words here') for y in range(100, 300, 12)]
        gutter = router.find_gutter(columns, 595)
        self.assertTrue(280 <= gutter <= 310, gutter)
        single = [line(70, y, 525, y + 9, 'a full width line of a single column page') for y in range(100, 400, 12)]
        single += [line(260, 410, 330, 420, 'x = y')]
        self.assertIsNone(router.find_gutter(single, 595))
        self.assertIsNone(router.find_gutter(columns[:3], 595))

    def test_two_columns_read_left_then_right_between_full_width_blocks(self):
        def block(x0, y0, x1, y1, words):
            return {'box': (x0, y0, x1, y1), 'lines': [line(x0, y0, x1, y1, words)]}
        blocks = [
            block(50, 60, 540, 72, 'Title spanning both columns'),
            block(310, 90, 540, 160, 'right one ' * 6), block(50, 90, 280, 160, 'left one ' * 6),
            block(50, 170, 280, 240, 'left two ' * 6), block(310, 170, 540, 240, 'right two ' * 6),
            block(50, 260, 540, 300, 'figure caption across the page'),
            block(310, 320, 540, 380, 'right three ' * 6), block(50, 320, 280, 380, 'left three ' * 6),
        ]
        ordered, columns = router.reading_order(blocks, 595)
        self.assertEqual(columns, 2)
        firsts = [row[0]['words'][0]['text'] + row[0]['words'][1]['text'] for row in ordered]
        self.assertEqual(firsts, ['Titlespanning', 'leftone', 'lefttwo', 'rightone', 'righttwo', 'figurecaption',
                                  'leftthree', 'rightthree'])

    def test_parts_put_areas_for_recognition_in_reading_order(self):
        ordered = [[line(72, 80, 300, 90, 'Question five', 0)], [line(72, 95, 300, 105, 'Use the identity', 1)],
                   [{'box': (72, 113, 208, 122), 'words': [], 'ocr': 1, 'block': 2}],
                   [line(72, 170, 300, 180, 'Then evaluate', 3)]]
        result = router.parts(ordered)
        self.assertEqual([part.get('text', part.get('ocr')) for part in result],
                         ['Question five\n\nUse the identity', 1, 'Then evaluate'])
        cells = [[line(x, y, x + 40, y + 9, 'cell', block) for block, x in enumerate((300, 360))] for y in (200, 212)]
        self.assertEqual(router.parts(cells)[0]['text'], 'cell cell\ncell cell')
        self.assertEqual(result[0]['box'], [72, 80, 300, 105])
        self.assertEqual(result[0]['blocks'], [[72, 80, 300, 90], [72, 95, 300, 105]])
        self.assertEqual([len(part['words']) for part in result], [5, 0, 2])

    def test_side_by_side_needs_two_consecutive_rows_of_pieces(self):
        heading = [line(50, 100, 58, 110, '1'), line(70, 100, 150, 110, 'Introduction')]
        table = [[line(x, y, x + 40, y + 9, 'cell') for x in (300, 360, 420)] for y in (200, 212, 224)]
        self.assertEqual(router.side_by_side([heading, [line(50, 120, 280, 130, 'text')]]), [])
        paragraph = [line(50, 120, 280, 130, 'text')]
        self.assertEqual(router.side_by_side([heading, paragraph, *table, paragraph]), [[300, 200, 460, 233]])
        later = [line(300, 260, 340, 269, '3'), line(350, 260, 400, 269, 'Results')]
        self.assertEqual(router.side_by_side([*table, later]), [[300, 200, 460, 233]])

    def test_side_by_side_finds_cells_joined_into_one_line(self):
        def joined(y, gaps):
            """A line of 20-point words with the given spaces between them."""
            words, x = [], 100
            for gap in [*gaps, 0]:
                words.append({'text': 'cell', 'box': (x, y, x + 20, y + 9)})
                x += 20 + gap
            return [{'box': (100, y, words[-1]['box'][2], y + 9), 'words': words}]
        table = [joined(200, (13, 10)), joined(212, (10, 13)), joined(224, (10, 14))]
        self.assertEqual(router.side_by_side(table), [[100, 200, 184, 233]])
        self.assertEqual(router.side_by_side(table[:2]), [[100, 200, 183, 221]])
        # words of running text, two loosely set lines, and wide spaces that do not line up
        self.assertEqual(router.side_by_side([joined(y, (4, 6, 5)) for y in (200, 212, 224)]), [])
        self.assertEqual(router.side_by_side([joined(200, (12, 4)), joined(212, (12, 4))]), [])
        self.assertEqual(router.side_by_side([joined(200, (12, 4, 4)), joined(212, (4, 4, 12)), joined(224, (12, 4, 4))]), [])

    def test_margins_leave_out_short_blocks_only(self):
        def block(top, bottom, words):
            return {'box': (50, top, 540, bottom), 'lines': [line(50, top, 540, bottom, words)]}
        kept, left_out = router.leave_out_margins(
            [block(40, 50, 'Running header'), block(70, 85, 'Title'), block(800, 810, '7'),
             block(20, 60, 'a long block of text that starts in the top band ' * 2)], 842)
        self.assertEqual([b['lines'][0]['words'][0]['text'] for b in left_out], ['Running', '7'])
        self.assertEqual(len(kept), 2)

    def test_unmapped_counts_replacement_private_use_and_control_characters(self):
        self.assertEqual(router.unmapped('a\ufffdb\uf8f1c\x01d\ne'), 3)


class Ink(unittest.TestCase):
    def raster(self, width=200, height=120):
        return width, height, bytearray(b'\xff' * (width * height))

    @staticmethod
    def paint(raster, x0, y0, x1, y1, value=0):
        width, _, pixels = raster
        for y in range(y0, y1):
            pixels[y * width + x0:y * width + x1] = bytes([value]) * (x1 - x0)

    def test_covered_ink_rules_and_specks_are_not_areas(self):
        raster = self.raster()
        self.paint(raster, 10, 10, 60, 20)    # a word with a text layer
        self.paint(raster, 10, 40, 190, 41)   # a fraction bar or table rule
        self.paint(raster, 150, 5, 152, 7)    # a speck
        self.paint(raster, 20, 70, 50, 82)    # two words with no text layer
        self.paint(raster, 56, 70, 90, 82)
        self.paint(raster, 140, 60, 145, 100, value=200)  # light grey, not ink
        words = [{'text': 'word', 'box': (10, 10, 60, 20)}]
        outside, areas = router.uncovered_ink(raster, words, 1.0)
        self.assertEqual(outside, 180 + 4 + 2 * 12 * 30 + 12 * 34 - 12 * 30)
        self.assertEqual(areas, [{'box': [20.0, 70.0, 90.0, 82.0], 'ink': 12 * 30 + 12 * 34}])

    def test_skew_of_tilted_lines(self):
        import math
        width, height = 600, 400
        for degrees in (-2.0, 0.0, 1.5):
            raster = self.raster(width, height)
            slope = math.tan(math.radians(degrees))
            for base in range(60, 360, 30):
                for x in range(40, 560):
                    if (x // 25) % 4 != 3:
                        y = round(base - x * slope)
                        for dy in range(4):
                            raster[2][(y + dy) * width + x] = 0
            with self.subTest(degrees=degrees):
                self.assertAlmostEqual(router.skew(raster), degrees, delta=0.15)


class Refusals(unittest.TestCase):
    def test_not_a_pdf(self):
        with TemporaryDirectory() as work:
            path = Path(work) / 'notes.pdf'
            path.write_bytes(b'\x89PNG\r\n\x1a\n')
            with self.assertRaisesRegex(router.RouteError, 'not a PDF'):
                router.document_info(path, 10)

    def test_too_large(self):
        with TemporaryDirectory() as work:
            path = Path(work) / 'big.pdf'
            path.write_bytes(b'%PDF-1.4\n' + b'0' * 64)
            with mock.patch.object(router, 'MAX_BYTES', 32), self.assertRaisesRegex(router.RouteError, 'byte limit'):
                router.document_info(path, 10)

    def test_encrypted_and_long_files(self):
        with TemporaryDirectory() as work:
            path = Path(work) / 'locked.pdf'
            path.write_bytes(b'%PDF-1.4\n')
            for info, message in [(b'Pages: 2\nEncrypted: yes (print:yes copy:no)\n', 'encrypted'),
                                  (b'Pages: 11\nEncrypted: no\n', '11 pages, over the 10 page limit'),
                                  (b'Pages: 0\nEncrypted: no\n', 'no pages'),
                                  (b'Pages: 2\nEncrypted: no\nPage    1 size: 595 x 842 pts\n'
                                   b'Page    2 size: 2384 x 3370 pts (A0)\n', 'page 2 is 2384 x 3370 pt')]:
                with self.subTest(message=message), mock.patch.object(router, 'run', return_value=info), \
                        self.assertRaisesRegex(router.RouteError, message):
                    router.document_info(path, 10)


# --------------------------------------------------------------------------
# Routing real PDFs with Poppler


@needs_poppler
class Fixtures(unittest.TestCase):
    """The #105 fixtures: a searchable two-column page and a digital, scanned and pasted worksheet."""

    def test_pages_route_by_text_layer(self):
        searchable = router.route(FIXTURES / 'two-column.pdf')
        self.assertEqual(searchable['routes'], {'text': [1], 'mixed': [], 'ocr': [], 'blank': []})
        mixed = router.route(FIXTURES / 'mixed-scan.pdf')
        self.assertEqual(mixed['routes'], {'text': [1], 'mixed': [3], 'ocr': [2], 'blank': []})
        self.assertEqual([page['page'] for page in mixed['results']], [1, 2, 3])
        self.assertEqual([page['textLayer'] for page in mixed['results']], ['full', 'none', 'partial'])
        scanned = mixed['results'][1]
        self.assertEqual(scanned['parts'], [{'ocr': 1, 'box': [0.0, 0.0, 595.28, 841.89]}])
        self.assertEqual(scanned['quality']['scanPpi'], 150)
        self.assertEqual(len(mixed['results'][2]['ocrRegions']), 2)

    def test_check_against_the_manifest_passes(self):
        with mock.patch('builtins.print'):
            failures, report = router.check(FIXTURES)
        self.assertEqual(failures, 0)
        pages = [(entry['file'], page['page'], page['route']) for entry in report['fixtures'] for page in entry['pages']]
        self.assertEqual(pages, [('two-column.pdf', 1, 'text'), ('mixed-scan.pdf', 1, 'text'),
                                 ('mixed-scan.pdf', 2, 'ocr'), ('mixed-scan.pdf', 3, 'mixed')])


@needs_poppler
class Synthetic(unittest.TestCase):
    def setUp(self):
        self.work = TemporaryDirectory()
        self.directory = Path(self.work.name)

    def tearDown(self):
        self.work.cleanup()

    def route(self, pages, **options):
        return router.route(make_pdf(self.directory / 'input.pdf', pages), **options)

    def codes(self, page):
        return {item['code'] for item in page['warnings']}

    def test_blank_page_is_left_out(self):
        page = self.route([{'content': b''}])['results'][0]
        self.assertEqual((page['route'], page['parts']), ('blank', []))
        self.assertEqual(self.codes(page), {'blank-page'})

    def test_image_without_text_goes_to_recognition(self):
        page = self.route([{'image': bars(600, 848, range(60, 800, 40)), 'content': b'q 595 0 0 842 0 0 cm /Im1 Do Q'}])
        page = page['results'][0]
        self.assertEqual((page['route'], page['textLayer']), ('ocr', 'none'))
        self.assertEqual(page['quality']['scanPpi'], 73)  # 600 pixels across 595 pt
        self.assertEqual(self.codes(page), {'no-text-layer', 'low-resolution'})

    def test_pasted_image_between_lines_is_routed_in_place(self):
        page = self.route([mixed_page()], words=True)['results'][0]
        self.assertEqual((page['route'], page['textLayer']), ('mixed', 'partial'))
        self.assertEqual([part.get('ocr', 'text') for part in page['parts']], ['text', 1, 2, 'text'])
        self.assertEqual([part.get('text') for part in page['parts']], [ABOVE, None, None, BELOW])
        self.assertEqual({word['part'] for word in page['words']}, {0, 3})
        self.assertEqual(self.codes(page), {'partial-text-layer', 'low-resolution'})

    def test_rotated_pages_keep_the_tools_in_step(self):
        for rotate in (0, 90, 180, 270):
            page = self.route([mixed_page(rotate)], words=True)['results'][0]
            with self.subTest(rotate=rotate):
                self.assertEqual((page['route'], page['rotation']), ('mixed', rotate))
                self.assertEqual(page['size'], [842.0, 595.0] if rotate % 180 else [595.0, 842.0])
                self.assertEqual([part.get('ocr', 'text') for part in page['parts']], ['text', 1, 2, 'text'])
                self.assertEqual(page['parts'][0]['text'], ABOVE)
                self.assertEqual(len(page['words']), 19)
                for region in page['ocrRegions']:
                    left, top, right, bottom = region['box']
                    self.assertTrue(100 <= left and right <= 500 and 242 <= top and bottom <= 342, region)
                self.assertNotIn('drawing', self.codes(page))

    def test_invisible_text_over_a_scan_is_used_with_a_warning(self):
        page = self.route([{'image': (595, 842, b'\xff' * 595 * 842), 'content': b'q 595 0 0 842 0 0 cm /Im1 Do Q\n'
                            + text([(72, 760, 'Searchable scan with an earlier OCR layer')], invisible=True)}])
        page = page['results'][0]
        self.assertEqual(page['route'], 'text')
        self.assertIn('text-over-image', self.codes(page))

    def test_drawn_content_is_not_sent_to_recognition_beside_text(self):
        drawing = b'0 g 100 300 200 150 re f\n'
        page = self.route([{'content': text([(72, 700, ABOVE), (72, 440, BELOW)]) + drawing}])['results'][0]
        self.assertEqual((page['route'], page['ocrRegions']), ('text', []))
        self.assertIn('drawing', self.codes(page))
        drawn_only = self.route([{'content': drawing}])['results'][0]
        self.assertEqual(drawn_only['route'], 'ocr')
        self.assertIn('drawn-page', self.codes(drawn_only))

    def test_mixed_document_keeps_source_page_numbers(self):
        result = self.route([{'content': text([(72, 700, ABOVE)])}, {'content': b''}, mixed_page(),
                             {'image': bars(600, 848, range(60, 800, 40)), 'content': b'q 595 0 0 842 0 0 cm /Im1 Do Q'}])
        self.assertEqual(result['routes'], {'text': [1], 'mixed': [3], 'ocr': [4], 'blank': [2]})
        self.assertEqual([page['page'] for page in result['results']], [1, 2, 3, 4])
        self.assertEqual(result['needsReview'], [2, 3, 4])

    def test_rasters_for_recognition(self):
        raster_dir = self.directory / 'rasters'
        result = self.route([mixed_page(), {'image': bars(600, 848, range(60, 800, 40)),
                                            'content': b'q 595 0 0 842 0 0 cm /Im1 Do Q'}], raster_dir=raster_dir)
        files = sorted(path.name for path in raster_dir.iterdir())
        self.assertEqual(files, ['page-1-area-1.png', 'page-1-area-2.png', 'page-2.png'])
        whole = result['results'][1]['ocrRegions'][0]
        self.assertEqual((whole['file'], whole['dpi']), ('page-2.png', 300))
        self.assertLessEqual(abs(whole['pixels'][0] - 2480) + abs(whole['pixels'][1] - 3508), 4)
        with self.assertRaises(FileExistsError):
            self.route([mixed_page()], raster_dir=raster_dir)

    def test_oversized_images_are_refused_before_they_are_decoded(self):
        path = make_pdf(self.directory / 'large.pdf', [mixed_page()])
        with mock.patch.object(router, 'MAX_IMAGE_PIXELS', 800 * 200 - 1), \
                self.assertRaisesRegex(router.RouteError, '160000 pixels'):
            router.route(path)
        self.assertEqual(router.route(path)['routes']['mixed'], [1])

    def test_malformed_pdf_is_refused(self):
        path = self.directory / 'broken.pdf'
        path.write_bytes(b'%PDF-1.4\nthis is not a PDF body\n')
        with self.assertRaises(router.RouteError):
            router.route(path)

    def test_command_line_reports_refusals_as_json(self):
        path = self.directory / 'notes.pdf'
        path.write_text('plain text')
        process = subprocess.run([sys.executable, str(SCRIPT), 'route', str(path)], capture_output=True, text=True,
                                 check=False)
        self.assertEqual(process.returncode, 2)
        self.assertEqual(json.loads(process.stdout), {'file': 'notes.pdf', 'refused':
                                                      'not a PDF: no %PDF- header in the first 1024 bytes'})


if __name__ == '__main__':
    unittest.main(verbosity=2)
