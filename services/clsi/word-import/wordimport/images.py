"""Pictures: checked, renamed and, where LaTeX can't read them, converted.

LaTeX reads PNG, JPEG and PDF. A broken picture would stop the whole
compile, so each one is checked first. GIF, BMP, TIFF, EMF and WMF are
converted here, without any other program.
"""

import hashlib
import posixpath
import re
import struct
import zlib

from .metafile import MetafileError, emf_to_pdf, is_emf, is_wmf, wmf_to_pdf

MAX_PIXELS = 60_000_000
MAX_SLOW_PIXELS = 12_000_000
MAX_TOTAL = 48 * 1024 * 1024


class PictureProblem(Exception):
    """code: 'picture-format' or 'picture-damaged'"""

    def __init__(self, code):
        super().__init__(code)
        self.code = code


class Images:
    def __init__(self, package, report):
        self.package = package
        self.report = report
        self.files = {}
        self.by_part = {}
        self.by_hash = {}
        self.total = 0

    def add(self, part):
        """(file name in the project, width, height) of a part's picture."""
        name = self.package.name(part)
        if name in self.by_part:
            found = self.by_part[name]
            if isinstance(found, PictureProblem):
                raise found
            return found
        try:
            if name is None:
                raise PictureProblem('picture-damaged')
            data = self.package.media(name)
            if not data:
                raise PictureProblem('picture-damaged')
            found = self.add_data(data, name)
        except PictureProblem as problem:
            self.by_part[name] = problem
            raise
        self.by_part[name] = found
        return found

    def add_data(self, data, name):
        digest = hashlib.sha256(data).hexdigest()
        if digest in self.by_hash:
            return self.by_hash[digest]
        converted = False
        try:
            kind, size, new = prepare(data)
        except MetafileError as error:
            code = 'picture-format' if str(error) == 'nothing drawn' else 'picture-damaged'
            raise PictureProblem(code) from None
        except (struct.error, IndexError, ValueError, zlib.error, KeyError,
                MemoryError, OverflowError, RecursionError):
            raise PictureProblem('picture-damaged') from None
        if new is not None:
            data, converted = new, True
        base = re.sub(r'\.[^.]*$', '', posixpath.basename(name or 'picture'))
        base = re.sub(r'[^A-Za-z0-9_-]+', '-', base).strip('-') or 'picture'
        file = f'figures/{base[:40]}.{kind}'
        number = 1
        while file.lower() in {f.lower() for f in self.files}:
            number += 1
            file = f'figures/{base[:40]}-{number}.{kind}'
        self.total += len(data)
        if self.total > MAX_TOTAL:
            from .errors import ImportRefused
            raise ImportRefused('too-large', 'pictures')
        self.files[file] = data
        if converted:
            self.report.add('picture-converted', posixpath.basename(name or ''))
        self.by_hash[digest] = (file, *size)
        return self.by_hash[digest]


def prepare(data):
    """(extension, (width, height) in points, new bytes or None)"""
    if data.startswith(b'\x89PNG\r\n\x1a\n'):
        return check_png(data)
    if data.startswith(b'\xff\xd8\xff'):
        return 'jpg', check_jpeg(data), None
    if data.startswith(b'%PDF-'):
        if b'%%EOF' not in data[-2048:]:
            raise PictureProblem('picture-damaged')
        return 'pdf', (0, 0), None
    if data[:6] in (b'GIF87a', b'GIF89a'):
        return converted_png(*read_gif(data))
    if data[:2] == b'BM':
        try:
            return converted_png(*read_bmp(data, 14))
        except Embedded as inner:
            return inner.prepared
    if data[:4] in (b'II*\x00', b'MM\x00*'):
        return converted_png(*read_tiff(data))
    if data[:2] == b'\x1f\x8b':
        # .emz and .wmz are compressed .emf and .wmf
        inner = zlib.decompressobj(31).decompress(data, 64 * 1024 * 1024)
        if is_emf(inner) or is_wmf(inner):
            return prepare(inner)
        raise PictureProblem('picture-format')
    if is_emf(data):
        return from_metafile(emf_to_pdf(data, png_or_none))
    if is_wmf(data):
        return from_metafile(wmf_to_pdf(data, png_or_none))
    raise PictureProblem('picture-format')


