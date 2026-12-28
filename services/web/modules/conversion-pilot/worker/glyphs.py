"""Characters, rules, drawings and images of a PDF's pages, with pdfminer.

pdfminer is Python only, so a damaged PDF can make it raise, loop or use
memory, but not run code. The caller bounds time and memory.

Every position is in points from the top left corner of the page as it is shown
(crop box and rotation applied).
"""

import copy
import re
import unicodedata

from pdfminer import glyphlist
from pdfminer.pdfdevice import PDFTextDevice
from pdfminer.pdfdocument import PDFDocument
from pdfminer.pdffont import PDFUnicodeNotDefined
from pdfminer.pdfinterp import PDFPageInterpreter, PDFResourceManager
from pdfminer.pdfpage import PDFPage
from pdfminer.pdfparser import PDFParser
from pdfminer.pdftypes import resolve1
from pdfminer.psparser import PSException
from pdfminer.utils import apply_matrix_pt, mult_matrix

import outlines

MAX_GLYPHS = 60_000  # on one page; a dense page of small print has under 10,000
MAX_FONT = 30_000_000  # bytes, opened up
MAX_SHAPES = 60_000  # a detailed vector plot
RULE_THICKNESS = 2.0  # points; a thicker bar is a drawing

# --------------------------------------------------------------------------
# TeX's own maths fonts seldom say which characters they hold, but their
# encodings are fixed.


def _table(start, characters):
    return {start + index: char for index, char in enumerate(characters) if char != '\0'}


OML = {**_table(0, 'ΓΔΘΛΞΠΣΥΦΨΩαβγδϵζηθικλμνξπρστυϕχψωεϑϖϱςφ'), 58: '.', 59: ',', 60: '<', 61: '/', 62: '>', 63: '⋆',
       64: '∂', 91: '♭', 92: '♮', 93: '♯', 96: 'ℓ', 123: 'ı', 124: 'ȷ', 125: '℘', 126: '\u20d7',
       **{code: chr(code) for code in (*range(65, 91), *range(97, 123))}}
OMS = {**_table(0, '−·×∗÷⋄±∓⊕⊖⊗⊘⊙◯∘•≍≡⊆⊇≤≥⪯⪰∼≈⊂⊃≪≫≺≻←→↑↓↔↗↘≃⇐⇒⇑⇓⇔↖↙∝′∞∈∋△▽\u0338\0∀∃¬∅ℜℑ⊤⊥ℵ'),
       **_table(91, '∪∩⊎∧∨⊢⊣⌊⌋⌈⌉{}⟨⟩|‖↕⇕\\≀√⨿∇∫⊔⊓⊑⊒§†‡¶'), **{code: chr(code) for code in range(65, 91)}}
_BIG = '()[]⌊⌋⌈⌉{}⟨⟩|‖/\\'
OMX = {**_table(0, _BIG), 16: '(', 17: ')', **_table(18, '()[]⌊⌋⌈⌉{}⟨⟩/\\'), **_table(32, '()[]⌊⌋⌈⌉{}⟨⟩/\\/\\'),
       **_table(48, '⎛⎞⎡⎤⎣⎦⎢⎥⎧⎫⎩⎭⎨⎬⎪⏐⎝⎠⎜⎟'), 68: '⟨', 69: '⟩', 72: '∮', 73: '∮', 74: '⨀', 75: '⨀', 76: '⨁', 77: '⨁',
       78: '⨂', 79: '⨂', **_table(80, '∑∏∫⋃⋂⨄⋀⋁'), **_table(88, '∑∏∫⋃⋂⨄⋀⋁'), 96: '∐', 97: '∐',
       98: '\u0302', 99: '\u0302', 100: '\u0302', 101: '\u0303', 102: '\u0303', 103: '\u0303',
       **_table(104, '[]⌊⌋⌈⌉{}'), 112: '√', 113: '√', 114: '√', 115: '√', 116: '√'}
