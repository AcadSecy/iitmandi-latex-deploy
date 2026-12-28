"""Headings, paragraphs, lists, tables, figures and formulas from the characters of a page.

Works on glyphs.Page objects. ocr.py makes the same objects from recognised
words, so scans go through the same steps.

Positions are in points from the top left corner of the page. A block is a
dictionary that can be printed as JSON:

  heading    level (0 title, 1 to 3), number, runs
  author     runs
  paragraph  runs, continues (belongs to the paragraph before)
  item       label, bullet, depth, runs
  equation   box, number, tex (may be None), text, lined (its '=' stands under that of the equation before)
  figure     box, caption (runs), label
  table      box, rows (cells are runs), ruled (rows with a line above), caption, label,
             joined (row, column, rows, columns, alignment of cells that differ from
             their column), widths (of the columns, in shares of the table),
             under (row, first and last column of a short line above that row)
  code       lines
  footnote   mark, runs
  reference  label, runs
  picture    box: shown as it is in the original, because it cannot be read

A run is {"t": text} with the optional flags b, i, tt, sup, sub, or {"m": TeX}.
{"t": " ", "br": 1} is the end of a line in the cell of a table.
A part of a line that is shown as in the original has "cut": its box, with its
width and how far it reaches below the line.
"""

import difflib
import math
import re
import unicodedata
from collections import Counter

import grids
import maths
from glyphs import Glyph
from maths import NotReadable

BULLETS = set('•◦▪▫■□‣⁃●○◆◇➢➤►▶✓✔❖∙·⋄∗–—-*')
BULLET_FONT_CHARS = set('•◦▪▫■□‣⁃●○◆◇➢➤►▶❖∙·⋄∗')
NUMBERED_ITEM = re.compile(r'^(\(?(?:\d{1,3}|[a-zA-Z]|[ivxlIVXL]{1,5})[.)]|\[\d{1,3}\]|(?:Q|q)\.?\s?\d{1,3}[.)]?)$')
REFERENCE = re.compile(r'^\[(\d{1,3}|[A-Za-z][A-Za-z+]{0,8}\d{0,4}[a-z]?)\]$')
RUN_IN_LABEL = re.compile(r'^(?:Abstract|Index Terms|Key ?words)\s*[—–:.-]\s*\S', re.I)
HEADING_NUMBER = re.compile(r'^((?:\d{1,2}|[A-Z])(?:\.\d{1,2}){0,3}|[IVX]{1,5}|Chapter\s\d{1,2}|Appendix\s[A-Z])[.:)]?$')
CAPTION = re.compile(r'^(Figure|Fig\.?|FIGURE|FIG\.?|Table|TABLE|Tab\.?|Scheme|Chart|Algorithm|Listing|चित्र|तालिका|सारणी)\s*'
                     r'([0-9]+(?:[.\-–][0-9]+)*[a-z]?|[IVXL]+|[A-Z]\.?\d+|[०-९]+(?:[.\-–][०-९]+)*)\s*([:.|\-–—]?)')
SENTENCE_END = set('.!?।॥')
CAPTION_CONT_EN = frozenset(('a', 'an', 'the', 'of', 'in', 'on', 'at', 'to', 'for', 'by', 'from', 'with', 'as', 'or', 'and',
                             'but', 'nor', 'than', 'that', 'which', 'who', 'whose', 'into', 'over', 'under', 'after',
                             'before', 'between', 'during', 'through', 'without', 'within', 'is', 'are', 'was', 'were',
                             'be', 'been', 'its', 'their', 'our', 'this', 'these', 'those'))
CAPTION_CONT_HI = frozenset(('में', 'का', 'की', 'के', 'को', 'से', 'पर', 'और', 'तथा', 'या', 'एवं', 'व', 'ने', 'तक', 'लिए',
                             'द्वारा', 'साथ', 'अथवा', 'कि', 'जो'))
CAPTION_ABBREV = re.compile(r'\b(?:Dr|Prof|Mr|Mrs|Ms|Fig|Eq|Sec|No|Ref|vs|e\.g|i\.e)\.$', re.I)
EQUATION_NUMBER = re.compile(r'^\((\d{1,3}(?:\.\d{1,3}){0,2}[a-z]?|[A-Z]\.?\d{1,3}[a-z]?|[ivx]{1,4})\)$')
TERMINAL = set('.!?:;।॥')
SPACING_ACCENTS = {'´': '\u0301', '`': '\u0300', '¨': '\u0308', 'ˆ': '\u0302', '˜': '\u0303', '¯': '\u0304', '˘': '\u0306',
                   '˙': '\u0307', '˚': '\u030a', 'ˇ': '\u030c', '¸': '\u0327', '˝': '\u030b', '˛': '\u0328'}
LIGATURES = {'ﬁ': 'fi', 'ﬂ': 'fl', 'ﬀ': 'ff', 'ﬃ': 'ffi', 'ﬄ': 'ffl', 'ﬅ': 'st', 'ﬆ': 'st'}
WIDE_MARGIN = 0.15
MARGIN = 0.085  # share of the page height at top and bottom where running heads and page numbers sit


# --------------------------------------------------------------------------
# Characters to lines


class Row:
    """One line of text, or one formula of any height."""

    def __init__(self, glyphs, rules=()):
        self.glyphs = sorted(glyphs, key=lambda g: (g.x0, g.x1))
        self.rules = list(rules)
        visible = [g for g in self.glyphs if g.c != ' '] or self.glyphs
        self.x0 = min(g.x0 for g in visible)
        self.x1 = max(g.x1 for g in visible)
        self.y0 = min(g.y0 for g in visible)
        self.y1 = max(g.y1 for g in visible)
        sizes = Counter()
        for glyph in visible:
            if glyph.font.kind != 'big':
                sizes[round(glyph.size, 1)] += len(glyph.c)
        self.size = sizes.most_common(1)[0][0] if sizes else visible[0].size
        bases = Counter(round(g.base, 1) for g in visible if g.size > 0.9 * self.size and g.font.kind != 'big')
        self.base = bases.most_common(1)[0][0] if bases else self.y1
        self.tall = False  # has more than one main line: fractions, matrices
        self.small_caps = None  # the size of its small capitals beside the large ones
        self.words_cache = None
        self.zone = None
        self.below = None  # the next line of its column
        self.reach = self.x1  # how far the lines around it go
        self.listed = False  # one of several lines that are each on their own

    @property
    def text(self):
        return ' '.join(''.join(g.c for g in word) for word in self.words())

    def words(self):
        if self.words_cache is None:
            self.words_cache = split_words(self.glyphs, self.size)
        return self.words_cache

    def share(self, test):
        letters = [g for g in self.glyphs if g.c != ' ']
        return sum(1 for g in letters if test(g)) / max(1, len(letters))


def word_gap(glyphs, size):
    """The space between two words, as a share of the type size. Lines set tight have narrow ones."""
    letters = [g for g in glyphs if g.c != ' ']
    gaps = [(b.x0 - a.x1) / max(size, 1) for a, b in zip(letters, letters[1:])
            if abs(a.base - b.base) < 0.1 * size and a.c.isalnum() and b.c.isalnum()]
    longest = run = 0
    for gap in gaps:
        run = 0 if gap > 0.19 else run + 1
        longest = max(longest, run)
    if longest < 16:
        return 0.19
    ordered = sorted(gap for gap in gaps if gap > -0.1)
    jumps = [(b - a, (a + b) / 2) for a, b in zip(ordered, ordered[1:]) if 0.05 < (a + b) / 2 < 0.19]
    if jumps and max(jumps)[0] > 0.04:
        return max(jumps)[1]
    return 0.19


def split_words(glyphs, size):
    words, word, space = [], [], False
    wide = word_gap(glyphs, size)
    previous = None
    for glyph in glyphs:
        if glyph.c == ' ':
            space = True
            continue
        if previous is not None:
            gap = glyph.x0 - previous.x1
            local = max(min(size, max(glyph.size, previous.size)), 1)
            # A space character inside a word can come from letter spacing
            if gap > wide * local or glyph.font.whole or (space and gap > 0.08 * local) or gap < -3 * size:
                if word:
                    words.append(word)
                word = []
        word.append(glyph)
        previous, space = glyph, False
    if word:
        words.append(word)
    return words


LIMIT_WORD = re.compile('|'.join(sorted(maths.LIMIT_FUNCTIONS, key=len, reverse=True)))
LOOSE_ACCENTS = {'\u0300': '`', '\u0301': '´', '\u0302': 'ˆ', '\u0303': '˜', '\u0304': '¯', '\u0305': '¯', '\u0306': '˘', '\u0307': '˙',
                 '\u0308': '¨', '\u030c': 'ˇ', '\u20d7': '\u20d7'}


def clean(page):
    """Compose accents that are characters of their own, expand ligatures, drop doubled characters."""
    result = []
    previous = None
    for glyph in page.glyphs:
        text = glyph.c
        if text in LIGATURES:
            glyph.c = text = LIGATURES[text]
        if previous is not None and text == previous.c and abs(glyph.x0 - previous.x0) < 0.12 * glyph.size and \
                abs(glyph.base - previous.base) < 0.12 * glyph.size and text != ' ':
            continue  # bold made by printing twice
        if previous is not None and glyph.font.kind == 'text' and previous.font.kind == 'text' and len(text) == 1:
            overlap = min(glyph.x1, previous.x1) - max(glyph.x0, previous.x0)
            narrow = min(glyph.x1 - glyph.x0, previous.x1 - previous.x0)
            if overlap > 0.5 * max(narrow, 0.1) and abs(glyph.size - previous.size) < 0.1 * glyph.size:
                pair = None
                if previous.c in SPACING_ACCENTS and text.isalpha():
                    pair = (text, SPACING_ACCENTS[previous.c])
                elif text in SPACING_ACCENTS and len(previous.c) == 1 and previous.c.isalpha():
                    pair = (previous.c, SPACING_ACCENTS[text])
                if pair:
                    letter = {'ı': 'i', 'ȷ': 'j'}.get(pair[0], pair[0])
                    composed = unicodedata.normalize('NFC', letter + pair[1])
                    if len(composed) == 1:
                        previous.c = composed
                        previous.x0, previous.x1 = min(previous.x0, glyph.x0), max(previous.x1, glyph.x1)
                        previous.base = max(previous.base, glyph.base)
                        continue
        if text and text in '′″‴' and previous is not None and glyph.font.table is None and glyph.size > 0.9 * previous.size and \
                abs(glyph.base - previous.base) < 0.05 * glyph.size:
            # Other maths fonts draw it raised already, TeX's as a small character that has to be raised
            glyph.size, glyph.base = 0.7 * glyph.size, glyph.base - 0.38 * glyph.size
        result.append(glyph)
        previous = glyph
    page.glyphs = place_marks(result)
    return restore_underscores(page)


