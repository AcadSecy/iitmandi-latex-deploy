#!/usr/bin/env python3
"""Route the pages of a PDF by whether they have a usable text layer.

route PDF        prints the routing of every page as JSON: the source page
                 number, the route (text, ocr, mixed or blank), the text taken
                 from the text layer in reading order, the areas that still need
                 recognition, quality measures and review warnings.
check DIR        routes the #105 fixtures in DIR and compares each page and
                 region with its manifest.

Standard library only. Needs Poppler's pdfinfo, pdftotext, pdftohtml,
pdfimages, pdffonts and pdftoppm, which the platform's TeX Live image already
has. The conversion pilot's worker (convert.py beside this file, #143) imports
it; doc/testing/fixtures/page-routing-132.py links here so that #132's commands
keep working. doc/testing/page-routing-132.md describes the output and the
evidence.
"""

import argparse
from collections import deque
import hashlib
import json
import math
import os
from pathlib import Path
import re
import signal
import subprocess
import sys
from tempfile import TemporaryDirectory
import xml.etree.ElementTree as ET


MAX_BYTES = 10 * 1024 * 1024  # #71's proposed pilot limits
MAX_PAGES = 10
MAX_PAGE_SIDE = 1728  # points (24 inches); larger pages would make very large renderings
MAX_IMAGE_PIXELS = 100_000_000  # all images together; ten A4 pages scanned at 300 dpi are 87 million
TIMEOUT = 30  # seconds for each Poppler call
RENDER_DPI = 100  # enough to find the ink of 8 pt text that has no text layer
OCR_DPI = 300
OCR_MAX_PIXELS = 10_000_000  # an A4 page at 300 dpi is 8.7 megapixels
INK = 128  # grey level below which a pixel counts as ink, as in #105's check

# A page counts as having no text layer when it has fewer words than this.
MIN_WORDS = 3
# Ink outside every text-layer word box is content without a text layer once a
# group of it holds this many pixels at RENDER_DPI. Thinner groups are rules
# (fraction bars, table lines); smaller ones are specks.
MIN_AREA_INK = 40
RULE_THICKNESS = 2  # pixels at RENDER_DPI
WORD_MARGIN = 2  # pixels added around each word box before looking for uncovered ink
MERGE_GAP = (12, 6)  # horizontal and vertical gap in points that joins nearby ink into one area
DRAWING_SHARE = 0.005  # drawn areas smaller than this share of the page (brace pieces, symbols) need no warning
ROW_GAP = 8  # points between rows that still belong to one table or equation
CELL_GAP = 8  # points of space inside a line that may separate two cells; words are 3 to 6 apart
CELL_GAP_LETTERS = 1.6  # and at least this many average letters, so that large type does not count
MARGIN_BAND = 0.075  # share of the page height at top and bottom where headers and page numbers sit
LOW_SCAN_PPI = 200
SKEW_WARNING = 0.5  # degrees
MATH_FONT = re.compile(r'math|^cm(mi|sy|ex|bsy)|^ms(am|bm)|^eu(fm|rm|rb|sm|ex)|^rsfs|^stmary|symbol|^wasy|^esint',
                       re.IGNORECASE)
XHTML = '{http://www.w3.org/1999/xhtml}'


class RouteError(Exception):
    """The PDF was refused before any page was routed.

    code names the reason for the conversion pilot's worker, which shows each one with its own message.
    """

    def __init__(self, message, code='unreadable'):
        super().__init__(message)
        self.code = code


# --------------------------------------------------------------------------
# Running Poppler


def run(args, timeout=TIMEOUT):
    """Run one command in its own process group and kill the group on timeout."""
    with subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE, stdin=subprocess.DEVNULL,
                          start_new_session=True) as process:
        try:
            output, errors = process.communicate(timeout=timeout)
        except subprocess.TimeoutExpired:
            os.killpg(process.pid, signal.SIGKILL)
            process.communicate()
            raise RouteError(f'{Path(args[0]).name} took longer than {timeout} s', 'tool-timeout') from None
        except BaseException:
            os.killpg(process.pid, signal.SIGKILL)
            process.communicate()
            raise
    if process.returncode:
        message = errors.decode('utf-8', 'replace').strip().splitlines()
        detail = message[-1] if message else ''
        # pdfinfo and the others stop before reading a page when the PDF needs a password to open
        code = 'encrypted' if 'password' in detail.lower() else 'unreadable'
        raise RouteError(f'{Path(args[0]).name} exited {process.returncode}: {detail}', code)
    return output


def poppler_version():
    output = subprocess.run(['pdftotext', '-v'], capture_output=True, text=True, check=False)
    match = re.search(r'version (\S+)', output.stderr + output.stdout)
    return match.group(1) if match else 'unknown'


def document_info(pdf, max_pages):
    """Refuse files that are not PDFs, too large, encrypted, too long or with oversized pages.

    Returns the page count and the rotation of each page.
    """
    with open(pdf, 'rb') as handle:
        head = handle.read(1024)
    if b'%PDF-' not in head:
        raise RouteError('not a PDF: no %PDF- header in the first 1024 bytes', 'not-pdf')
    size = os.path.getsize(pdf)
    if size > MAX_BYTES:
        raise RouteError(f'file is {size} bytes, over the {MAX_BYTES} byte limit', 'too-large')
    info = run(['pdfinfo', str(pdf)]).decode('utf-8', 'replace')
    fields = dict(line.split(':', 1) for line in info.splitlines() if ':' in line)
    if fields.get('Encrypted', 'no').strip().startswith('yes'):
        raise RouteError('the PDF is encrypted; remove the password and upload it again', 'encrypted')
    try:
        pages = int(fields.get('Pages', '0').strip())
    except ValueError as error:
        raise RouteError(f'could not read page count: {error}', 'unreadable') from error
    if pages < 1:
        raise RouteError('the PDF has no pages', 'no-pages')
    if pages > max_pages:
        raise RouteError(f'the PDF has {pages} pages, over the {max_pages} page limit', 'too-many-pages')
    boxes = run(['pdfinfo', '-f', '1', '-l', str(pages), str(pdf)]).decode('utf-8', 'replace')
    for page, width, height in re.findall(r'Page\s+(\d+) size:\s+([\d.e+]+) x ([\d.e+]+)', boxes):
        if max(float(width), float(height)) > MAX_PAGE_SIDE:
            raise RouteError(f'page {page} is {float(width):.0f} x {float(height):.0f} pt, over the '
                             f'{MAX_PAGE_SIDE} pt limit for a side', 'page-too-large')
    rotation = {int(page): int(angle) for page, angle in re.findall(r'Page\s+(\d+) rot:\s+(-?\d+)', boxes)}
    return pages, rotation