# How far a character of cmex hangs below its baseline, in font sizes
OMX_DEPTH = {**{code: 1.2 for code in range(0, 16)}, 16: 1.8, 17: 1.8, **{code: 2.4 for code in range(18, 32)},
             **{code: 3.0 for code in range(32, 48)}, **{code: 1.8 for code in range(48, 56)},
             **{code: 0.6 for code in range(54, 56)}, **{code: 0.9 for code in range(56, 60)}, 60: 1.8, 61: 1.8, 62: 0.3,
             63: 0.6, 64: 1.8, 65: 1.8, 66: 0.6, 67: 0.6, **{code: 1.8 for code in range(68, 70)},
             72: 1.11, 73: 2.22, **{code: 1.0 for code in range(74, 90)}, **{code: 1.4 for code in range(88, 98)},
             75: 1.5, 77: 1.5, 79: 1.5, 82: 1.11, 90: 2.22, **{code: 1.8 for code in range(104, 112)},
             112: 1.2, 113: 1.8, 114: 2.4, 115: 3.0, 116: 1.8,
             # Further on, the signs that only txexs and pxexs have, for the text and for a line of their own
             **{code: 1.26 for code in range(175, 185)}, **{code: 2.21 for code in range(185, 195)}, 195: 0.88, 196: 1.54,
             **{code: 1.09 for code in (199, 201, 203)}, **{code: 1.53 for code in (200, 202, 204)},
             **{code: 0.88 for code in range(205, 213)}, **{code: 1.54 for code in range(213, 221)}, 221: 0.88, 222: 1.54,
             223: 0.78, 224: 1.24}
MSBM = {0x02: '≰', 0x03: '≱', 0x28: '⊊', 0x29: '⊋', 0x2d: '∤', 0x3f: '∅', 0x40: '∄', 0x7c: '𝕜', 0x7e: 'ℏ', 0x7d: 'ℏ',
        **{code: chr(code) for code in range(65, 91)}}
MSAM = {0x03: '□', 0x04: '■', 0x06: '◊', 0x29: '∴', 0x2a: '∵', 0x2c: '≜', 0x2e: '≲', 0x26: '≳', 0x36: '⩽', 0x3e: '⩾',
        0x58: '✓'}
TEX_FONTS = [(re.compile(r'^(cmmi|cmmib|lmmi|lmmib|euml|lmmathitalic)\d', re.I), OML, 'math'),
             (re.compile(r'^(cmsy|cmbsy|lmsy|lmbsy|lmmathsymbols)\d|^(tx|px)b?sys?$|^r?(ntx|npx)b?sy', re.I), OMS, 'symbol'),
             (re.compile(r'^(cmex|lmex|lmmathextension|euex)\d|^(tx|px)b?exs?$|^(ntx|npx)b?exx?|^fourier-math-extension', re.I), OMX, 'big'),
             (re.compile(r'^msbm\d', re.I), MSBM, 'double'),
             (re.compile(r'^msam\d', re.I), MSAM, 'symbol'),
             (re.compile(r'^euf[mb]\d', re.I), {}, 'fraktur'),
             (re.compile(r'^rsfs', re.I), {}, 'script')]
SYMBOL_FONT = re.compile(r'^(StandardSym|Symbol)', re.I)
MATH_FONT = re.compile(r'math|symbol|^mt(ex|sy|mi)|^(tx|px|ntx|npx)(sy|mi|ex|bsy)|^esint|^stmary|^wasy|^MnSymbol|^fourier-math|'
                       r'^(rtx|zpl|ptm)?r?m[is]', re.I)
MONO_FONT = re.compile(r'mono|courier|consol|cmtt|cmsltt|cmitt|^lmtt|typewriter|menlo|^ectt|^sftt|^pcr|inconsolata|beramono|'
                       r'fixed|^t1xtt|^nimbusmon', re.I)