def from_metafile(result):
    kind, size, data = result
    if data is None:
        raise PictureProblem('picture-format')
    return kind, size, data


def png_or_none(data):
    """For pictures inside metafiles: ('png' or 'jpg', bytes) or None."""
    try:
        kind, _, new = prepare(data)
    except Exception:  # noqa: BLE001 - a part of a picture may be missing
        return None
    return kind, new if new is not None else data


# ------------------------------------------------------------- checks

def check_png(data):
    """Rebuilds a PNG with faults that stop pdfTeX, or refuses it."""
    position = 8
    header = None
    pixels = bytearray()
    density = None
    good = True
    keep = []
    while position + 8 <= len(data):
        length, kind = struct.unpack('>I4s', data[position:position + 8])
        body = data[position + 8:position + 8 + length]
        if len(body) < length or position + 12 + length > len(data):
            good = False
            break
        crc = struct.unpack('>I', data[position + 8 + length:position + 12 + length])[0]
        if crc != zlib.crc32(kind + body):
            good = False
            if kind[:1].isupper():
                raise PictureProblem('picture-damaged')
        else:
            keep.append((kind, body))
        if kind == b'IHDR':
            header = struct.unpack('>IIBBBBB', body)
        elif kind == b'IDAT':
            pixels.extend(body)
        elif kind == b'pHYs' and length == 9:
            x, y, unit = struct.unpack('>IIB', body)
            if unit == 1 and x and y:
                density = x * 0.0254, y * 0.0254
        elif kind == b'IEND':
            break
        position += 12 + length
    if header is None or not pixels:
        raise PictureProblem('picture-damaged')
    width, height, depth, color, _, _, interlace = header
    if not width or not height or width * height > MAX_PIXELS:
        raise PictureProblem('picture-damaged')
    expected = height * (1 + (width * depth * {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[color] + 7) // 8)
    if expected > 240_000_000:
        raise PictureProblem('picture-damaged')
    try:
        unpacked = zlib.decompressobj().decompress(pixels, expected)
    except zlib.error:
        raise PictureProblem('picture-damaged') from None
    if not interlace and len(unpacked) < expected:
        raise PictureProblem('picture-damaged')
    dpi = density or (96, 96)
    size = width * 72 / dpi[0], height * 72 / dpi[1]
    if good and keep and keep[-1][0] == b'IEND':
        return 'png', size, None
    if not keep or keep[-1][0] != b'IEND':
        keep.append((b'IEND', b''))
    return 'png', size, b'\x89PNG\r\n\x1a\n' + b''.join(
        chunk(kind, body) for kind, body in keep)


def check_jpeg(data):
    position = 2
    density = None
    while position + 4 <= len(data):
        if data[position] != 0xFF:
            position += 1
            continue
        marker = data[position + 1]
        if marker == 0xFF:
            position += 1
            continue
        if marker == 0x01 or 0xD0 <= marker <= 0xD8:
            position += 2
            continue
        if marker == 0xD9:
            break
        length = struct.unpack('>H', data[position + 2:position + 4])[0]
        body = data[position + 4:position + 2 + length]
        if marker == 0xE0 and body[:5] == b'JFIF\0':
            unit, x, y = struct.unpack('>BHH', body[7:12])
            if x and y and unit in (1, 2):
                density = (x, y) if unit == 1 else (x * 2.54, y * 2.54)
        if 0xC0 <= marker <= 0xCF and marker not in (0xC4, 0xC8, 0xCC):
            _, height, width, parts = struct.unpack('>BHHB', body[:6])
            if not width or not height or parts not in (1, 3, 4) or marker > 0xC2:
                raise PictureProblem('picture-damaged')
            dpi = density if density and density[0] > 10 else (96, 96)
            return width * 72 / dpi[0], height * 72 / dpi[1]
        position += 2 + length
    raise PictureProblem('picture-damaged')


# ------------------------------------------------------------- writing PNG

def chunk(kind, body):
    return (struct.pack('>I', len(body)) + kind + body
            + struct.pack('>I', zlib.crc32(kind + body)))


def write_png(width, height, depth, color, rows, palette=None, alpha=None, dpi=None):
    out = [b'\x89PNG\r\n\x1a\n', chunk(b'IHDR', struct.pack(
        '>IIBBBBB', width, height, depth, color, 0, 0, 0))]
    if dpi:
        out.append(chunk(b'pHYs', struct.pack(
            '>IIB', round(dpi[0] / 0.0254), round(dpi[1] / 0.0254), 1)))
    if palette is not None:
        out.append(chunk(b'PLTE', palette))
    if alpha is not None:
        out.append(chunk(b'tRNS', alpha))
    packer = zlib.compressobj(6)
    data = b''.join(packer.compress(b'\0' + bytes(row)) for row in rows)
    out.append(chunk(b'IDAT', data + packer.flush()))
    out.append(chunk(b'IEND', b''))
    return b''.join(out)


def converted_png(width, height, png, dpi=(96, 96)):
    return 'png', (width * 72 / dpi[0], height * 72 / dpi[1]), png


def allowed(width, height, most=MAX_PIXELS):
    if width <= 0 or height <= 0 or width * height > most:
        raise PictureProblem('picture-damaged')


# ------------------------------------------------------------- reading GIF

def read_gif(data):
    width, height, flags = struct.unpack('<HHB', data[6:11])
    allowed(width, height, MAX_SLOW_PIXELS)
    position = 13
    palette = None
    if flags & 0x80:
        size = 3 * (2 << (flags & 7))
        palette = data[position:position + size]
        position += size
    transparent = None
    while position < len(data):
        kind = data[position]
        position += 1
        if kind == 0x21:
            label = data[position]
            position += 1
            while data[position]:
                body = data[position + 1:position + 1 + data[position]]
                if label == 0xF9 and len(body) >= 4 and body[0] & 1:
                    transparent = body[3]
                position += 1 + data[position]
            position += 1
        elif kind == 0x2C:
            left, top, w, h, flags = struct.unpack('<HHHHB', data[position:position + 9])
            position += 9
            allowed(w, h, MAX_SLOW_PIXELS)
            if flags & 0x80:
                size = 3 * (2 << (flags & 7))
                palette = data[position:position + size]
                position += size
            code_size = data[position]
            position += 1
            packed = bytearray()
            while position < len(data) and data[position]:
                packed += data[position + 1:position + 1 + data[position]]
                position += 1 + data[position]
            pixels = lzw_gif(bytes(packed), code_size, w * h)
            if len(pixels) < w * h:
                pixels += bytes(w * h - len(pixels))
            order = range(h)
            if flags & 0x40:
                order = [*range(0, h, 8), *range(4, h, 8), *range(2, h, 4), *range(1, h, 2)]
            fill = transparent if transparent is not None else data[11]
            rows = [bytearray([fill]) * width for _ in range(height)]
            for index, row in enumerate(order):
                if top + row < height:
                    line = pixels[index * w:(index + 1) * w][:max(width - left, 0)]
                    rows[top + row][left:left + len(line)] = line
            if palette is None:
                raise PictureProblem('picture-damaged')
            entries = len(palette) // 3
            alpha = None
            if transparent is not None and transparent < entries:
                alpha = b'\xff' * transparent + b'\0'
            top_index = max(max(row) for row in rows)
            if top_index >= entries:
                palette += bytes(3 * (top_index + 1 - entries))
            return width, height, write_png(width, height, 8, 3, rows, palette, alpha)
        else:
            break
    raise PictureProblem('picture-damaged')


def lzw_gif(data, code_size, wanted):
    if not 1 <= code_size <= 8:
        raise PictureProblem('picture-damaged')
    clear = 1 << code_size
    end = clear + 1
    base = [bytes([i]) for i in range(min(clear, 256))] + [b''] * (max(0, clear - 256) + 2)
    table = list(base)
    size = code_size + 1
    out = bytearray()
    previous = None
    bits = count = 0
    for byte in data:
        bits |= byte << count
        count += 8
        while count >= size:
            code = bits & ((1 << size) - 1)
            bits >>= size
            count -= size
            if code == clear:
                table = list(base)
                size = code_size + 1
                previous = None
                continue
            if code == end:
                return out
            if previous is None:
                entry = table[code]
            elif code < len(table):
                entry = table[code]
                if len(table) < 4096:
                    table.append(previous + entry[:1])
            else:
                entry = previous + previous[:1]
                if len(table) < 4096:
                    table.append(entry)
            out += entry
            previous = entry
            if len(table) == 1 << size and size < 12:
                size += 1
            if len(out) >= wanted:
                return out[:wanted]
    return out


# ------------------------------------------------------------- reading BMP

def read_bmp(data, header, offset=None):
    """A Windows bitmap; `header` is where its information starts."""
    size = struct.unpack('<I', data[header:header + 4])[0]
    masks = None
    if size == 12:
        width, height, _, depth = struct.unpack('<HHHH', data[header + 4:header + 12])
        compression = used = 0
        x = y = 0
        entry = 3
    else:
        (width, height, _, depth, compression, _, x, y, used) = struct.unpack(
            '<iiHHIIiiI', data[header + 4:header + 36])
        entry = 4
    flipped = height > 0
    height = abs(height)
    allowed(width, height)
    after = header + size
    if compression == 3:
        start = header + 40
        masks = struct.unpack('<III', data[start:start + 12])
        if size == 40:
            after += 12
    if compression in (4, 5):
        # A whole JPEG or PNG inside
        inner = prepare(data[offset if offset else after:])
        raise Embedded(inner)
    palette = b''
    if depth <= 8:
        colors = used or 1 << depth
        colors = min(colors, 256)
        raw = data[after:after + colors * entry]
        palette = b''.join(raw[i + 2:i + 3] + raw[i + 1:i + 2] + raw[i:i + 1]
                           for i in range(0, len(raw) - 2, entry))
        after += colors * entry
    if offset is None:
        offset = (struct.unpack('<I', data[10:14])[0] if header == 14 else after)
    stride = (width * depth + 31) // 32 * 4
    if compression in (1, 2):
        lines = bmp_rle(data[offset:], width, height, depth)
        depth, stride = 8, width
        source = b''.join(lines)
        offset = 0
    elif compression in (0, 3):
        source = data
    else:
        raise PictureProblem('picture-format')
    if offset + stride * height > len(source) + stride:
        raise PictureProblem('picture-damaged')
    rows = []
    for row in range(height):
        index = height - 1 - row if flipped else row
        line = source[offset + index * stride:offset + (index + 1) * stride]
        line = line.ljust(stride, b'\0')
        if depth <= 8:
            rows.append(line[:(width * depth + 7) // 8])
        elif depth == 24 or depth == 32 and masks in (
                None, (0xFF0000, 0xFF00, 0xFF)):
            step = depth // 8
            out = bytearray(width * 3)
            out[0::3] = line[2:width * step:step]
            out[1::3] = line[1:width * step:step]
            out[2::3] = line[0:width * step:step]
            rows.append(out)
        elif depth in (16, 32):
            rows.append(masked(line, width, depth, masks or (0x7C00, 0x3E0, 0x1F)))
        else:
            raise PictureProblem('picture-format')
    dpi = (x * 0.0254, y * 0.0254) if x > 1000 and y > 1000 else (96, 96)
    if depth <= 8:
        need = 3 * (1 << depth)
        palette = palette.ljust(need, b'\0')[:need]
        png = write_png(width, height, depth, 3, rows, palette, dpi=dpi)
    else:
        png = write_png(width, height, 8, 2, rows, dpi=dpi)
    return width, height, png, dpi


class Embedded(ValueError):
    def __init__(self, prepared):
        super().__init__('embedded')
        self.prepared = prepared


def masked(line, width, depth, masks):
    allowed(width, 1, MAX_SLOW_PIXELS)
    values = struct.unpack(f'<{width}{"H" if depth == 16 else "I"}',
                           line[:width * depth // 8])
    out = bytearray(width * 3)
    for place, mask in enumerate(masks):
        if not mask:
            continue
        shift = (mask & -mask).bit_length() - 1
        most = mask >> shift
        out[place::3] = bytes(((v & mask) >> shift) * 255 // most for v in values)
    return out


def bmp_rle(data, width, height, depth):
    allowed(width, height, MAX_SLOW_PIXELS)
    rows = [bytearray(width) for _ in range(height)]
    x = y = position = 0

    def put(values):
        nonlocal x
        if y < height:
            values = values[:max(width - x, 0)]
            rows[y][x:x + len(values)] = values
        x += len(values)

    while position + 1 < len(data) and y < height:
        count, value = data[position], data[position + 1]
        position += 2
        if count:
            pair = [value] if depth == 8 else [value >> 4, value & 15]
            put(bytes((pair * count)[:count]))
        elif value == 0:
            x, y = 0, y + 1
        elif value == 1:
            break
        elif value == 2:
            x += data[position]
            y += data[position + 1]
            position += 2
        else:
            size = value if depth == 8 else (value + 1) // 2
            raw = data[position:position + size]
            if depth != 8:
                raw = bytes(n for b in raw for n in (b >> 4, b & 15))[:value]
            put(raw)
            position += size + size % 2
    return [bytes(row) for row in rows]


# ------------------------------------------------------------ reading TIFF

def read_tiff(data):
    order = '<' if data[:2] == b'II' else '>'
    start = struct.unpack(order + 'I', data[4:8])[0]
    count = struct.unpack(order + 'H', data[start:start + 2])[0]
    tags = {}
    sizes = {1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8}
    for index in range(min(count, 200)):
        place = start + 2 + index * 12
        tag, kind, number = struct.unpack(order + 'HHI', data[place:place + 8])
        size = sizes.get(kind, 1) * number
        if number > 1_000_000:
            continue
        where = place + 8 if size <= 4 else struct.unpack(
            order + 'I', data[place + 8:place + 12])[0]
        raw = data[where:where + size]
        letter = {1: 'B', 3: 'H', 4: 'I', 7: 'B'}.get(kind)
        if letter:
            tags[tag] = struct.unpack(f'{order}{number}{letter}', raw)
        elif kind == 5:
            pairs = struct.unpack(f'{order}{2 * number}I', raw)
            tags[tag] = [a / (b or 1) for a, b in zip(pairs[::2], pairs[1::2])]

    def first(tag, default):
        return tags[tag][0] if tags.get(tag) else default

    width, height = first(256, 0), first(257, 0)
    allowed(width, height)
    bits = tags.get(258, (1,))
    compression = first(259, 1)
    photo = first(262, 1)
    samples = first(277, 1)
    if samples not in (1, 2, 3, 4):
        raise PictureProblem('picture-format')
    rows_per_strip = first(278, height) or height
    if 322 in tags or first(284, 1) != 1 and samples > 1:
        raise PictureProblem('picture-format')
    depth = bits[0]
    if any(b != depth for b in bits) or depth not in (1, 2, 4, 8, 16):
        raise PictureProblem('picture-format')
    line = (width * samples * depth + 7) // 8
    offsets, counts = tags.get(273, ()), tags.get(279, ())
    pixels = bytearray()
    for index, offset in enumerate(offsets):
        rows = min(rows_per_strip, height - index * rows_per_strip)
        if rows <= 0:
            break
        size = counts[index] if index < len(counts) else len(data) - offset
        raw = data[offset:offset + size]
        wanted = line * rows
        if compression == 1:
            strip = raw
        elif compression in (8, 32946):
            strip = zlib.decompressobj().decompress(raw, wanted + 1)
        elif compression == 32773:
            strip = packbits(raw, wanted)
        elif compression == 5:
            allowed(width, height, MAX_SLOW_PIXELS * 2)
            strip = lzw_tiff(raw, wanted)
        else:
            raise PictureProblem('picture-format')
        pixels += strip[:wanted].ljust(wanted, b'\0')
    rows = [pixels[i * line:(i + 1) * line].ljust(line, b'\0') for i in range(height)]
    if first(317, 1) == 2:
        if depth != 8:
            raise PictureProblem('picture-format')
        allowed(width, height, MAX_SLOW_PIXELS)
        for row in rows:
            for place in range(samples, len(row)):
                row[place] = (row[place] + row[place - samples]) & 255
    if depth == 16 and order == '<':
        for row in rows:
            row[0::2], row[1::2] = row[1::2], row[0::2]
    if photo == 0:
        rows = [row.translate(INVERT) for row in rows]
    palette = None
    if photo == 3:
        table = tags.get(320, ())
        entries = len(table) // 3
        palette = bytes(table[c * entries + i] >> 8 for i in range(entries) for c in range(3))
        color = 3
    elif photo in (0, 1):
        color = {1: 0, 2: 4}.get(samples)
    elif photo == 2:
        color = {3: 2, 4: 6}.get(samples)
    elif photo == 5 and samples == 4 and depth == 8:
        rows = [cmyk(row, width) for row in rows]
        color = 2
    else:
        color = None
    if color is None or color in (2, 4, 6) and depth < 8:
        raise PictureProblem('picture-format')
    unit = {2: 1, 3: 2.54}.get(first(296, 2))
    dpi = (96, 96)
    if unit and first(282, 0) > 10 and first(283, 0) > 10:
        dpi = first(282, 0) * unit, first(283, 0) * unit
    return width, height, write_png(width, height, depth, color, rows, palette, dpi=dpi), dpi


INVERT = bytes(255 - i for i in range(256))


def cmyk(row, width):
    out = bytearray(width * 3)
    black = row[3::4]
    for place in range(3):
        out[place::3] = bytes((255 - c) * (255 - k) // 255
                              for c, k in zip(row[place::4], black))
    return out


def packbits(data, wanted):
    out = bytearray()
    position = 0
    while position < len(data) and len(out) < wanted:
        count = data[position]
        position += 1
        if count < 128:
            out += data[position:position + count + 1]
            position += count + 1
        elif count > 128:
            out += data[position:position + 1] * (257 - count)
            position += 1
    return out


def lzw_tiff(data, wanted):
    base = [bytes([i]) for i in range(256)] + [b'', b'']
    table = list(base)
    size = 9
    out = bytearray()
    previous = None
    bits = count = 0
    for byte in data:
        bits = (bits << 8) | byte
        count += 8
        if count < size:
            continue
        count -= size
        code = bits >> count
        bits &= (1 << count) - 1
        if code == 256:
            table = list(base)
            size = 9
            previous = None
            continue
        if code == 257:
            break
        if previous is None:
            entry = table[code]
        else:
            entry = table[code] if code < len(table) else previous + previous[:1]
            if len(table) < 4096:
                table.append(previous + entry[:1])
        out += entry
        previous = entry
        length = len(table) + 1
        size = 12 if length > 2047 else 11 if length > 1023 else 10 if length > 511 else 9
        if len(out) >= wanted:
            break
    return out