def restore_underscores(page):
    """Turn short baseline rules drawn by LaTeX for \\_ between two letters into '_' glyphs.

    Returns how many short baseline rules could not be decided cleanly.
    """
    if not page.rules:
        return 0
    glyphs = sorted(
        (g for g in page.glyphs if g.c != ' ' and not g.font.whole and 0 < g.size <= 48.0
         and math.isfinite(g.x0) and math.isfinite(g.x1) and math.isfinite(g.base)),
        key=lambda g: g.x0,
    )
    if not glyphs:
        return 0
    strip = 16.0
    buckets = {}
    for g in glyphs:
        first = int((g.base - 1.37 * g.size) // strip)
        last = int((g.base + 0.9 * g.size) // strip)
        for key in range(first, last + 1):
            buckets.setdefault(key, []).append(g)
    index = {
        key: ([g.x0 for g in group], group, max(g.size for g in group))
        for key, group in buckets.items()
    }
    spaces = {}
    for g in page.glyphs:
        if g.c == ' ' and not g.font.whole and math.isfinite(g.base):
            spaces.setdefault(int(g.base // strip), []).append(g)
    max_size = max(g.size for g in glyphs)
    kept = []
    inserted = {}
    dropped = set()
    unsure = 0
    for rule in page.rules:
        x0, y0, x1, y1 = rule
        width, height = x1 - x0, y1 - y0
        if not (math.isfinite(x0) and math.isfinite(y0) and math.isfinite(x1) and math.isfinite(y1)
                and 1.5 <= width <= 1.5 * max_size and 0.0 <= height <= 2.0 and width >= 2 * height):
            kept.append(rule)
            continue
        y_mid = (y0 + y1) / 2
        bucket = index.get(int(y_mid // strip))
        if bucket is None:
            kept.append(rule)
            continue
        xs, group, strip_max = bucket
        near = group[bisect(xs, x0 - 2.0 * strip_max):bisect(xs, x1 + 0.5 * strip_max)]
        line = [g for g in near if abs(y_mid - g.base) <= 0.45 * g.size]
        if not line:
            kept.append(rule)
            continue
        # A real underline, strikethrough or overline overlaps a character horizontally
        if any(min(g.x1, x1) - max(g.x0, x0) > 0.25 * min(width, max(g.x1 - g.x0, 0.1)) for g in line):
            kept.append(rule)
            continue
        # A fraction bar has characters directly above and directly below it
        has_over = any(min(g.x1, x1) > max(g.x0, x0) and -0.25 * g.size < y_mid - g.base < 0.9 * g.size for g in near)
        has_under = any(min(g.x1, x1) > max(g.x0, x0) and -0.25 * g.size < (g.base - 0.72 * g.size) - y_mid < 0.65 * g.size for g in near)
        if has_over and has_under:
            kept.append(rule)
            continue
        lefts = [g for g in line if g.x1 <= x0 + 0.25 * width]
        rights = [g for g in line if g.x0 >= x1 - 0.25 * width]
        left = max(lefts, key=lambda g: g.x1) if lefts else None
        right = min(rights, key=lambda g: g.x0) if rights else None
        if left is not None and right is not None:
            size = max(left.size, right.size)
            base = (left.base + right.base) / 2
            same_line = abs(left.base - right.base) <= 0.1 * size and min(left.size, right.size) >= 0.85 * size
            thin = height <= max(1.0, 0.15 * size)
            offset = (y_mid - base) / size
            gap_l, gap_r = x0 - left.x1, right.x0 - x1
            near_l = -0.25 * width <= gap_l <= 0.25 * size
            near_r = -0.25 * width <= gap_r <= 0.25 * size
            if same_line and thin and left.font.kind == 'text' and right.font.kind == 'text':
                if (0.20 * size <= width <= 0.90 * size and -0.10 <= offset <= 0.12 and near_l and near_r
                        and left.c.isalnum() and right.c.isalnum()):
                    gx0 = min(x0, left.x1 + 0.1 * size)
                    gx1 = max(x1, right.x0 - 0.1 * size)
                    inserted.setdefault(id(left), []).append(
                        Glyph('_', gx0, left.y0, gx1, left.y1, left.base, left.size, left.font)
                    )
                    # Drop any space glyph inside the gap so split_words keeps one identifier
                    for key in range(int((base - 0.45 * size) // strip), int((base + 0.45 * size) // strip) + 1):
                        for sp in spaces.get(key, ()):
                            if (abs(sp.base - base) <= 0.45 * size and sp.x0 >= left.x1 - 0.1 * size
                                    and sp.x1 <= right.x0 + 0.1 * size):
                                dropped.add(id(sp))
                    continue
                if (0.15 * size <= width <= 1.50 * size and -0.16 <= offset <= 0.22
                        and gap_l <= 0.6 * size and gap_r <= 0.6 * size):
                    unsure += 1
        elif left is not None or right is not None:
            neighbor = left if left is not None else right
            size = neighbor.size
            thin = height <= max(1.0, 0.15 * size)
            offset = (y_mid - neighbor.base) / size
            gap = (x0 - neighbor.x1) if left is not None else (neighbor.x0 - x1)
            if (thin and neighbor.font.kind == 'text' and neighbor.c.isalnum()
                    and 0.20 * size <= width <= 0.90 * size and -0.10 <= offset <= 0.12
                    and -0.25 * width <= gap <= 0.25 * size):
                unsure += 1
        kept.append(rule)
    if inserted:
        rebuilt = []
        for glyph in page.glyphs:
            if id(glyph) in dropped:
                continue
            rebuilt.append(glyph)
            extra = inserted.get(id(glyph))
            if extra:
                rebuilt.extend(sorted(extra, key=lambda g: g.x0))
        page.glyphs = rebuilt
        page.rules = kept
    return unsure


def place_marks(glyphs):
    """Put accents without a width over their letter, and join the stroke of a negated sign with the sign."""
    dropped = set()
    for index, mark in enumerate(glyphs):
        accent = LOOSE_ACCENTS.get(mark.c) if mark.font.kind == 'math' and mark.x1 - mark.x0 < 0.1 * mark.size else None
        if not accent and mark.c != '\u0338':
            continue
        near = [g for g in glyphs[max(0, index - 3):index + 4] if g is not mark and g.c != ' ' and id(g) not in dropped and
                abs(g.base - mark.base) < 0.1 * mark.size and g.size > 0.8 * mark.size]
        if accent:  # it hangs to the left of where it is put: at the end of its letter, or in its middle
            place = lambda g: min(abs(g.x1 - mark.x0), abs((g.x0 + g.x1) / 2 - mark.x0))
            letter = min((g for g in near if g.c.isalnum()), key=place, default=None)
            if letter is not None and place(letter) < 0.3 * mark.size:
                mark.c, mark.x0, mark.x1 = accent, letter.x0, letter.x1
        else:
            sign = min(near, key=lambda g: abs(g.x0 - mark.x0), default=None)
            negated = unicodedata.normalize('NFC', sign.c + mark.c) if sign is not None else ''
            if len(negated) == 1 and negated in maths.COMMANDS and abs(sign.x0 - mark.x0) < 0.3 * mark.size:
                sign.c = negated
                dropped.add(id(mark))
    return [g for g in glyphs if id(g) not in dropped]


def segments(glyphs):
    """Runs of characters on one baseline without a wide gap, in the order they are printed."""
    result, current = [], []
    for glyph in glyphs:
        if current:
            last = current[-1]
            size = max(glyph.size, last.size)
            if abs(glyph.base - last.base) > 0.02 * size + 0.05 or not -0.6 * size < glyph.x0 - last.x1 < 0.9 * size or \
                    (glyph.font.kind == 'big') != (last.font.kind == 'big') or abs(glyph.size - last.size) > 0.12 * size:
                result.append(current)
                current = []
        if not current and glyph.c == ' ':
            continue
        current.append(glyph)
    if current:
        result.append(current)
    return result


class Atom:
    __slots__ = ('glyphs', 'x0', 'x1', 'y0', 'y1', 'base', 'size', 'big', 'parent')

    def __init__(self, glyphs):
        self.glyphs = glyphs
        self.x0, self.x1 = min(g.x0 for g in glyphs), max(g.x1 for g in glyphs if g.c != ' ' or len(glyphs) == 1)
        self.y0, self.y1 = min(g.y0 for g in glyphs), max(g.y1 for g in glyphs)
        self.base, self.size = glyphs[0].base, max(g.size for g in glyphs)
        self.big = glyphs[0].font.kind == 'big'
        self.parent = self


def root_of(atom):
    while atom.parent is not atom:
        atom.parent = atom.parent.parent
        atom = atom.parent
    return atom


def join(a, b):
    a, b = root_of(a), root_of(b)
    if a is not b:
        b.parent = a


def gather_rows(glyphs, rules):
    """The rows of one column of text, from top to bottom."""
    big = [g for g in glyphs if g.font.kind == 'big']
    if any(g.c in maths.PIECES or g.c in '|‖⏐' for g in big):
        try:
            joined = maths.join_pieces(big, max(g.size for g in big))
            glyphs = [*(g for g in glyphs if g.font.kind != 'big'), *joined]
        except NotReadable:
            pass
    atoms = [Atom(segment) for segment in segments(glyphs)]
    if not atoms:
        return []
    weights = Counter()
    for atom in atoms:
        if not atom.big:
            weights[round(atom.size, 1)] += len(atom.glyphs)
    usual = weights.most_common(1)[0][0] if weights else atoms[0].size
    plain = sorted((a for a in atoms if not a.big), key=lambda a: a.base)

    # The same baseline
    for index, atom in enumerate(plain):
        for other in plain[index + 1:index + 60]:
            size = min(atom.size, other.size)
            if other.base - atom.base > 0.16 * size:
                break
            if min(atom.size, other.size) > 0.6 * max(atom.size, other.size) or other.base - atom.base < 0.03 * size:
                join(atom, other)

    # Small characters beside or over full-size ones
    by_base = [atom for atom in plain]
    bases = [atom.base for atom in by_base]
    small_ones = []
    for atom in plain:
        best = None
        low = bisect(bases, atom.base - 1.2 * max(usual, atom.size))
        for other in by_base[low:]:
            if other.base > atom.base + 1.3 * max(usual, atom.size):
                break
            if other is atom or atom.size > 0.87 * other.size:
                continue
            lift = other.base - atom.base
            if not -0.45 * other.size < lift < 0.75 * other.size:
                continue
            gap = max(atom.x0 - other.x1, other.x0 - atom.x1)
            if gap > 0.35 * other.size:
                continue
            key = (max(gap, 0) + abs(lift - 0.12 * other.size) * 0.5, -other.size)
            if best is None or key < best[0]:
                best = (key, other)
        if best:
            small_ones.append((atom, best[1]))
    for atom, owner in small_ones:
        join(owner, atom)
    # What stands under lim, max and the like. A script of the next line has its own letter beside it
    owned = {id(atom) for atom, _ in small_ones}
    for atom in plain:
        if atom.size < 0.95 * usual:
            continue
        letters = [g for g in atom.glyphs for _ in g.c]
        for match in LIMIT_WORD.finditer(''.join(g.c for g in atom.glyphs)):
            first, last = letters[match.start()], letters[match.end() - 1]
            if any(g.c.isalpha() and (-0.1 * atom.size < first.x0 - g.x1 < 0.12 * atom.size or -0.1 * atom.size < g.x0 - last.x1 < 0.12 * atom.size)
                   for g in atom.glyphs):
                continue  # a part of a longer word
            for other in plain:
                if other.size < 0.87 * atom.size and id(other) not in owned and 0.5 * atom.size < other.base - atom.base < 1.1 * atom.size and \
                        min(other.x1, last.x1) - max(other.x0, first.x0) > 0:
                    join(atom, other)
    # Scripts of scripts and small characters next to joined small ones follow through their owners

    # Fractions and roots
    used_rules = []
    for rule in rules:
        x0, y0, x1, y1 = rule
        y = (y0 + y1) / 2
        width = x1 - x0
        if width < 1.5 or y1 - y0 > 2 or width < 3 * (y1 - y0):
            continue
        over = [a for a in atoms if a.x0 > x0 - 0.35 * a.size and a.x1 < x1 + 0.35 * a.size and
                -0.35 * a.size < y - (a.base + 0.05 * a.size) < 0.75 * a.size]
        under = [a for a in atoms if a.x0 > x0 - 0.35 * a.size and a.x1 < x1 + 0.35 * a.size and
                 -0.45 * a.size < (a.base - 0.72 * a.size) - y < 0.65 * a.size]
        roots = [a for a in atoms if a.glyphs[-1].c == '√' and abs(a.x1 - x0) < 0.3 * max(a.size, usual) and a.y0 - 4 < y < a.y1]
        if roots:
            for atom in under:
                join(roots[0], atom)
            used_rules.append((rule, roots[0]))
            axis_owner = roots[0]
        elif over and under and width < 40 * usual and not (len(over) == 1 and len(under) == 1 and
                                                             over[0].x1 - over[0].x0 > 22 * usual):
            for atom in (*over, *under):
                join(over[0], atom)
            used_rules.append((rule, over[0]))
            axis_owner = over[0]
        elif under and width < 12 * usual and all(is_mathy(a) for a in under[:1]):
            used_rules.append((rule, under[0]))  # a bar over characters
            axis_owner = under[0]
        else:
            continue
        # What stands beside the bar at the height of the maths axis
        for atom in atoms:
            if atom.big:
                if atom.y0 - 1 < y < atom.y1 + 1 and max(atom.x0 - x1, x0 - atom.x1) < 1.2 * usual:
                    join(axis_owner, atom)
            elif abs((atom.base - 0.25 * atom.size) - y) < 0.12 * atom.size and max(atom.x0 - x1, x0 - atom.x1) < 1.5 * usual:
                join(axis_owner, atom)

    # Sums, integrals and tall brackets, with what they span
    for big in (a for a in atoms if a.big):
        height = big.y1 - big.y0
        inset = 0.12 * height
        operator = big.glyphs[0].c in maths.OPERATORS
        for atom in atoms:
            if atom is big:
                continue
            gap = max(atom.x0 - big.x1, big.x0 - atom.x1)
            centre = (atom.y0 + atom.y1) / 2
            if gap < (14 if atom.big else 1.7 if operator else 1.0) * usual and (big.y0 + inset < centre < big.y1 - inset) and \
                    (atom.big or not operator or abs((atom.base - 0.25 * atom.size) - (big.y0 + big.y1) / 2) < 0.35 * atom.size
                     or atom.size < 0.87 * usual):
                if atom.big and abs((atom.y0 + atom.y1) / 2 - (big.y0 + big.y1) / 2) > 0.5 * usual:
                    continue
                join(big, atom)
            elif operator and atom.size < 0.87 * usual and -0.6 * usual < atom.x0 - big.x1 < 0.6 * usual and \
                    big.y0 - 0.5 * usual < centre < big.y1 + 0.5 * usual:
                join(big, atom)  # the limits of an integral
            elif operator and atom.size < 0.87 * usual and min(atom.x1, big.x1) - max(atom.x0, big.x0) > -0.3 * usual and \
                    (-0.4 * usual < big.y0 - atom.base < 0.6 * usual or -0.4 * usual < atom.y0 - big.y1 < 0.6 * usual):
                join(big, atom)
            elif not operator and height > 1.9 * usual and gap < 14 * usual and big.y0 + 0.05 * height < centre < big.y1 - 0.05 * height \
                    and is_mathy(atom) and has_partner(big, atoms, usual, atom):
                join(big, atom)

    groups = {}
    for atom in atoms:
        groups.setdefault(id(root_of(atom)), []).append(atom)
    # Everything on the baseline of a tall group belongs to it as well: done above by equal baselines
    rows = []
    for group in groups.values():
        glyph_list = [g for atom in group for g in atom.glyphs]
        ids = {id(atom) for atom in group}
        row = Row(glyph_list, [rule for rule, owner in used_rules if id(owner) in ids])
        main = [a for a in group if not a.big and a.size > 0.87 * max(b.size for b in group)]
        row.tall = len({round(a.base / max(1.0, 0.45 * a.size)) for a in main}) > 1 and \
            max(a.base for a in main) - min(a.base for a in main) > 0.5 * row.size or bool(row.rules)
        rows.append(row)
    rows.sort(key=lambda r: (r.base if not r.tall else (r.y0 + r.y1) / 2, r.x0))
    fonts = {}
    rows = [read_small_caps(row, fonts) for row in absorb_strays(rows)]
    return [read_smaller_caps(row, rows[max(0, index - 8):index], fonts) for index, row in enumerate(rows)]


class SmallCaps:
    """A font whose small capitals are printed as smaller capitals."""

    def __init__(self, font):
        self.__dict__.update(font.__dict__)
        self.whole, self.caps = font.whole, True


def read_small_caps(row, fonts):
    """Capitals in two sizes, 'TABLE' with a larger T, are small capitals: read them as 'Table'."""
    letters = [g for g in row.glyphs if g.c.isalpha() and g.font.kind == 'text']
    if len(letters) < 4 or row.tall or not all(g.c.isupper() for g in letters):
        return row
    large, small = max(g.size for g in letters), min(g.size for g in letters)
    if not 0.68 * large < small < 0.9 * large or any(abs(g.base - row.base) > 0.05 * large for g in letters):
        return row
    for glyph in row.glyphs:
        if abs(glyph.size - small) < 0.06 * large:
            glyph.c = glyph.c.lower()
            glyph.size = large
        if glyph.font.kind == 'text':
            glyph.font = fonts.setdefault(id(glyph.font), SmallCaps(glyph.font))
    result = Row(row.glyphs, row.rules)
    result.tall = row.tall
    result.small_caps = small / large
    return result


def read_smaller_caps(row, above, fonts):
    """The next line of small capitals may have no large one, as 'FROM IT FOR ROADS' in a long heading."""
    letters = [g for g in row.glyphs if g.c.isalpha() and g.font.kind == 'text']
    if len(letters) < 2 or row.tall or row.small_caps or not all(g.c.isupper() for g in letters):
        return row
    size = letters[0].size
    if any(abs(g.size - size) > 0.06 * size for g in letters):
        return row
    for other in reversed(above):
        if other.small_caps and abs(other.small_caps * other.size - size) < 0.06 * size and \
                0 < row.base - other.base < 1.5 * other.size and min(row.x1, other.x1) > max(row.x0, other.x0):
            break
    else:
        return row
    for glyph in row.glyphs:
        if glyph.c.isalpha() and glyph.font.kind == 'text':
            glyph.c = glyph.c.lower()
            glyph.size = other.size
        if glyph.font.kind == 'text':
            glyph.font = fonts.setdefault(id(glyph.font), SmallCaps(glyph.font))
    # The row stays the same object, so that the line below it finds it
    row.size, row.small_caps, row.words_cache = other.size, other.small_caps, None
    return row


def absorb_strays(rows):
    """A character that hangs higher or lower than its line, such as an asterisk, goes back into it."""
    result = []
    for index, row in enumerate(rows):
        if sum(1 for g in row.glyphs if g.c != ' ') <= 2 and not row.tall:
            home = None
            for other in rows[max(0, index - 3):index + 4]:
                if other is row or len(other.glyphs) <= 2:
                    continue
                shared = min(row.y1, other.y1) - max(row.y0, other.y0)
                if shared > 0.55 * (row.y1 - row.y0) and other.x0 - 1.5 * row.size < row.x0 < other.x1 + 1.5 * row.size and \
                        abs(row.size - other.size) < 0.35 * other.size:
                    home = other
                    break
            if home is not None:
                merged = Row([*home.glyphs, *row.glyphs], home.rules)
                merged.tall = home.tall
                home.__dict__.update(merged.__dict__)
                continue
        result.append(row)
    return result


def has_partner(big, atoms, usual, atom):
    """Whether atom stands between the bracket big and one of its size, or right of a brace."""
    char = big.glyphs[0].c
    if char == '{':
        return atom.x0 > big.x1
    for other in atoms:
        if other is not big and other.big and abs((other.y1 - other.y0) - (big.y1 - big.y0)) < 0.5 * usual and \
                abs(other.y0 - big.y0) < 0.5 * usual and min(big.x1, other.x1) <= atom.x0 <= max(big.x0, other.x0):
            return True
    return False


def bisect(values, target):
    low, high = 0, len(values)
    while low < high:
        half = (low + high) // 2
        if values[half] < target:
            low = half + 1
        else:
            high = half
    return low


def is_mathy(atom):
    return any(glyph.font.kind != 'text' or maths.is_math_char(glyph.c) or glyph.font.italic or glyph.c.isdigit() or
               glyph.c in '+-=()' for glyph in atom.glyphs if glyph.c != ' ')


# --------------------------------------------------------------------------
# Figures and tables


def overlap(a, b):
    return max(0.0, min(a[2], b[2]) - max(a[0], b[0])) * max(0.0, min(a[3], b[3]) - max(a[1], b[1]))


def area(box):
    return max(0.0, box[2] - box[0]) * max(0.0, box[3] - box[1])


def union(boxes):
    boxes = list(boxes)
    return (min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes))


def merge_boxes(boxes, gap):
    """Join boxes that overlap or lie within gap of each other."""
    merged = [tuple(box) for box in boxes]
    changed = True
    while changed:
        changed = False
        merged.sort()
        result = []
        for box in merged:
            for index in range(len(result) - 1, -1, -1):
                other = result[index]
                if box[0] - gap <= other[2] and other[0] - gap <= box[2] and box[1] - gap <= other[3] and other[1] - gap <= box[3]:
                    result[index] = union((box, other))
                    changed = True
                    break
            else:
                result.append(box)
        merged = result
    return merged


def coarse(boxes, cell=6):
    """At most a few thousand boxes for a drawing made of very many strokes."""
    if len(boxes) < 1500:
        return boxes
    grid = {}
    for box in boxes:
        key = (int(box[0] // cell), int(box[1] // cell), int(box[2] // cell), int(box[3] // cell))
        grid[key] = union((grid[key], box)) if key in grid else box
    return list(grid.values())


def find_graphics(page, tables):
    """Boxes of pictures and drawings, without the lines of tables, page frames and boxes around text."""
    page_box = (0, 0, page.width, page.height)
    boxes = []
    for box in page.images:
        if area(box) < 0.93 * area(page_box) and (box[2] - box[0] > 6 and box[3] - box[1] > 6):
            boxes.append(box)
    drawn = [box for box in (*coarse(page.shapes), *coarse(page.frames), *coarse(page.rules))
             if area(box) < 0.8 * area(page_box) and not any(overlap(box, pad(table, 2)) > 0.9 * max(area(box), 0.01) or
                                                             inside(box, pad(table, 3)) for table in tables)]
    curves = [box for box in coarse(page.shapes) if box in drawn]
    clusters = merge_boxes(drawn, 7)
    kept = []
    for cluster in clusters:
        members = [box for box in drawn if inside(box, cluster)]
        bent = [box for box in curves if inside(box, cluster)]
        width, height = cluster[2] - cluster[0], cluster[3] - cluster[1]
        if width < 18 or height < 14:
            continue
        if not bent and len(members) <= 6:
            # A box or a few lines: a drawing only if there is hardly any text in it
            words = sum(1 for g in page.glyphs if g.c != ' ' and cluster[0] <= g.x0 <= cluster[2] and cluster[1] <= g.base <= cluster[3])
            if words > 25 or len(members) <= 2 and words > 0 or len(members) == 1:
                continue
        elif len(bent) <= 2 and len(members) <= 3:
            words = sum(1 for g in page.glyphs if g.c != ' ' and cluster[0] <= g.x0 <= cluster[2] and cluster[1] <= g.base <= cluster[3])
            if words > 60:  # a rounded box around text
                continue
        elif not bent and holds_paragraphs(page, cluster) or is_text_box(page, cluster, members):
            continue
        kept.append(cluster)
    graphics = merge_boxes([*boxes, *kept], 5)
    graphics = [box for box in graphics if box[2] - box[0] >= 18 and box[3] - box[1] >= 14]
    return grow_over_labels(page, graphics, tables)


def is_text_box(page, cluster, members):
    """Whether the drawing is only the background and edges of a box around text."""
    x0, y0, x1, y1 = cluster
    near = 7
    for box in members:
        sides = (box[0] < x0 + near) + (box[1] < y0 + near) + (box[2] > x1 - near) + (box[3] > y1 - near)
        thin = min(box[2] - box[0], box[3] - box[1]) < near
        across = box[2] - box[0] > 0.8 * (x1 - x0) and (thin or sides >= 3)  # a line or a title bar
        if sides < 4 and not (thin and sides) and not across:
            return False
    return sum(1 for g in page.glyphs if g.c != ' ' and x0 <= g.x0 <= x1 and y0 <= g.base <= y1) > (12 if len(members) > 6 else 1)


def holds_paragraphs(page, box):
    """Whether straight lines and boxes stand around ordinary lines of text, as on a form."""
    glyphs = [g for g in page.glyphs if g.c != ' ' and box[0] <= g.x0 <= box[2] and box[1] <= g.base <= box[3]]
    if len(glyphs) < 80:
        return False
    body = Counter(round(g.size, 1) for g in glyphs).most_common(1)[0][0]
    pieces = [piece for row in plain_rows(glyphs) for piece in row_pieces(row, body)]
    return sum(len(piece) for piece in pieces if len(piece) > 20) > 0.6 * len(glyphs)


def is_single_column(page, box):
    """Whether what looked like a table has only one thing on nearly every line."""
    glyphs = [g for g in page.glyphs if g.c != ' ' and box[0] <= g.x0 <= box[2] and box[1] <= g.base <= box[3]]
    if len(glyphs) < 12:
        return False
    body = Counter(round(g.size, 1) for g in glyphs).most_common(1)[0][0]
    rows = plain_rows(glyphs)
    return sum(1 for row in rows if len(row_pieces(row, body, 2.0)) == 1) > 0.75 * len(rows)


def grow_over_labels(page, graphics, tables=()):
    """Axis labels and the like stand just outside the drawing they belong to."""
    if not graphics:
        return []
    loose = [Atom(segment) for segment in segments([g for g in page.glyphs])]
    loose = [atom for atom in loose if not any(overlap((atom.x0, atom.y0, atom.x1, atom.y1), table) > 0 for table in tables)]
    result = []
    for box in graphics:
        for _ in range(2):
            for atom in loose:
                width = atom.x1 - atom.x0
                text = ''.join(g.c for g in atom.glyphs).strip()
                if inside((atom.x0, atom.y0, atom.x1, atom.y1), box) or not text or CAPTION.match(text):
                    continue
                near = overlap((atom.x0 - 5, atom.y0 - 3, atom.x1 + 5, atom.y1 + 3), box) > 0
                short = len(text) <= 14 or width < 0.35 * (box[2] - box[0]) and len(text) <= 30
                alone = not any(other is not atom and abs(other.base - atom.base) < 1 and
                                -2 < max(other.x0 - atom.x1, atom.x0 - other.x1) < 1.2 * atom.size and
                                not inside((other.x0, other.y0, other.x1, other.y1), box) and len(other.glyphs) > 12 for other in loose)
                if near and short and alone:
                    box = union((box, (atom.x0, atom.y0, atom.x1, atom.y1)))
        result.append(box)
    return merge_boxes(result, 1)


def pad(box, by):
    return (box[0] - by, box[1] - by, box[2] + by, box[3] + by)


def inside(box, outer, slack=0.5):
    return box[0] >= outer[0] - slack and box[1] >= outer[1] - slack and box[2] <= outer[2] + slack and box[3] <= outer[3] + slack


def join_rules(rules):
    """Horizontal and vertical rules, with pieces on one line joined."""
    flat, upright = [], []
    for x0, y0, x1, y1 in rules:
        (flat if x1 - x0 >= y1 - y0 else upright).append((x0, y0, x1, y1))
    joined = []
    for rule in sorted(flat, key=lambda r: (round((r[1] + r[3]) / 2, 0), r[0])):
        for index in range(len(joined) - 1, max(-1, len(joined) - 12), -1):
            other = joined[index]
            if abs((rule[1] + rule[3]) - (other[1] + other[3])) < 2 and rule[0] - other[2] < 4 and other[0] - rule[2] < 4:
                joined[index] = union((rule, other))
                break
        else:
            joined.append(rule)
    return joined, upright


def find_tables(page, body):
    """Boxes of ruled tables: two or more full-width rules one under another, with text between them."""
    boxes = []
    frames = []
    for x0, y0, x1, y1 in page.frames:  # cells drawn as rectangles
        if x1 - x0 > 8 and 5 < y1 - y0 < 0.6 * page.height:
            frames += [(x0, y0, x1, y0 + 0.3), (x0, y1 - 0.3, x1, y1), (x0, y0, x0 + 0.3, y1), (x1 - 0.3, y0, x1, y1)]
    flat, upright = join_rules([*page.rules, *(frames if len(frames) >= 16 else [])][:6000])
    flat = [rule for rule in flat if rule[2] - rule[0] > 4 * body]
    by_base = sorted((g for g in page.glyphs if g.c != ' '), key=lambda g: g.base)
    bases = [g.base for g in by_base]
    groups = []
    for rule in sorted(flat, key=lambda r: r[1]):
        for group in groups:
            top = group[-1]
            if abs(top[0] - rule[0]) < 4 and abs(top[2] - rule[2]) < 4 and rule[1] - top[1] < 0.45 * page.height \
                    and not tables_split(by_base, bases, group, rule, upright, body):
                group.append(rule)
                break
        else:
            groups.append([rule])
    for group in groups:
        ys = sorted({round(rule[1]) for rule in group})
        if len(ys) < 2:
            continue
        x0, x1 = min(r[0] for r in group), max(r[2] for r in group)
        box = (x0, group[0][1], x1, group[-1][3])
        if box[3] - box[1] < 1.2 * body:
            continue
        sides = [r for r in upright if x0 - 3 < r[0] < x1 + 3 and r[1] > box[1] - 4 and r[3] < box[3] + 4]
        # Two rules around plain text are a box or an abstract, not a table
        text = [g for g in page.glyphs if g.c != ' ' and x0 - 2 <= g.x0 and g.x1 <= x1 + 2 and box[1] - 1 <= g.base - 0.3 * g.size <= box[3] + 1]
        if len(text) < 2:
            continue
        rows = plain_rows(text)
        if len(rows) < 2 and not sides:
            continue
        columns = table_columns(rows, body)
        full = sum(1 for row in rows if len(row_pieces(row, body)) == 1 and row[-1].x1 - row[0].x0 > 0.8 * (x1 - x0))
        inner = [r for r in sides if x0 + 4 < r[0] < x1 - 4]
        if (len(columns) >= 2 and full <= 0.4 * len(rows)) or (inner and len(columns) >= 1):
            boxes.append(box)
    return merge_boxes(boxes, 0)


def tables_split(by_base, bases, group, rule, upright, body):
    """Whether a caption or full-width prose separates a closed rule group from the next rule."""
    top = group[-1]
    if len({round(r[1]) for r in group}) < 2 or rule[1] - top[3] < 1.2 * body:
        return False
    x0, x1 = min(r[0] for r in group), max(r[2] for r in group)
    if any(x0 - 3 < r[0] < x1 + 3 and r[1] <= top[3] + 2 and r[3] >= rule[1] - 2 for r in upright):
        return False
    window = by_base[bisect(bases, top[3] + 1):bisect(bases, rule[1] + 2 * body)]
    between = [g for g in window if top[3] + 1 < g.base - 0.3 * g.size < rule[1] - 1]
    if not between:
        return False
    rows = []
    for line in plain_rows(between):
        hit = [piece for piece in row_pieces(line, body) if piece[0].x0 <= x1 + 4 and max(g.x1 for g in piece) >= x0 - 4]
        if hit:
            rows.append(hit)
    if not rows:
        return False
    width = x1 - x0
    boundary_gap = rows[0][0][0].base - top[3] > 2.0 * body or rule[1] - rows[-1][0][0].base > 2.0 * body
    for hit in rows:
        joined = [g for piece in hit for g in piece]
        row = Row(joined)
        match = CAPTION.match(row.text)
        if match and len(hit) == 1 and match.end() < len(row.text.strip()):
            return True
        if match and len(hit) == 1 and hit is not rows[-1] and abs((row.x0 + row.x1) / 2 - (x0 + x1) / 2) < 0.03 * width + 2:
            return True  # 'TABLE II' on a line of its own, over the caption
        if len(hit) != 1 or len(row.words()) < 6:
            continue
        left, right = hit[0][0].x0, max(g.x1 for g in hit[0])
        if left < x0 - 8 or right > x1 + 8:
            return True
        if right - left > 0.75 * width and boundary_gap:
            return True
    return False


def plain_rows(glyphs):
    rows = []
    for glyph in sorted(glyphs, key=lambda g: (g.base, g.x0)):
        if rows and glyph.base - rows[-1][0].base < 0.45 * max(glyph.size, rows[-1][0].size):
            rows[-1].append(glyph)
        else:
            rows.append([glyph])
    return [sorted(row, key=lambda g: g.x0) for row in rows]


def row_pieces(row, body, wide=0.95):
    pieces = [[row[0]]]
    for glyph in row[1:]:
        if glyph.x0 - max(g.x1 for g in pieces[-1]) > wide * max(glyph.size, 0.7 * body):
            pieces.append([glyph])
        else:
            pieces[-1].append(glyph)
    return pieces


def table_columns(rows, body):
    """The x ranges of columns: what is left when the cells of all rows are laid over each other."""
    spans = []
    for row in rows:
        pieces = row_pieces(row, body)
        if len(pieces) == 1 and len(rows) > 2:
            continue  # may run across columns
        spans += [(piece[0].x0, max(g.x1 for g in piece)) for piece in pieces]
    spans.sort()
    columns = []
    for x0, x1 in spans:
        if columns and x0 < columns[-1][1] + 0.35 * body:
            columns[-1][1] = max(columns[-1][1], x1)
        else:
            columns.append([x0, x1])
    return columns


def read_table(page, box, body):
    """Rows of cells, or None when the text does not fall into clear columns."""
    x0, y0, x1, y1 = box
    glyphs = [g for g in page.glyphs if x0 - 2 <= (g.x0 + g.x1) / 2 <= x1 + 2 and y0 - 1 <= g.base - 0.3 * g.size <= y1 + 1 and g.c != ' ']
    if not glyphs or any(g.c == '\ufffd' for g in glyphs):
        return None
    flat, upright = join_rules([r for r in page.rules if inside(r, pad(box, 4))])
    for fx0, fy0, fx1, fy1 in page.frames:
        if inside((fx0, fy0, fx1, fy1), pad(box, 4)) and fx1 - fx0 > 8:
            flat += [(fx0, fy0, fx1, fy0), (fx0, fy1, fx1, fy1)]
            upright += [(fx0, fy0, fx0, fy1), (fx1, fy0, fx1, fy1)]
    lines = plain_rows([g for g in glyphs if g.size > 0.78 * body or True])
    # Scripts belong to the line they hang on
    merged = []
    for line in lines:
        small = max(g.size for g in line) < 0.8 * (max(g.size for g in merged[-1]) if merged else 0)
        if merged and (small or max(g.size for g in merged[-1]) < 0.8 * max(g.size for g in line)) and \
                abs(line[0].base - merged[-1][0].base) < 0.6 * body:
            merged[-1] = sorted([*merged[-1], *line], key=lambda g: g.x0)
        else:
            merged.append(line)
    lines = merged
    walls = sorted({round(r[0], 0) for r in upright if r[3] - r[1] > 0.5 * body})
    walls = [w for index, w in enumerate(walls) if index == 0 or w - walls[index - 1] > 3]
    inner = [w for w in walls if x0 + 4 < w < x1 - 4]
    if inner:
        edges = [x0 - 2, *inner, x1 + 2]
        columns = [[a, b] for a, b in zip(edges, edges[1:])]
    else:
        columns = common_columns(lines, body) or table_columns(lines, body)
    if not 2 <= len(columns) <= 14 or len(lines) > 80:
        return None
    if not inner and len(lines) <= 80:
        open_table = read_open_table(lines, columns, flat, box, body)
        if open_table:
            return open_table
    grid, tops = [], []
    levels = sorted({round(r[1], 0) for r in flat if r[2] - r[0] > 0.5 * (x1 - x0)})
    full_grid = bool(inner) and len(levels) >= 3
    for line in lines:
        cells = [[] for _ in columns]
        for piece in (row_pieces(line, body) if not inner else [[g] for g in line]):
            left, right = piece[0].x0, max(g.x1 for g in piece)
            centre = (left + right) / 2
            touching = [i for i, (a, b) in enumerate(columns) if min(right, b) - max(left, a) > 0.2 * min(right - left, b - a) or a <= centre <= b]
            if len(touching) != 1:
                return None  # a cell over several columns
            cells[touching[0]] += piece
        base = line[0].base
        above = sum(1 for level in levels if level < base - 0.3 * body)
        if full_grid and grid and tops[-1] == above:
            # Another line of the same ruled row
            for index, cell in enumerate(cells):
                if cell:
                    grid[-1][index].append(cell)
            continue
        grid.append([[cell] if cell else [] for cell in cells])
        tops.append(above)
    if not full_grid:
        # A line with an empty first cell continues the row above it
        folded, fold_tops = [], []
        for cells, top in zip(grid, tops):
            filled = [i for i, cell in enumerate(cells) if cell]
            if folded and not cells[0] and fold_tops[-1] == top and len(filled) < len(cells) / 2 and folded[-1][0]:
                for index in filled:
                    folded[-1][index] += cells[index]
            else:
                folded.append(cells)
                fold_tops.append(top)
        grid, tops = folded, fold_tops
    result = []
    for cells in grid:
        row = []
        for cell in cells:
            runs = []
            for line in cell:
                part = Row(line)
                add_runs(runs, row_runs(part), ' ')
            row.append(tidy(runs))
        result.append(row)
    ruled = [index for index, top in enumerate(tops) if top > (tops[index - 1] if index else 0)]
    alignment = []
    for index, (left, right) in enumerate(columns):
        alignment.append(align_of([(line, left, right) for cells in grid for line in cells[index]]))
    return {'rows': result, 'ruled': ruled, 'closed': any(level > lines[-1][0].base for level in levels), 'walls': bool(inner),
            'align': alignment}


def read_grid(page, grid, body):
    """The cells of a table that is ruled all over, joined ones included, or None when it is not one."""
    held = [[] for _ in grid.cells]
    for glyph in page.glyphs:
        x, y = (glyph.x0 + glyph.x1) / 2, glyph.base - 0.3 * glyph.size
        if not (grid.box[0] - 2 <= x <= grid.box[2] + 2 and grid.box[1] - 1 <= y <= grid.box[3] + 1):
            continue
        for index, cell in enumerate(grid.cells):
            x0, y0, x1, y1 = cell[4]
            if (x0 <= x or cell[1] == 0) and (x < x1 or cell[1] + cell[3] == grid.columns) and \
                    (y0 <= y or cell[0] == 0) and (y < y1 or cell[0] + cell[2] == grid.rows):
                held[index].append(glyph)
                break
    filled = [index for index, glyphs in enumerate(held) if any(g.c != ' ' for g in glyphs)]
    if len(filled) < 2 or len({grid.cells[index][1] for index in filled}) < 2 and len(filled) < 4:
        return None  # a drawing, or a box around text
    if any(g.c == '\ufffd' for glyphs in held for g in glyphs):
        return {}
    texts = []
    for (_, _, _, _, box), glyphs in zip(grid.cells, held):
        inner = [r for r in page.rules if r[2] - r[0] >= r[3] - r[1] and inside(r, box) and r[1] > box[1] + 3 and r[3] < box[3] - 3 and
                 r[2] - r[0] < 0.9 * (box[2] - box[0])]
        texts.append(gather_rows(glyphs, inner) if any(g.c != ' ' for g in glyphs) else [])
    # What is a row on paper may have no line above it
    cuts = [cut_band(grid, texts, row) for row in range(grid.rows)]
    starts = [0]
    for places in cuts:
        starts.append(starts[-1] + len(places) + 1)
    rows = [[[] for _ in range(grid.columns)] for _ in range(starts[-1])]
    joined, sides = [], [Counter() for _ in range(grid.columns)]
    entries = []
    for (row, column, high, wide, box), lines in zip(grid.cells, texts):
        places = cuts[row] if high == 1 else []
        parts = [[] for _ in range(len(places) + 1)]
        for line in lines:
            parts[sum(line.base > place for place in places)].append(line)
        if len(lines) == 1 and places:
            parts = [lines]  # one label for all of them
        side = side_of(lines, box)
        for number, part in enumerate(parts):
            down = starts[row + high] - starts[row] if len(parts) == 1 else 1
            entries.append((starts[row] + number, column, down, wide, side))
            rows[starts[row] + number][column] = cell_runs(part, box)
        if wide == 1 and lines:
            sides[column][side] += len(parts)
    align = [side.most_common(1)[0][0] if side else 'l' for side in sides]
    for row, column, down, wide, side in entries:
        if down > 1 or wide > 1 or rows[row][column] and side != align[column]:
            joined.append([row, column, down, wide, side])
    width = grid.across[-1] - grid.across[0]
    return {'rows': rows, 'ruled': [start for start in starts[1:-1]], 'closed': True, 'walls': True, 'align': align, 'joined': joined,
            'widths': [round((b - a) / width, 3) for a, b in zip(grid.across, grid.across[1:])]}


def cut_band(grid, texts, row):
    """Heights at which a ruled row holds several rows of text: every column goes on to a new line at them, before its line is full."""
    several = [(cell[4], lines) for cell, lines in zip(grid.cells, texts) if cell[0] == row and cell[2] == 1 and len(lines) > 1]
    if len(several) < 2:
        return []
    size = several[0][1][0].size
    bases = [line.base for line in several[0][1]]
    for _, lines in several:
        if len(lines) != len(bases) or any(abs(line.base - base) > 0.45 * size for line, base in zip(lines, bases)):
            return []
    ends = [ends_early(above, below, box) for box, lines in several for above, below in zip(lines, lines[1:])]
    if sum(ends) < 0.8 * len(ends):
        return []
    return [(above + 0.3 * (below - above)) for above, below in zip(bases, bases[1:])]


def ends_early(above, below, box):
    """Whether the first word of the line below would have fitted on the line above in a cell."""
    words = below.words()
    word = words[0][-1].x1 - words[0][0].x0 if words else 0
    border = max(2.0, min(above.x0 - box[0], 8.0))
    return box[2] - border - above.x1 > word + 0.5 * above.size


def side_of(lines, box):
    """How the lines of a cell stand in it: l, c or r."""
    if not lines:
        return 'l'
    lefts, rights = [line.x0 - box[0] for line in lines], [box[2] - line.x1 for line in lines]
    left, right = min(lefts), min(rights)
    size = lines[0].size
    if all(abs(a - b) < max(3.0, 0.35 * size) for a, b in zip(lefts, rights)) and max(lefts) > 0.9 * size:
        return 'c'
    if left > 1.5 * size and right < 1.2 * size and max(rights) - right < 1.5:
        return 'r'
    return 'l'


def cell_runs(lines, box):
    runs = []
    for index, line in enumerate(lines):
        more = row_runs(line)
        if not index:
            runs = more
        elif ends_early(lines[index - 1], line, box) or line.tall or lines[index - 1].tall:
            runs += [{'t': ' ', 'br': 1}, *more]
        else:
            join_lines(runs, more)
    return tidy(runs)


def common_columns(lines, body):
    """The columns of the lines with the most cells, where several lines have as many: cells over several columns do not count."""
    pieces = [row_pieces(line, body) for line in lines]
    most = max(len(row) for row in pieces)
    full = [line for line, row in zip(lines, pieces) if len(row) == most]
    if most < 3 or len(full) < max(2, 0.3 * len(lines)):
        return None
    columns = table_columns(full, body)
    return columns if len(columns) == most else None


def read_open_table(lines, columns, flat, box, body):
    """A table without lines down, some of whose cells go over several columns or rows, or None if it has none or is not clear."""
    x0, y0, x1, y1 = box
    wide = [rule for rule in flat if rule[2] - rule[0] > 0.9 * (x1 - x0)]
    partial = [rule for rule in flat if rule not in wide and rule[2] - rule[0] > body and y0 + 2 < rule[1] < y1 - 2]
    entries = []  # (line, first column, columns, piece)
    for number, line in enumerate(lines):
        pieces = row_pieces(line, body)
        used = set()
        for piece in pieces:
            left, right = piece[0].x0, max(g.x1 for g in piece)
            centre = (left + right) / 2
            touching = [i for i, (a, b) in enumerate(columns) if min(right, b) - max(left, a) > 0.2 * min(right - left, b - a) or a <= centre <= b]
            under = [rule for rule in partial if rule[0] - 2 <= centre <= rule[2] + 2 and 0 < rule[1] - piece[0].base < 1.3 * body]
            if under:
                touching = [i for i, (a, b) in enumerate(columns) if under[0][0] - 2 <= (a + b) / 2 <= under[0][2] + 2] or touching
            elif len(pieces) == 1 and len(columns) > 2 and abs(centre - (x0 + x1) / 2) < 0.04 * (x1 - x0) and touching != [0]:
                touching = list(range(len(columns)))
            if not touching:
                gap = sum(b < centre for _, b in columns)
                touching = [i for i in (gap - 1, gap) if 0 <= i < len(columns)]
            if touching != list(range(touching[0], touching[-1] + 1)) or used & set(touching):
                return None
            used |= set(touching)
            entries.append([number, touching[0], len(touching), piece])
    # A cell between two lines belongs to both of them, as a heading over two rows
    down = {}
    for number in range(1, len(lines) - 1):
        above, below = lines[number - 1][0].base, lines[number + 1][0].base
        mine = [entry for entry in entries if entry[0] == number]
        filled = {i for entry in entries if entry[0] in (number - 1, number + 1) for i in range(entry[1], entry[1] + entry[2])}
        if number - 1 not in down and below - above < 2.4 * body and len(mine) < len(columns) and \
                not filled & {i for entry in mine for i in range(entry[1], entry[1] + entry[2])}:
            down[number] = number - 1
    if not down and all(across == 1 for _, _, across, _ in entries):
        return None
    places = {}
    for number in range(len(lines)):
        if number not in down:
            places[number] = len(places)
    rows = [[[] for _ in columns] for _ in places]
    joined = []
    for number, first, across, piece in entries:
        row = places[down.get(number, number)]
        rows[row][first] = tidy(row_runs(Row(piece)))
        if across > 1 or number in down:
            joined.append([row, first, 2 if number in down else 1, across, 'c' if across > 1 else 'l'])
    tops = [sum(rule[1] < lines[number][0].base - 0.3 * body for rule in join_levels(wide)) for number in places]
    under = []
    for rule in partial:
        covered = [i for i, (a, b) in enumerate(columns) if rule[0] - 2 <= (a + b) / 2 <= rule[2] + 2]
        after = [place for number, place in places.items() if lines[number][0].base > rule[3]]
        if covered and after and after[0]:
            under.append([after[0], covered[0], covered[-1]])
    alignment = [align_of([(piece, *columns[index]) for _, first, across, piece in entries if first == index and across == 1])
                 for index in range(len(columns))]
    return {'rows': rows, 'ruled': [index for index, top in enumerate(tops) if index and top > tops[index - 1]],
            'closed': any(rule[1] > lines[-1][0].base for rule in wide), 'walls': False, 'align': alignment, 'joined': joined, 'under': under}


def join_levels(rules):
    """One rule for each height: a rule drawn twice is one."""
    result = []
    for rule in sorted(rules, key=lambda r: r[1]):
        if not result or rule[1] - result[-1][1] > 2.5:
            result.append(rule)
    return result


def align_of(entries):
    if len(entries) < 2:
        return 'l'
    lefts = [line[0].x0 for line, _, _ in entries]
    rights = [max(g.x1 for g in line) for line, _, _ in entries]
    centres = [(a + b) / 2 for a, b in zip(lefts, rights)]
    spread = {name: sorted(values)[-1 - len(values) // 5] - sorted(values)[len(values) // 5]
              for name, values in (('l', lefts), ('r', rights), ('c', centres))}
    best = min(spread, key=lambda name: (round(spread[name], 0), 'lrc'.index(name)))
    return best


# --------------------------------------------------------------------------
# Columns


def lone_centred(atoms, width):
    """Atoms in short centred bands, such as a title or caption, which should not pull the gutter off centre."""
    if not atoms:
        return set()
    page_left = percentile([a.x0 for a in atoms], 0.05)
    page_right = percentile([a.x1 for a in atoms], 0.95)
    bands = []
    for atom in sorted(atoms, key=lambda a: (a.y0, a.x0)):
        if bands and min(atom.y1, bands[-1][1]) - max(atom.y0, bands[-1][0]) > 0.4 * min(atom.y1 - atom.y0, bands[-1][1] - bands[-1][0]):
            bands[-1][2].append(atom)
        else:
            bands.append([atom.y0, atom.y1, [atom]])
    excluded = set()
    for _, _, group in bands:
        x0, x1 = min(a.x0 for a in group), max(a.x1 for a in group)
        if x0 > page_left + 0.08 * width and x1 < page_right - 0.08 * width and abs((x0 + x1) / 2 - width / 2) < 0.06 * width:
            excluded.update(id(a) for a in group)
    return excluded


def find_gutter(atoms, width, boxes=()):
    """The x of the space between two columns, or None.

    `boxes` are the tables and figures, whose characters are not in `atoms`.
    """
    count = {id(a): sum(len(g.c) for g in a.glyphs) for a in atoms}  # a word of a scan is one glyph
    total = sum(count.values())
    if total < 200:
        return None
    excluded = lone_centred(atoms, width)
    voting = [a for a in atoms if id(a) not in excluded]
    voting_total = sum(count[id(a)] for a in voting)
    if voting_total < 0.65 * total:
        voting, voting_total = atoms, total
    if voting_total < 200:
        return short_column(atoms, width, boxes, count, total)
    best = None
    for x in range(int(width * 0.32), int(width * 0.68) + 1, 2):
        left = right = across = 0
        for atom in voting:
            if atom.x1 <= x + 1:
                left += count[id(atom)]
            elif atom.x0 >= x - 1:
                right += count[id(atom)]
            else:
                across += count[id(atom)]
        if left >= 0.18 * voting_total and right >= 0.18 * voting_total and across <= 0.4 * voting_total:
            key = (across, abs(x - width / 2))
            if best is None or key < best[0]:
                best = (key, x)
    if best is None:
        return short_column(atoms, width, boxes, count, total)
    # Real columns have lines side by side at many heights
    x = best[1]
    if any(g.font.whole for a in voting for g in a.glyphs):
        lefts = plain_rows([g for a in voting if a.x1 <= x + 1 for g in a.glyphs])
        rights = plain_rows([g for a in voting if a.x0 >= x - 1 for g in a.glyphs])
        lefts, rights = ([row for row in side if row[-1].x1 - row[0].x0 > 0.2 * width] for side in (lefts, rights))
    else:
        lefts = [a for a in voting if a.x1 <= x + 1 and a.x1 - a.x0 > 0.2 * width]
        rights = [a for a in voting if a.x0 >= x - 1 and a.x1 - a.x0 > 0.2 * width]
    if len(lefts) < 5 or len(rights) < 3:
        return short_column(atoms, width, boxes, count, total)
    return x


def short_column(atoms, width, boxes, count, total):
    """The gutter of a page whose right column holds little text beside a table or figure, or None."""
    middle = width / 2
    if not any(box[0] >= middle - 0.02 * width for box in boxes):
        return None
    left = [a for a in atoms if a.x1 <= middle + 2]
    across = sum(count[id(a)] for a in atoms if a.x1 > middle + 2 and a.x0 < middle - 2)
    # The lines of the left column are broken just before the gutter
    broken = [row for row in plain_rows([g for a in left for g in a.glyphs])
              if row[-1].x1 > 0.45 * width and row[-1].x1 - row[0].x0 > 0.25 * width]
    return middle if len(broken) >= 4 and across <= 0.15 * total else None


def names_under_title(left, right, full, width):
    """What stands beside each other under a title, centred on the page and not in the columns."""
    if not full:
        return []
    columns = [*left, *right]
    start = min((a.y0 for a in columns if a.x1 - a.x0 > 0.2 * width), default=0)
    top, edge = min(a.y0 for a in full), min(a.x0 for a in (*columns, *full))
    found = {}
    for atom in right:
        if atom.y0 < top or atom.y1 > start:
            continue
        line = [a for a in columns if min(a.y1, atom.y1) - max(a.y0, atom.y0) > 0.6 * (atom.y1 - atom.y0)]
        x0, x1 = min(a.x0 for a in line), max(a.x1 for a in line)
        if x0 < atom.x0 and abs((x0 + x1) / 2 - width / 2) < 0.04 * width and x0 > edge + 0.08 * width:
            found.update((id(a), a) for a in line)
    return list(found.values())


def zones(atoms, gutter, width):
    """Parts of the page to read one after another, and the full-width bands between the columns.

    A part is (atoms, place). A place is (number of bands above, 0 for the left
    column, 1 for the right or 2 for the band below them), in reading order.
    """
    if gutter is None:
        return [(atoms, (0, 2))], []
    full, left, right = [], [], []
    for atom in atoms:
        if atom.x1 <= gutter + 2:
            left.append(atom)
        elif atom.x0 >= gutter - 2:
            right.append(atom)
        else:
            full.append(atom)
    # Whatever shares a line with full-width text belongs to it
    spans = merge_spans([(a.y0, a.y1) for a in full if a.x1 - a.x0 > 1.5 * a.size])
    crossing = lambda a: any(min(a.y1, s[1]) - max(a.y0, s[0]) > 0.6 * (a.y1 - a.y0) for s in spans)
    full += [a for a in (*left, *right) if crossing(a)]
    left, right = [a for a in left if not crossing(a)], [a for a in right if not crossing(a)]
    names = names_under_title(left, right, full, width)
    if names:
        full += names
        named = {id(a) for a in names}
        left, right = [a for a in left if id(a) not in named], [a for a in right if id(a) not in named]
    bands = merge_spans([(a.y0, a.y1) for a in full])
    # Full-width lines with nothing from the columns between them are one band
    joined = []
    for band in bands:
        if joined and not any(joined[-1][1] < (a.y0 + a.y1) / 2 < band[0] for a in (*left, *right)):
            joined[-1] = (joined[-1][0], band[1])
        else:
            joined.append(band)
    result, previous = [], -math.inf
    for number, band in enumerate([*joined, (math.inf, math.inf)]):
        for side, column in enumerate((left, right)):
            part = [a for a in column if previous <= (a.y0 + a.y1) / 2 < band[0]]
            if part:
                result.append((part, (number, side)))
        middle = [a for a in full if band[0] <= (a.y0 + a.y1) / 2 <= band[1]]
        if middle:
            result.append((middle, (number, 2)))
        previous = band[1]
    return result, joined


def over_footnotes(rule, glyphs, body):
    """Whether a line stands between the text and smaller footnotes, and is not the bar of a fraction."""
    if rule[2] - rule[0] < 4 * body:
        return False
    near = [g for g in glyphs if g.c != ' ' and min(g.x1, rule[2]) > max(g.x0, rule[0])]
    above = [g.size for g in near if g.base <= rule[1] + 1 and rule[1] - g.base < 2 * body]
    below = [g for g in near if g.base > rule[3] and g.base - rule[3] < 2 * body]
    if not (above and below):
        return False
    return (max(g.size for g in below) < 0.93 * percentile(above, 0.5)
            and min(g.x0 for g in below) - rule[0] < 0.18 * (rule[2] - rule[0]))


def merge_spans(spans):
    result = []
    for y0, y1 in sorted(spans):
        if result and y0 <= result[-1][1] + 1:
            result[-1] = (result[-1][0], max(result[-1][1], y1))
        else:
            result.append((y0, y1))
    return result


# --------------------------------------------------------------------------
# Runs of text in one style


FUNCTION_WORDS = set(maths.FUNCTIONS)
JOINERS = set('0123456789.,()+-=<>/|[]{}*:!\'−')


def is_math_glyph(glyph):
    if glyph.font.kind != 'text':
        return glyph.c not in '.,;:•†‡§¶' and not (glyph.c == '·')
    return maths.is_math_char(glyph.c)


def row_runs(row):
    """The runs of one line. Formulas in the line become TeX."""
    words = row.words()
    kinds = [word_kind(word, row) for word in words]
    joined = join_math(words, kinds)
    runs = []
    for index, (word, kind) in enumerate(joined):
        if getattr(word[0].font, 'cut', False):
            box = word[0].code
            pieces = [{'m': '', 't': word[0].c, 'cut': list(box), 'width': round(box[2] - box[0], 1), 'depth': round(max(0, box[3] - row.base), 1)}]
        else:
            pieces = formula_runs(word, row) if kind == 'math' else text_runs(word, row)
        add_runs(runs, pieces, ' ' if index else '')
    return runs


def main_level(row, glyph):
    return abs(glyph.base - row.base) < 0.1 * row.size and glyph.size > 0.87 * row.size


def word_kind(word, row):
    if getattr(word[0].font, 'cut', False):
        return 'text'
    if any(is_math_glyph(g) for g in word):
        return 'math'
    text = ''.join(g.c for g in word)
    # An italic letter with a script, as in Word without its formula editor
    scripts = [g for g in word if not main_level(row, g) and g.size < 0.87 * row.size]
    if scripts and len(scripts) < len(word) and len(text) <= 6 and not text[-1:] in '*†‡':
        owners = [g for g in word if main_level(row, g) and g.c not in '.,;:']
        if owners and len(owners) <= 2 and owners[-1].font.italic and not row.share(lambda g: g.font.italic) > 0.6:
            return 'math'
    if all(char in JOINERS for char in text) or len(text) == 1 and text.isalpha() and word[0].font.italic and \
            not row.share(lambda g: g.font.italic) > 0.6:
        return 'join'
    if text in FUNCTION_WORDS:
        return 'function'
    return 'text'


def join_math(words, kinds):
    """Bring formulas that contain spaces together: 'T (x, y) = 4' is four words."""
    result = []
    index = 0
    while index < len(words):
        if kinds[index] != 'math':
            # Joiners before a formula belong to it if they end in an operator: '0 ≤' is maths anyway, '2 =' too
            result.append((words[index], 'text' if kinds[index] != 'text' else 'text', kinds[index]))
            index += 1
            continue
        group = list(words[index])
        while result and result[-1][2] in ('join', 'function'):
            text = ''.join(g.c for g in result[-1][0])
            first = group[0].c
            operator = text[-1] in '+-=<>−(/|[' or first in '+-=<>−≤≥/)×·⋅±|]' or maths.is_math_char(first) and first in maths.RELATIONS | maths.BINARY
            if result[-1][2] == 'function' or operator:
                group = [*result.pop()[0], *group]
            else:
                break
        index += 1
        while index < len(words):
            text = ''.join(g.c for g in words[index])
            last = group[-1].c
            if kinds[index] == 'math':
                group += words[index]
            elif kinds[index] == 'function' and index + 1 < len(words) and kinds[index + 1] in ('math', 'join'):
                group += words[index]
            elif kinds[index] == 'join' and (text[0] in '+-=<>−/|)]' or last in '+-=<>−/(|[' or
                                              last in maths.RELATIONS or last in maths.BINARY or open_bracket(group)):
                group += words[index]
            else:
                break
            index += 1
        result.append((group, 'math', 'math'))
    return [(word, kind) for word, kind, _ in result]


def open_bracket(glyphs):
    text = ''.join(g.c for g in glyphs)
    return text.count('(') > text.count(')') or text.count('[') > text.count(']') or text.count('{') > text.count('}')


def style_of(glyph, row):
    style = {}
    if glyph.font.bold:
        style['b'] = 1
    if glyph.font.italic:
        style['i'] = 1
    if glyph.font.mono:
        style['tt'] = 1
    if glyph.font.caps:
        style['sc'] = 1
    if glyph.size < 0.87 * row.size and glyph.c not in '’‘”“\'"':
        lift = row.base - glyph.base
        if lift > 0.18 * row.size:
            style['sup'] = 1
        elif lift < -0.06 * row.size:
            style['sub'] = 1
    return style


def text_runs(word, row):
    runs = []
    for glyph in word:
        style = style_of(glyph, row)
        if runs and {k: v for k, v in runs[-1].items() if k != 't'} == style:
            runs[-1]['t'] += glyph.c
        else:
            runs.append({'t': glyph.c, **style})
    return runs


def formula_runs(word, row):
    """A formula inside a line, with the punctuation and brackets around it left outside."""
    start, end = 0, len(word)
    math_at = [index for index, glyph in enumerate(word) if is_math_glyph(glyph) or not main_level(row, glyph)]
    if not math_at:
        return text_runs(word, row)
    # Letters of text before and after the formula: 'the-x', 'n-th', 'xs'
    first, last = math_at[0], math_at[-1]
    while first > 0 and part_of_formula(word, first - 1, row):
        first -= 1
    while last + 1 < len(word) and part_of_formula(word, last + 1, row):
        last += 1
    start, end = first, last + 1
    changed = True
    while changed and end > start:
        changed = False
        text = [g.c for g in word[start:end]]
        if text[-1] in '.,;:!' and main_level(row, word[end - 1]) or text[-1] in '’”\'"' and main_level(row, word[end - 1]):
            end -= 1
            changed = True
        elif text[-1] in ')]' and text.count(')') + text.count(']') > text.count('(') + text.count('['):
            end -= 1
            changed = True
        elif text[0] in '([' and text.count('(') + text.count('[') > text.count(')') + text.count(']'):
            start += 1
            changed = True
        elif text[0] in ',.;:“‘':
            start += 1
            changed = True
    core = word[start:end]
    runs = text_runs(word[:start], row) if start else []
    if core:
        try:
            rules = [r for r in row.rules if r[0] >= core[0].x0 - 3 and r[2] <= max(g.x1 for g in core) + 3]
            runs.append({'m': maths.to_tex(core, rules), 't': ''.join(g.c for g in core), 'source': (core, rules, row.size)})
        except (NotReadable, ValueError, RecursionError):
            runs += [{**run, 'lost': 1} for run in text_runs(core, row)]
    if end < len(word):
        runs += text_runs(word[end:], row)
    return runs


def part_of_formula(word, index, row):
    glyph = word[index]
    if glyph.c.isdigit() or glyph.c in '+-=<>()[]{}/|*!−.,\'':
        return True
    if not main_level(row, glyph):
        return True
    # A function name right at the formula: 'sinx'
    letters = ''
    for step in (-1, 1):
        text, at = '', index
        while 0 <= at < len(word) and word[at].c.isalpha() and word[at].font.kind == 'text' and main_level(row, word[at]):
            text = word[at].c + text if step < 0 else text + word[at].c
            at += step
        letters = text[:-1] + letters if step < 0 else letters + text
    return letters in FUNCTION_WORDS or len(letters) == 1 and (
        not row.share(lambda g: g.font.italic) > 0.6 if glyph.font.italic else glyph.c in 'de')


def add_runs(runs, more, separator):
    """Append runs, joining neighbours of one style."""
    for index, run in enumerate(more):
        run = dict(run)
        glue = separator if index == 0 and runs else ''
        if 'm' in run:
            if glue:
                if runs and 'm' not in runs[-1]:
                    runs[-1]['t'] += glue
                else:
                    runs.append({'t': glue})
            runs.append(run)
            continue
        style = {k: v for k, v in run.items() if k != 't'}
        last = {k: v for k, v in runs[-1].items() if k != 't'} if runs and 'm' not in runs[-1] else None
        if last == style:
            runs[-1]['t'] += glue + run['t']
        else:
            if glue:
                if last is not None and not (last.get('sup') or last.get('sub')) and not last.get('tt'):
                    runs[-1]['t'] += glue
                else:
                    runs.append({'t': glue})
            runs.append(run)


def tidy(runs):
    """Drop empty runs and spaces at the ends, and give spaces between two bold runs their style."""
    result = []
    for run in runs:
        if 'm' not in run and not run['t']:
            continue
        if result and 'm' not in run and 'm' not in result[-1]:
            a, b = ({k: v for k, v in r.items() if k != 't'} for r in (result[-1], run))
            if a == b:
                result[-1]['t'] += run['t']
                continue
        result.append(run)
    if result and 'm' not in result[0]:
        result[0]['t'] = result[0]['t'].lstrip()
    if result and 'm' not in result[-1]:
        result[-1]['t'] = result[-1]['t'].rstrip()
    return [run for run in result if run.get('t') or run.get('m')]


def plain(runs):
    return ''.join(run['t'] for run in runs)


def join_lines(runs, more):
    """Continue a paragraph on the next line, undoing hyphenation at the line end."""
    if runs and more and 'm' not in runs[-1] and 'm' not in more[0]:
        text, following = runs[-1]['t'], more[0]['t']
        if len(text) > 2 and text[-1] in '-\u00ad\u2010' and text[-2].isalpha() and following[:1].islower():
            stem = re.search(r'([^\W\d_]+)[-\u00ad\u2010]$', text)
            # Words such as 'well-known' keep their hyphen when the first part is itself hyphenated
            compound = stem and re.search(r'[^\W\d_]-[^\W\d_]+[-\u00ad\u2010]$', text)
            if stem and not compound:
                runs[-1]['t'] = text[:-1]
                add_runs(runs, more, '')
                return
        if text[-1:] in '-–—/' and len(text) > 1 and text[-2] not in ' ':
            add_runs(runs, more, '')
            return
    add_runs(runs, more, ' ')


# --------------------------------------------------------------------------
# Lines to blocks


class Document:
    """Collects the pages' rows, then turns them into blocks with the whole document in view."""

    def __init__(self):
        self.pages = []
        self.sizes = Counter()
        self.prose = Counter()  # the same without typewriter type, for documents that are mostly code
        self.margins = Counter()
        self.running = Counter()  # lines of each size that go on on the next line: running text

    def add(self, page, recognised=False):
        """Read one page. The page's characters can be dropped afterwards."""
        unsure_rules = clean(page)
        sizes = Counter()
        for glyph in page.glyphs:
            if glyph.c != ' ' and glyph.font.kind != 'big':
                sizes[round(glyph.size, 1)] += 1
        body = sizes.most_common(1)[0][0] if sizes else 10.0
        ruled = [(grid.box, read_grid(page, grid, body)) for grid in grids.find_grids(page.rules, page.frames)]
        ruled = [(box, data) for box, data in ruled if data is not None]
        tables = [box for box, _ in ruled]
        tables += [box for box in find_tables(page, body) if not any(overlap(box, other) for other in tables)]
        graphics = find_graphics(page, tables)
        tables = [t for t in tables if not any(overlap(t, g) > 0.5 * area(t) for g in graphics)]
        # One wrong digit in a recognised table is easy to miss, so tables of scans are shown as they are
        known = {box: data or None for box, data in ruled}
        found_tables = [{'box': box, 'data': None if recognised else known[box] if box in known else read_table(page, box, body)}
                        for box in tables]
        if not recognised:  # a ruled form around ordinary text reads better as text
            found_tables = [t for t in found_tables if t['data'] or not (holds_paragraphs(page, t['box']) or is_single_column(page, t['box']))]
        taken = [*graphics, *(t['box'] for t in found_tables)]
        glyphs, stamped = [], 0
        for glyph in page.glyphs:
            x, y = (glyph.x0 + glyph.x1) / 2, glyph.base - 0.3 * glyph.size
            if any(box[0] - 1 <= x <= box[2] + 1 and box[1] - 1 <= y <= box[3] + 1 for box in taken):
                stamped += 1
                continue
            glyphs.append(glyph)
        for glyph in glyphs if 5 * len(glyphs) > stamped else page.glyphs:  # tables are often set smaller than the text
            if glyph.c != ' ' and glyph.font.kind != 'big':
                self.sizes[round(glyph.size, 1)] += 1
                if glyph.font.kind == 'text' and not glyph.font.mono:
                    self.prose[round(glyph.size, 1)] += 1
        flat = [rule for rule in page.rules if rule[2] - rule[0] >= rule[3] - rule[1] and not any(inside(rule, pad(b, 2)) for b in taken)]
        atoms = [Atom(segment) for segment in segments(glyphs)]
        gutter = find_gutter([a for a in atoms if not a.big], page.width, taken)
        rows = []
        parts, bands = zones(atoms, gutter, page.width)
        for number, (zone, place) in enumerate(parts):
            zone_glyphs = [g for atom in zone for g in atom.glyphs]
            zone_rows = gather_rows(zone_glyphs, [rule for rule in flat if not over_footnotes(rule, zone_glyphs, body)])
            left = percentile([r.x0 for r in zone_rows if r.x1 - r.x0 > 8 * body] or [r.x0 for r in zone_rows], 0.1)
            right = percentile([r.x1 for r in zone_rows if r.x1 - r.x0 > 8 * body] or [r.x1 for r in zone_rows], 0.9)
            if gutter is None and right < 0.8 * page.width:
                right = max(right, page.width - max(left, 0.08 * page.width) - 0.02 * page.width)  # only short lines: suppose even margins
            for row in zone_rows:
                row.zone, row.left, row.right, row.place = number, left, right, place
            rows += zone_rows
            for above, below in zip(zone_rows, zone_rows[1:]):
                if above.x1 > right - 0.1 * (right - left) and above.x0 < left + 0.2 * (right - left) and abs(above.size - below.size) < 0.1 and \
                        0.9 * above.size < below.base - above.base < 2.2 * above.size and not above.tall and \
                        above.share(lambda g: g.font.bold) < 0.5:
                    self.running[round(above.size, 1)] += 1
        if gutter is not None:
            # A title over both columns is centred on the page, not between its own ends
            columns = [row for row in rows if row.place[1] != 2]
            for row in rows if columns else ():
                if row.place[1] == 2:
                    row.left = min([row.left, *(other.left for other in columns if other.place[1] == 0)])
                    row.right = max([row.right, *(other.right for other in columns if other.place[1] == 1)])
                    middle = page.width / 2
                    if abs((row.x0 + row.x1) / 2 - middle) < 0.015 * page.width:  # the lines of a column may all be short
                        half = max(middle - row.left, row.right - middle)
                        row.left, row.right = middle - half, middle + half
        entry = {'page': page, 'rows': rows, 'graphics': graphics, 'tables': found_tables, 'columns': 2 if gutter else 1,
                 'gutter': gutter, 'bands': bands,
                 'recognised': recognised, 'body': body, 'unsure_rules': unsure_rules}
        for row in at_margins(rows, page):
            self.margins[margin_key(row, page)] += 1
        page.glyphs = []  # the rows keep what they need
        page.shapes = []
        self.pages.append(entry)
        return entry

    def body_size(self):
        sizes = self.prose if sum(self.prose.values()) > max(300, 0.05 * sum(self.sizes.values())) else self.sizes
        return sizes.most_common(1)[0][0] if sizes else 10.0

    def seen_at_margin(self, row, page, recognised):
        """On how many pages a line stands at the edge. Scans have it with different mistakes on every page."""
        key = margin_key(row, page)
        if not recognised:
            return self.margins[key]
        letters = only_letters(key[1])
        if len(letters) < 8:
            return self.margins[key]
        alike = difflib.SequenceMatcher(b=letters, autojunk=False)
        count = 0
        for (side, text), times in self.margins.items():
            if side == key[0]:
                alike.set_seq1(only_letters(text))
                count += times if alike.ratio() > 0.8 else 0
        return count

    def runs_on(self, size):
        """Whether text of this size fills whole paragraphs somewhere: then it is not the size of headings."""
        return sum(count for other, count in self.running.items() if abs(other - size) < 0.25) >= 4

    def blocks(self, index):
        entry = self.pages[index]
        return PageBlocks(self, entry, index).build()


def percentile(values, share):
    values = sorted(values)
    return values[min(len(values) - 1, int(share * len(values)))] if values else 0.0


def at_margins(rows, page):
    """The lines that may be running heads: near the edge, or the outermost line with a clear space beside it."""
    result = [r for r in rows if r.y1 < MARGIN * page.height or r.y0 > (1 - MARGIN) * page.height]
    if len(rows) > 2 and page.width < page.height:  # the title of a slide stands there too
        lines = sorted(rows, key=lambda r: r.base)
        for outer, next_ in ((lines[0], [r for r in lines if r.base > lines[0].base + 2]), (lines[-1], [r for r in lines[::-1] if r.base < lines[-1].base - 2])):
            near = outer.y1 < WIDE_MARGIN * page.height or outer.y0 > (1 - WIDE_MARGIN) * page.height
            if near and next_ and abs(next_[0].base - outer.base) > 1.5 * outer.size:
                result += [r for r in rows if abs(r.base - outer.base) <= 2 and r not in result]
    return result


def margin_key(row, page):
    text = re.sub(r'\d+|\b[ivxlc]+\b', '#', row.text.lower())
    return ('top' if row.y0 < page.height / 2 else 'bottom', text[:80])


def in_margin(box, page):
    return page.width < page.height and (box[3] < WIDE_MARGIN * page.height or box[1] > (1 - WIDE_MARGIN) * page.height)


def only_letters(text):
    return ''.join(char for char in text if char.isalpha())


PAGE_NUMBER = re.compile(r'^[\W_]*(page\s*)?(\d{1,4}|[ivxlc]{1,7})(\s*(of|/)\s*\d{1,4})?[\W_]*$', re.I)


class PageBlocks:
    def __init__(self, document, entry, index):
        self.document, self.entry, self.index = document, entry, index
        self.page = entry['page']
        self.body = document.body_size() if not entry['recognised'] else entry['body']
        self.left_out = []
        self.unsure_rules = entry.get('unsure_rules', 0)
        self.unsure_headings = 0
        self.unsure_captions = 0
        self.blocks = []
        self.lost_formulas = 0

    def build(self):
        rows = self.without_margins(self.entry['rows'])
        rows, notes = self.take_footnotes(rows)
        self.leading = self.usual_leading(rows)
        anchored = self.place_objects(rows)
        for row, below in zip(anchored, anchored[1:]):
            if not isinstance(row, dict) and not isinstance(below, dict) and row.zone == below.zone:
                row.below = below
        self.measure_reach([thing for thing in anchored if not isinstance(thing, dict)])
        current = None
        for thing in anchored:
            if isinstance(thing, dict):
                current = None
                self.blocks.append(thing)
                continue
            current = self.take_row(thing, current)
        self.join_torn_formulas()
        for block in self.blocks:
            for key in ('last', 'first', 'indent'):
                block.pop(key, None)
            lines = block.pop('lines_', None)
            if lines and block['type'] == 'paragraph':
                block['area'] = list(rounded(pad(union((r.x0, r.y0, r.x1, r.y1) for r in lines), 1), self.page))
            if 'runs' in block:
                block['runs'] = tidy(block['runs'])
        self.blocks = [b for b in self.blocks if b.get('runs') or b['type'] not in ('paragraph', 'heading', 'item', 'reference', 'author')]
        self.blocks += notes
        return self.blocks

    def measure_reach(self, rows):
        """Give the lines that stand under each other at one left edge the right edge of the longest."""
        group = []
        for row, below in zip(rows, [*rows[1:], None]):
            group.append(row)
            if below is None or below is not row.below or abs(below.x0 - row.x0) > 0.3 * row.size or abs(below.size - row.size) > 0.3 or \
                    row.tall or below.tall or not 0 < below.base - row.base < 1.3 * self.leading * row.size:
                reach = max(line.x1 for line in group)
                for line in group:
                    line.reach = reach
                pairs = list(zip(group, group[1:]))
                listed = len(pairs) >= 3 and sum(ended_early(a, b) and starts_anew(b, a) for a, b in pairs) > 0.6 * len(pairs)
                for line in group:
                    line.listed = listed
                group = []

    def join_torn_formulas(self):
        """Displayed formulas beside each other are one that fell apart: none of its parts is right by itself."""
        kept = []
        for block in self.blocks:
            last = kept[-1] if kept else None
            if last and block['type'] == last['type'] == 'equation' and block['rows_'][0].zone == last['rows_'][0].zone:
                shared = min(block['box'][3], last['box'][3]) - max(block['box'][1], last['box'][1])
                if shared > 0.5 * min(block['box'][3] - block['box'][1], last['box'][3] - last['box'][1]):
                    last['rows_'] += block['rows_']
                    last['box'] = list(union((last['box'], block['box'])))
                    last['number'] = last.get('number') or block.get('number')
                    last['torn'] = True
                    continue
            kept.append(block)
        self.blocks = kept

    # -- what is not part of the text

    def without_margins(self, rows):
        page, pages = self.page, len(self.document.pages)
        kept = []
        if rows:
            last = max(rows, key=lambda r: r.base)
            others = [r.base for r in rows if r is not last]
            if last.y0 > 0.8 * page.height and PAGE_NUMBER.match(last.text) and (not others or last.base - max(others) > 1.5 * last.size):
                self.left_out.append(last.text)
                rows = [r for r in rows if r is not last]
        edge = set(map(id, at_margins(rows, page)))
        for row in rows:
            if id(row) in edge and not row.tall and len(row.text) < 200:
                repeated = pages > 1 and self.document.seen_at_margin(row, page, self.entry['recognised']) >= (2 if pages <= 4 else 3)
                if PAGE_NUMBER.match(row.text) or repeated:
                    self.left_out.append(row.text)
                    continue
            kept.append(row)
        return kept

    def take_footnotes(self, rows):
        """Small print at the foot of a column that starts with a raised mark."""
        notes, kept = [], []
        current = None
        for row in rows:
            small = row.size < 0.93 * self.body
            low = row.y0 > 0.5 * self.page.height
            words = row.words()
            first = words[0][0] if words else None
            raised = first is not None and first.size < 0.87 * row.size and row.base - first.base > 0.12 * row.size
            if small and low and (raised and first.c in '0123456789*†‡§¶' or first is not None and first.c in '*†‡§¶' and small):
                mark = ''.join(g.c for g in words[0] if g.size < 0.87 * row.size or g.c in '*†‡§¶')
                rest = [g for g in row.glyphs if g not in words[0] or g.c not in mark or g.size >= 0.87 * row.size and g.c not in '*†‡§¶']
                runs = row_runs(Row(rest)) if [g for g in rest if g.c != ' '] else []
                current = {'type': 'footnote', 'mark': mark, 'runs': runs, 'zone_': row.zone, 'base_': row.base, 'size_': row.size}
                notes.append(current)
                continue
            if current is not None and small and row.zone == current['zone_'] and 0 < row.base - current['base_'] < 1.8 * row.size and \
                    abs(row.size - current['size_']) < 0.6:
                join_lines(current['runs'], row_runs(row))
                current['base_'] = row.base
                continue
            current = None
            kept.append(row)
        for note in notes:
            for key in ('zone_', 'base_', 'size_'):
                note.pop(key, None)
            note['runs'] = tidy(note['runs'])
        return kept, [note for note in notes if note['runs']]

    # -- figures and tables between the rows

    def place_objects(self, rows):
        objects = [{'type': 'figure', 'box': list(rounded(pad(box, 1.5), self.page)), 'caption': [], 'label': None}
                   for box in self.entry['graphics'] if not self.repeated(box)]
        for table in self.entry['tables']:
            data = table['data'] or {}
            objects.append({'type': 'table', 'box': list(rounded(pad(table['box'], 2), self.page)), 'caption': [], 'label': None,
                            'rows': data.get('rows'), 'ruled': data.get('ruled'), 'closed': data.get('closed'),
                            'walls': data.get('walls'), 'align': data.get('align'), 'joined': data.get('joined'),
                            'widths': data.get('widths'), 'under': data.get('under')})
        if not objects:
            return rows
        taken = set()
        for thing in objects:
            self.take_caption(thing, rows, taken)
        rest = [row for row in rows if id(row) not in taken]
        result = list(rest)
        for thing in sorted(objects, key=lambda o: o['box'][1]):
            # Before the first row of its column that starts below it
            x0, y0, x1, y1 = thing['box']
            place = self.place_in_column(thing['box'], result)
            if place is not None:
                result.insert(place, thing)
                continue
            for index, row in enumerate(result):
                if isinstance(row, dict):
                    continue
                shares = min(row.right, x1) - max(row.left, x0) > 0.3 * min(x1 - x0, max(1, row.right - row.left))
                if shares and row.y0 > (y0 + y1) / 2:
                    place = index
                    break
            if place is None:
                same = [index for index, row in enumerate(result) if not isinstance(row, dict) and
                        min(row.right, x1) - max(row.left, x0) > 0.3 * min(x1 - x0, max(1, row.right - row.left))]
                place = same[-1] + 1 if same else len(result)
            result.insert(place, thing)
        return result

    def repeated(self, box):
        """Whether a picture is the letterhead of an earlier page again."""
        if not self.index or not in_margin(box, self.page):
            return False
        same = lambda other: all(abs(a - b) < 3 for a, b in zip(box, other))
        pages = [index for index, entry in enumerate(self.document.pages) if any(same(other) for other in entry['graphics'])]
        if len(pages) < (2 if len(self.document.pages) <= 4 else 3) or pages[0] >= self.index:
            return False
        self.left_out.append('the picture at the ' + ('top' if box[1] < self.page.height / 2 else 'foot') + ' of each page')
        return True

    def place_in_column(self, box, rows):
        """Where a figure or table of one column of two belongs among the rows, or None."""
        gutter = self.entry.get('gutter')
        if gutter is None or box[0] < gutter - 4 and box[2] > gutter + 4:
            return None
        middle = (box[1] + box[3]) / 2
        place = (sum(band[1] <= middle for band in self.entry['bands']), int(box[0] >= gutter - 4))
        for index, row in enumerate(rows):
            if not isinstance(row, dict) and (row.place > place or row.place == place and row.y0 > middle):
                # Before what was put here already and stands lower
                while index and isinstance(rows[index - 1], dict) and rows[index - 1]['box'][1] > box[1]:
                    index -= 1
                return index
        return len(rows)

    def take_caption(self, thing, rows, taken):
        x0, y0, x1, y1 = thing['box']
        wanted = ('t', 'त', 'स') if thing['type'] == 'table' else ('f', 's', 'c', 'च', 'a', 'l')
        body_font, body_style = self.body_style(rows)
        best = None
        unsure_candidate = False
        for index, row in enumerate(rows):
            if id(row) in taken or row.tall:
                continue
            match = CAPTION.match(row.text)
            if not match or min(row.x1, x1) - max(row.x0, x0) < 0.2 * min(row.x1 - row.x0, x1 - x0):
                continue
            distance = row.y0 - y1 if row.y0 >= y1 - 3 else y0 - row.y1
            if distance > 3.2 * self.body and row.y1 < y0 and not row.text[match.end():].strip() and self.is_centred(row):
                # 'TABLE I' on a line of its own stands as far above the table as its caption is long
                last = row
                for below in rows[index + 1:index + 6]:
                    if below.zone != row.zone or below.y1 > y0 + 3 or below.base - last.base > self.caption_step_limit() * below.size or \
                            abs(below.x0 + below.x1 - row.x0 - row.x1) > 0.06 * (row.right - row.left) + 4:
                        break
                    last = below
                distance = y0 - last.y1
            if distance > 3.2 * self.body or distance < -4:
                continue
            fits = match.group(1).lower().startswith(wanted)
            if not match.group(3) and row.text[match.end():].strip():
                ref = caption_style_ref(row, match.end()) or row
                distinct = self.is_centred(row) or self.differs_from_body(ref, body_font, body_style)
                if not (distinct and self.stands_alone(index, rows, thing['box'])):
                    if distinct and fits:
                        unsure_candidate = True
                    continue
            key = (not fits, distance)
            if best is None or key < best[0]:
                best = (key, index, match)
        if best is None:
            if unsure_candidate:
                self.unsure_captions += 1
            return
        _, index, match = best
        first = rows[index]
        thing['label'] = {'word': match.group(1), 'number': match.group(2)}
        if thing['type'] == 'figure' and match.group(1).lower().startswith('t'):
            thing['type'], thing['rows'] = 'table', None
        runs = drop_text(row_runs(first), match.end())
        taken.add(id(first))
        last = first
        above = first.y1 <= y0 + 3
        style_ref = caption_style_ref(first, match.end())
        raw_after = after_label(first, match.end())
        text_x0 = next((g.x0 for g in raw_after if g.c != ' ' and g.c not in '.:|-–—'), None)
        cap_step = None
        # Under 'TABLE I' on a line of its own, a long caption can fill nearly the whole width
        alone = above and not raw_after and self.is_centred(first)
        in_the_middle = lambda row: abs(row.x0 + row.x1 - first.x0 - first.x1) < 8 and row.x0 > row.left + 2
        for row in rows[index + 1:]:
            text = row.text.strip()
            if row.zone != first.zone or row.tall or row.base <= last.base or not text or row.size <= 0 or CAPTION.match(text):
                break
            if above and row.y0 > y0 or text[:1] in BULLET_FONT_CHARS or text[:2] in ('- ', '– ', '— ', '* '):
                break
            if abs(row.size - first.size) > 0.3:
                break
            step = (row.base - last.base) / row.size
            if step > self.caption_step_limit(cap_step):
                break
            if style_ref is not None and (not same_font(style_ref, row) or caption_style(style_ref) != caption_style(row)):
                break
            early = caption_ended_early(last, row)
            last_centred = self.is_centred(last) or alone and in_the_middle(last)
            row_centred = self.is_centred(row) or alone and in_the_middle(row)
            has_text = bool(plain(runs).strip())
            if last_centred and not row_centred:
                break
            if not last_centred and row_centred and (early or not has_text):
                break
            if last_centred and row_centred and abs((last.x0 + last.x1) / 2 - (row.x0 + row.x1) / 2) > max(4.0, 0.02 * max(1.0, last.right - last.left)):
                break
            hanging = last is first and text_x0 is not None and not early and abs(row.x0 - text_x0) < 0.8 * row.size
            if not last_centred and not row_centred:
                if row.x0 < first.x0 - 0.8 * row.size:
                    break
                if row.x0 - last.x0 > 0.8 * row.size and not hanging:
                    break
                if last.x0 - row.x0 > 0.8 * row.size:
                    break
            if has_text:
                ended = ends_sentence(last.text)
                cont = continues_line(last.text)
                lead = text.lstrip('“‘"\'')
                first_char = lead[:1]
                starts_cap = first_char.isupper()
                starts_hindi = '\u0900' <= first_char <= '\u097f'
                starts_digit = first_char.isdigit()
                if early:
                    if starts_cap or (ended and (starts_hindi or starts_digit)):
                        break
                    if ended and first_char not in '([' and not first_char.islower():
                        self.unsure_captions += 1
                        break
                    if starts_hindi and not cont and first_char not in '([' and not (last_centred and row_centred):
                        self.unsure_captions += 1
                        break
                elif ended and (starts_cap or starts_hindi or starts_digit):
                    self.unsure_captions += 1
                    break
                elif not cont and starts_cap:
                    self.unsure_captions += 1
                    break
            elif not match.group(3) and not self.is_centred(first) and not self.differs_from_body(first, body_font, body_style):
                break
            if cap_step is None:
                cap_step = step
            if style_ref is None:
                row_alnum = [g for g in row.glyphs if g.font.kind == 'text' and any(ch.isalnum() for ch in g.c)]
                if row_alnum:
                    style_ref = rebuild(row, row_alnum)
            join_lines(runs, row_runs(row))
            taken.add(id(row))
            last = row
        thing['caption'] = tidy(runs)

    def caption_step_limit(self, cap_step=None):
        usual = min(self.leading, 1.6)
        limit = max(usual * 1.18, usual + 0.18)
        if cap_step is not None:
            limit = min(limit, max(cap_step * 1.15, cap_step + 0.15))
        return limit

    def stands_alone(self, index, rows, box):
        row = rows[index]
        _, y0, _, y1 = box
        limit = self.caption_step_limit()
        if index > 0:
            prev = rows[index - 1]
            if prev.zone == row.zone and not (row.y0 >= y1 - 3 and prev.y1 <= y0 + 3) and prev.base < row.base:
                size = max(row.size, prev.size)
                gap = row.y0 - prev.y1 if (prev.tall or row.tall) else None
                if (gap < 0.75 * size) if gap is not None else (row.base - prev.base <= limit * size):
                    return False
        if index + 1 < len(rows):
            nxt = rows[index + 1]
            if nxt.zone == row.zone and not (row.y1 <= y0 + 3 and nxt.y0 >= y1 - 3) and nxt.base > row.base:
                size = max(row.size, nxt.size)
                gap = nxt.y0 - row.y1 if (nxt.tall or row.tall) else None
                if (gap < 0.75 * size) if gap is not None else (nxt.base - row.base <= limit * size):
                    return False
        return True

    def body_style(self, rows):
        fonts, styles, all_styles = Counter(), Counter(), Counter()
        for row in rows:
            if row.tall:
                continue
            for glyph in row.glyphs:
                if glyph.c != ' ' and glyph.font.kind == 'text':
                    weight = len(glyph.c)
                    key = (glyph.font.bold, glyph.font.italic, glyph.font.caps, glyph.font.mono)
                    all_styles[key] += weight
                    if not glyph.font.mono:
                        fonts[glyph.font.name] += weight
                        styles[key] += weight
        font = fonts.most_common(1)[0][0] if fonts else None
        chosen = styles or all_styles
        style = chosen.most_common(1)[0][0] if chosen else None
        return font, style

    def differs_from_body(self, row, body_font, body_style):
        if abs(row.size - self.body) >= 0.3:
            return True
        if body_style is not None and caption_style(row) != body_style:
            return True
        row_font = main_font(row)
        return body_font is not None and row_font is not None and row_font != body_font

    # -- text

    def usual_leading(self, rows):
        """The distance between the lines of a paragraph, in font sizes."""
        steps, wrapped = Counter(), Counter()
        for a, b in zip(rows, rows[1:]):
            if a.zone == b.zone and not a.tall and not b.tall and abs(a.size - b.size) < 0.3 and 0.9 * a.size < b.base - a.base < 2.6 * a.size:
                step = round((b.base - a.base) / a.size, 1)
                steps[step] += 1
                if a.x1 > a.right - 0.12 * (a.right - a.left):
                    wrapped[step] += 1
        if not steps:
            return 1.2
        # After a full line the text goes on. A page of short paragraphs, as in minutes or a letter, has more steps between paragraphs
        usual = steps.most_common(1)[0][0]
        if wrapped:
            closest = min(step for step, count in wrapped.items() if count >= 0.3 * wrapped.most_common(1)[0][1])
            return closest if closest < usual else usual
        return min(usual, 1.6)

    def take_row(self, row, current):
        text = row.text
        previous = current['last'] if current else None
        same_zone = previous is not None and previous.zone == row.zone
        step = (row.base - previous.base) / row.size if same_zone else None
        width = max(1.0, row.right - row.left)

        # Code
        if row.share(lambda g: g.font.mono) > 0.95 and len(text) > 1 and not row.tall and (
                row.share(lambda g: g.font.mono) == 1 and (row.x1 - row.x0 < 0.98 * width or current and current['type'] == 'code')) \
                and self.is_code(row, text):
            if current and current['type'] == 'code' and (not same_zone or step < 3.2):
                if same_zone and step > 1.7 * self.leading:
                    current['lines'] += [None] * min(3, round(step / self.leading) - 1)
                current['lines'].append(row)
                current['last'] = row
                return current
            return self.start({'type': 'code', 'lines': [row]}, row)

        # The number of a formula of several lines, on a line of its own
        if current and current['type'] == 'equation' and EQUATION_NUMBER.match(text.replace(' ', '')) and row.x0 > row.left + 0.5 * width:
            if not current.get('number'):
                current['number'] = text.replace(' ', '')[1:-1]
                return current

        # Formulas on their own
        number, core = self.split_number(row)
        if self.is_display(row, core, number):
            if current and current['type'] == 'equation' and same_zone and not current.get('number') and not number and \
                    core.y0 - current['rows_'][-1].y1 < 0.4 * row.size and self.continues_formula(current['rows_'][-1], core):
                current['rows_'].append(core)
                current['last'] = row
                current['box'] = list(union((current['box'], (core.x0, core.y0, core.x1, core.y1))))
                return current
            block = {'type': 'equation', 'box': [core.x0, core.y0, core.x1, core.y1], 'number': number, 'rows_': [core]}
            if current and current['type'] == 'equation' and same_zone and lined_up(current['rows_'][-1], core):
                block['lined'] = 1
            return self.start(block, row)

        heading = self.heading_level(row, text, previous, step)
        if heading != 0 and self.index == 0 and self.is_centred(row) and self.after_title() and \
                not re.match(r'(abstract|summary|contents|introduction|सारांश)', text, re.I):
            heading = None
        if heading is None and self.goes_on(row, current, same_zone, step):
            join_lines(current['runs'], row_runs(row))
            current['last'] = row
            row.font_signature = signature(row)
            return current
        if heading is not None:
            level = heading
            limit = 1.9 if current and current['type'] == 'heading' and current['level'] == 0 else max(self.leading * 1.28, self.leading + 0.25)
            same_style = (
                current is not None
                and current['type'] == 'heading'
                and (current['level'] == 0) == (level == 0)
                and same_zone
                and step is not None
                and step > 0
                and abs(previous.size - row.size) < 0.3
                and not starts_with_number(row)
                and previous.font_signature == signature(row)
                and same_font(previous, row)
                and is_hindi(previous) == is_hindi(row)
            )
            if same_style:
                if step <= limit and len(plain(current['runs'])) + len(text) < 260:
                    join_lines(current['runs'], row_runs(row))
                    current['last'] = row
                    row.font_signature = signature(row)
                    return current
                if step < 1.9:
                    self.unsure_headings += 1
            row.font_signature = signature(row)
            number_text, runs = heading_number(row_runs(row)) if starts_with_number(row) else (None, row_runs(row))
            return self.start({'type': 'heading', 'level': level, 'number': number_text, 'runs': runs}, row)

        # List items and references
        named = self.index == 0 and self.is_centred(row) and self.after_title()  # 'A. Student' under the title is a name
        label = None if named else self.item_label(row, current, same_zone)
        if label is not None:
            label_text, count, bullet = label
            rest = [g for word in row.words()[count:] for g in word]
            first = row.words()[count][0].x0 if rest else row.x1
            runs = row_runs(rebuild(row, rest)) if rest else []
            match = REFERENCE.match(label_text)
            if match:
                return self.start({'type': 'reference', 'label': match.group(1), 'runs': runs}, row, indent=first)
            return self.start({'type': 'item', 'label': label_text, 'bullet': bullet, 'x': round(row.x0, 1), 'runs': runs}, row, indent=first)

        if current and current['type'] == 'heading' and current['level'] > 0 and same_zone and not row.tall \
                and step is not None and 0 < step <= max(self.leading * 1.28, self.leading + 0.25) \
                and abs(previous.size - row.size) < 0.3 and not starts_with_number(row) \
                and previous.font_signature == signature(row) and same_font(previous, row) \
                and is_hindi(previous) == is_hindi(row):
            self.unsure_headings += 1
        if current and current['type'] in ('paragraph', 'item', 'reference') and self.belongs(row, current, same_zone, step, width):
            join_lines(current['runs'], row_runs(row))
            current['last'] = row
            current['lines_'].append(row)
            return current
        block = {'type': 'paragraph', 'runs': row_runs(row)}
        if self.is_centred(row) and self.index == 0 and self.after_title():
            block['type'] = 'author'
        if self.continues_page(row, text, current):
            block['continues'] = 1
        return self.start(block, row)

    def start(self, block, row, indent=None):
        block['last'] = row
        block['first'] = row
        block['top'] = round(row.y0, 1)
        block['lines_'] = [row]
        block['indent'] = indent
        self.blocks.append(block)
        return block

    def is_code(self, row, text):
        # A line of text may hold a file name in typewriter type; a whole line of it is code
        return len(text) >= 1

    def after_title(self):
        kinds = [(b['type'], b.get('level')) for b in self.blocks]
        return ('heading', 0) in kinds and all(kind in (('heading', 0), ('author', None)) for kind in kinds)

    def is_centred(self, row):
        width = row.right - row.left
        centre = (row.left + row.right) / 2
        margin = min(row.x0 - row.left, row.right - row.x1)
        page = self.page.width
        if self.entry['columns'] == 1 and row.x1 - row.x0 < 0.64 * page and abs((row.x0 + row.x1) / 2 - page / 2) < 0.015 * page and \
                not any(other is not row and other.zone == row.zone and abs(other.x0 - row.x0) < 1 for other in self.entry['rows']):
            return True  # a title page has no full lines to compare with
        return abs((row.x0 + row.x1) / 2 - centre) < 0.03 * width + 2 and margin > 0.06 * width

    def belongs(self, row, current, same_zone, step, width):
        previous = current['last']
        if abs(previous.size - row.size) > 0.09 * row.size:
            return False
        if not same_zone:
            return False
        limit = max(self.leading * 1.28, self.leading + 0.25)
        gap = (row.y0 - previous.y1) / row.size if row.tall or previous.tall else None
        if gap is not None:
            if gap > 0.75:
                return False
        elif not 0 < step <= limit:
            return False
        if current['type'] in ('item', 'reference'):
            indent = current['indent']
            # The text of an item lines up under itself, or runs on to the left edge
            if row.x0 >= current['first'].x0 - 1 and (abs(row.x0 - indent) < 1.2 * row.size or
                                                      previous.x1 > row.right - 0.18 * width and row.x0 <= indent + 1.2 * row.size):
                return True
            return previous.x1 > row.right - 0.1 * width and abs(row.x0 - current['first'].x0) < 1.0 * row.size
        first = current['first']
        if self.is_centred(row) and self.is_centred(previous):
            return True
        if self.is_centred(row) != self.is_centred(previous) and row.x1 - row.x0 < 0.6 * width and row.x0 - previous.x0 > 2.5 * row.size:
            return False
        if tabbed(row) and tabbed(previous) and abs(tabbed(row) - tabbed(previous)) < 0.3 * row.size:
            return False  # one under another, as in a form
        words = row.words()
        first_word = words[0][-1].x1 - words[0][0].x0 if words else 0
        # The second line of a paragraph can be set further in than the first
        if previous is first and row.x0 - previous.x0 > 0.8 * row.size and previous.x0 - row.left < 1 and previous.text[-1:].isalnum() and \
                row.right - previous.x1 < first_word + 0.3 * row.size and text_starts_small(row):
            return True
        # An indented line starts a paragraph
        block_left = min(previous.x0, row.left) if previous is not first else row.left
        if row.x0 - block_left > 0.8 * row.size and row.x0 - previous.x0 > 0.8 * row.size:
            return False
        if previous is first and first.x0 - row.x0 > 0.8 * row.size and first.x0 - row.left > 0.8 * row.size:
            return True  # the second line of an indented paragraph
        # A line that ends early ends the paragraph, if the next word would have fitted
        room = row.right - previous.x1
        # A line that ends well before its neighbours do was ended on purpose, as in a list of names
        if abs(row.x0 - previous.x0) < 0.3 * row.size and starts_anew(row, previous) and \
                (previous.listed and row.listed or ended_early(previous, row) and previous.reach - previous.x1 > 0.12 * width):
            return False
        # So does a line that hardly began, as in an address. Beside a figure the lines are longer than this
        if room > max(0.55 * width, first_word + row.size) and previous.text[-1:] not in '-\u00ad\u2010':
            return False
        if room > first_word + 0.45 * row.size + 0.02 * width and room > 0.1 * width and previous.text[-1:] in TERMINAL:
            return False
        return True

    def continues_page(self, row, text, current):
        """Whether the first text of a column or page goes on from the text before it."""
        if any(b['type'] in ('paragraph', 'heading', 'item', 'reference') for b in self.blocks if b.get('last') is not None and
               b['last'].zone == row.zone):
            return False
        if row.x0 - row.left > 0.8 * row.size:
            return False
        return text[:1].islower() or text[:1] in ',;)'

    def heading_level(self, row, text, previous, step):
        if row.tall or len(text) < 2 or len(text) > 170 or not any(char.isalpha() for char in text):
            return None
        if row.share(lambda g: g.font.kind != 'text') > 0.4:
            return None
        ratio = row.size / self.body
        bold = row.share(lambda g: g.font.bold) > 0.85
        if text[0] in BULLET_FONT_CHARS:
            return None
        if ratio > 1 and not bold and self.document.runs_on(row.size):
            ratio = 1.0
        caps = row.share(lambda g: g.font.caps) > 0.8 or (text.upper() == text and sum(c.isupper() for c in text) > 3)
        numbered = starts_with_number(row)
        width = max(1.0, row.right - row.left)
        short = row.x1 - row.x0 < 0.9 * width or self.is_centred(row)
        gap = step is None or step > 1.25 * self.leading or abs(previous.size - row.size) > 0.08 * row.size or \
            getattr(previous, 'font_signature', None) is not None
        if self.index == 0 and ratio >= 1.35 and not any(b['type'] in ('paragraph', 'item') and len(plain(b['runs'])) > 200 for b in self.blocks) \
                and not numbered and not any(b['type'] == 'heading' and b['level'] > 0 for b in self.blocks):
            titles = [b for b in self.blocks if b['type'] == 'heading' and b['level'] == 0]
            if not titles or titles[-1]['last'].size - row.size < 0.5 and self.blocks[-1] is titles[-1]:
                return 0
        if self.index == 0 and not self.blocks and bold and self.is_centred(row) and not numbered:
            return 0  # as in a notice or an assignment, where the title is no larger than the text
        if numbered:
            depth = numbered.count('.') + 1
            if ratio >= 1.08 or bold or (caps and (short or row.small_caps)):
                return min(3, depth)
            if gap and not short and self.ends_in_italics(row):
                return 2
            if short and gap and (row.share(lambda g: g.font.italic) > 0.85) and (self.is_centred(row) or row.x1 - row.x0 < 0.7 * width):
                return 2
            return None
        if ratio >= 1.5:
            return 1
        if ratio >= 1.12:
            return 1 if ratio >= 1.25 or not bold else 2
        if text[-1:] in '.,;' and not (bold and len(text) < 60):
            return None
        if RUN_IN_LABEL.match(text):
            return None
        if bold and caps and gap and len(text) < 90 and self.is_centred(row) and sum(c.isalpha() for c in text) > 4:
            return 1
        if bold and gap and (short or previous is None and (row.below is None or self.ends_bold(row))) and len(text) < 120:
            return 2 if ratio >= 1.04 else 3
        if bold and gap and len(text) < 150 and self.ends_bold(row):
            return 2 if ratio >= 1.04 else 3
        if caps and gap and short and len(text) < 90 and (row.share(lambda g: g.font.caps) > 0.8 or self.is_centred(row)) and \
                sum(c.isalpha() for c in text) > 4:
            return 1
        return None

    def ends_bold(self, row):
        """Whether a full line in bold, or two, stand over text that is not: a long heading."""
        below = row.below
        if below is not None and not below.tall and below.share(lambda g: g.font.bold) > 0.85 and abs(below.size - row.size) < 0.3 and \
                below.base - row.base < 1.4 * self.leading * row.size and not starts_with_number(below):
            below = below.below
        return below is not None and abs(below.size - row.size) < 0.3 * row.size and below.share(lambda g: g.font.bold) < 0.3 and \
            below.base - row.base < 5 * row.size

    def ends_in_italics(self, row):
        """Whether a full line in italics and a short one stand over text that is not: a long heading."""
        italic = lambda line: line.share(lambda g: g.font.italic) > 0.85
        below = row.below
        return below is not None and italic(row) and italic(below) and not below.tall and abs(below.size - row.size) < 0.3 and \
            below.base - row.base < 1.4 * self.leading * row.size and below.x1 < row.right - 0.1 * (row.right - row.left) and \
            (below.below is None or not italic(below.below))

    def goes_on(self, row, current, same_zone, step):
        """Whether a line in italics or small capitals belongs to the long heading above it."""
        if not current or current['type'] != 'heading' or current['level'] == 0 or not same_zone or row.tall or not 0 < step < 1.4 * self.leading:
            return False
        first = current['last']
        if first.small_caps and row.small_caps:
            return same_font(first, row) and not starts_with_number(row) and abs(first.size - row.size) < 0.3
        return first is current['first'] and first.below is row and self.ends_in_italics(first) and same_font(first, row) and \
            not starts_with_number(row) and not caption_ended_early(first, row)

    def item_label(self, row, current, same_zone):
        words = row.words()
        if not words or row.tall:
            return None
        first = ''.join(g.c for g in words[0])
        if len(words) < 2:
            return None
        gap = words[1][0].x0 - words[0][-1].x1
        if first == '\ufffd' and gap > 0.3 * row.size:
            return '•', 1, True  # old TeX files hold bullets as small pictures without a name
        if len(first) == 1 and first in BULLETS:
            if first in BULLET_FONT_CHARS or (gap > 0.3 * row.size and (row.x0 - row.left > -1)):
                if first in '–—-*' and same_zone and current and current['type'] == 'paragraph' and row.x0 - row.left < 0.5 * row.size:
                    return None
                return first, 1, True
        if words[0][0].font.kind != 'text' and first not in BULLETS:
            return None
        if REFERENCE.match(first):
            if current is not None and same_zone and current['type'] == 'paragraph' and abs(row.x0 - current['last'].x0) < 1 and \
                    not self.in_references():
                return None
            return first, 1, False
        if NUMBERED_ITEM.match(first):
            if first[0] == '(' and first[-1] != ')':
                return None  # a name, as in '(A. Student)'
            if len(first) == 2 and first[0].isalpha() and first[1] == '.' and not self.list_letter(first[0], current):
                return None  # an initial, as in 'A. Student'
            if gap > 0.2 * row.size and (row.x0 - row.left < 6 * row.size):
                # '1.' that follows text on the line above is only an item after a finished line
                if current and same_zone and current['type'] == 'paragraph':
                    end = current['last'].text[-1:]
                    indented = row.x0 - max(row.left, current['last'].x0) > 0.8 * row.size
                    if end not in TERMINAL and not indented and current['last'].x1 > row.right - 0.1 * (row.right - row.left):
                        return None
                return first, 1, False
        return None

    def list_letter(self, letter, current):
        if letter in 'aAiI':
            return True
        last = next((b for b in reversed(self.blocks) if b['type'] == 'item'), None)
        return last is not None and last['label'][:1].isalpha() and ord(letter) - ord(last['label'][0]) in (1, 0) or letter in 'xvXV'

    def in_references(self):
        for block in reversed(self.blocks):
            if block['type'] == 'reference':
                return True
            if block['type'] == 'heading':
                return bool(re.match(r'(references|bibliography|संदर्भ)', plain(block['runs']).strip(), re.I))
        return False

    # -- formulas on their own

    def split_number(self, row):
        """The equation number at the right edge, and the row without it."""
        words = row.words()
        for count in (1, 2, 3):
            if len(words) <= count:
                break
            tail = [g for word in words[-count:] for g in word]
            text = ''.join(g.c for g in tail)
            gap = tail[0].x0 - words[-count - 1][-1].x1
            at_edge = max(g.x1 for g in tail) > row.right - 2.5 * row.size
            if EQUATION_NUMBER.match(text) and gap > (1.0 if at_edge else 1.6) * row.size and \
                    abs(tail[0].size - row.size) < 0.2 * row.size:
                rest = [g for word in words[:-count] for g in word]
                return text[1:-1], rebuild(row, rest)
        return None, row

    def is_display(self, row, core, number):
        letters = [g for g in core.glyphs if g.c != ' ']
        if not letters:
            return False
        mathy = sum(1 for g in letters if is_math_glyph(g) or g.size < 0.87 * core.size or g.font.kind != 'text')
        share = mathy / len(letters)
        width = max(1.0, row.right - row.left)
        words = [''.join(g.c for g in word) for word in core.words()]
        prose = sum(1 for word in core.words() if len(word) >= 3 and all(g.c.isalpha() and g.font.kind == 'text' and not g.font.italic for g in word)
                    and ''.join(g.c for g in word) not in FUNCTION_WORDS)
        if len(words) == 1 and len(letters) == 1 and letters[0].c in BULLETS:
            return False
        if number and (share > 0.12 or core.tall) and prose <= 0.5 * len(words):
            return True
        if number and any(g.c in maths.RELATIONS for g in letters) and \
                all(g.font.italic or not g.c.isalpha() for g in letters):
            return True  # 'a = b + c' in a font that sets formulas with the letters of the text
        indented = core.x0 - row.left > 1.2 * row.size
        loose = core.x1 < row.right - 1.2 * row.size
        relation = any(g.c in maths.RELATIONS or g.c in maths.OPERATORS or g.c in '+−√' for g in letters)
        if prose > 2 and prose > 0.34 * len(words):
            return False
        if core.tall and share > 0.2 and prose <= 2:
            return indented or not prose
        if indented and loose and share > 0.3 and prose <= 1 and (relation or share > 0.6):
            return True
        return share > 0.45 and prose == 0 and relation and core.x1 - core.x0 < 0.97 * width and len(letters) > 3 and (indented or loose)

    def continues_formula(self, above, below):
        return min(above.x1, below.x1) - max(above.x0, below.x0) > 0


def lined_up(above, below):
    """Whether two formulas under each other have their first '=' or the like at one place."""
    places = []
    for row in (above, below):
        full = max(g.size for g in row.glyphs)
        signs = [g.x0 for g in row.glyphs if g.c in maths.RELATIONS and g.size > 0.87 * min(full, row.size)]
        if not signs:
            return False
        places.append(min(signs))
    return abs(places[0] - places[1]) < 0.6 and below.y0 - above.y1 < 1.8 * below.size


def is_hindi(row):
    return row.share(lambda g: '\u0900' <= g.c[:1] <= '\u097f') > 0.5


def tabbed(row):
    """Where the text goes on after a wide space in the line, as at a tab, or None. Not in a line set to full width."""
    gaps = [(b[0].x0 - a[-1].x1, b[0].x0) for a, b in zip(row.words(), row.words()[1:])]
    wide = [(gap, at) for gap, at in gaps if gap > 1.5 * row.size]
    if len(wide) != 1 or len(gaps) > 1 and sorted(gap for gap, _ in gaps)[-2] > 0.6 * row.size:
        return None
    return wide[0][1]


def ended_early(row, below):
    """Whether the first word of the next line would have fitted on a line, as far as the lines around it go."""
    words = below.words()
    return bool(words) and row.reach - row.x1 > words[0][-1].x1 - words[0][0].x0 + 0.6 * row.size


def starts_anew(row, previous):
    """Whether a line can be the first of its paragraph, and the one before it the last."""
    return not row.text[:1].islower() and row.text[:1] not in ',;)' and previous.text[-1:] not in ',-\u00ad\u2010(' and \
        not row.share(is_math_glyph) > 0.3


def text_starts_small(row):
    return row.text[:1].islower()


def signature(row):
    return (round(row.size, 0), row.share(lambda g: g.font.bold) > 0.85,
            row.share(lambda g: g.font.italic) > 0.85, row.share(lambda g: g.font.caps) > 0.8)


def main_font(row):
    counts = Counter()
    for glyph in row.glyphs:
        if glyph.c != ' ' and glyph.font.kind == 'text' and not glyph.font.mono:
            counts[glyph.font.name] += len(glyph.c)
    return counts.most_common(1)[0][0] if counts else None


def same_font(first, second):
    a, b = main_font(first), main_font(second)
    return a == b or a is None or b is None


def caption_style(row):
    text = [g for g in row.glyphs if g.c != ' ' and g.font.kind == 'text']
    total = sum(len(g.c) for g in text)
    if not total:
        return None
    return (
        sum(len(g.c) for g in text if g.font.bold) / total > 0.85,
        sum(len(g.c) for g in text if g.font.italic) / total > 0.85,
        sum(len(g.c) for g in text if g.font.caps) / total > 0.85,
        sum(len(g.c) for g in text if g.font.mono) / total > 0.85,
    )


def after_label(row, count):
    """Glyphs of row after the first count characters of row.text."""
    pos, kept = 0, []
    for index, word in enumerate(row.words()):
        if index:
            pos += 1
        for glyph in word:
            if pos >= count:
                kept.append(glyph)
            pos += len(glyph.c)
    return kept


def caption_style_ref(row, count):
    rest = [g for g in after_label(row, count) if g.font.kind == 'text' and any(ch.isalnum() for ch in g.c)]
    return rebuild(row, rest) if rest else None


def caption_ended_early(last, row):
    words = row.words()
    first_word = words[0][-1].x1 - words[0][0].x0 if words else 0
    width = max(1.0, last.right - last.left)
    return last.right - last.x1 > max(first_word + 0.6 * row.size, 0.08 * width)


def ends_sentence(text):
    stripped = text.rstrip(' \t”’"\')]')
    return bool(stripped) and stripped[-1] in SENTENCE_END and not CAPTION_ABBREV.search(stripped)


def continues_line(text):
    stripped = text.rstrip()
    if not stripped:
        return False
    if stripped[-1] in ',-\u00ad\u2010:;–—(/[' or CAPTION_ABBREV.search(stripped.rstrip('”’"\')]')):
        return True
    last_word = stripped.rsplit(None, 1)[-1].lstrip('([{"\'“‘')
    return last_word.lower() in CAPTION_CONT_EN or last_word in CAPTION_CONT_HI


def starts_with_number(row):
    words = [''.join(g.c for g in word) for word in row.words()[:2]]
    glued = re.match(r'(\d{1,2})\.[^\W\d_]{3}', words[0]) if words and row.share(lambda g: g.font.bold) > 0.85 else None
    if glued:
        return glued.group(1)  # '3.Results'
    if len(words) < 2:
        return None
    match = HEADING_NUMBER.match(words[0]) or HEADING_NUMBER.match(' '.join(words))
    if not match:
        return None
    text = match.group(1)
    if text.isdigit() and int(text) > 60:
        return None
    if len(text) == 1 and text.isalpha() and words[0][-1:] not in '.:)' and row.words()[1][0].x0 - row.words()[0][-1].x1 <= 0.7 * row.size and \
            (text in 'AI' or not row.share(lambda g: g.font.bold) > 0.85):
        return None  # 'A plan for the hill' is not the section A
    return text


def heading_number(runs):
    """Take a leading number off a heading: ('2.1', runs)."""
    text = plain(runs)
    match = re.match(r'\s*((?:Chapter|Appendix)\s+\w{1,3}|\d{1,2}(?:\.\d{1,2}){0,3}|[A-Z](?:\.\d{1,2}){1,3}|[IVX]{1,5}(?=[.\s])|[A-Z](?=[.:)]?\s))([.:)]?)\s+', text) or \
        re.match(r'\s*(\d{1,2})(\.)(?=[^\W\d_]{3})', text)
    if not match or not text[match.end():].strip():
        return None, runs
    if match.group(1) in ('A', 'I') and not match.group(2) and text[match.end():match.end() + 1].islower():
        return None, runs
    return match.group(1) + match.group(2), drop_text(runs, match.end())


def drop_text(runs, count):
    """Runs without their first count characters."""
    result = []
    for run in runs:
        if count <= 0:
            result.append(run)
            continue
        if len(run['t']) <= count:
            count -= len(run['t'])
            continue
        run = {**run, 't': run['t'][count:]} if 'm' not in run else run
        count = 0
        result.append(run)
    if result and 'm' not in result[0]:
        result[0] = {**result[0], 't': result[0]['t'].lstrip(' .:|-–—')} if result else result
    return [run for run in result if run.get('t') or run.get('m')]


def rebuild(row, glyphs):
    part = Row(glyphs, row.rules)
    part.size, part.base, part.tall, part.zone = row.size, row.base, row.tall, row.zone
    part.left, part.right = row.left, row.right
    return part


def rounded(box, page):
    return (round(max(0.0, box[0]), 1), round(max(0.0, box[1]), 1), round(min(page.width, box[2]), 1), round(min(page.height, box[3]), 1))


def add_pictures(blocks, entry):
    """Put the areas of a scan that could not be read where they belong between the blocks."""
    page = entry['page']
    boxes = merge_boxes([pad(box, 2) for box in entry.get('unsure', [])], 6)
    for box in sorted(boxes, key=lambda b: b[1]):
        holder = next((b for b in blocks if b['type'] in ('figure', 'table') and overlap(box, b['box']) > 0.2 * area(box)), None)
        if holder is not None:
            holder['box'] = list(rounded(union((holder['box'], box)), page))
            continue
        place = len(blocks)
        for index, block in enumerate(blocks):
            if block.get('top') is not None and block['top'] > box[1]:
                place = index
                break
        blocks.insert(place, {'type': 'picture', 'box': list(rounded(box, page)), 'top': box[1]})


def finish_equation(block, page):
    """Turn the rows of an equation block into TeX and text, and drop them."""
    rows = block.pop('rows_')
    texts = [row.text for row in rows]
    lines, readable = [], not block.pop('torn', False)
    for row in rows if readable else ():
        try:
            lines.append(maths.to_tex(row.glyphs, row.rules))
        except (NotReadable, ValueError, IndexError, RecursionError) as error:
            block['why'] = str(error)[:80]
            readable = False
            break
    block['size'] = round(rows[0].size, 1)
    block['tex'] = lines if readable else None
    # Most characters may be small ones, as in a sum with limits: the largest are the ones on the line
    full = lambda row: max([g.size for g in row.glyphs if g.font.kind != 'big' and g.c not in ' √'] or [row.size])
    block['source'] = [(row.glyphs, row.rules, full(row)) for row in rows]
    block['text'] = ' '.join(texts)[:500]
    block['box'] = list(rounded(pad(block['box'], 2), page))


def finish_code(block):
    """Lines of code with their indentation, from the width of a character."""
    rows = [row for row in block['lines'] if row is not None]
    most = max((g.size for row in rows for g in row.glyphs), default=0)
    widths = [(g.x1 - g.x0) for row in rows for g in row.glyphs if g.c != ' ' and len(g.c) == 1 and g.size > 0.9 * most]
    step = sorted(widths)[len(widths) // 2] if widths else 5
    left = min(row.x0 for row in rows)
    lines = []
    for row in block['lines']:
        if row is None:
            lines.append('')
            continue
        line = ''
        for glyph in row.glyphs:
            if glyph.c == ' ':
                continue
            column = round((glyph.x0 - left) / step) if step > 0 else len(line)
            line += ' ' * max(0, min(200, column) - len(line)) + glyph.c
        lines.append(line)
    block['lines'] = lines