BOLD_FONT = re.compile(r'bold|black|heavy|semibold|demi(?!light)|-medi|^cmb|^cmssbx|^lmb|^ecbx|^sfbx|^ecrb|^cmcscbx|-bd|,bold|^ptmb|^phvb',
                       re.I)
ITALIC_FONT = re.compile(r'italic|oblique|^cmti|^cmsl|^cmbxti|^ecti|^ecsl|^sfti|slanted|-it$|ital$|ptmri|phvro|kursiv',
                         re.I)
CAPS_FONT = re.compile(r'caps|smallcap|^cmcsc|^eccc|^sfcc|-sc$|^lmcsc', re.I)
# Fonts that show Devanagari through Latin character codes
LEGACY_INDIC = re.compile(r'kruti|chanakya|devlys|shusha|^dv[a-z]*-?tt|walkman|agra|bhaskar|shivaji|aps-|krishna|susha|ankit',
                          re.I)

# Glyph names outside Adobe's list, from TeX fonts
EXTRA_NAMES = {
    'summationdisplay': '∑', 'summationtext': '∑', 'productdisplay': '∏', 'producttext': '∏', 'integraldisplay': '∫',
    'integraltext': '∫', 'contintegraldisplay': '∮', 'contintegraltext': '∮', 'uniondisplay': '⋃', 'uniontext': '⋃',
    'intersectiondisplay': '⋂', 'intersectiontext': '⋂', 'radicalbig': '√', 'radicalBig': '√', 'radicalbigg': '√',
    'radicalBigg': '√', 'epsilon1': 'ε', 'theta1': 'ϑ', 'pi1': 'ϖ', 'rho1': 'ϱ', 'sigma1': 'ς', 'phi1': 'φ', 'lscript': 'ℓ',
    'negationslash': '\u0338', 'arrowright': '→', 'arrowdblright': '⇒', 'similarequal': '≃', 'precedesequal': '⪯',
    'dotlessj': 'ȷ', 'ff': 'ff', 'ffi': 'ffi', 'ffl': 'ffl', 'f_i': 'fi', 'f_f': 'ff', 'f_l': 'fl', 'f_f_i': 'ffi',
    'f_f_l': 'ffl', 'T_h': 'Th', 't_t': 'tt', 'f_t': 'ft', 'visiblespace': '␣', 'quotesingle': "'", 'bardbl': '‖',
    **{f'{side}{size}': char for side, char in (('parenleft', '('), ('parenright', ')'), ('bracketleft', '['),
                                                ('bracketright', ']'), ('braceleft', '{'), ('braceright', '}'),
                                                ('floorleft', '⌊'), ('floorright', '⌋'), ('ceilingleft', '⌈'),
                                                ('ceilingright', '⌉'), ('angbracketleft', '⟨'), ('angbracketright', '⟩'))
       for size in ('big', 'Big', 'bigg', 'Bigg')},
}
for _name, _char in EXTRA_NAMES.items():
    glyphlist.glyphname2unicode.setdefault(_name, _char)


# Characters that maths fonts have in many heights
OPERATORS = '∑∏∐⋃⋂⨁⨂⨀⨄⨆⋁⋀∫∬∭∮'
PIECES = '⎛⎜⎝⎞⎟⎠⎡⎢⎣⎤⎥⎦⎧⎨⎩⎫⎬⎭⎪⏐'
TALL = frozenset(OPERATORS + PIECES + _BIG + '√')
TALL_FROM = 1.3  # font sizes; an ordinary bracket has 1.0 to 1.1
# Adobe's private codes for the pieces of brackets, as in the font Symbol
SYMBOL_PIECES = dict(zip('\uf8e6\uf8e7\uf8e8\uf8e9\uf8ea\uf8eb\uf8ec\uf8ed\uf8ee\uf8ef\uf8f0\uf8f1\uf8f2\uf8f3\uf8f4'
                         '\uf8f6\uf8f7\uf8f8\uf8f9\uf8fa\uf8fb\uf8fc\uf8fd\uf8fe', '⏐—©®™' '⎛⎜⎝⎡⎢⎣⎧⎨⎩⎪' '⎞⎟⎠⎤⎥⎦⎫⎬⎭'))

