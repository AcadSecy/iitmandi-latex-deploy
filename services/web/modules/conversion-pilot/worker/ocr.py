"""Words of a scanned page, from Tesseract, as the characters of a glyphs.Page.

Each word becomes one Glyph that holds the whole word, so that layout.py treats
a scan like any other page. Lines that Tesseract is unsure of, and ink that it
found no words in, are reported as areas to show as they are.
"""

import re

import numpy

from glyphs import Glyph, Page

DPI = 300
UNSURE_LINE = 58  # mean confidence (0 to 100) below which a line is shown as a picture instead
UNSURE_WORD = 62  # words of prose are seldom below 90, and pieces of formulas seldom above 60
UNSURE_PAGE = 76  # printed scans reach 85 to 97, handwriting about 70
THICK = 1.3  # strokes this much thicker than usual on the page are bold
USUAL_STROKE = 0.1  # of the type size: where the median is more, most of the page is bold, as on a title page
ASCENDING = re.compile(r'[A-Zbdfhklt0-9()\[\]/!?&%$§]')
DESCENDING = re.compile(r'[gjpqy,;()\[\]Q]')
FUNCTION = re.compile(r'\W*(sinh?|cosh?|tanh?|log|exp|lim|max|min|det)', re.I)
INK = bytes(1 if value < 128 else 0 for value in range(256))


class ScanFont:
    """Stands in for a font: a scan only shows whether type is bold."""

    kind, italic, mono, caps, legacy, whole = 'text', False, False, False, False, True

    def __init__(self, bold, cut=False):
        self.bold = bold
        self.cut = cut  # a part of a line that is shown as it is in the original
        self.name = 'scan-bold' if bold else 'scan'


PLAIN, BOLD, CUT = ScanFont(False), ScanFont(True), ScanFont(False, True)


class Word:
    __slots__ = ('text', 'x0', 'y0', 'x1', 'y1', 'confidence', 'line', 'stroke', 'solid')


def read_tsv(output):
    words = []
    for row in output.decode('utf-8', 'replace').splitlines()[1:]:
        fields = row.split('\t')
        if len(fields) != 12 or fields[0] != '5':
            continue
        text = fields[11].strip()
        confidence = float(fields[10])
        if not text or confidence < 0:
            continue
        word = Word()
        word.text, word.confidence = text, confidence
        left, top, width, height = (int(value) for value in fields[6:10])
        word.x0, word.y0, word.x1, word.y1 = left, top, left + width, top + height
        word.line = tuple(int(value) for value in fields[2:5])
        words.append(word)
    return words


def confidence(words):
    letters = sum(len(word.text) for word in words)
    return sum(word.confidence * len(word.text) for word in words) / letters if letters else 0.0


def correct(words, page, scale):
    """Take Latin letters and digits from the page's own characters: only its Devanagari is in the wrong order."""
    letters = [g for g in page.glyphs if g.c != ' ']
    for word in words:
        x0, y0, x1, y1 = word.x0 / scale, word.y0 / scale, word.x1 / scale, word.y1 / scale
        inside = [g for g in letters if x0 - 0.4 * (g.x1 - g.x0) < (g.x0 + g.x1) / 2 < x1 + 0.4 * (g.x1 - g.x0) and y0 < g.base - 0.3 * g.size < y1]
        text = ''.join(g.c for g in sorted(inside, key=lambda g: g.x0))
        # A character that Tesseract left out stands just outside its box
        if inside:
            size = inside[0].size
            for step, edge in ((-1, x0), (1, x1)):
                while True:
                    near = [g for g in letters if g not in inside and g.c.isascii() and g.c.isalnum() and abs(g.base - inside[0].base) < 0.1 * size and
                            (-0.1 * size < edge - g.x1 < 0.12 * size if step < 0 else -0.1 * size < g.x0 - edge < 0.12 * size)]
                    if not near or not text.isascii():
                        break
                    inside.append(near[0])
                    text = near[0].c + text if step < 0 else text + near[0].c
                    edge = near[0].x0 if step < 0 else near[0].x1
        if text and text.isascii() and text.isprintable():
            word.text, word.confidence = text, 95.0