# --------------------------------------------------------------------------
# Reading the text layer


def text_layer(pdf, pages):
    """Words, lines and blocks of every page from pdftotext -bbox-layout, in page points."""
    markup = run(['pdftotext', '-bbox-layout', '-f', '1', '-l', str(pages), str(pdf), '-'])
    markup = re.sub(rb'<!DOCTYPE[^>]*>', b'', markup, count=1)
    # Glyphs without a Unicode mapping can come out as control characters, which XML forbids.
    markup = re.sub(rb'[\x00-\x08\x0b\x0c\x0e-\x1f]', '\ufffd'.encode(), markup)
    try:
        root = ET.fromstring(markup)
    except ET.ParseError as error:
        raise RouteError(f'could not read the text layer: {error}') from error
    result = []
    for page in root.iter(XHTML + 'page'):
        blocks = []
        for block in page.iter(XHTML + 'block'):
            lines = []
            for line in block.iter(XHTML + 'line'):
                words = [{'text': word.text or '', 'box': box(word)} for word in line.iter(XHTML + 'word')]
                if words:
                    lines.append({'box': box(line), 'words': words})
            if lines:
                blocks.append({'box': box(block), 'lines': lines})
        result.append({'size': (float(page.get('width')), float(page.get('height'))), 'blocks': blocks})
    if len(result) != pages:
        raise RouteError(f'pdftotext returned {len(result)} pages for a {pages} page PDF')
    return result


def box(element):
    return tuple(float(element.get(key)) for key in ('xMin', 'yMin', 'xMax', 'yMax'))


def page_images(pdf, pages, scratch):
    """Images on each page: where they sit, in points, from pdftohtml, and their resolution from pdfimages.

    pdfimages only lists the images, so their size is checked before pdftohtml decodes them into scratch.
    """
    images = {page: {'boxes': [], 'ppi': []} for page in range(1, pages + 1)}
    listing = run(['pdfimages', '-list', '-f', '1', '-l', str(pages), str(pdf)]).decode('utf-8', 'replace')
    rows = [line.split() for line in listing.splitlines()[2:]]
    rows = [fields for fields in rows if len(fields) >= 14 and fields[0].isdigit()]
    pixels = sum(int(fields[3]) * int(fields[4]) for fields in rows if fields[3].isdigit() and fields[4].isdigit())
    if pixels > MAX_IMAGE_PIXELS:
        raise RouteError(f'the images hold {pixels} pixels, over the {MAX_IMAGE_PIXELS} pixel limit',
                         'too-many-pixels')
    for fields in rows:
        if fields[2] == 'image' and fields[12].isdigit() and fields[13].isdigit():
            images.setdefault(int(fields[0]), {'boxes': [], 'ppi': []})['ppi'].append(min(int(fields[12]), int(fields[13])))
    run(['pdftohtml', '-xml', '-q', '-zoom', '1', '-f', '1', '-l', str(pages), str(pdf), str(scratch / 'images')])
    markup = (scratch / 'images.xml').read_text('utf-8', 'replace')
    page = None
    for tag in re.finditer(r'<page number="(\d+)"|<image top="(-?[\d.]+)" left="(-?[\d.]+)" '
                           r'width="(-?[\d.]+)" height="(-?[\d.]+)"', markup):
        if tag.group(1):
            page = int(tag.group(1))
        elif page in images:
            top, left, width, height = (float(tag.group(index)) for index in (2, 3, 4, 5))
            # On rotated pages pdftohtml can give a negative width or height.
            images[page]['boxes'].append([min(left, left + width), min(top, top + height),
                                          max(left, left + width), max(top, top + height)])
    return images


def page_fonts(pdf, page):
    listing = run(['pdffonts', '-f', str(page), '-l', str(page), str(pdf)]).decode('utf-8', 'replace')
    return sorted({line.split()[0].split('+')[-1] for line in listing.splitlines()[2:] if line.split()})


def unmapped(text):
    """Characters that a missing ToUnicode map leaves behind: replacement, private use and control characters."""
    return sum(1 for char in text if char == '\ufffd' or '\ue000' <= char <= '\uf8ff' or (char < ' ' and char not in '\t\n'))


# --------------------------------------------------------------------------
# Finding ink that has no text layer


def render(pdf, page, directory, dpi=RENDER_DPI):
    stem = directory / f'render-{page}'
    run(['pdftoppm', '-r', str(dpi), '-gray', '-f', str(page), '-l', str(page), '-singlefile', str(pdf), str(stem)])
    return read_pgm(stem.with_suffix('.pgm'))


def read_pgm(path):
    data = path.read_bytes()
    match = re.match(rb'P5\s+(\d+)\s+(\d+)\s+(\d+)\s', data)
    if not match or match.group(3) != b'255':
        raise RouteError(f'unexpected raster from pdftoppm: {path.name}')
    width, height = int(match.group(1)), int(match.group(2))
    pixels = bytearray(data[match.end():match.end() + width * height])
    if len(pixels) != width * height:
        raise RouteError(f'short raster from pdftoppm: {path.name}')
    return width, height, pixels