VARIATION = re.compile('[\ufe00-\ufe0f\u200b-\u200d\u2060-\u2064\ufeff]')


class Font:
    """What the layout needs to know about a font, worked out once."""

    whole = False  # a character of it is one character, not a word as in ocr.py

    def __init__(self, font):
        name = resolve1(getattr(font, 'basefont', None) or getattr(font, 'fontname', None)) or ''
        name = name if isinstance(name, str) else name.decode('latin-1') if isinstance(name, bytes) else getattr(name, 'name', str(name))
        name = name if isinstance(name, str) else name.decode('latin-1')
        self.name = name.split('+')[-1]
        self.table, self.kind = None, 'text'
        for pattern, table, kind in TEX_FONTS:
            if pattern.search(self.name):
                self.table, self.kind = table, kind
                break
        else:
            if MATH_FONT.search(self.name):
                self.kind = 'math'
        self.mono = bool(MONO_FONT.search(self.name))
        flags = resolve1(getattr(font, 'flags', 0)) or 0
        self.bold = bool(BOLD_FONT.search(self.name)) or self.name.lower().startswith(('cmmib', 'cmbsy', 'lmmib', 'lmbsy'))
        self.italic = bool(ITALIC_FONT.search(self.name)) or bool(isinstance(flags, int) and flags & 64)
        self.caps = bool(CAPS_FONT.search(self.name))
        self.legacy = bool(LEGACY_INDIC.search(self.name))
        try:
            self.ascent, self.descent = font.get_ascent(), font.get_descent()
        except Exception:
            self.ascent, self.descent = 0.75, -0.25
        self.outlines, self.places, self.tall = None, None, None
        if self.table is None and hasattr(font, 'spec'):
            try:
                self.find_outlines(font)
            except Exception:
                self.outlines = None  # a damaged font, or one in another form

    def find_outlines(self, font):
        descriptor = resolve1(font.spec.get('FontDescriptor')) or {}
        file = resolve1(descriptor.get('FontFile2') or descriptor.get('FontFile3'))
        if file is None:
            return
        kind = str(resolve1(font.spec.get('Subtype'))).strip("/'")
        if not kind.startswith('CIDFont') and kind != 'TrueType':
            return
        data = file.get_data()
        if len(data) > MAX_FONT:
            return
        self.outlines = outlines.open_font(data)
        if kind == 'TrueType':
            self.outlines.glyph_of = self.outlines.glyph_of_code
        places = resolve1(font.spec.get('CIDToGIDMap'))
        if hasattr(places, 'get_data'):
            self.places = places.get_data()

    def extent(self, cid):
        """How far a character goes below and above its baseline, in font sizes, or None when it is not known."""
        if self.outlines is None:
            return None
        try:
            glyph = int.from_bytes(self.places[2 * cid:2 * cid + 2], 'big') if self.places is not None else self.outlines.glyph_of(cid)
            return self.outlines.extent(glyph)
        except Exception:
            return None

    def as_tall(self):
        """This font for its large characters, which are placed like those of cmex."""
        if self.tall is None:
            self.tall = copy.copy(self)
            self.tall.kind = 'big'
        return self.tall


class Glyph:
    __slots__ = ('c', 'x0', 'y0', 'x1', 'y1', 'base', 'size', 'font', 'mark', 'code')

    def __init__(self, c, x0, y0, x1, y1, base, size, font, mark='', code=None):
        self.c, self.x0, self.y0, self.x1, self.y1 = c, x0, y0, x1, y1
        self.base, self.size, self.font, self.mark, self.code = base, size, font, mark, code

    def __repr__(self):
        return f'<{self.c!r} {self.x0:.1f},{self.base:.1f} {self.size:.1f} {self.font.name}>'


