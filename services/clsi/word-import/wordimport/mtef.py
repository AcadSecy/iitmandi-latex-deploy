"""Equations of Equation Editor 3 and MathType, from their own format (MTEF).

Older documents keep equations as embedded objects. The object's file holds a
stream called "Equation Native", which says what the equation is made of.
"""

import struct

from .omml import FUNCTIONS, OTHER_FUNCTIONS, join
from .symbols import SYMBOL_FONT, SYMBOL_FONTS, math_char, math_text

OLE_MAGIC = b'\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1'
MAX_STEPS = 60_000


class MtefError(Exception):
    pass


# --------------------------------------------------- the file around it

def ole_stream(data, wanted):
    """One stream of an OLE file, by name, or None."""
    if data[:8] != OLE_MAGIC:
        return None
    shift, mini_shift = struct.unpack('<HH', data[30:34])
    if shift not in (9, 12) or mini_shift != 6:
        return None
    size = 1 << shift
    fat_count, directory = struct.unpack('<I', data[44:48])[0], struct.unpack('<I', data[48:52])[0]
    cutoff, mini_start = struct.unpack('<II', data[56:64])

    def sector(number):
        start = (number + 1) << shift
        return data[start:start + size]

    fat = []
    for number in struct.unpack('<109I', data[76:512])[:min(fat_count, 109)]:
        if number >= 0xFFFFFFFA:
            break
        part = sector(number)
        fat += struct.unpack(f'<{len(part) // 4}I', part[:len(part) // 4 * 4])

    def chain(first, table, read):
        out = []
        seen = 0
        while first < len(table) and seen <= len(table):
            out.append(read(first))
            first = table[first]
            seen += 1
        return b''.join(out)

    entries = chain(directory, fat, sector)
    root = target = None
    for place in range(0, len(entries) - 127, 128):
        entry = entries[place:place + 128]
        length = struct.unpack('<H', entry[64:66])[0]
        name = entry[:max(length - 2, 0)].decode('utf-16-le', 'ignore')
        start, count = struct.unpack('<II', entry[116:124])
        if entry[66] == 5:
            root = start, count
        elif name == wanted:
            target = start, count
    if target is None:
        return None
    if target[1] >= cutoff or root is None:
        return chain(target[0], fat, sector)[:target[1]]
    small = chain(root[0], fat, sector)
    raw = chain(mini_start, fat, sector)
    mini = struct.unpack(f'<{len(raw) // 4}I', raw[:len(raw) // 4 * 4])
    return chain(target[0], mini, lambda n: small[n << 6:(n + 1) << 6])[:target[1]]


def from_ole(data, escape):
    """LaTeX, '' for an empty equation, or None when it can't be read."""
    try:
        stream = ole_stream(data, 'Equation Native')
        if not stream or len(stream) < 33:
            return None
        header = struct.unpack('<H', stream[:2])[0]
        return Mtef(stream[header or 28:], escape).latex()
    except (MtefError, struct.error, IndexError, RecursionError, KeyError,
            ValueError, OverflowError):
        return None


# -------------------------------------------------------- the equation

FENCES = {0: (r'\langle', r'\rangle'), 1: ('(', ')'), 2: (r'\{', r'\}'),
          3: ('[', ']'), 4: ('|', '|'), 5: (r'\|', r'\|'),
          6: (r'\lfloor', r'\rfloor'), 7: (r'\lceil', r'\rceil'),
          8: (r'\llbracket', r'\rrbracket')}
EMBELLISHMENTS = {
    2: 'dot', 3: 'ddot', 4: 'dddot', 5: "'", 6: "''", 7: r'\backprime',
    8: 'tilde', 9: 'hat', 10: 'not', 11: 'vec', 12: 'overleftarrow',
    13: 'overleftrightarrow', 14: 'overset{\\rightharpoonup}',
    15: 'overset{\\leftharpoonup}', 16: 'cancel', 17: 'bar', 18: "'''",
    19: 'overset{\\frown}', 20: 'overset{\\smile}', 24: 'ddddot',
    29: 'underline',
}
SPACES = {0xEF00: '', 0xEF01: '', 0xEF02: r'\,', 0xEF03: r'\,', 0xEF04: r'\;',
          0xEF05: r'\quad ', 0xEF08: r'\,', 0xEF22: r'\!'}
OLD_SPACES = {1: '', 2: r'\,', 3: r'\,', 4: r'\;', 5: r'\quad ', 8: r'\,'}
PRIVATE = {
    0xEB01: '⟶', 0xEB05: '⟶', 0xE98F: '⋯', 0xEB04: '⟵', 0xE902: '⊂',
}


class Mtef:
    def __init__(self, data, escape):
        self.data = data
        self.escape = escape
        self.at = 0
        self.steps = 0
        self.version = self.byte()
        if self.version in (2, 3, 4):
            self.at += 4
        elif self.version == 5:
            self.at += 4
            while self.byte():
                pass
            self.byte()
        else:
            raise MtefError('version')

    def byte(self):
        value = self.data[self.at]
        self.at += 1
        return value

    def word(self):
        value = struct.unpack('<H', self.data[self.at:self.at + 2])[0]
        self.at += 2
        return value

    def skip_nudge(self):
        first, second = self.data[self.at], self.data[self.at + 1]
        self.at += 2
        if first == second == 128:
            self.at += 4

    def text(self):
        start = self.at
        while self.byte():
            pass
        return self.data[start:self.at - 1]

    # -- records ----------------------------------------------------------

    def record(self):
        """(kind, options) of the next record that isn't only about looks."""
        while True:
            self.steps += 1
            if self.steps > MAX_STEPS:
                raise MtefError('too long')
            if self.at >= len(self.data):
                return 0, 0
            tag = self.byte()
            if self.version < 5:
                kind, options = tag & 15, tag >> 4
                if kind == 8:
                    self.at += 2
                    self.text()
                    continue
                if kind == 9:
                    size = self.byte()
                    if size == 101:
                        self.at += 2
                    elif size == 100:
                        self.at += 3
                    else:
                        self.at += 1
                    continue
                if 10 <= kind <= 14:
                    continue
                return kind, options
            kind = tag
            if kind in (0,):
                return 0, 0
            if kind in (1, 2, 3, 4, 5, 6):
                return kind, self.byte()
            if kind == 7:
                self.ruler()
            elif kind == 8:
                self.at += 2
            elif kind == 9:
                size = self.byte()
                self.at += {101: 2, 100: 3}.get(size, 1)
            elif 10 <= kind <= 14:
                pass
            elif kind == 15:
                self.byte()
            elif kind == 16:
                options = self.byte()
                self.at += 8 if options & 1 else 6
                if options & 4:
                    self.text()
            elif kind == 17:
                self.byte()
                self.text()
            elif kind == 18:
                self.preferences()
            elif kind == 19:
                self.text()
            elif kind >= 100:
                length = self.byte()
                self.at += length
            else:
                raise MtefError(f'record {kind}')

    def ruler(self):
        self.at += 3 * self.byte()

    def preferences(self):
        self.byte()
        for _ in range(2):
            self.nibbles(self.byte())
        for _ in range(self.byte()):
            if self.byte():
                self.byte()

    def nibbles(self, count):
        """Lengths packed in half bytes, each one ending with 15."""
        done = 0
        while done < count:
            value = self.byte()
            for part in (value >> 4, value & 15):
                if part == 15:
                    done += 1
                    if done >= count:
                        break

    # -- lists ------------------------------------------------------------

    def latex(self):
        parts = self.objects(top=True)
        return ' '.join(join(parts).split())

    def objects(self, top=False, limit=None):
        """LaTeX pieces up to the end of a list."""
        out = []
        while True:
            kind, options = self.record()
            if kind == 0:
                if top and self.at < len(self.data) and not out:
                    continue
                return out
            piece = self.item(kind, options, out)
            if piece is not None:
                out.append(piece)
            if limit and len(out) >= limit:
                return out

    def item(self, kind, options, before):
        if options & 8:
            self.skip_nudge()
        if kind == 1:
            return self.line(options)
        if kind == 2:
            return self.char(options, before)
        if kind == 3:
            return self.template(before)
        if kind == 4:
            return self.pile(options)
        if kind == 5:
            return self.matrix()
        if kind == 6:
            self.byte()
            return None
        if kind == 7:
            self.ruler()
            return None
        raise MtefError(f'item {kind}')

    def line(self, options):
        if options & 4:
            self.at += 1 if self.version < 5 else 2
        if options & 2:
            if self.version == 5:
                self.byte()
            self.ruler()
        if options & 1:
            return ''
        return join(words(self.objects()))

    def slots(self):
        """The parts of a template: its lines, and its own characters."""
        lines, marks = [], []
        while True:
            kind, options = self.record()
            if kind == 0:
                return lines, marks
            piece = self.item(kind, options, [])
            if piece is None:
                continue
            (marks if kind == 2 else lines).append(piece)

    # -- characters -------------------------------------------------------

    def char(self, options, before):
        face = self.byte() - 128
        code = None
        font_code = None
        if self.version < 5:
            code = self.word() if self.version > 2 else self.byte()
        else:
            if not options & 0x20:
                code = self.word()
            if options & 4:
                font_code = self.byte()
            if options & 0x10:
                font_code = self.word()
        latex = self.character(face, code, font_code)
        if options & (2 if self.version < 5 else 1):
            while True:
                kind, extra = self.record()
                if kind == 0:
                    break
                if kind != 6:
                    raise MtefError('embellishment')
                if extra & 8:
                    self.skip_nudge()
                latex = embellish(latex, self.byte())
        return latex

    def character(self, face, code, font_code):
        if code is None:
            code = font_code or 32
        if self.version < 5:
            if face in (4, 5, 6):
                char = SYMBOL_FONT.get(code, chr(code))
            elif face == 11:
                char = SYMBOL_FONTS['mt extra'].get(code, chr(code))
            elif face in (22, 24) or face == 0:
                return OLD_SPACES.get(code, r'\ ')
            else:
                char = chr(code)
        else:
            if code in SPACES:
                return SPACES[code]
            if code in PRIVATE:
                char = PRIVATE[code]
            elif 0xE000 <= code <= 0xF8FF:
                char = SYMBOL_FONT.get(code & 0xFF) if face in (4, 5, 6) else None
                if char is None:
                    if 0xEF00 <= code <= 0xEFFF:
                        return ''
                    raise MtefError(f'character {code:x}')
            else:
                char = chr(code)
        if char in '\0\n\r':
            return ''
        if char == '&':
            return r'\&'
        if face == 1:
            return Word('text', char)
        if face == 2 and char.isalpha():
            return Word('function', char)
        if face == 7 and char.isalnum():
            return r'\mathbf{' + char + '}' if char.isascii() else (
                r'\boldsymbol{' + (math_char(char) or char) + '}')
        return math_text(char)

    # -- templates --------------------------------------------------------

    def template(self, before):
        selector = self.byte()
        variation = self.byte()
        if self.version == 5 and variation & 0x80:
            variation = (variation & 0x7F) | self.byte() << 7
        self.byte()
        lines, marks = self.slots()
        if self.version < 5:
            return self.old_template(selector, variation, lines, marks)
        return self.new_template(selector, variation, lines, marks)

    def old_template(self, selector, variation, lines, marks):
        def part(index):
            return lines[index] if index < len(lines) else ''

        if selector <= 7:
            left, right = FENCES[selector]
            # 0 both, 1 left only, 2 right only
            return fence(part(0), left if variation != 2 else '.',
                         right if variation != 1 else '.')
        if selector in (8, 9, 10, 11, 12):
            left, right = {8: ('[', '['), 9: (']', ']'), 10: (']', '['),
                           11: ('[', ')'), 12: ('(', ']')}[selector]
            return fence(part(0), left, right)
        if selector == 13:
            return root(part(0), part(1) if variation else '')
        if selector == 14:
            return r'\frac{' + part(0) + '}{' + part(1) + '}'
        if selector == 15:
            return scripts(part(0), part(1))
        if selector in (16, 17):
            command = r'\underline{' if selector == 16 else r'\overline{'
            return command + part(0) + '}'
        if selector in (18, 19, 20):
            command = {18: 'xleftarrow', 19: 'xrightarrow', 20: 'xleftrightarrow'}[selector]
            over, under = (part(0), '') if variation == 0 else ('', part(0)) if variation == 1 \
                else (part(0), part(1))
            return f'\\{command}' + (f'[{under}]' if under else '') + '{' + over + '}'
        if 21 <= selector <= 26:
            sign = {21: r'\int', 22: r'\iint', 23: r'\iiint', 24: r'\oint',
                    25: r'\oiint', 26: r'\oiiint'}[selector]
            return big(sign, part(1), part(2), part(0))
        if selector in (27, 28):
            command = r'\overbrace{' if selector == 27 else r'\underbrace{'
            return command + part(0) + '}' + (
                ('^{' if selector == 27 else '_{') + part(1) + '}' if part(1) else '')
        if 29 <= selector <= 38:
            sign = {29: r'\sum', 31: r'\prod', 33: r'\coprod', 35: r'\bigcup',
                    37: r'\bigcap'}[selector if selector % 2 else selector - 1]
            limits = selector % 2 == 1
            return big(sign + ('' if limits else r'\nolimits'), part(1), part(2), part(0))
        if selector == 39:
            return limit(part(0), part(1), part(2), variation)
        if selector == 40:
            return r'\overline{\smash{)}' + part(0) + '}'
        if selector == 41:
            return '{}^{' + part(0) + r'}\!/_{' + part(1) + '}'
        if selector in (42, 43):
            sign = marks[0] if marks else r'\sum'
            return big(r'\mathop{' + sign + '}', part(1), part(2), part(0))
        if selector == 44:
            return '{}' + scripts(part(0), part(1))
        if selector == 45:
            return dirac(variation, part(0), part(1))
        if selector == 47:
            return r'\overrightarrow{' + part(0) + '}'
        if selector == 46:
            return r'\underrightarrow{' + part(0) + '}'
        if selector == 48:
            return r'\overset{\frown}{' + part(0) + '}'
        raise MtefError(f'template {selector}')

    def new_template(self, selector, variation, lines, marks):
        def part(index):
            return lines[index] if index < len(lines) else ''

        if selector <= 8:
            left, right = FENCES[selector]
            return fence(part(0), left if variation & 1 else '.',
                         right if variation & 2 else '.')
        if selector == 9:
            left = {0: '(', 1: ')', 2: '[', 3: ']'}[variation & 3]
            right = {0: '(', 1: ')', 2: '[', 3: ']'}[variation >> 4 & 3]
            return fence(part(0), left, right)
        if selector == 10:
            return root(part(0), part(1) if variation == 1 else '')
        if selector == 11:
            if variation & 2:
                return '{}^{' + part(0) + r'}\!/_{' + part(1) + '}'
            return (r'\tfrac{' if variation & 1 else r'\frac{') + part(0) + '}{' + part(1) + '}'
        if selector in (12, 13):
            command = r'\underline{' if selector == 12 else r'\overline{'
            return command + part(0) + '}'
        if selector == 14:
            command = 'xrightarrow' if variation & 0x20 else 'xleftarrow'
            if variation & 0x20 and variation & 0x10:
                command = 'xleftrightarrow'
            if variation & 3 == 1:
                command = 'xleftrightarrow'
            if variation & 3 == 2:
                command = 'xrightleftharpoons'
            over, under = part(0), part(1)
            if not variation & 4:
                over, under = '', over or under
            return f'\\{command}' + (f'[{under}]' if under else '') + '{' + over + '}'
        if selector == 15:
            sign = {1: r'\int', 2: r'\iint', 3: r'\iiint'}.get(variation & 3, r'\int')
            if variation & 4:
                sign = {r'\int': r'\oint', r'\iint': r'\oiint', r'\iiint': r'\oiiint'}[sign]
            return big(sign, part(1), part(2), part(0))
        if 16 <= selector <= 20:
            sign = {16: r'\sum', 17: r'\prod', 18: r'\coprod', 19: r'\bigcup',
                    20: r'\bigcap'}[selector]
            if not variation & 0x40 and (part(1) or part(2)):
                sign += r'\nolimits'
            return big(sign, part(1), part(2), part(0))
        if selector in (21, 22):
            sign = marks[0] if marks else r'\sum'
            return big(r'\mathop{' + sign + '}' + (r'\nolimits' if selector == 21 else ''),
                       part(1), part(2), part(0))
        if selector == 23:
            return limit(part(0), part(1), part(2), None)
        if selector in (24, 25):
            command = r'\overbrace{' if variation & 1 else r'\underbrace{'
            return command + part(0) + '}' + (
                ('^{' if variation & 1 else '_{') + part(1) + '}' if part(1) else '')
        if selector == 26:
            return r'\overline{\smash{)}' + part(0) + '}'
        if selector in (27, 28, 29):
            found = scripts(part(0), part(1))
            return '{}' + found if variation & 1 else found
        if selector == 30:
            return dirac({1: 1, 2: 2, 3: 0}.get(variation & 3, 0), part(0), part(1))
        if selector == 31:
            command = 'overrightarrow' if variation & 2 else 'overleftarrow'
            if variation & 3 == 3:
                command = 'overleftrightarrow'
            if variation & 4:
                command = command.replace('over', 'under')
            return f'\\{command}{{{part(0)}}}'
        if selector in (32, 33):
            return (r'\widetilde{' if selector == 32 else r'\widehat{') + part(0) + '}'
        if selector == 34:
            return r'\overset{\frown}{' + part(0) + '}'
        if selector == 35:
            return part(0)
        if selector == 36:
            return r'\cancel{' + part(0) + '}'
        if selector == 37:
            return r'\boxed{' + part(0) + '}'
        raise MtefError(f'template {selector}')

    # -- piles and matrices -------------------------------------------------

    def pile(self, options):
        self.at += 2
        if options & 2:
            if self.version == 5:
                self.byte()
            self.ruler()
        rows = [row for row in self.objects()]
        if len(rows) == 1:
            return rows[0]
        if any(r'\&' in row or '&' in row for row in rows):
            return r'\begin{aligned}' + r' \\ '.join(rows) + r'\end{aligned}'
        return r'\begin{gathered}' + r' \\ '.join(rows) + r'\end{gathered}'

    def matrix(self):
        self.at += 3
        rows, columns = self.byte(), self.byte()
        self.at += (rows + 1 + 3) // 4 + (columns + 1 + 3) // 4
        if not rows or not columns or rows * columns > 2500:
            raise MtefError('matrix')
        cells = self.objects()
        lines = [' & '.join(cells[i * columns:(i + 1) * columns]) for i in range(rows)]
        if columns > 10:
            return (r'\begin{array}{' + 'c' * columns + '}' + r' \\ '.join(lines) + r'\end{array}')
        return r'\begin{matrix}' + r' \\ '.join(lines) + r'\end{matrix}'


class Word(str):
    """A letter of a word: text or the name of a function."""

    def __new__(cls, kind, char):
        self = super().__new__(cls, char)
        self.kind = kind
        return self


def words(parts):
    """Joins the letters of words, which come one by one."""
    out = []
    kind, letters = None, ''

    def finish():
        nonlocal kind, letters
        if letters:
            if kind == 'function':
                out.append('\\' + letters + ' ' if letters in FUNCTIONS else
                           r'\operatorname{' + letters + '}' if letters in OTHER_FUNCTIONS or
                           len(letters) > 1 else r'\mathrm{' + letters + '}')
            else:
                out.append(r'\text{' + ''.join(
                    '$' + math_char(c) + '$' if not c.isascii() and math_char(c) and
                    math_char(c).startswith('\\') else TEXT_ESCAPES.get(c, c)
                    for c in letters) + '}')
        kind, letters = None, ''

    for part in parts:
        if isinstance(part, Word):
            if part.kind != kind:
                finish()
                kind = part.kind
            letters += str(part)
        else:
            finish()
            out.append(part)
    finish()
    return out


TEXT_ESCAPES = {'%': r'\%', '#': r'\#', '$': r'\$', '_': r'\_', '{': r'\{',
                '}': r'\}', '\\': r'\textbackslash{}', '^': r'\textasciicircum{}',
                '~': r'\textasciitilde{}', '&': r'\&'}


def embellish(latex, kind):
    latex = str(latex)
    name = EMBELLISHMENTS.get(kind)
    if name is None:
        return latex
    if name[0] in "'\\" and name != r'\backprime':
        return latex + name
    if name == r'\backprime':
        return latex + r'^{\backprime}'
    if name == 'not':
        return r'\not' + latex if not latex.isalnum() else r'\cancel{' + latex + '}'
    return '\\' + name + '{' + latex + '}'


def fence(body, left, right):
    if left == right == '.':
        return body
    return join([r'\left' + left, ' ' if left[-1].isalpha() else '', body, r'\right' + right])


def root(body, degree):
    return r'\sqrt' + ('[{' + degree + '}]' if degree else '') + '{' + body + '}'


def scripts(low, high):
    return ('_{' + low + '}' if low else '') + ('^{' + high + '}' if high else '')


def big(sign, low, high, body):
    return join([sign + scripts(low, high), ' ', body])


def limit(body, low, high, variation):
    if body.strip() in ('\\' + f for f in ('lim', 'max', 'min', 'sup', 'inf')):
        return body.strip() + scripts(low, high)
    if variation == 1 and not high and low:
        low, high = '', low
    out = body
    if low:
        out = r'\underset{' + low + '}{' + out + '}'
    if high:
        out = r'\overset{' + high + '}{' + out + '}'
    return out


def dirac(variation, left, right):
    if variation == 1:
        return r'\left\langle ' + left + r'\right|'
    if variation == 2:
        return r'\left|' + (right or left) + r'\right\rangle '
    return r'\left\langle ' + left + r'\middle|' + right + r'\right\rangle '