INK_TABLE = bytes(1 if value < INK else 0 for value in range(256))


def ink_pixels(raster):
    return raster[2].translate(INK_TABLE).count(1)


def uncovered_ink(raster, words, scale):
    """Find ink outside every text-layer word box and group it into areas, in points.

    Returns the number of uncovered ink pixels and the areas. Nearby ink is
    grouped through a grid of MERGE_GAP cells. Groups no thicker than
    RULE_THICKNESS pixels are rules such as fraction bars and table lines, and
    groups with less than MIN_AREA_INK pixels are specks; both are dropped.
    """
    width, height, pixels = raster
    blank = bytearray(pixels)
    for word in words:
        left, top, right, bottom = word['box']
        x0 = max(0, int(left * scale) - WORD_MARGIN)
        x1 = min(width, math.ceil(right * scale) + WORD_MARGIN)
        if x1 <= x0:
            continue
        for y in range(max(0, int(top * scale) - WORD_MARGIN), min(height, math.ceil(bottom * scale) + WORD_MARGIN)):
            blank[y * width + x0:y * width + x1] = b'\xff' * (x1 - x0)
    mask = blank.translate(INK_TABLE)
    cell_x, cell_y = max(1, round(MERGE_GAP[0] * scale)), max(1, round(MERGE_GAP[1] * scale))
    cells = {}
    index = mask.find(1)
    while index != -1:
        y, x = divmod(index, width)
        key = (x // cell_x, y // cell_y)
        cell = cells.get(key)
        if cell is None:
            cells[key] = [x, y, x + 1, y + 1, 1]
        else:
            cell[0], cell[1], cell[2], cell[3] = min(cell[0], x), min(cell[1], y), max(cell[2], x + 1), max(cell[3], y + 1)
            cell[4] += 1
        index = mask.find(1, index + 1)
    areas = []
    seen = set()
    for start in cells:
        if start in seen:
            continue
        seen.add(start)
        queue = deque([start])
        left, top, right, bottom, count = width, height, 0, 0, 0
        while queue:
            key = queue.popleft()
            cell = cells[key]
            left, top, right, bottom = min(left, cell[0]), min(top, cell[1]), max(right, cell[2]), max(bottom, cell[3])
            count += cell[4]
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    neighbour = (key[0] + dx, key[1] + dy)
                    if neighbour in cells and neighbour not in seen:
                        seen.add(neighbour)
                        queue.append(neighbour)
        if count >= MIN_AREA_INK and min(right - left, bottom - top) > RULE_THICKNESS:
            areas.append({'box': [round(left / scale, 1), round(top / scale, 1), round(right / scale, 1),
                                  round(bottom / scale, 1)], 'ink': count})
    areas.sort(key=lambda area: (area['box'][1], area['box'][0]))
    return mask.count(1), areas


def skew(raster):
    """Estimate how far text lines tilt, in degrees counter-clockwise, from the ink's row profile."""
    width, _, pixels = raster
    mask = pixels.translate(INK_TABLE)
    total = mask.count(1)
    if total < 200:
        return None
    step = max(1, total // 20000)
    points = []  # every step-th ink pixel, as (row, column)
    index = mask.find(1)
    while index != -1:
        points.append(divmod(index, width))
        for _ in range(step):
            index = mask.find(1, index + 1)
            if index == -1:
                break

    def sharpness(degrees):
        slope = math.tan(math.radians(degrees))
        bins = {}
        for y, x in points:
            row = int(y + x * slope)
            bins[row] = bins.get(row, 0) + 1
        return sum(count * count for count in bins.values())

    best = max((value / 2 for value in range(-10, 11)), key=sharpness)
    best = max((best + value / 20 for value in range(-10, 11)), key=sharpness)
    return round(best, 2)


# --------------------------------------------------------------------------
# Reading order


def leave_out_margins(blocks, page_height):
    """Separate running headers and page numbers in the top and bottom bands of the page."""
    kept, left_out = [], []
    for block in blocks:
        _, top, _, bottom = block['box']
        words = sum(len(line['words']) for line in block['lines'])
        if words <= 10 and (bottom <= MARGIN_BAND * page_height or top >= (1 - MARGIN_BAND) * page_height):
            left_out.append(block)
        else:
            kept.append(block)
    return kept, left_out


def lone_centred_lines(lines, page_width):
    """Lines in short centred bands, such as a title or caption, which should not pull the gutter off centre."""
    if not lines:
        return set()
    x0s = sorted(line['box'][0] for line in lines)
    x1s = sorted(line['box'][2] for line in lines)
    page_left = x0s[int(0.05 * (len(x0s) - 1))]
    page_right = x1s[int(0.95 * (len(x1s) - 1))]
    bands = []
    for line in sorted(lines, key=lambda item: (item['box'][1], item['box'][0])):
        top, bottom = line['box'][1], line['box'][3]
        if bands and min(bottom, bands[-1][1]) - max(top, bands[-1][0]) > 0.4 * min(bottom - top, bands[-1][1] - bands[-1][0]):
            bands[-1][2].append(line)
        else:
            bands.append([top, bottom, [line]])
    excluded = set()
    for _, _, group in bands:
        x0, x1 = min(item['box'][0] for item in group), max(item['box'][2] for item in group)
        if x0 > page_left + 0.08 * page_width and x1 < page_right - 0.08 * page_width and abs((x0 + x1) / 2 - page_width / 2) < 0.06 * page_width:
            excluded.update(id(item) for item in group)
    return excluded


def find_gutter(lines, page_width):
    """Return the x of a column gutter, or None for a single column.

    A gutter is a vertical line in the middle 40% of the page that few lines cross,
    with at least a fifth of the words entirely on each side of it.
    """
    all_words = sum(len(line['words']) for line in lines)
    excluded = lone_centred_lines(lines, page_width)
    voting = [line for line in lines if id(line) not in excluded]
    total = sum(len(line['words']) for line in voting)
    if total < 0.65 * all_words:
        voting, total = lines, all_words
    if total < 20:
        return None
    best = None
    for x in range(int(page_width * 0.3), int(page_width * 0.7) + 1):
        left = right = across = 0
        for line in voting:
            count = len(line['words'])
            if line['box'][2] <= x:
                left += count
            elif line['box'][0] >= x:
                right += count
            else:
                across += count
        if left >= 0.2 * total and right >= 0.2 * total and across <= 0.35 * total:
            key = (across, abs(x - page_width / 2))
            if best is None or key < best[0]:
                best = (key, x)
    if best is None:
        return None
    gutter = best[1]
    # A table with four or more columns also has an empty corridor down its middle
    left_rows = rows([line for line in voting if line['box'][2] <= gutter])
    right_rows = rows([line for line in voting if line['box'][0] >= gutter])
    if len(left_rows) >= 4 and len(right_rows) >= 4 and \
            sum(len(row) >= 2 for row in left_rows) > 0.5 * len(left_rows) and \
            sum(len(row) >= 2 for row in right_rows) > 0.5 * len(right_rows):
        return None
    return gutter


def rows(lines):
    """Group lines that share a band across the column, such as table cells or the parts of an equation.

    Each row lists its lines from left to right. An area for recognition is always a row of its own.
    """
    grouped = []
    for line in sorted(lines, key=lambda item: (item['box'][1], item['box'][0])):
        top, bottom = line['box'][1], line['box'][3]
        if grouped and 'ocr' not in line and 'ocr' not in grouped[-1]['lines'][0]:
            row_top, row_bottom = grouped[-1]['span']
            shared = min(bottom, row_bottom) - max(top, row_top)
            if shared >= 0.5 * min(bottom - top, row_bottom - row_top):
                grouped[-1]['lines'].append(line)
                continue
        grouped.append({'span': (top, bottom), 'lines': [line]})
    return [sorted(row['lines'], key=lambda item: (item['box'][0], item['box'][1])) for row in grouped]


def reading_order(blocks, page_width):
    """Order the rows of a page and count its columns.

    On a two-column page, full-width blocks are read in turn, and between two of
    them the left column is read before the right.
    """
    for number, block in enumerate(blocks):
        for line in block['lines']:
            line['block'], line['blockBox'] = number, block['box']
    lines = [line for block in blocks for line in block['lines']]
    gutter = find_gutter(lines, page_width)
    if gutter is None:
        return rows(lines), 1
    full, left, right = [], [], []
    for block in blocks:
        x0, _, x1, _ = block['box']
        (left if x1 <= gutter + 2 else right if x0 >= gutter - 2 else full).append(block)
    full.sort(key=lambda block: block['box'][1])
    ordered = []
    previous = -math.inf
    for boundary in [*full, None]:
        limit = math.inf if boundary is None else boundary['box'][1]
        for column in (left, right):
            ordered += rows([line for block in column
                             if previous <= (block['box'][1] + block['box'][3]) / 2 < limit
                             for line in block['lines']])
        if boundary is not None:
            ordered += rows(boundary['lines'])
            previous = limit
    return ordered, 2


def union(boxes):
    boxes = list(boxes)
    return [round(min(b[0] for b in boxes), 2), round(min(b[1] for b in boxes), 2),
            round(max(b[2] for b in boxes), 2), round(max(b[3] for b in boxes), 2)]


def parts(ordered):
    """Split the ordered rows into text parts and areas for recognition, in reading order.

    A text part has one line per row, with a blank line wherever a row shares no
    block of the text layer with the row before, and lists those blocks in the
    order it reaches them. Each part keeps its words under 'words'.
    """
    result, lines, boxes, words, blocks, previous = [], [], [], [], {}, set()

    def flush():
        if lines:
            result.append({'text': '\n'.join(lines), 'box': union(boxes), 'blocks': list(blocks.values()),
                           'words': list(words)})
            for gathered in (lines, boxes, words, blocks):
                gathered.clear()

    for row in ordered:
        if 'ocr' in row[0]:
            flush()
            result.append({'ocr': row[0]['ocr'], 'box': list(row[0]['box']), 'words': []})
            previous = set()
            continue
        current = {line['block'] for line in row}
        if lines and not current & previous:
            lines.append('')
        lines.append(' '.join(word['text'] for line in row for word in line['words']))
        boxes.extend(line['box'] for line in row)
        words.extend(word for line in row for word in line['words'])
        for line in row:
            blocks.setdefault(line['block'], union([line['blockBox']]))
        previous = current
    flush()
    return result


def cell_gaps(row):
    """The wide spaces of a row, as (left, right): between its lines, and inside a line that joins several cells."""
    gaps = [(a['box'][2], b['box'][0]) for a, b in zip(row, row[1:])]
    for line in row:
        words = line['words']
        letters = sum(len(word['text']) for word in words)
        if letters == 0:
            continue
        letter = sum(word['box'][2] - word['box'][0] for word in words) / letters
        wide = max(CELL_GAP, CELL_GAP_LETTERS * letter)
        gaps += [(a['box'][2], b['box'][0]) for a, b in zip(words, words[1:]) if b['box'][0] - a['box'][2] > wide]
    return gaps


def belong_together(above, below):
    """Whether two rows can be rows of one table: close, and with a wide space at the same place."""
    if min(line['box'][1] for line in below) - max(line['box'][3] for line in above) > ROW_GAP:
        return False
    if len(above) >= 2 and len(below) >= 2:
        return True
    return any(min(a[1], b[1]) - max(a[0], b[0]) >= CELL_GAP / 2 for a in cell_gaps(above) for b in cell_gaps(below))


def side_by_side(ordered):
    """Areas where two or more consecutive rows each hold separate pieces side by side: tables and built-up equations.

    The pieces are separate lines, or cells that the text layer joined into one line. Two rows of the second kind
    with a single wide space each are too little to tell a table from loosely set text.
    """
    areas, run = [], []
    for row in [*ordered, []]:
        pieces = len(row) >= 2 or bool(cell_gaps(row))
        if pieces and (not run or belong_together(run[-1], row)):
            run.append(row)
            continue
        if len(run) >= 2 and (len(run) >= 3 or all(len(kept) >= 2 or len(cell_gaps(kept)) >= 2 for kept in run)):
            areas.append(union(line['box'] for row_lines in run for line in row_lines))
        run = [row] if pieces else []
    return areas


# --------------------------------------------------------------------------
# Routing


def overlap(a, b):
    """Area shared by two boxes."""
    return max(0.0, min(a[2], b[2]) - max(a[0], b[0])) * max(0.0, min(a[3], b[3]) - max(a[1], b[1]))


def size(box):
    return (box[2] - box[0]) * (box[3] - box[1])


def warning(code, message, **details):
    return {'code': code, 'message': message, **details}


def describe(boxes):
    return '; '.join(f'{b[0]:.0f},{b[1]:.0f} to {b[2]:.0f},{b[3]:.0f} pt' for b in boxes)


def route_page(pdf, number, layer, images, rotation, scratch):
    """Route one page. layer is the page from text_layer() and images its entry from page_images()."""
    width, height = layer['size']
    if rotation % 180:
        # pdftotext gives a quarter-turned page its unrotated size but places words as the page is shown.
        width, height = height, width
    words = [word for block in layer['blocks'] for line in block['lines'] for word in line['words']]
    raster = render(pdf, number, scratch)
    scale = raster[0] / width
    ink = ink_pixels(raster)
    page_box = [0.0, 0.0, round(width, 2), round(height, 2)]
    image_share = min(1.0, sum(overlap(box, page_box) for box in images['boxes']) / size(page_box))
    scan_ppi = min(images['ppi']) if images['ppi'] else None
    warnings = []
    quality = {
        'words': len(words), 'characters': sum(len(word['text']) for word in words),
        'unmappedCharacters': unmapped(''.join(word['text'] for word in words)),
        'images': len(images['boxes']), 'imageShare': round(image_share, 3), 'scanPpi': scan_ppi,
    }
    result = {
        'page': number, 'size': page_box[2:], 'rotation': rotation, 'route': None, 'textLayer': None,
        'parts': [], 'ocrRegions': [], 'leftOut': [], 'quality': quality, 'warnings': warnings, 'words': [],
    }
    if len(words) < MIN_WORDS:
        if ink == 0:
            result.update(route='blank', textLayer='none')
            warnings.append(warning('blank-page', f'Page {number} has no text and no visible content. It is left out.'))
            return result
        result.update(route='ocr', textLayer='none')
        result['ocrRegions'] = [{'id': 1, 'box': page_box, 'whole': True}]
        result['parts'] = [{'ocr': 1, 'box': page_box}]
        quality['skewDegrees'] = degrees = skew(raster)
        warnings.append(warning('no-text-layer', f'Page {number} has no text layer. Its text has to be recognised '
                                'from the image and checked against the original.'))
        if words:
            warnings.append(warning('stray-text', f'Page {number} has only {len(words)} text-layer word(s) '
                                    f'({" ".join(word["text"] for word in words)}). They were ignored.'))
        if scan_ppi is not None and scan_ppi < LOW_SCAN_PPI:
            warnings.append(warning('low-resolution', f'Page {number} was scanned at {scan_ppi} ppi. Recognition '
                                    f'is less reliable below {LOW_SCAN_PPI} ppi.'))
        if degrees is not None and abs(degrees) >= SKEW_WARNING:
            warnings.append(warning('skewed', f'Page {number} is tilted by about {abs(degrees):.1f}°. Straighten it '
                                    'before recognition or check its line breaks.'))
        if not images['boxes']:
            warnings.append(warning('drawn-page', f'Page {number} has no text layer and no image. Its content is drawn '
                                    'as shapes, so recognition has to read a rendering of it.'))
        return result

    outside, areas = uncovered_ink(raster, words, scale)
    quality['inkOutsideText'] = round(outside / ink, 3) if ink else 0.0
    raster_areas, drawn_areas = [], []
    for area in areas:
        in_image = max((overlap(area['box'], box) for box in images['boxes']), default=0.0)
        (raster_areas if in_image >= 0.5 * size(area['box']) else drawn_areas).append(area)
    result['ocrRegions'] = [{'id': index, 'box': area['box'], 'whole': False}
                            for index, area in enumerate(raster_areas, 1)]
    kept, left_out = leave_out_margins(layer['blocks'], height)
    kept += [{'box': region['box'], 'lines': [{'box': region['box'], 'words': [], 'ocr': region['id']}]}
             for region in result['ocrRegions']]
    ordered, columns = reading_order(kept, width)
    result['parts'] = parts(ordered)
    result['leftOut'] = [{'box': union([block['box']]),
                          'text': ' '.join(word['text'] for line in block['lines'] for word in line['words'])}
                         for block in left_out]
    quality['columns'] = columns
    quality['mathFonts'] = [font for font in page_fonts(pdf, number) if MATH_FONT.search(font)]
    if raster_areas:
        result.update(route='mixed', textLayer='partial')
        warnings.append(warning('partial-text-layer', f'Page {number} has {len(raster_areas)} area(s) of an image '
                                f'with no text layer over them ({describe([a["box"] for a in raster_areas])}). They '
                                'may be pasted text or a picture. They go to recognition; check them against the '
                                'original.'))
        if scan_ppi is not None and scan_ppi < LOW_SCAN_PPI:
            warnings.append(warning('low-resolution', f'An image on page {number} has {scan_ppi} ppi. Recognition '
                                    f'is less reliable below {LOW_SCAN_PPI} ppi.'))
    else:
        result.update(route='text', textLayer='full')
    drawings = [area['box'] for area in drawn_areas if size(area['box']) >= DRAWING_SHARE * size(page_box)]
    if drawings:
        warnings.append(warning('drawing', f'Page {number} has {len(drawings)} drawn area(s) without text '
                                f'({describe(drawings)}): a figure, or text turned into outlines. The text leaves '
                                'them out; copy them from the original.', areas=drawings))
    if image_share >= 0.8:
        warnings.append(warning('text-over-image', f'Page {number} is a scanned image with a text layer over it. '
                                'Earlier OCR probably made that text; check it against the image.'))
    if columns == 2:
        warnings.append(warning('columns', f'Page {number} has two columns. The text reads full-width blocks in '
                                'turn and the left column before the right between them; check the order.'))
    if quality['mathFonts']:
        warnings.append(warning('math-as-text', f'Page {number} uses maths fonts ({", ".join(quality["mathFonts"][:3])}). '
                                'The text layer gives equations as loose symbols; rewrite them in LaTeX from the '
                                'original.'))
    grids = side_by_side(ordered)
    if grids:
        warnings.append(warning('side-by-side', f'Page {number} has {len(grids)} area(s) where pieces sit side by side '
                                f'over several lines, as in a table or a built-up equation ({describe(grids)}). The '
                                'text joins each line from left to right without the structure.', areas=grids))
    if quality['unmappedCharacters']:
        warnings.append(warning('unmapped-characters', f'Page {number} has {quality["unmappedCharacters"]} '
                                'character(s) without a Unicode mapping.'))
    if left_out:
        shown = ', '.join(f'"{item["text"][:40]}"' for item in result['leftOut'])
        warnings.append(warning('left-out', f'Left out {len(left_out)} block(s) in the page margins as running '
                                f'headers or page numbers: {shown}.'))
    result['words'] = [{'text': word['text'], 'box': union([word['box']]), 'part': index}
                       for index, part in enumerate(result['parts']) for word in part.pop('words')]
    return result


def rasterize(pdf, page, region, directory, dpi=OCR_DPI):
    """Render one area for a recognizer as greyscale PNG, lowering the resolution to stay under OCR_MAX_PIXELS."""
    left, top, right, bottom = region['box']
    area = size(region['box']) / 72 / 72
    dpi = min(dpi, int(math.sqrt(OCR_MAX_PIXELS / area))) if area else dpi
    scale = dpi / 72
    x, y = int(left * scale), int(top * scale)
    w, h = math.ceil(right * scale) - x, math.ceil(bottom * scale) - y
    stem = directory / (f'page-{page}' if region['whole'] else f'page-{page}-area-{region["id"]}')
    run(['pdftoppm', '-r', str(dpi), '-gray', '-png', '-f', str(page), '-l', str(page), '-singlefile',
         '-x', str(x), '-y', str(y), '-W', str(w), '-H', str(h), str(pdf), str(stem)])
    header = stem.with_suffix('.png').read_bytes()[:24]
    return {'file': stem.with_suffix('.png').name, 'dpi': dpi,
            'pixels': [int.from_bytes(header[16:20], 'big'), int.from_bytes(header[20:24], 'big')]}


def route(pdf, max_pages=MAX_PAGES, raster_dir=None, words=False):
    """Route every page of a PDF. raster_dir, when given, must not exist yet; words keeps each word and its box."""
    pdf = Path(pdf)
    pages, rotation = document_info(pdf, max_pages)
    if raster_dir is not None:
        raster_dir = Path(raster_dir)
        raster_dir.mkdir(parents=True, exist_ok=False)
    layers = text_layer(pdf, pages)
    with TemporaryDirectory(prefix='page-routing-132-') as work:
        scratch = Path(work)
        images = page_images(pdf, pages, scratch)
        results = [route_page(pdf, number, layer, images[number], rotation.get(number, 0), scratch)
                   for number, layer in enumerate(layers, 1)]
    for result in results:
        if not words:
            del result['words']
        for region in result['ocrRegions'] if raster_dir is not None else []:
            region.update(rasterize(pdf, result['page'], region, raster_dir))
    return {
        'file': pdf.name, 'sha256': hashlib.sha256(pdf.read_bytes()).hexdigest(), 'pages': len(results),
        'poppler': poppler_version(),
        'routes': {name: [r['page'] for r in results if r['route'] == name] for name in ('text', 'mixed', 'ocr', 'blank')},
        'needsReview': [r['page'] for r in results if any(w['code'] != 'left-out' for w in r['warnings'])],
        'results': results,
    }


# --------------------------------------------------------------------------
# Comparison with the #105 ground truth


def normalized(text):
    return ' '.join(text.replace('\ufe02', '').split())


def distance(reference, actual):
    previous = list(range(len(actual) + 1))
    for index, ref_char in enumerate(reference, 1):
        current = [index]
        for offset, actual_char in enumerate(actual, 1):
            current.append(min(current[-1] + 1, previous[offset] + 1, previous[offset - 1] + (ref_char != actual_char)))
        previous = current
    return previous[-1]


def inside(point, bbox, tolerance=1.0):
    x, y = point
    return bbox[0] - tolerance <= x <= bbox[2] + tolerance and bbox[1] - tolerance <= y <= bbox[3] + tolerance


def compare_page(result, page):
    """Compare one page routed with words=True to its manifest page.

    Returns a row for every region and the reading order of the transcribed
    regions, both as the manifest gives it and as the router placed them. Text
    regions are placed by their first word, areas for recognition by their part.
    """
    sequence = []
    for index, part in enumerate(result['parts']):
        if 'ocr' in part:
            sequence.append((None, part['box']))
        else:
            sequence += [(word['text'], word['box']) for word in result['words'] if word['part'] == index]
    regions = []
    for region in page['regions']:
        bbox = region['bbox']
        mine = [index for index, (text, box) in enumerate(sequence) if text is not None
                and inside(((box[0] + box[2]) / 2, (box[1] + box[3]) / 2), bbox)]
        # A region goes to recognition when it and an area for recognition lie almost wholly inside one
        # another: paragraph boxes span the full measure, while the areas fit the ink.
        areas = [(overlap(bbox, box) / min(size(bbox), size(box)), index)
                 for index, (text, box) in enumerate(sequence)
                 if text is None and min(size(bbox), size(box)) > 0]
        covered, area_index = max(areas, default=(0.0, None))
        if mine:
            routed = 'text' if covered < 0.5 else 'text and ocr'
        elif covered >= 0.9:
            routed = 'ocr'
        elif any(overlap(bbox, item['box']) > 0.5 * size(bbox) for item in result['leftOut']):
            routed = 'left-out'
        else:
            routed = 'missing'
        expected = 'ocr' if region.get('layer') == 'raster' or page['textLayer'] == 'none' else 'text'
        if region['kind'] == 'furniture' and expected == 'text':
            expected = 'left-out'
        row = {'id': region['id'], 'kind': region['kind'], 'expected': expected, 'routed': routed}
        if region['transcribe'] and routed in ('text', 'ocr'):
            row['position'] = min(mine) if routed == 'text' else area_index
        if routed == 'text' and region['transcribe'] and region.get('text'):
            reference = normalized(region['text'])
            if reference:
                actual = normalized(' '.join(sequence[index][0] for index in mine))
                row['cer'] = round(distance(reference, actual) / len(reference), 3)
                reference, actual = reference.replace(' ', ''), actual.replace(' ', '')
                row['cerIgnoringSpaces'] = round(distance(reference, actual) / len(reference), 3)
        regions.append(row)
    placed = {row['id']: (row['position'], index) for index, row in enumerate(regions) if 'position' in row}
    expected_order = [rid for rid in page['readingOrder'] if rid in placed]
    return regions, {'expected': expected_order, 'routed': sorted(expected_order, key=placed.get)}


def check(directory, overlay=None):
    """Route the PDF fixtures in directory, compare them with the manifest and print one line per check.

    overlay, when given, is a JPEG file to draw the routing of every page into; it needs Pillow.
    """
    directory = Path(directory)
    manifest = json.loads((directory / 'manifest.json').read_text())
    failures = 0
    report = {'poppler': poppler_version(), 'fixtures': []}
    drawn = []

    def verdict(ok, message):
        nonlocal failures
        failures += not ok
        print(f'{"PASS" if ok else "FAIL"} {message}')

    for fixture in manifest['fixtures']:
        if fixture['type'] != 'pdf':
            continue
        pdf = directory / fixture['file']
        routed = route(pdf, words=True)
        entry = {'file': fixture['file'], 'routes': routed['routes'], 'pages': []}
        for page, result in zip(fixture['pages'], routed['results']):
            name = f'{fixture["id"]} page {page["page"]}'
            regions, order = compare_page(result, page)
            expected_route = {'full': 'text', 'none': 'ocr', 'partial': 'mixed'}[page['textLayer']]
            verdict(result['page'] == page['page'] and result['route'] == expected_route
                    and result['textLayer'] == page['textLayer'],
                    f'{name}: routed {result["route"]}, text layer {result["textLayer"]} '
                    f'(expected {expected_route}, {page["textLayer"]})')
            wrong = [f'{row["id"]} {row["routed"]} not {row["expected"]}' for row in regions
                     if row['routed'] != row['expected']]
            verdict(not wrong, f'{name}: {len(regions) - len(wrong)}/{len(regions)} regions routed as their layer says'
                    + (f' ({"; ".join(wrong)})' if wrong else ''))
            if result['route'] in ('text', 'mixed'):
                verdict(order['routed'] == order['expected'] == page['readingOrder'],
                        f'{name}: {len(order["routed"])}/{len(page["readingOrder"])} transcribed regions placed, '
                        'in reading order' + ('' if order['routed'] == order['expected']
                                              else f' (got {" ".join(order["routed"])})'))
                prose = [row for row in regions if 'cer' in row and row['kind'] in ('heading', 'paragraph', 'caption')]
                exact = sum(row['cerIgnoringSpaces'] == 0 for row in prose)
                spaced = ''.join(f'; {row["id"]} CER {row["cer"]} from spaces' for row in prose
                                 if row['cer'] and not row['cerIgnoringSpaces'])
                verdict(exact == len(prose), f'{name}: {exact}/{len(prose)} prose regions have every character, '
                        f'ignoring spaces ({sum(row["cer"] == 0 for row in prose)} exact{spaced})'
                        + ''.join(f' ({row["id"]} CER {row["cerIgnoringSpaces"]} ignoring spaces)'
                                  for row in prose if row['cerIgnoringSpaces']))
            codes = {item['code'] for item in result['warnings']}
            text_regions = [region for region in page['regions'] if region.get('layer') == 'text']
            expected_codes = {
                'no-text-layer': page['textLayer'] == 'none',
                'partial-text-layer': page['textLayer'] == 'partial',
                'columns': any(region.get('column') in ('left', 'right') for region in page['regions']),
            }
            required = {
                'math-as-text': any(region['kind'] == 'equation' for region in text_regions),
                'side-by-side': any(region['kind'] == 'table' for region in text_regions),
                'left-out': any(region['kind'] == 'furniture' for region in text_regions),
                'low-resolution': page.get('scan', {}).get('dpi', LOW_SCAN_PPI) < LOW_SCAN_PPI,
                'skewed': abs(page.get('scan', {}).get('skewDegrees', 0)) >= SKEW_WARNING,
            }
            wrong = [code for code, wanted in expected_codes.items() if (code in codes) != wanted]
            wrong += [code for code, wanted in required.items() if wanted and code not in codes]
            verdict(not wrong, f'{name}: warnings {", ".join(sorted(codes))}'
                    + (f' (wrong: {", ".join(wrong)})' if wrong else ''))
            if 'scan' in page:
                expected_skew = page['scan']['skewDegrees']
                measured = result['quality'].get('skewDegrees')
                verdict(measured is not None and abs(measured - expected_skew) <= 0.2,
                        f'{name}: skew {measured}° measured, {expected_skew}° in the manifest')
                verdict(result['quality']['scanPpi'] == page['scan']['dpi'],
                        f'{name}: scan resolution {result["quality"]["scanPpi"]} ppi, {page["scan"]["dpi"]} in the manifest')
            entry['pages'].append({'page': result['page'], 'route': result['route'], 'textLayer': result['textLayer'],
                                   'quality': result['quality'], 'warnings': [w['code'] for w in result['warnings']],
                                   'ocrRegions': [r['box'] for r in result['ocrRegions']],
                                   'regions': regions, 'readingOrder': order})
            drawn.append((pdf, f'{fixture["file"]} page {result["page"]}: {result["route"]}', result))
        report['fixtures'].append(entry)
    if overlay:
        draw_overlay(drawn, overlay)
    print(f'{failures} failure(s)')
    return failures, report


def draw_overlay(pages, path, dpi=72):
    """Draw each routed page for review.

    Text-layer blocks are outlined in blue, areas for recognition filled orange and
    left-out blocks filled grey. A red line joins them in reading order, and each
    part is numbered at its top left.
    """
    from PIL import Image, ImageDraw, ImageFont  # only the overlay needs Pillow

    scale = dpi / 72
    try:
        font = ImageFont.load_default(size=14)
    except TypeError:  # Pillow before 10.1 has only the small bitmap font
        font = ImageFont.load_default()
    panels = []
    with TemporaryDirectory(prefix='page-routing-132-') as work:
        for index, (pdf, label, result) in enumerate(pages):
            stem = Path(work) / f'panel-{index}'
            run(['pdftoppm', '-r', str(dpi), '-png', '-f', str(result['page']), '-l', str(result['page']),
                 '-singlefile', str(pdf), str(stem)])
            with Image.open(stem.with_suffix('.png')) as page:
                panel = Image.new('RGB', (page.width, page.height + 24), 'white')
                panel.paste(page.convert('RGB'), (0, 24))
            draw = ImageDraw.Draw(panel, 'RGBA')
            draw.text((4, 4), label, fill='black', font=font)

            def rectangle(box, outline, fill=None):
                draw.rectangle([box[0] * scale, box[1] * scale + 24, box[2] * scale, box[3] * scale + 24],
                               outline=outline, fill=fill, width=2)

            trail = []
            for number, part in enumerate(result['parts'], 1):
                if 'ocr' in part:
                    rectangle(part['box'], (230, 120, 0, 255), (255, 150, 0, 70))
                    trail.append(part['box'])
                else:
                    for block in part['blocks']:
                        rectangle(block, (30, 90, 220, 200))
                    trail += part['blocks']
                draw.text((part['box'][0] * scale - 14, part['box'][1] * scale + 24), str(number),
                          fill=(230, 120, 0) if 'ocr' in part else (30, 90, 220), font=font)
            centres = [((b[0] + b[2]) / 2 * scale, (b[1] + b[3]) / 2 * scale + 24) for b in trail]
            if len(centres) > 1:
                draw.line(centres, fill=(220, 0, 60, 160), width=2)
            for item in result['leftOut']:
                rectangle(item['box'], (140, 140, 140, 255), (140, 140, 140, 60))
            panels.append(panel)
    gap = 12
    sheet = Image.new('RGB', (sum(panel.width for panel in panels) + gap * (len(panels) - 1),
                              max(panel.height for panel in panels)), (225, 225, 225))
    x = 0
    for panel in panels:
        sheet.paste(panel, (x, 0))
        x += panel.width + gap
    sheet.save(path, quality=85, optimize=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest='command', required=True)
    route_command = commands.add_parser('route', help='route the pages of one PDF and print JSON')
    route_command.add_argument('pdf')
    route_command.add_argument('--max-pages', type=int, default=MAX_PAGES)
    route_command.add_argument('--rasters', help='new directory for greyscale PNGs of the areas that need recognition')
    route_command.add_argument('--words', action='store_true', help='list every word with its box and part')
    check_command = commands.add_parser('check', help='compare routing with the #105 fixture manifest')
    check_command.add_argument('directory')
    check_command.add_argument('--report', help='write the per-page and per-region results to this JSON file')
    check_command.add_argument('--overlay', help='draw the routing of every page into this JPEG file (needs Pillow)')
    args = parser.parse_args()
    if args.command == 'route':
        try:
            result = route(args.pdf, args.max_pages, args.rasters, args.words)
        except RouteError as error:
            print(json.dumps({'file': Path(args.pdf).name, 'refused': str(error)}))
            return 2
        print(json.dumps(result, indent=2, ensure_ascii=False))
        return 0
    failures, report = check(args.directory, args.overlay)
    if args.report:
        Path(args.report).write_text(json.dumps(report, indent=2, ensure_ascii=False) + '\n')
    return 1 if failures else 0


if __name__ == '__main__':
    sys.exit(main())