class Page:
    def __init__(self, number, width, height, rotation):
        self.number, self.width, self.height, self.rotation = number, width, height, rotation
        self.glyphs = []
        self.rules = []  # (x0, y0, x1, y1), thin
        self.shapes = []  # boxes of drawn paths
        self.frames = []  # boxes of stroked or filled rectangles
        self.images = []
        self.sideways = 0  # characters that do not run left to right
        self.hidden = 0  # invisible characters, as in the text layer of a scan
        self.unmapped = 0
        self.truncated = False


def _is_white(color):
    if color is None:
        return False
    if isinstance(color, (int, float)):
        return color >= 0.99
    try:
        values = [float(value) for value in color]
    except (TypeError, ValueError):
        return False
    if len(values) in (1, 3):
        return all(value >= 0.99 for value in values)
    return len(values) == 4 and all(value <= 0.01 for value in values)


class Manager(PDFResourceManager):
    """Keeps with each font what the file says about it."""

    def get_font(self, objid, spec):
        font = super().get_font(objid, spec)
        if not hasattr(font, 'spec'):
            font.spec = spec
        return font


class Device(PDFTextDevice):
    def __init__(self, manager):
        super().__init__(manager)
        self.page = None
        self.fonts = {}
        self.clip = None
        self.render_mode = 0

    # -- geometry

    def flip(self, x, y):
        return x, self.page.height - y

    def add_box(self, points, target, minimum=0.0):
        xs = [point[0] for point in points]
        ys = [self.page.height - point[1] for point in points]
        x0, y0, x1, y1 = min(xs), min(ys), max(xs), max(ys)
        clip = self.clip or (0.0, 0.0, self.page.width, self.page.height)
        x0, y0, x1, y1 = max(x0, clip[0]), max(y0, clip[1]), min(x1, clip[2]), min(y1, clip[3])
        if x1 < x0 or y1 < y0 or max(x1 - x0, y1 - y0) < minimum:
            return
        target.append((x0, y0, x1, y1))

    def narrow_clip(self, points):
        if not points:
            return
        boxes = []
        self.add_box(points, boxes)
        page = (0.0, 0.0, 0.0, 0.0)
        self.clip = boxes[0] if boxes else page

    # -- pdfminer's device interface

    def begin_figure(self, _name, bbox, matrix):
        x0, y0, x1, y1 = bbox
        ctm = mult_matrix(matrix, self.ctm)
        self.narrow_clip([apply_matrix_pt(ctm, point) for point in ((x0, y0), (x1, y0), (x0, y1), (x1, y1))])

    def end_figure(self, _name):
        pass

    def render_image(self, _name, _stream):
        self.add_box([apply_matrix_pt(self.ctm, point) for point in ((0, 0), (1, 0), (0, 1), (1, 1))], self.page.images, 2)

    def paint_path(self, gstate, stroke, fill, _evenodd, path):
        page = self.page
        if len(page.shapes) + len(page.rules) + len(page.frames) >= MAX_SHAPES:
            page.truncated = True
            return
        if fill and not stroke and _is_white(getattr(gstate, 'ncolor', None)):
            return
        # A path can hold many separate lines or boxes, as table rules do
        part = []
        for segment in [*path, ('m',)]:
            operator, values = segment[0], segment[1:]
            if operator in ('m', 're') and part:
                self.paint_part(part, stroke, fill, gstate)
                part = []
            if operator == 're' or len(values) >= 2:
                part.append(segment)
            elif operator == 'h' and part:
                part.append(segment)

    def paint_part(self, part, stroke, fill, gstate):
        points, straight = [], True
        for operator, *values in part:
            if operator == 'h':
                continue
            if operator in ('c', 'v', 'y'):
                straight = False
            points += [apply_matrix_pt(self.ctm, (values[i], values[i + 1])) for i in range(0, len(values) - 1, 2)]
        if len(points) < 2:
            return
        xs = [point[0] for point in points]
        ys = [point[1] for point in points]
        width, height = max(xs) - min(xs), max(ys) - min(ys)
        thin = min(width, height) <= RULE_THICKNESS
        if straight and thin and max(width, height) >= 2:
            self.add_box(points, self.page.rules, 2)
            return
        corners = {(round(x, 1), round(y, 1)) for x, y in points}
        if straight and len(corners) == 4 and len({x for x, _ in corners}) == 2 and len({y for _, y in corners}) == 2:
            self.add_box(points, self.page.frames, 2)
            return
        self.add_box(points, self.page.shapes, 1)

    def render_string(self, textstate, seq, ncs, graphicstate):
        self.render_mode = textstate.render
        super().render_string(textstate, seq, ncs, graphicstate)

    def render_char(self, matrix, font, fontsize, scaling, rise, cid, _ncs, graphicstate):
        page = self.page
        advance = font.char_width(cid) * fontsize * scaling
        if len(page.glyphs) >= MAX_GLYPHS:
            page.truncated = True
            return advance
        info = self.fonts.get(id(font))
        if info is None:
            info = self.fonts[id(font)] = Font(font)
            info.keep = font  # so that its id is not used again
        text = None
        if info.table is not None:
            text = info.table.get(cid)
        if text is None:
            try:
                text = font.to_unichr(cid)
            except (PDFUnicodeNotDefined, KeyError, TypeError):
                text = None
        if not isinstance(text, str) or not text:
            text = '\ufffd'
        a, b, c, d, _, _ = matrix
        size = abs(fontsize) * ((c * c + d * d) ** 0.5)
        if abs(b) > 0.02 * (abs(a) + 1e-9) or a <= 0:
            if text.strip():
                page.sideways += 1
            return advance
        x0, y = apply_matrix_pt(matrix, (0, rise))
        x1, _ = apply_matrix_pt(matrix, (advance, rise))
        base = page.height - y
        if self.render_mode in (3, 7):
            page.hidden += len(text.strip()) > 0
            return advance
        text = VARIATION.sub('', text) or text
        text = SYMBOL_PIECES.get(text, text)
        if text != '\ufffd' and not text.strip():
            text = ' '
        if text == '\ufffd' or any(unicodedata.category(char) in ('Co', 'Cc', 'Cs') for char in text):
            page.unmapped += 1
            text = '\ufffd'
        elif not advance and text[0].isalpha():
            page.unmapped += 1  # where it belongs is not known
        if info.kind == 'big':
            if 128 <= cid < 144:  # the brackets of txexs and pxexs in the size of the text
                y0, y1 = base - 0.72 * size, base + 0.2 * size
            else:
                y0, y1 = base - 0.04 * size, base + OMX_DEPTH.get(cid, 1.0) * size
        elif text in '∑∏' and SYMBOL_FONT.match(info.name):  # the large signs of mathptmx and its like
            y0, y1, info = base - 0.75 * size, base + 0.11 * size, info.as_tall()
        elif text == '√' and info.table is OMS:
            y0, y1 = base - 0.04 * size, base + 0.96 * size  # hangs below its baseline as well
        else:
            y0, y1 = base - 0.75 * size, base + 0.22 * size
            if text in TALL:
                extent = info.extent(cid)
                if extent and (text == '√' or text in OPERATORS or text in PIECES or extent[1] - extent[0] > TALL_FROM):
                    y0, y1 = base - extent[1] * size, base - extent[0] * size
                    if text != '√' or y1 - y0 > TALL_FROM * size:
                        info = info.as_tall()
        clip = self.clip
        if clip and (x0 > clip[2] + 1 or x1 < clip[0] - 1 or base < clip[1] - 1 or base - 0.5 * size > clip[3] + 1):
            return advance
        if size < 0.5 or x1 < 0 or x0 > page.width or base < 0 or base - size > page.height:
            return advance
        page.glyphs.append(Glyph(text, x0, y0, max(x1, x0), y1, base, size, info, code=cid))
        return advance


