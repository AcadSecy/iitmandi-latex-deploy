"""How high the characters of an embedded font are, from their outlines.

A PDF says how wide a character is, not how high. TeX's own fonts have known
heights (glyphs.py). The maths fonts of Word and of LuaLaTeX and XeLaTeX have
the same bracket, sum or root in many heights, and only the outline tells which
one was used. Fonts in TrueType form and in CFF form are read here, no more of
them than that. Everything in the file is taken for possibly wrong: whatever
does not fit raises an ordinary exception, and the caller goes on without.
"""

import struct

MAX_STEPS = 20_000  # for one character
MAX_CALLS = 10


class NotKnown(ValueError):
    pass


def u16(data, at):
    return struct.unpack_from('>H', data, at)[0]


def u32(data, at):
    return struct.unpack_from('>I', data, at)[0]


def open_font(data):
    """An object with extent(glyph) -> (bottom, top) in font sizes, and glyph_of(cid)."""
    if data[:4] in (b'\0\1\0\0', b'true', b'OTTO'):
        tables = {}
        for index in range(min(u16(data, 4), 64)):
            tag, _, start, length = struct.unpack_from('>4sIII', data, 12 + 16 * index)
            tables[tag] = data[start:start + length]
        if b'CFF ' in tables:
            return Cff(tables[b'CFF '])
        return TrueType(tables)
    return Cff(data)


