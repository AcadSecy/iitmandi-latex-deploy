"""EMF and WMF pictures to PDF.

Word stores pasted charts, Visio drawings and old equations as these lists
of Windows drawing commands. The usual commands are redrawn: lines, shapes,
curves, text and bitmaps. What a file asks for beyond that is skipped, and a
file from which nothing could be drawn is refused.
"""

import heapq
import math
import struct
import zlib

MAX_RECORDS = 400_000
MAX_POINTS = 2_000_000


class MetafileError(Exception):
    pass


def is_emf(data):
    return len(data) > 88 and data[:4] == b'\x01\0\0\0' and data[40:44] == b' EMF'


def is_wmf(data):
    return data[:4] == b'\xd7\xcd\xc6\x9a' or (
        len(data) > 18 and data[:4] in (b'\x01\0\x09\0', b'\x02\0\x09\0')
        and data[4:6] in (b'\0\x01', b'\0\x03'))


WINANSI_EXTRA = {
    '€': 128, '‚': 130, 'ƒ': 131, '„': 132, '…': 133, '†': 134, '‡': 135,
    'ˆ': 136, '‰': 137, 'Š': 138, '‹': 139, 'Œ': 140, 'Ž': 142, '‘': 145,
    '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151, '˜': 152,
    '™': 153, 'š': 154, '›': 155, 'œ': 156, 'ž': 158, 'Ÿ': 159, '−': 45,
    '\u2010': 45, '\u2011': 45, '\u2009': 32, '\u202f': 32,
}


def symbol_codes():
    from .symbols import SYMBOL_FONT
    codes = {}
    for code, char in SYMBOL_FONT.items():
        codes.setdefault(char, code)
    return codes


SYMBOL_CODES = symbol_codes()


class Object:
    __slots__ = ('kind', 'color', 'width', 'dash', 'height', 'bold', 'italic',
                 'face', 'angle', 'empty')

    def __init__(self, kind, **values):
        self.kind = kind
        self.empty = False
        self.color = (0, 0, 0)
        self.width = 0
        self.dash = None
        self.height = 12
        self.bold = self.italic = False
        self.face = ''
        self.angle = 0
        for name, value in values.items():
            setattr(self, name, value)


BLACK_PEN = Object('pen')
NO_PEN = Object('pen', empty=True)
NO_BRUSH = Object('brush', empty=True)


def stock(number):
    grays = {0: 255, 1: 192, 2: 128, 3: 64, 4: 0}
    if number in grays:
        return Object('brush', color=(grays[number],) * 3)
    if number == 5:
        return NO_BRUSH
    if number == 6:
        return Object('pen', color=(255, 255, 255))
    if number == 7:
        return BLACK_PEN
    if number == 8:
        return NO_PEN
    return Object('font', face='Arial' if number != 10 else 'Courier')


class State:
    __slots__ = ('mode', 'window', 'extent', 'view', 'view_extent', 'world',
                 'pen', 'brush', 'font', 'text', 'back', 'opaque', 'align',
                 'even_odd', 'place', 'clips')

    def __init__(self):
        self.mode = 1
        self.window = (0, 0)
        self.extent = (1, 1)
        self.view = (0, 0)
        self.view_extent = (1, 1)
        self.world = (1, 0, 0, 1, 0, 0)
        self.pen = BLACK_PEN
        self.brush = Object('brush', color=(255, 255, 255))
        self.font = Object('font', face='Arial')
        self.text = (0, 0, 0)
        self.back = (255, 255, 255)
        self.opaque = True
        self.align = 0
        self.even_odd = True
        self.place = (0, 0)
        self.clips = 0

    def copy(self):
        new = State()
        for name in self.__slots__:
            setattr(new, name, getattr(self, name))
        return new