class Interpreter(PDFPageInterpreter):
    """pdfminer's interpreter, which leaves out clipping."""

    def do_q(self):
        super().do_q()
        self.__dict__.setdefault('clips', []).append(self.device.clip)

    def do_Q(self):
        super().do_Q()
        clips = self.__dict__.setdefault('clips', [])
        if clips:
            self.device.clip = clips.pop()

    def do_W(self):
        self.pending_clip = True

    def do_W_a(self):
        self.pending_clip = True

    def do_n(self):
        if self.__dict__.get('pending_clip'):
            points = []
            for _, *values in self.curpath:
                points += [apply_matrix_pt(self.ctm, (values[i], values[i + 1])) for i in range(0, len(values) - 1, 2)]
            self.device.narrow_clip(points)
        self.pending_clip = False
        super().do_n()

    def do_sh(self, name):
        clip = self.device.clip
        if clip:
            self.device.page.shapes.append(clip)

    def do_Do(self, xobjid):
        clip = self.device.clip
        depth = self.device.__dict__.get('depth', 0)
        if depth > 12:
            return
        self.device.depth = depth + 1
        try:
            super().do_Do(xobjid)
        finally:
            self.device.depth = depth
            self.device.clip = clip


class Document(PDFDocument):
    """A PDF whose table of contents may be wrong, as after an edit by hand.

    pdfminer takes an object that is not where the table says for missing, and
    a page whose fonts are missing for one whose characters have no width.
    """

    OBJECT = re.compile(rb'(?<![0-9])([0-9]{1,8})[ \t\r\n]{1,4}[0-9]{1,5}[ \t\r\n]{1,4}obj(?![a-z])')
    found = None

    def _getobj_parse(self, pos, objid):
        try:
            return super()._getobj_parse(pos, objid)
        except PSException:
            if self.found is None:
                handle = self._parser.fp
                handle.seek(0)
                self.found = {int(match[1]): match.start() for match in self.OBJECT.finditer(handle.read())}  # the last one counts
            if self.found.get(objid, pos) == pos:
                raise
            return super()._getobj_parse(self.found[objid], objid)