def median(values):
    values = sorted(values)
    return values[len(values) // 2] if values else 0.0


def cap_height(word):
    """Height of a capital in this word's type, from which characters it has."""
    height = word.y1 - word.y0
    up, down = bool(ASCENDING.search(word.text)), bool(DESCENDING.search(word.text))
    if re.search(r'[\u0900-\u097f]', word.text):
        return height * 0.78
    return height / ((1.0 if up else 0.66) + (0.3 if down else 0.0))


def line_box(line):
    return min(w.x0 for w in line), min(w.y0 for w in line), max(w.x1 for w in line), max(w.y1 for w in line)


def is_doubtful(line):
    """Whether a line is guesswork, or a formula, which Tesseract cannot read."""
    letters = sum(len(w.text) for w in line)
    if confidence(line) < UNSURE_LINE or letters >= 4 and sum(is_letter(c) for w in line for c in w.text) < 0.45 * letters:
        return True
    prose = sum(1 for w in line if is_prose_token(w.text) and w.confidence > 70)
    signs = '=+|^_{}<>~\\' + ('()—–' if len(line) > 3 else '')
    return prose <= 0.2 * len(line) and any(c in signs for w in line for c in w.text) and letters < 60


def is_prose_token(text):
    stripped = text.strip('.,;:()।॥')
    return len(stripped) >= 3 and all(is_letter(char) and not char.isnumeric() and char not in '।॥॰' for char in stripped)


def is_prose(word):
    return sum(is_letter(char) and not char.isnumeric() and char not in '।॥॰' for char in word.text) >= 3


def group(line):
    """The words of a line, with unsure ones and the signs around them joined: (words, can be read)."""
    groups = []
    for word in line:
        sure = word.confidence >= UNSURE_WORD
        groups.append(([word], sure))
    result = []
    for words, sure in groups:
        loose = not sure or not is_prose(words[0]) and (words[0].confidence < 90 or not words[0].text.isalpha() and len(words[0].text) < 4)
        if result and (not result[-1][1] and loose or not sure and not is_prose(result[-1][0][0]) and result[-1][2]):
            # Signs before the unsure word belong to it as well
            gathered = words
            while result and (not result[-1][1] or result[-1][2] and not is_prose(result[-1][0][0])):
                gathered = result.pop()[0] + gathered
            result.append((gathered, False, True))
        else:
            result.append((words, sure, loose))
    return [(words, sure) for words, sure, _ in result]


def is_letter(char):
    return char.isalnum() or '\u0900' <= char <= '\u097f'


def to_page(words, raster, number, width, height, scale):
    """(Page, areas to show as pictures). scale is pixels for each point of the raster the words were read from."""
    page = Page(number, width, height, 0)
    lines = {}
    for word in words:
        lines.setdefault(word.line, []).append(word)
    measure_strokes(words, raster)
    usual = min(USUAL_STROKE, median([word.stroke for word in words if len(word.text) > 2 and word.stroke]))
    sizes = []
    unsure = []
    prepared = []
    ordered = sorted(lines.values(), key=lambda line: min(w.y0 for w in line))
    doubtful = [is_doubtful(line) for line in ordered]
    boxes = [line_box(line) for line in ordered]
    for index, line in enumerate(ordered):
        line.sort(key=lambda w: w.x0)
        letters = sum(len(w.text) for w in line)
        # A short piece beside a line that cannot be read is part of the same formula or drawing
        beside = letters < 40 and any(doubt and min(boxes[index][3], box[3]) - max(boxes[index][1], box[1]) > 0.35 * (boxes[index][3] - boxes[index][1])
                                      for doubt, box in zip(doubtful, boxes) if box is not boxes[index])
        if doubtful[index] or beside:
            unsure.append(tuple(value / scale for value in boxes[index]))
            continue
        capital = median([cap_height(w) for w in line if len(w.text) > 1] or [cap_height(w) for w in line])
        bottoms = [w.y1 for w in line if not DESCENDING.search(w.text)]
        base = median(bottoms) if bottoms else median([w.y1 - 0.3 * capital for w in line])
        if len(line) > 1 and re.match(r'[Il1|]{1,3}[.)]$', line[0].text) and line[1].text[:1].isupper() and not line[0].text[:-1].isdigit():
            line[0].text = 'I' * (len(line[0].text) - 1) + line[0].text[-1]  # a Roman numeral
        groups = group(line)
        if not any(sure and is_prose(word) for words_, sure in groups for word in words_) and any(not sure for _, sure in groups):
            unsure.append(tuple(value / scale for value in boxes[index]))
            continue
        prepared.append((line, base, capital / 0.7 / scale, groups))
        sizes += [capital / 0.7 / scale] * letters
    body = median(sizes) or 10.0
    for line, base, size, groups in sorted(prepared, key=lambda entry: entry[1]):
        # Measured heights wobble; only a clear difference is another size
        size = body if 0.84 * body < size < 1.2 * body else round(size * 2) / 2
        bold = is_bold(line, usual)
        for index, (parts, sure) in enumerate(groups):
            box = line_box(parts)
            text = ' '.join(word.text for word in parts)
            place = (box[0] / scale, base / scale - 0.75 * size, box[2] / scale, base / scale + 0.22 * size, base / scale, size)
            if index == 0 and len(groups) > 1 and len(text) == 1 and parts[0].solid and not (text.isdigit() or text.isupper()):
                page.glyphs.append(Glyph('•', *place, PLAIN))
            elif sure:
                page.glyphs.append(Glyph(text, *place, BOLD if bold else PLAIN))
            else:
                box = stretch(box, groups[index - 1][0] if index else None, groups[index + 1][0] if index + 1 < len(groups) else None, raster)
                around = (box[0] / scale - 1, box[1] / scale - 1, box[2] / scale + 1, box[3] / scale + 1)
                page.glyphs.append(Glyph(text, *place, CUT, code=around))
    return page, unsure


def is_bold(line, usual):
    strokes = [word.stroke for word in line for _ in word.text if word.stroke and len(word.text) > 1]
    return usual > 0 and bool(strokes) and median(strokes) > THICK * usual


def join_unsure(page, unsure, areas, gutter=None):
    """Put the pieces of one formula together: parts side by side that could not be read, and ink beside them.

    Returns the parts that could not be read and the other areas of ink.
    """
    def level(a, b):
        if gutter and (a[0] + a[2] - 2 * gutter) * (b[0] + b[2] - 2 * gutter) < 0:
            return False  # in different columns
        return min(a[3], b[3]) - max(a[1], b[1]) > 0.3 * min(a[3] - a[1], b[3] - b[1])

    parts, others = [tuple(box) for box in unsure], []
    for box in areas:
        if box[3] - box[1] < 80 and any(level(box, part) for part in unsure):
            parts.append(tuple(box))
        else:
            others.append(tuple(box))
    changed = True
    while changed:
        changed = False
        for i in range(len(parts)):
            for j in range(i + 1, len(parts)):
                a, b = parts[i], parts[j]
                near = min(a[2], b[2]) > max(a[0], b[0]) - 4 and max(a[1], b[1]) - min(a[3], b[3]) < 4
                if not near and not level(a, b):
                    continue
                both = (min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3]))
                between = [g for g in page.glyphs if both[0] < (g.x0 + g.x1) / 2 < both[2] and both[1] < g.base - 0.3 * g.size < both[3]]
                if sum(sum(c.isalpha() for c in g.c) >= 3 and not FUNCTION.match(g.c) for g in between) > 1:
                    continue
                taken = set(map(id, between))
                page.glyphs = [g for g in page.glyphs if id(g) not in taken]
                parts = [part for k, part in enumerate(parts) if k not in (i, j)] + [both]
                changed = True
                break
            if changed:
                break
    return parts, others