class TrueType:
    def __init__(self, tables):
        self.unit = u16(tables[b'head'], 18)
        self.long = u16(tables[b'head'], 50)
        self.places, self.shapes = tables[b'loca'], tables[b'glyf']
        self.codes = None
        self.map = tables.get(b'cmap')
        if not self.unit:
            raise NotKnown('no unit')

    def glyph_of(self, cid):
        return cid

    def glyph_of_code(self, code):
        """The character for a one-byte code of a font without identifiers."""
        if self.codes is None:
            self.codes = {}
            for index in range(min(u16(self.map, 2), 20)):
                platform, _, start = struct.unpack_from('>HHI', self.map, 4 + 8 * index)
                if platform in (1, 3):
                    for number, glyph in self.read_map(start).items():
                        self.codes.setdefault(number & 0xff if 0xf000 <= number <= 0xf0ff else number, glyph)
        return self.codes[code]

    def read_map(self, at):
        kind, data = u16(self.map, at), self.map
        if kind == 0:
            return {code: glyph for code, glyph in enumerate(data[at + 6:at + 262]) if glyph}
        if kind == 6:
            first, count = u16(data, at + 6), min(u16(data, at + 8), 256)
            return {first + i: u16(data, at + 10 + 2 * i) for i in range(count)}
        result = {}
        if kind == 4:
            half = u16(data, at + 6)
            for i in range(min(half // 2, 1000)):
                last, first = u16(data, at + 14 + 2 * i), u16(data, at + 16 + half + 2 * i)
                step, place = u16(data, at + 16 + 2 * half + 2 * i), at + 16 + 3 * half + 2 * i
                for number in [*range(first, min(last, 255) + 1), *range(max(first, 0xf000), min(last, 0xf0ff) + 1)]:
                    offset = u16(data, place)
                    glyph = u16(data, place + offset + 2 * (number - first)) if offset else number
                    if glyph:
                        result[number] = (glyph + step) & 0xffff
        return result

    def extent(self, glyph):
        if self.long:
            start, end = u32(self.places, 4 * glyph), u32(self.places, 4 * glyph + 4)
        else:
            start, end = 2 * u16(self.places, 2 * glyph), 2 * u16(self.places, 2 * glyph + 2)
        if end - start < 10:
            raise NotKnown('an empty character')
        _, _, bottom, _, top = struct.unpack_from('>5h', self.shapes, start)
        return bottom / self.unit, top / self.unit


class Cff:
    def __init__(self, data):
        self.data = data
        _, at = self.index(data[2])
        tops, at = self.index(at)
        _, at = self.index(at)
        self.shared, _ = self.index(at)
        top = self.dictionary(*tops[0])
        self.shapes, _ = self.index(int(top[17][0]))
        self.scale = float(top.get(1207, [0.001])[0]) or 0.001
        self.own = {}
        self.group = None
        self.names = None
        if 1230 in top:  # by character identifier
            parts, _ = self.index(int(top[1236][0]))
            inner = [self.dictionary(*part) for part in parts]
            self.own = {number: self.private(part) for number, part in enumerate(inner)}
            if 1207 in inner[0] and 1207 not in top:
                self.scale = float(inner[0][1207][0]) or 0.001
            self.group = self.groups(int(top[1237][0]))
            self.names = self.charset(int(top[15][0]))
        else:
            self.own = {0: self.private(top)}

    def index(self, at):
        """The (start, end) of each part of an INDEX, and where it ends."""
        count = u16(self.data, at)
        if not count:
            return [], at + 2
        size = self.data[at + 2]
        if not 1 <= size <= 4 or at + 3 + size * (count + 1) > len(self.data):
            raise NotKnown('a bad index')
        first = at + 3 + size * (count + 1) - 1
        places = [first + int.from_bytes(self.data[at + 3 + size * i:at + 3 + size * (i + 1)], 'big') for i in range(count + 1)]
        return list(zip(places, places[1:])), places[-1]

    def dictionary(self, at, end):
        result, numbers = {}, []
        while at < end:
            byte = self.data[at]
            at += 1
            if byte <= 21:
                if byte == 12:
                    byte = 1200 + self.data[at]
                    at += 1
                result[byte], numbers = numbers, []
            elif byte == 28:
                numbers.append(struct.unpack_from('>h', self.data, at)[0])
                at += 2
            elif byte == 29:
                numbers.append(struct.unpack_from('>i', self.data, at)[0])
                at += 4
            elif byte == 30:
                text = ''
                while 'f' not in text and at < end:
                    text += f'{self.data[at]:02x}'
                    at += 1
                text = text.split('f')[0].replace('a', '.').replace('b', 'E').replace('c', 'E-').replace('e', '-')
                if 'd' in text:
                    raise NotKnown('a bad number')
                numbers.append(float(text or 0))
            elif byte >= 32:
                value, at = self.number(byte, at)
                numbers.append(value)
        return result

    def number(self, byte, at):
        if byte <= 246:
            return byte - 139, at
        if byte <= 250:
            return (byte - 247) * 256 + self.data[at] + 108, at + 1
        return -(byte - 251) * 256 - self.data[at] - 108, at + 1

    def private(self, top):
        """The subroutines of a part of the font."""
        if 18 not in top:
            return []
        size, start = (int(value) for value in top[18])
        inner = self.dictionary(start, start + size)
        return self.index(start + int(inner[19][0]))[0] if 19 in inner else []

    def groups(self, at):
        count = len(self.shapes)
        if self.data[at] == 0:
            return list(self.data[at + 1:at + 1 + count])
        if self.data[at] != 3:
            raise NotKnown('an unknown FDSelect')
        ranges, result = u16(self.data, at + 1), []
        for i in range(ranges):
            first, part, following = u16(self.data, at + 3 + 3 * i), self.data[at + 5 + 3 * i], u16(self.data, at + 6 + 3 * i)
            if first != len(result):
                raise NotKnown('a bad FDSelect')
            result += [part] * max(0, min(following, count) - first)
        return result

    def charset(self, at):
        """{character identifier: glyph}"""
        count, result, glyph = len(self.shapes), {0: 0}, 1
        if at <= 2:
            return {number: number for number in range(count)}
        kind, at = self.data[at], at + 1
        while glyph < count:
            first = u16(self.data, at)
            at += 2
            left = 0
            if kind:
                left = self.data[at] if kind == 1 else u16(self.data, at)
                at += kind
            for number in range(first, first + left + 1):
                if glyph < count:
                    result.setdefault(number, glyph)
                    glyph += 1
        return result

    def glyph_of(self, cid):
        return cid if self.names is None else self.names[cid]

    def extent(self, glyph):
        own = self.own[self.group[glyph] if self.group else 0]
        run = Outline(self.data, self.shared, own)
        run.draw(self.shapes[glyph])
        if run.top is None:
            raise NotKnown('an empty character')
        return run.bottom * self.scale, run.top * self.scale


class Outline:
    """Follows the pen of a Type 2 character as far as its height goes."""

    def __init__(self, data, shared, own):
        self.data, self.shared, self.own = data, shared, own
        self.y, self.top, self.bottom = 0.0, None, None
        self.stack, self.hints, self.steps, self.done = [], 0, 0, False

    def move(self, dy):
        self.y += dy

    def line(self, *dys):
        """A line, or a curve with its two control points."""
        for dy in (0, *dys):
            self.y += dy
            self.top = self.y if self.top is None else max(self.top, self.y)
            self.bottom = self.y if self.bottom is None else min(self.bottom, self.y)

    def draw(self, place, calls=0):
        at, end = place
        if calls > MAX_CALLS:
            raise NotKnown('too deep')
        data, stack = self.data, self.stack
        while at < end and not self.done:
            self.steps += 1
            if self.steps > MAX_STEPS:
                raise NotKnown('too long')
            byte = data[at]
            at += 1
            if byte >= 32 or byte == 28:
                if byte == 28:
                    value, at = struct.unpack_from('>h', data, at)[0], at + 2
                elif byte == 255:
                    value, at = struct.unpack_from('>i', data, at)[0] / 65536, at + 4
                else:
                    value, at = self.short(byte, at)
                stack.append(value)
                if len(stack) > 520:
                    raise NotKnown('too many numbers')
                continue
            if byte in (10, 29):
                group = self.own if byte == 10 else self.shared
                bias = 107 if len(group) < 1240 else 1131 if len(group) < 33900 else 32768
                number = int(stack.pop()) + bias
                if not 0 <= number < len(group):
                    raise NotKnown('a missing part')
                self.draw(group[number], calls + 1)
                continue
            if byte == 11:
                return
            if byte in (1, 3, 18, 23):
                self.hints += len(stack) // 2
            elif byte in (19, 20):
                self.hints += len(stack) // 2
                at += (self.hints + 7) // 8
            elif byte == 14:
                self.done = True
            elif byte == 12:
                at = self.flex(data[at], at + 1)
            else:
                self.path(byte, stack)
            stack.clear()

    def short(self, byte, at):
        if byte <= 246:
            return byte - 139, at
        if byte <= 250:
            return (byte - 247) * 256 + self.data[at] + 108, at + 1
        return -(byte - 251) * 256 - self.data[at] - 108, at + 1

    def path(self, byte, s):
        if byte == 21:
            self.move(s[-1])
        elif byte == 4:
            self.move(s[-1])
        elif byte == 22:
            pass
        elif byte == 5:
            for i in range(0, len(s) - 1, 2):
                self.line(s[i + 1])
        elif byte in (6, 7):
            for i, value in enumerate(s):
                self.line(value if (i % 2 == 0) == (byte == 7) else 0)
        elif byte in (8, 24):
            for i in range(0, len(s) - 5, 6):
                self.line(s[i + 1], s[i + 3], s[i + 5])
            if byte == 24:
                self.line(s[-1])
        elif byte == 25:
            for i in range(0, len(s) - 7, 2):
                self.line(s[i + 1])
            self.line(s[-5], s[-3], s[-1])
        elif byte == 26:  # upright at both ends
            for i in range(len(s) % 4, len(s) - 3, 4):
                self.line(s[i], s[i + 2], s[i + 3])
        elif byte == 27:  # level at both ends
            first = s[0] if len(s) % 4 else 0
            for i in range(len(s) % 4, len(s) - 3, 4):
                self.line(first, s[i + 2], 0)
                first = 0
        elif byte in (30, 31):
            level = byte == 31
            for i in range(0, len(s) - 3, 4):
                last = s[i + 4] if len(s) - i == 5 else 0
                if level:
                    self.line(0, s[i + 2], s[i + 3])
                else:
                    self.line(s[i], s[i + 2], last)
                level = not level
        else:
            raise NotKnown('an unknown step')

    def flex(self, byte, at):
        s = self.stack
        if byte == 35:
            self.line(s[1], s[3], s[5])
            self.line(s[7], s[9], s[11])
        elif byte == 34:
            self.line(0, s[2], 0)
            self.line(0, -s[2], 0)
        elif byte == 36:
            self.line(s[1], s[3], 0)
            self.line(0, s[7], -(s[1] + s[3] + s[7]))
        elif byte == 37:
            total = s[1] + s[3] + s[5] + s[7] + s[9]
            level = abs(sum(s[0:10:2])) > abs(total)
            self.line(s[1], s[3], s[5])
            self.line(s[7], s[9], -total if level else s[10])
        else:
            raise NotKnown('arithmetic')  # not used by any font made since 2000
        return at