class Reader:
    """The pages of one PDF, read one at a time."""

    def __init__(self, path):
        self.handle = open(path, 'rb')
        self.document = Document(PDFParser(self.handle))
        self.manager = Manager()
        self.device = Device(self.manager)
        self.pages = PDFPage.create_pages(self.document)
        self.number = 0

    def next(self):
        """The next page, or None at the end."""
        pdf_page = next(self.pages, None)
        if pdf_page is None:
            return None
        self.number += 1
        x0, y0, x1, y1 = pdf_page.mediabox
        try:
            c0, d0, c1, d1 = pdf_page.cropbox
            left, bottom = max(min(x0, x1), min(c0, c1)), max(min(y0, y1), min(d0, d1))
            right, top = min(max(x0, x1), max(c0, c1)), min(max(y0, y1), max(d0, d1))
            if right > left and top > bottom:
                x0, y0, x1, y1 = left, bottom, right, top
        except (TypeError, ValueError):
            pass
        rotation = (pdf_page.rotate or 0) % 360
        if rotation == 90:
            ctm = (0, -1, 1, 0, -y0, x1)
        elif rotation == 180:
            ctm = (-1, 0, 0, -1, x1, y1)
        elif rotation == 270:
            ctm = (0, 1, -1, 0, y1, -x0)
        else:
            ctm = (1, 0, 0, 1, -x0, -y0)
        width, height = x1 - x0, y1 - y0
        if rotation % 180:
            width, height = height, width
        page = self.device.page = Page(self.number, width, height, rotation)
        self.device.clip = None
        self.device.depth = 0
        interpreter = Interpreter(self.manager, self.device)
        interpreter.render_contents(pdf_page.resources, pdf_page.contents, ctm=ctm)
        return page

    def close(self):
        self.handle.close()