class Canvas:
    """Collects PDF drawing commands. Coordinates come in logical units."""

    def __init__(self, to_page, width, height, png):
        self.to_page = to_page
        self.width = width
        self.height = height
        self.png = png
        self.out = ['1 j 1 J']
        self.state = State()
        self.saved = []
        self.objects = {}
        self.images = []
        self.fonts = {}
        self.path = None
        self.done_path = None
        self.drawn = 0
        self.lost_text = 0
        self.kept_text = 0
        self.points = 0

    # -- coordinates ------------------------------------------------------

    def device(self, x, y):
        s = self.state
        a, b, c, d, e, f = s.world
        x, y = x * a + y * c + e, x * b + y * d + f
        ex, ey = s.extent
        vx, vy = s.view_extent
        if s.mode == 1:
            return x - s.window[0] + s.view[0], y - s.window[1] + s.view[1]
        return ((x - s.window[0]) * vx / (ex or 1) + s.view[0],
                (y - s.window[1]) * vy / (ey or 1) + s.view[1])

    def page(self, x, y):
        self.points += 1
        if self.points > MAX_POINTS:
            raise MetafileError('too many points')
        x, y = self.to_page(*self.device(x, y))
        if not (-1e6 < x < 1e6 and -1e6 < y < 1e6):
            raise MetafileError('coordinates')
        return x, self.height - y

    def scale(self):
        x0, y0 = self.page(0, 0)
        x1, y1 = self.page(1000, 0)
        x2, y2 = self.page(0, 1000)
        return (math.hypot(x1 - x0, y1 - y0) / 1000, math.hypot(x2 - x0, y2 - y0) / 1000)

    @staticmethod
    def xy(point):
        return f'{point[0]:.2f} {point[1]:.2f}'

    # -- paths ------------------------------------------------------------

    def lines(self, points, close=False, start=True):
        if not points:
            return []
        found = [self.xy(self.page(*points[0])) + (' m' if start else ' l')]
        found += [self.xy(self.page(*p)) + ' l' for p in points[1:]]
        if close:
            found.append('h')
        return found

    def curves(self, points, start=True):
        found = []
        if start and points:
            found.append(self.xy(self.page(*points[0])) + ' m')
            points = points[1:]
        for i in range(0, len(points) - 2, 3):
            found.append(' '.join(self.xy(self.page(*p)) for p in points[i:i + 3]) + ' c')
        return found

    def ellipse(self, x0, y0, x1, y1):
        k = 0.5522847498
        cx, cy, rx, ry = (x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2
        points = [(cx + rx, cy)]
        for a, b in (((1, k), (k, 1)), ((-k, 1), (-1, k)), ((-1, -k), (-k, -1)),
                     ((k, -1), (1, -k))):
            points += [(cx + rx * a[0], cy + ry * a[1]), (cx + rx * b[0], cy + ry * b[1])]
            points.append({(k, 1): (cx, cy + ry), (-1, k): (cx - rx, cy),
                           (-k, -1): (cx, cy - ry), (1, -k): (cx + rx, cy)}[b])
        return self.curves(points) + ['h']

    def arc(self, box, begin, end):
        x0, y0, x1, y1 = box
        cx, cy, rx, ry = (x0 + x1) / 2, (y0 + y1) / 2, abs(x1 - x0) / 2 or 1, abs(y1 - y0) / 2 or 1
        first = math.atan2(-(begin[1] - cy) / ry, (begin[0] - cx) / rx)
        last = math.atan2(-(end[1] - cy) / ry, (end[0] - cx) / rx)
        if last <= first + 1e-9:
            last += 2 * math.pi
        steps = max(1, math.ceil((last - first) / (math.pi / 2) - 1e-9))
        step = (last - first) / steps
        k = 4 / 3 * math.tan(step / 4)
        points = [(cx + rx * math.cos(first), cy - ry * math.sin(first))]
        for i in range(steps):
            a, b = first + i * step, first + (i + 1) * step
            points += [
                (cx + rx * (math.cos(a) - k * math.sin(a)), cy - ry * (math.sin(a) + k * math.cos(a))),
                (cx + rx * (math.cos(b) + k * math.sin(b)), cy - ry * (math.sin(b) - k * math.cos(b))),
                (cx + rx * math.cos(b), cy - ry * math.sin(b))]
        return points

    def draw(self, commands, fill=True, stroke=True):
        """Adds a figure to the open path, or draws it."""
        if not commands:
            return
        if self.path is not None:
            self.path += commands
            return
        self.paint(commands, fill, stroke)

    def paint(self, commands, fill, stroke):
        s = self.state
        fill = fill and not s.brush.empty
        stroke = stroke and not s.pen.empty
        if not fill and not stroke:
            return
        if fill:
            self.out.append(color(s.brush.color, 'rg'))
        if stroke:
            across, down = self.scale()
            width = max(s.pen.width * (across + down) / 2, 0.4)
            self.out.append(color(s.pen.color, 'RG') + f' {width:.2f} w')
            if s.pen.dash:
                self.out.append('[' + ' '.join(f'{d * max(width, .75):.2f}' for d in s.pen.dash) + '] 0 d')
        self.out += commands
        star = '*' if s.even_odd else ''
        self.out.append({(True, True): 'B' + star, (True, False): 'f' + star,
                         (False, True): 'S'}[fill, stroke])
        if stroke and s.pen.dash:
            self.out.append('[] 0 d')
        self.drawn += 1

    # -- state ------------------------------------------------------------

    def save(self):
        self.saved.append(self.state.copy())

    def restore(self, level):
        if not self.saved:
            return
        if level < 0:
            index = len(self.saved) + level
        else:
            index = level - 1
        index = min(max(index, 0), len(self.saved) - 1)
        clips = self.state.clips
        self.state = self.saved[index]
        del self.saved[index:]
        self.out += ['Q'] * max(clips - self.state.clips, 0)

    def clip(self, commands):
        self.out += ['q', '1 j 1 J', *commands, 'W* n']
        self.state.clips += 1

    def unclip(self):
        self.out += ['Q'] * self.state.clips
        self.state.clips = 0

    def select(self, thing):
        if thing is None:
            return
        if thing.kind == 'pen':
            self.state.pen = thing
        elif thing.kind == 'brush':
            self.state.brush = thing
        elif thing.kind == 'font':
            self.state.font = thing

    # -- text -------------------------------------------------------------

    def text(self, x, y, string, widths=None, box=None):
        s = self.state
        font = s.font
        if box and s.opaque is not None and box[4]:
            saved = s.brush
            s.brush = Object('brush', color=s.back)
            self.paint(self.lines([(box[0], box[1]), (box[2], box[1]), (box[2], box[3]),
                                   (box[0], box[3])], True), True, False)
            s.brush = saved
        if not string.strip():
            return
        if s.align & 1:
            x, y = s.place
        across, down = self.scale()
        size = abs(font.height) * down * (1 if font.height < 0 else 0.87)
        if size <= 0 or size > 5000:
            return
        family = family_of(font)
        runs = encode(string, family, font)
        total = sum(widths) if widths else None
        natural = sum(w for _, _, w in runs) * size / 1000
        length = total * across if total else natural
        shift = 0
        if s.align & 6 == 6:
            shift = -length / 2
        elif s.align & 6 == 2:
            shift = -length
        rise = 0
        if s.align & 24 == 24:
            rise = 0
        elif s.align & 8:
            rise = size * 0.21
        else:
            rise = -size * 0.91
        px, py = self.page(x, y)
        angle = math.radians(font.angle / 10)
        cos, sin = math.cos(angle), math.sin(angle)
        self.out.append(color(s.text, 'rg'))
        place = shift
        self.out.append('BT')
        previous = None
        for index, (name, code, width) in enumerate(runs):
            if code is None:
                self.lost_text += 1
            else:
                self.kept_text += 1
                if name != previous:
                    self.fonts.setdefault(name, f'F{len(self.fonts)}')
                    self.out.append(f'/{self.fonts[name]} {size:.2f} Tf')
                    previous = name
                tx = px + place * cos - rise * sin
                ty = py + place * sin + rise * cos
                self.out.append(f'{cos:.4f} {sin:.4f} {-sin:.4f} {cos:.4f} {tx:.2f} {ty:.2f} Tm <{code:02x}> Tj')
            if widths and index < len(widths):
                place += widths[index] * across
            else:
                place += width * size / 1000
        self.out.append('ET')
        self.drawn += 1

    # -- bitmaps ----------------------------------------------------------

    def bitmap(self, info, bits, box, crop=None):
        from .images import read_bmp, Embedded
        try:
            header = b'BM' + bytes(12)
            data = header + info + bits
            width, height, png, _ = read_bmp(data, 14, 14 + len(info))
            picture = ('png', png)
        except Embedded as inner:
            kind, (width, height), new = inner.prepared
            picture = (kind, new if new is not None else bits)
            width = height = 0
        except Exception:  # noqa: BLE001 - skip a bitmap that can't be read
            return
        x, y, w, h = box
        clip = None
        if crop and width and height:
            sx, sy, sw, sh = crop
            if sw and sh and (sx, sy, abs(sw), abs(sh)) != (0, 0, width, height):
                clip = box
                w, h = w * width / sw, h * height / sh
                x, y = x - sx * w / width, y - sy * h / height
        x0, y0 = self.page(x, y)
        x1, y1 = self.page(x + w, y + h)
        if clip:
            cx, cy, cw, ch = clip
            self.out += ['q', *self.lines([(cx, cy), (cx + cw, cy), (cx + cw, cy + ch), (cx, cy + ch)], True), 'W n']
        self.images.append(picture)
        self.out.append(f'q {x1 - x0:.2f} 0 0 {y0 - y1:.2f} {x0:.2f} {y1:.2f} cm /I{len(self.images) - 1} Do Q')
        if clip:
            self.out.append('Q')
        self.drawn += 1

    # -- result -----------------------------------------------------------

    def pdf(self):
        while self.state.clips or self.saved:
            if self.state.clips:
                self.unclip()
            if self.saved:
                self.saved.pop()
        balance = sum(1 for c in self.out if c == 'q') - sum(1 for c in self.out if c == 'Q')
        if balance > 0:
            self.out += ['Q'] * balance
        elif balance < 0:
            self.out[:0] = ['q'] * -balance
        if not self.drawn or self.lost_text > self.kept_text:
            raise MetafileError('nothing drawn')
        return build_pdf(self.width, self.height, '\n'.join(self.out), self.fonts, self.images)


def color(rgb, operator):
    return ' '.join(f'{c / 255:.3f}' for c in rgb) + ' ' + operator


def family_of(font):
    face = font.face.lower()
    if any(name in face for name in ('symbol', 'mt extra')):
        return 'Symbol'
    if any(name in face for name in ('courier', 'consol', 'mono')):
        base = 'Courier'
    elif any(name in face for name in ('times', 'roman', 'serif', 'cambria', 'georgia',
                                       'garamond', 'palatino', 'book')) and 'sans' not in face:
        base = 'Times'
    else:
        base = 'Helvetica'
    if base == 'Times':
        return base + {(False, False): '-Roman', (True, False): '-Bold',
                       (False, True): '-Italic', (True, True): '-BoldItalic'}[
                           bool(font.bold), bool(font.italic)]
    return base + {(False, False): '', (True, False): '-Bold',
                   (False, True): '-Oblique', (True, True): '-BoldOblique'}[
                       bool(font.bold), bool(font.italic)]


NARROW = set("iljtf.,:;'!|()[]I ")
WIDE = set('mwMW@%')


def encode(string, family, font):
    """[(font, code or None, width)] for each character."""
    found = []
    for char in string:
        width = 600 if family.startswith('Courier') else (
            290 if char in NARROW else 850 if char in WIDE else
            680 if char.isupper() else 530)
        code = ord(char)
        if family == 'Symbol':
            code = code - 0xF000 if 0xF000 <= code <= 0xF0FF else code
            if code > 255:
                code = SYMBOL_CODES.get(char)
            found.append(('Symbol', code, width))
        elif 32 <= code < 127 or 160 <= code < 256:
            found.append((family, code, width))
        elif char in WINANSI_EXTRA:
            found.append((family, WINANSI_EXTRA[char], width))
        elif char in SYMBOL_CODES:
            found.append(('Symbol', SYMBOL_CODES[char], width))
        elif 0xF020 <= code <= 0xF0FF:
            found.append(('Symbol', code - 0xF000, width))
        elif code < 32:
            continue
        else:
            found.append((family, None, width))
    return found


def build_pdf(width, height, content, fonts, images):
    objects = []

    def add(body, stream=None):
        if stream is not None:
            body = body[:-2] + f' /Length {len(stream)} >>'
            objects.append(body.encode() + b'\nstream\n' + stream + b'\nendstream')
        else:
            objects.append(body.encode())
        return len(objects)

    names = []
    for font, name in fonts.items():
        encoding = '' if font == 'Symbol' else ' /Encoding /WinAnsiEncoding'
        number = add(f'<< /Type /Font /Subtype /Type1 /BaseFont /{font}{encoding} >>')
        names.append(f'/{name} {number} 0 R')
    pictures = []
    for index, (kind, data) in enumerate(images):
        pictures.append(f'/I{index} {add_image(add, kind, data)} 0 R')
    stream = add('<< /Filter /FlateDecode >>', zlib.compress(content.encode('latin-1')))
    page = len(objects) + 1
    add(f'<< /Type /Page /Parent {page + 1} 0 R /MediaBox [0 0 {width:.2f} {height:.2f}] '
        f'/Contents {stream} 0 R /Resources << /Font << {" ".join(names)} >> '
        f'/XObject << {" ".join(pictures)} >> >> >>')
    add(f'<< /Type /Pages /Kids [{page} 0 R] /Count 1 >>')
    catalog = add(f'<< /Type /Catalog /Pages {page + 1} 0 R >>')
    out = bytearray(b'%PDF-1.5\n')
    places = []
    for number, body in enumerate(objects, 1):
        places.append(len(out))
        out += f'{number} 0 obj\n'.encode() + body + b'\nendobj\n'
    start = len(out)
    out += f'xref\n0 {len(objects) + 1}\n0000000000 65535 f \n'.encode()
    for place in places:
        out += f'{place:010d} 00000 n \n'.encode()
    out += (f'trailer\n<< /Size {len(objects) + 1} /Root {catalog} 0 R >>\n'
            f'startxref\n{start}\n%%EOF\n').encode()
    return bytes(out)


def add_image(add, kind, data):
    if kind == 'jpg':
        position = 2
        while True:
            marker = data[position + 1]
            length = struct.unpack('>H', data[position + 2:position + 4])[0]
            if 0xC0 <= marker <= 0xC2:
                _, h, w, parts = struct.unpack('>BHHB', data[position + 4:position + 10])
                break
            position += 2 + length
        space = {1: 'DeviceGray', 3: 'DeviceRGB', 4: 'DeviceCMYK'}[parts]
        invert = ' /Decode [1 0 1 0 1 0 1 0]' if parts == 4 else ''
        return add(f'<< /Type /XObject /Subtype /Image /Width {w} /Height {h} /ColorSpace /{space} '
                   f'/BitsPerComponent 8{invert} /Filter /DCTDecode >>', data)
    # A PNG that images.py wrote: one data chunk, no filters
    w, h, depth, kind_color = struct.unpack('>IIBB', data[16:26])
    position = 8
    palette = pixels = b''
    while position < len(data):
        length, name = struct.unpack('>I4s', data[position:position + 8])
        body = data[position + 8:position + 8 + length]
        if name == b'PLTE':
            palette = body
        elif name == b'IDAT':
            pixels += body
        position += 12 + length
    colors = 3 if kind_color == 2 else 1
    if kind_color == 3:
        space = f'[/Indexed /DeviceRGB {len(palette) // 3 - 1} <{palette.hex()}>]'
    elif kind_color == 2:
        space = '/DeviceRGB'
    elif kind_color == 0:
        space = '/DeviceGray'
    else:
        raise MetafileError('image kind')
    return add(f'<< /Type /XObject /Subtype /Image /Width {w} /Height {h} /ColorSpace {space} '
               f'/BitsPerComponent {depth} /DecodeParms << /Predictor 15 /Colors {colors} '
               f'/BitsPerComponent {depth} /Columns {w} >> /Filter /FlateDecode >>', pixels)


# ------------------------------------------------------------------- EMF

DASHES = {1: (4, 2), 2: (1, 2), 3: (4, 2, 1, 2), 4: (4, 2, 1, 2, 1, 2)}


def rgb(value):
    return value & 255, value >> 8 & 255, value >> 16 & 255


def pen(style, width, value):
    kind = style & 15
    if kind == 5:
        return NO_PEN
    return Object('pen', color=rgb(value), width=width, dash=DASHES.get(kind))


def emf_to_pdf(data, png):
    bounds = struct.unpack('<4i', data[8:24])
    frame = struct.unpack('<4i', data[24:40])
    pixels = struct.unpack('<2i', data[72:80])
    size = struct.unpack('<2i', data[80:88])
    if not all(pixels) or not all(size) or frame[2] <= frame[0] or frame[3] <= frame[1]:
        frame = tuple(v * 2646 // 100 for v in bounds)
        pixels, size = (3780, 3780), (1000, 1000)
    across = size[0] * 100 / pixels[0]
    down = size[1] * 100 / pixels[1]
    unit = 72 / 2540
    width = (frame[2] - frame[0]) * unit
    height = (frame[3] - frame[1]) * unit
    if not (0.5 < width < 14400 and 0.5 < height < 14400):
        raise MetafileError('size')
    canvas = Canvas(lambda x, y: ((x * across - frame[0]) * unit, (y * down - frame[1]) * unit),
                    width, height, png)
    canvas.state.view_extent = (1, 1)
    position = 0
    for _ in range(MAX_RECORDS):
        if position + 8 > len(data):
            break
        kind, length = struct.unpack('<II', data[position:position + 8])
        if length < 8 or position + length > len(data) + 4:
            break
        if kind == 14:
            break
        try:
            emf_record(canvas, kind, data[position + 8:position + length], data[position:position + length])
        except (struct.error, IndexError, ZeroDivisionError, OverflowError):
            pass
        position += length
    return 'pdf', (width, height), canvas.pdf()


def points32(body, start=20):
    count = struct.unpack('<I', body[start - 4:start])[0]
    count = min(count, (len(body) - start) // 8)
    values = struct.unpack(f'<{2 * count}i', body[start:start + 8 * count])
    return list(zip(values[::2], values[1::2]))


def points16(body, start=20):
    count = struct.unpack('<I', body[start - 4:start])[0]
    count = min(count, (len(body) - start) // 4)
    values = struct.unpack(f'<{2 * count}h', body[start:start + 4 * count])
    return list(zip(values[::2], values[1::2]))


def poly_poly(body, small):
    groups, total = struct.unpack('<II', body[16:24])
    if groups > 200_000:
        return []
    counts = struct.unpack(f'<{groups}I', body[24:24 + 4 * groups])
    start = 24 + 4 * groups
    step = 4 if small else 8
    values = struct.unpack(f'<{2 * total}{"h" if small else "i"}', body[start:start + step * total])
    points = list(zip(values[::2], values[1::2]))
    found = []
    index = 0
    for count in counts:
        found.append(points[index:index + count])
        index += count
    return found


def emf_record(c, kind, body, record):
    s = c.state
    if kind in (2, 85):
        c.draw(c.curves((points32 if kind == 2 else points16)(body)), fill=False)
    elif kind in (3, 86):
        c.draw(c.lines((points32 if kind == 3 else points16)(body), True))
    elif kind in (4, 87):
        c.draw(c.lines((points32 if kind == 4 else points16)(body)), fill=False)
    elif kind in (5, 88, 6, 89):
        points = (points32 if kind in (5, 6) else points16)(body)
        if not points:
            return
        maker = c.curves if kind in (5, 88) else c.lines
        if c.path is not None:
            c.path += maker(points, start=False)
        else:
            c.draw(maker([s.place, *points]), fill=False)
        s.place = points[-1]
    elif kind in (7, 90, 8, 91):
        commands = []
        for points in poly_poly(body, kind > 50):
            commands += c.lines(points, kind in (8, 91))
        c.draw(commands, fill=kind in (8, 91))
    elif kind == 9:
        s.extent = struct.unpack('<2i', body[:8])
    elif kind == 10:
        s.window = struct.unpack('<2i', body[:8])
    elif kind == 11:
        s.view_extent = struct.unpack('<2i', body[:8])
    elif kind == 12:
        s.view = struct.unpack('<2i', body[:8])
    elif kind == 17:
        s.mode = struct.unpack('<I', body[:4])[0]
        if s.mode in (2, 3, 4, 5, 6):
            # Units of 0.1 mm, 0.01 mm, 0.01 in, 0.001 in and 1/1440 in
            unit = {2: 10, 3: 1, 4: 25.4, 5: 2.54, 6: 2540 / 1440}[s.mode]
            s.extent = (1000, -1000)
            s.view_extent = (unit * 1000 / 26.46, unit * 1000 / 26.46)
    elif kind == 18:
        s.opaque = struct.unpack('<I', body[:4])[0] == 2
    elif kind == 19:
        s.even_odd = struct.unpack('<I', body[:4])[0] != 2
    elif kind == 22:
        s.align = struct.unpack('<I', body[:4])[0]
    elif kind == 24:
        s.text = rgb(struct.unpack('<I', body[:4])[0])
    elif kind == 25:
        s.back = rgb(struct.unpack('<I', body[:4])[0])
    elif kind == 27:
        s.place = struct.unpack('<2i', body[:8])
        if c.path is not None:
            c.path += c.lines([s.place])
    elif kind == 30:
        x0, y0, x1, y1 = struct.unpack('<4i', body[:16])
        c.clip(c.lines([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], True))
    elif kind == 33:
        c.save()
    elif kind == 34:
        c.restore(struct.unpack('<i', body[:4])[0])
    elif kind == 35:
        s.world = struct.unpack('<6f', body[:24])
    elif kind == 36:
        *matrix, mode = struct.unpack('<6fI', body[:28])
        if mode == 1:
            s.world = (1, 0, 0, 1, 0, 0)
        elif mode == 2:
            s.world = multiply(matrix, s.world)
        elif mode == 3:
            s.world = multiply(s.world, matrix)
        elif mode == 4:
            s.world = tuple(matrix)
    elif kind == 37:
        handle = struct.unpack('<I', body[:4])[0]
        c.select(stock(handle & 0xFF) if handle & 0x80000000 else c.objects.get(handle))
    elif kind == 38:
        handle, style, width, _, value = struct.unpack('<IIiiI', body[:20])
        c.objects[handle] = pen(style, width, value)
    elif kind == 39:
        handle, style, value = struct.unpack('<III', body[:12])
        c.objects[handle] = NO_BRUSH if style == 1 else Object('brush', color=rgb(value))
    elif kind in (93, 94):
        c.objects[struct.unpack('<I', body[:4])[0]] = Object('brush', color=(200, 200, 200))
    elif kind == 95:
        handle = struct.unpack('<I', body[:4])[0]
        style, width, _, value = struct.unpack('<IIII', body[20:36])
        c.objects[handle] = pen(style, width, value)
    elif kind == 40:
        c.objects.pop(struct.unpack('<I', body[:4])[0], None)
    elif kind == 42:
        c.draw(c.ellipse(*struct.unpack('<4i', body[:16])))
    elif kind in (43, 44):
        x0, y0, x1, y1 = struct.unpack('<4i', body[:16])
        c.draw(c.lines([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], True))
    elif kind in (45, 46, 47, 55):
        values = struct.unpack('<8i', body[:32])
        arc = c.arc(values[:4], values[4:6], values[6:8])
        commands = c.curves(arc)
        if kind == 47:
            box = values[:4]
            commands = c.lines([((box[0] + box[2]) / 2, (box[1] + box[3]) / 2), arc[0]])
            commands += c.curves(arc[1:], start=False) + ['h']
        elif kind == 46:
            commands.append('h')
        c.draw(commands, fill=kind in (46, 47))
    elif kind == 54:
        point = struct.unpack('<2i', body[:8])
        if c.path is not None:
            c.path += c.lines([point], start=False) if c.path else c.lines([s.place, point])
        else:
            c.draw(c.lines([s.place, point]), fill=False)
        s.place = point
    elif kind == 59:
        c.path = []
    elif kind == 60:
        c.done_path, c.path = c.path, None
    elif kind == 61:
        if c.path:
            c.path.append('h')
    elif kind in (62, 63, 64):
        if c.done_path:
            c.paint(c.done_path, kind != 64, kind != 62)
        c.done_path = None
    elif kind == 67:
        if c.done_path:
            c.clip(c.done_path)
        c.done_path = None
    elif kind == 68:
        c.path = c.done_path = None
    elif kind == 75:
        size, mode = struct.unpack('<II', body[:8])
        if mode == 5:
            c.unclip()
        if mode in (1, 5) and size >= 48:
            count = struct.unpack('<I', body[16:20])[0]
            if count == 1:
                x0, y0, x1, y1 = struct.unpack('<4i', body[40:56])
                corners = [c.to_page(x, y) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]
                points = [f'{x:.2f} {c.height - y:.2f}' for x, y in corners]
                c.clip([points[0] + ' m', *(p + ' l' for p in points[1:]), 'h'])
    elif kind in (76, 77, 114, 116):
        x, y, w, h = struct.unpack('<4i', body[16:32])
        sx, sy = struct.unpack('<2i', body[36:44])
        places = struct.unpack('<4I', body[76:92])
        sw, sh = struct.unpack('<2i', body[92:100]) if kind != 76 else (w, h)
        if not places[1]:
            rop = struct.unpack('<I', body[32:36])[0]
            if rop in (0x00F00021, 0x00FF0062, 0x00000042):
                saved = s.brush
                if rop != 0x00F00021:
                    s.brush = Object('brush', color=(255,) * 3 if rop == 0x00FF0062 else (0,) * 3)
                c.paint(c.lines([(x, y), (x + w, y), (x + w, y + h), (x, y + h)], True), True, False)
                s.brush = saved
            return
        c.bitmap(record[places[0]:places[0] + places[1]], record[places[2]:places[2] + places[3]],
                 (x, y, w, h), (sx, sy, sw, sh))
    elif kind == 81:
        x, y, sx, sy, sw, sh = struct.unpack('<6i', body[16:40])
        places = struct.unpack('<4I', body[40:56])
        w, h = struct.unpack('<2i', body[64:72])
        c.bitmap(record[places[0]:places[0] + places[1]], record[places[2]:places[2] + places[3]],
                 (x, y, w, h), (sx, sy, sw, sh))
    elif kind == 80:
        x, y, sx, sy, sw, sh = struct.unpack('<6i', body[16:40])
        places = struct.unpack('<4I', body[40:56])
        c.bitmap(record[places[0]:places[0] + places[1]], record[places[2]:places[2] + places[3]],
                 (x, y, sw, sh))
    elif kind == 82:
        handle, height, _, angle, _, weight = struct.unpack('<IiiiiI', body[:24])
        italic = body[24]
        face = body[32:96].decode('utf-16-le', 'ignore').split('\0')[0]
        c.objects[handle] = Object('font', height=height or 12, angle=angle,
                                   bold=weight >= 600, italic=bool(italic), face=face)
    elif kind in (83, 84):
        x, y, count, place, options = struct.unpack('<iiIII', body[28:48])
        box = struct.unpack('<4i', body[48:64])
        widths_at = struct.unpack('<I', body[64:68])[0]
        if count > 100_000:
            return
        if kind == 84:
            string = record[place:place + 2 * count].decode('utf-16-le', 'replace')
        else:
            string = record[place:place + count].decode('cp1252', 'replace')
        if options & 0x10:
            # Glyph numbers of a font that isn't here
            c.lost_text += count
            return
        widths = None
        if widths_at and widths_at + 4 * count <= len(record):
            widths = struct.unpack(f'<{count}i', record[widths_at:widths_at + 4 * count])
            if options & 0x2000:
                widths = widths[::2]
        c.text(x, y, string, widths, (*box, bool(options & 2)))


def multiply(m, n):
    a, b, c, d, e, f = m
    g, h, i, j, k, m2 = n
    return (a * g + b * i, a * h + b * j, c * g + d * i, c * h + d * j,
            e * g + f * i + k, e * h + f * j + m2)


# ------------------------------------------------------------------- WMF

class SlotTable(dict):
    def __init__(self):
        super().__init__()
        self._next = 0
        self._free = []

    def store(self, thing):
        while self._free:
            index = heapq.heappop(self._free)
            if index not in self:
                self[index] = thing
                return
        index = self._next
        self._next += 1
        self[index] = thing

    def pop(self, key, default=None):
        if key in self:
            value = super().pop(key)
            heapq.heappush(self._free, key)
            return value
        return default


def wmf_to_pdf(data, png):
    size = None
    window = None
    if data[:4] == b'\xd7\xcd\xc6\x9a':
        x0, y0, x1, y1, inch = struct.unpack('<4hH', data[6:16])
        inch = inch or 1440
        window = (min(x0, x1), min(y0, y1), abs(x1 - x0), abs(y1 - y0))
        size = window[2] * 72 / inch, window[3] * 72 / inch
        data = data[22:]
    records = []
    position = struct.unpack('<H', data[2:4])[0] * 2
    for _ in range(MAX_RECORDS):
        if position + 6 > len(data):
            break
        length, function = struct.unpack('<IH', data[position:position + 6])
        if length < 3 or function == 0:
            break
        records.append((function, data[position + 6:position + 2 * length]))
        position += 2 * length
    origin = (0, 0)
    for function, body in records:
        if function == 0x020C and len(body) >= 4:
            h, w = struct.unpack('<2h', body[:4])
            if window is None or not window[2] or not window[3]:
                window = (*origin, abs(w), abs(h))
            break
        if function == 0x020B:
            y, x = struct.unpack('<2h', body[:4])
            origin = (x, y)
    if not window or not window[2] or not window[3]:
        raise MetafileError('no size')
    if size is None:
        size = window[2] * 72 / 1440, window[3] * 72 / 1440
    width, height = size
    if not (0.5 < width < 14400 and 0.5 < height < 14400):
        scale = 300 / max(width, height)
        width, height = max(width * scale, 1), max(height * scale, 1)
    canvas = Canvas(lambda x, y: (x * width, y * height), width, height, png)
    canvas.state.mode = 8
    canvas.state.window = window[:2]
    canvas.state.extent = window[2:]
    canvas.state.view_extent = (1, 1)
    slots = SlotTable()
    for function, body in records:
        try:
            wmf_record(canvas, slots, function, body)
        except (struct.error, IndexError, ZeroDivisionError, OverflowError):
            pass
    return 'pdf', (width, height), canvas.pdf()


def wmf_record(c, slots, function, body):
    s = c.state

    def words(count, start=0):
        return struct.unpack(f'<{count}h', body[start:start + 2 * count])

    def store(thing):
        slots.store(thing)

    if function == 0x020B:
        y, x = words(2)
        s.window = (x, y)
    elif function == 0x020C:
        y, x = words(2)
        if x and y:
            s.extent = (x, y)
    elif function == 0x0102:
        s.opaque = words(1)[0] == 2
    elif function == 0x0106:
        s.even_odd = words(1)[0] != 2
    elif function == 0x012E:
        s.align = words(1)[0] & 0xFFFF
    elif function == 0x0209:
        s.text = rgb(struct.unpack('<I', body[:4])[0])
    elif function == 0x0201:
        s.back = rgb(struct.unpack('<I', body[:4])[0])
    elif function == 0x0214:
        y, x = words(2)
        s.place = (x, y)
    elif function == 0x0213:
        y, x = words(2)
        c.draw(c.lines([s.place, (x, y)]), fill=False)
        s.place = (x, y)
    elif function == 0x001E:
        c.save()
    elif function == 0x0127:
        c.restore(words(1)[0])
    elif function == 0x012D:
        c.select(slots.get(words(1)[0]))
    elif function == 0x01F0:
        slots.pop(words(1)[0], None)
    elif function == 0x02FA:
        style, width, _ = struct.unpack('<Hhh', body[:6])
        store(pen(style, width, struct.unpack('<I', body[6:10])[0]))
    elif function == 0x02FC:
        style, value = struct.unpack('<HI', body[:6])
        store(NO_BRUSH if style == 1 else Object('brush', color=rgb(value)))
    elif function == 0x02FB:
        height, _, angle, _, weight = words(5)
        face = body[18:].split(b'\0')[0].decode('cp1252', 'ignore')
        store(Object('font', height=height or 12, angle=angle, bold=weight >= 600,
                     italic=bool(body[10]), face=face))
    elif function in (0x00F7, 0x01F9, 0x0142, 0x06FF):
        store(Object('brush', color=(200, 200, 200)) if function in (0x01F9, 0x0142)
              else Object('other'))
    elif function in (0x0324, 0x0325):
        count = words(1)[0]
        values = words(2 * count, 2)
        c.draw(c.lines(list(zip(values[::2], values[1::2])), function == 0x0324),
               fill=function == 0x0324)
    elif function == 0x0538:
        groups = struct.unpack('<H', body[:2])[0]
        counts = struct.unpack(f'<{groups}H', body[2:2 + 2 * groups])
        start = 2 + 2 * groups
        commands = []
        for count in counts:
            values = words(2 * count, start)
            commands += c.lines(list(zip(values[::2], values[1::2])), True)
            start += 4 * count
        c.draw(commands)
    elif function in (0x041B, 0x0418):
        y1, x1, y0, x0 = words(4)
        c.draw(c.ellipse(x0, y0, x1, y1) if function == 0x0418
               else c.lines([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], True))
    elif function == 0x061C:
        _, _, y1, x1, y0, x0 = words(6)
        c.draw(c.lines([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], True))
    elif function in (0x0817, 0x081A, 0x0830):
        ye, xe, yb, xb, y1, x1, y0, x0 = words(8)
        arc = c.arc((x0, y0, x1, y1), (xb, yb), (xe, ye))
        if function == 0x081A:
            commands = c.lines([((x0 + x1) / 2, (y0 + y1) / 2), arc[0]])
            commands += c.curves(arc[1:], start=False) + ['h']
        else:
            commands = c.curves(arc) + (['h'] if function == 0x0830 else [])
        c.draw(commands, fill=function != 0x0817)
    elif function == 0x0521:
        count = words(1)[0]
        text = body[2:2 + count]
        y, x = words(2, 2 + count + count % 2)
        c.text(x, y, text.decode(charset(s.font), 'replace'))
    elif function == 0x0A32:
        y, x, count, options = words(4)
        start = 8
        box = None
        if options & 6:
            box = (*words(4, start), bool(options & 2))
            start += 8
        text = body[start:start + count]
        start += count + count % 2
        widths = words(count, start) if len(body) >= start + 2 * count else None
        c.text(x, y, text.decode(charset(s.font), 'replace'), widths, box)
    elif function in (0x0F43, 0x0B41, 0x0940, 0x0D33):
        if function == 0x0F43:
            _, _, _, sh, sw, sy, sx, h, w, y, x = words(11)
            dib = body[22:]
        elif function == 0x0B41:
            _, _, sh, sw, sy, sx, h, w, y, x = words(10)
            dib = body[20:]
        elif function == 0x0940:
            _, _, sy, sx, h, w, y, x = words(8)
            sh, sw = h, w
            dib = body[16:]
        else:
            _, _, _, sy, sx, h, w, y, x = words(9)
            sh, sw = h, w
            dib = body[18:]
        if len(dib) > 40:
            c.bitmap(dib[:dib_header(dib)], dib[dib_header(dib):], (x, y, w, h), (sx, sy, sw, sh))
    elif function == 0x0416:
        y1, x1, y0, x0 = words(4)
        c.clip(c.lines([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], True))


def charset(font):
    return 'latin-1' if family_of(font) == 'Symbol' else 'cp1252'


def dib_header(dib):
    size = struct.unpack('<I', dib[:4])[0]
    if size == 12:
        depth = struct.unpack('<H', dib[10:12])[0]
        return 12 + (3 << depth if depth <= 8 else 0)
    depth, compression = struct.unpack('<HI', dib[14:20])
    used = struct.unpack('<I', dib[32:36])[0]
    colors = (used or 1 << depth) if depth <= 8 else 0
    return size + (12 if compression == 3 and size == 40 else 0) + 4 * min(colors, 256)