def stretch(box, before, after, raster):
    """The box with ink that Tesseract left out, up to the words before and after it."""
    width, height, pixels = raster
    x0, y0, x1, y1 = box
    reach = 3 * (y1 - y0)
    left = max(0, x0 - reach, before[-1].x1 + 3 if before else x0 - (y1 - y0) // 4)
    right = min(width, x1 + reach, after[0].x0 - 3 if after else x1 + reach)
    if left >= right:
        return box
    ink = bytearray(right - left)
    for y in range(max(0, y0), min(height, y1)):
        row = pixels[y * width + left:y * width + right].translate(INK)
        if 1 in row:
            ink = bytes(map(max, ink, row))
    # Only up to the next clear gap: beyond it stands another column or another remark
    gap = int(0.7 * (y1 - y0))
    first, last = x0, x1
    while (found := ink.rfind(1, max(0, first - gap - left), max(0, first - left))) >= 0:
        first = left + found
    while (found := ink.find(1, last - left, last + gap - left)) >= 0:
        last = left + found + 1
    return first, y0, last, y1


def measure_strokes(words, raster):
    """How thick the upright strokes of each word are, as a share of the type size, or 0 for none.

    Bold type has strokes about one and a half times as thick. The share of ink
    would not do: capitals have more of it as well.
    """
    width, height, pixels = raster
    ink = numpy.frombuffer(pixels, numpy.uint8).reshape(height, width) < 128
    for word in words:
        part = ink[max(0, word.y0):word.y1, max(0, word.x0):word.x1]
        word.solid = part.mean() > 0.6 if part.size else False  # a bullet, whatever character it was taken for
        word.stroke = 0.0
        size = cap_height(word) / 0.7
        edges = numpy.diff(numpy.pad(part, ((0, 0), (1, 1))).astype(numpy.int8), axis=1)
        runs = numpy.nonzero(edges == -1)[1] - numpy.nonzero(edges == 1)[1]
        runs = runs[runs < 0.3 * size]  # without the strokes across
        if len(runs) >= 8 and size > 0:
            word.stroke = float(numpy.median(runs)) / size


def find_rules(raster, scale, minimum=40):
    """Long straight lines of a raster, in points: the lines of tables."""
    width, height, pixels = raster
    mask = bytes(pixels).translate(INK)
    length = int(minimum * scale)
    pattern = re.compile(b'\x01{%d,}' % length)
    rules = []
    for y in range(height):
        for match in pattern.finditer(mask, y * width, (y + 1) * width):
            rules.append((match.start() - y * width, y, match.end() - y * width, y + 1))
    upright = []
    for x in range(width):
        column = mask[x::width]
        for match in pattern.finditer(column):
            upright.append((x, match.start(), x + 1, match.end()))
    return [tuple(value / scale for value in rule) for rule in (*thin(rules, 1), *thin(upright, 0))]


def thin(rules, axis):
    """Join rows of one line; drop what is thicker than a line."""
    joined, along = [], 1 - axis
    for rule in rules:
        for index in range(len(joined) - 1, max(-1, len(joined) - 40), -1):
            other = joined[index]
            if rule[axis] <= other[axis + 2] + 1 and min(rule[along + 2], other[along + 2]) > max(rule[along], other[along]):
                joined[index] = (min(rule[0], other[0]), min(rule[1], other[1]), max(rule[2], other[2]), max(rule[3], other[3]))
                break
        else:
            joined.append(rule)
    return [rule for rule in joined if rule[axis + 2] - rule[axis] <= 5]
