#!/usr/bin/env python3
"""Make broken, oversized, encrypted and deliberately awkward files for the
conversion's tests. Standard library only. Nothing here is a working attack:
each file only has a shape that PDF tools have had trouble with.

    python3 make_files.py DIRECTORY
"""

import hashlib
import struct
import sys
import zlib
from pathlib import Path

HELVETICA = b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'


def pdf(objects, trailer=b'', root=1):
    """A PDF from {number: body}, with a correct table of contents."""
    out = bytearray(b'%PDF-1.7\n%\xe2\xe3\xcf\xd3\n')
    places = {}
    for number, body in sorted(objects.items()):
        places[number] = len(out)
        out += b'%d 0 obj\n' % number + body + b'\nendobj\n'
    start, size = len(out), max(objects) + 1
    out += b'xref\n0 %d\n0000000000 65535 f \n' % size
    for number in range(1, size):
        out += b'%010d 00000 n \n' % places[number] if number in places else b'0000000000 65535 f \n'
    out += b'trailer\n<< /Size %d /Root %d 0 R %s >>\nstartxref\n%d\n%%%%EOF\n' % (size, root, trailer, start)
    return bytes(out)


def stream(data, extra=b'', compress=True):
    if compress:
        data, extra = zlib.compress(data, 9), extra + b' /Filter /FlateDecode'
    return b'<< /Length %d %s >>\nstream\n' % (len(data), extra) + data + b'\nendstream'


def text_page(lines, size=11):
    parts = [b'BT /F1 %d Tf 72 770 Td 14 TL' % size]
    for line in lines:
        safe = line.encode('cp1252', 'replace').replace(b'\\', b'\\\\').replace(b'(', b'\\(').replace(b')', b'\\)')
        parts.append(b'(' + safe + b") '")
    return b'\n'.join([*parts, b'ET'])


def document(contents, box=(0, 0, 595, 842), resources=b'', more=None, trailer=b'', catalog=b''):
    """A document with one page for each content stream."""
    count = len(contents)
    objects = {
        1: b'<< /Type /Catalog /Pages 2 0 R %s >>' % catalog,
        2: b'<< /Type /Pages /Count %d /Kids [%s] >>' % (count, b' '.join(b'%d 0 R' % (10 + 2 * i) for i in range(count))),
        3: HELVETICA,
    }
    for index, content in enumerate(contents):
        objects[10 + 2 * index] = (b'<< /Type /Page /Parent 2 0 R /MediaBox [%s] /Resources << /Font << /F1 3 0 R >> %s >> /Contents %d 0 R >>'
                                   % (b' '.join(b'%d' % v for v in box), resources, 11 + 2 * index))
        objects[11 + 2 * index] = content if content.startswith(b'<<') else stream(content)
    objects.update(more or {})
    return pdf(objects, trailer)


PROSE = ['The first line of an ordinary page of text for the test.', 'It goes on with a second line so that there is enough to read.',
         'A third line ends the paragraph, and nothing else is here.']


def rc4(key, data):
    state, j, out = list(range(256)), 0, bytearray()
    for i in range(256):
        j = (j + state[i] + key[i % len(key)]) % 256
        state[i], state[j] = state[j], state[i]
    i = j = 0
    for byte in data:
        i = (i + 1) % 256
        j = (j + state[i]) % 256
        state[i], state[j] = state[j], state[i]
        out.append(byte ^ state[(state[i] + state[j]) % 256])
    return bytes(out)


def encrypted(password):
    """40-bit encryption, as the first PDF versions had it."""
    padding = bytes.fromhex('28BF4E5E4E758A4164004E56FFFA01082E2E00B6D0683E802F0CA9FE6453697A')
    pad = lambda value: (value + padding)[:32]
    owner = rc4(hashlib.md5(pad(b'owner')).digest()[:5], pad(password))
    permissions, name = struct.pack('<i', -44), b'0123456789abcdef'
    key = hashlib.md5(pad(password) + owner + permissions + name).digest()[:5]
    user = rc4(key, padding)
    content = text_page(PROSE)
    secret = rc4(hashlib.md5(key + struct.pack('<I', 11)[:3] + b'\0\0').digest()[:10], content)
    hexed = lambda value: b'<' + value.hex().encode() + b'>'
    return document([stream(secret, compress=False)], more={
        5: b'<< /Filter /Standard /V 1 /R 2 /Length 40 /O %s /U %s /P -44 >>' % (hexed(owner), hexed(user))},
        trailer=b'/Encrypt 5 0 R /ID [%s %s]' % (hexed(name), hexed(name)))


def png(width, height, rows=None, break_crc=False):
    chunk = lambda kind, data: struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data) ^ break_crc)
    data = zlib.compress(b''.join(b'\0' + row for row in rows)) if rows else zlib.compress(b'\0' * 1000)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 0, 0, 0, 0)) + chunk(b'IDAT', data) + chunk(b'IEND', b'')


def bomb(megabytes, piece):
    """A stream that is small in the file and megabytes long when it is read."""
    packer = zlib.compressobj(9)
    block = piece * (1024 * 1024 // len(piece))
    data = b''.join(packer.compress(block) for _ in range(megabytes)) + packer.flush()
    return b'<< /Length %d /Filter /FlateDecode >>\nstream\n' % len(data) + data + b'\nendstream'


TEX = [r'Take \input{/etc/passwd} and \write18{id} and \openin as they stand.', r'$ % & # _ { } ~ ^ \ and ^^5cinput{x} and $$ too.',
       r'\end{document} \begin{verbatim} \csname input\endcsname \catcode', r'A line that ends in a backslash \ ', '<script>alert(1)</script> &amp; \u201cquotes\u201d']


def files():
    good = document([text_page(PROSE)])
    many = b'BT /F1 1 Tf ' + b' '.join(b'1 0 0 1 %d %d Tm (%s) Tj' % (i % 590, (i // 590) % 840, b'abcdefghij' * 8) for i in range(60_000)) + b' ET'
    return {
        # name: (data, what has to come of it)
        'good.pdf': (good, 'done'),
        'tex-in-text.pdf': (document([text_page(TEX)]), 'done'),
        'empty-page.pdf': (document([b'']), 'unavailable'),
        'not-a-pdf.pdf': (b'Just some text, not a PDF at all.\n' * 50, 'refused'),
        'one-byte.pdf': (b'%', 'refused'),
        'only-a-header.pdf': (b'%PDF-1.7\n', 'refused'),
        'cut-short.pdf': (good[:len(good) // 2], 'refused'),
        'noise.pdf': (b'%PDF-1.7\n' + b''.join(hashlib.sha256(b'%d' % i).digest() for i in range(20_000)), 'refused'),
        'no-table.pdf': (good.replace(b'startxref', b'startxxxx').replace(b'xref\n0', b'xxxx\n0'), 'done'),  # Poppler repairs it
        'password.pdf': (encrypted(b'secret'), 'refused'),
        'owner-password.pdf': (encrypted(b''), 'refused'),
        'too-many-pages.pdf': (document([text_page(PROSE)] * 230), 'refused'),
        'huge-page.pdf': (document([text_page(PROSE)], box=(0, 0, 14_400_000, 14_400_000)), 'refused'),
        'page-of-no-size.pdf': (document([text_page(PROSE)], box=(0, 0, 0, 0)), 'any'),
        'image-bomb.pdf': (document([b'q 500 0 0 500 50 50 cm /Im Do Q'], resources=b'/XObject << /Im 6 0 R >>', more={
            6: b'<< /Type /XObject /Subtype /Image /Width 60000 /Height 60000 /ColorSpace /DeviceGray /BitsPerComponent 8 ' + bomb(40, b'\0')[2:]}), 'refused'),
        'stream-bomb.pdf': (document([bomb(1500, b'0 0 m 1 1 l S\n')]), 'any'),
        'text-bomb.pdf': (document([many] * 3), 'any'),
        'form-loop.pdf': (document([b'/Fm Do'], resources=b'/XObject << /Fm 6 0 R >>', more={
            6: stream(b'/Fm Do /Fm Do', b'/Type /XObject /Subtype /Form /BBox [0 0 500 500] /Resources << /XObject << /Fm 6 0 R >> >>')}), 'any'),
        'page-loop.pdf': (pdf({1: b'<< /Type /Catalog /Pages 2 0 R >>', 2: b'<< /Type /Pages /Count 3 /Kids [2 0 R 2 0 R] >>'}), 'unavailable'),
        'deep-nesting.pdf': (document([text_page(PROSE)], more={6: b'[' * 200_000 + b']' * 200_000}, catalog=b'/Deep 6 0 R'), 'any'),
        'false-length.pdf': (good.replace(b'/Length ', b'/Length 99999999'), 'any'),
        'actions.pdf': (document([text_page(PROSE)], catalog=b'/OpenAction << /S /Launch /F (/bin/sh) /Win << /F (cmd.exe) >> >>', more={
            6: b'<< /S /JavaScript /JS (app.alert\\(1\\)) >>', 7: b'<< /Type /Filespec /F (/etc/passwd) >>'}), 'done'),
        'outside-file.pdf': (document([b'<< /Length 0 /F (/etc/passwd) >>\nstream\n\nendstream', text_page(PROSE)]), 'any'),
        'one-big-number.pdf': (document([b'BT /F1 11 Tf 72 700 Td 9' + b'9' * 5000 + b' TL (Text) Tj 1e400 0 Td (more) Tj ET']), 'any'),
        'small.png': (png(300, 200, [b'\xff' * 300] * 200), 'unavailable-or-done'),
        'wrong-sums.png': (png(300, 200, [b'\xff' * 300] * 200, break_crc=True), 'any'),
        'png-bomb.png': (png(60_000, 60_000), 'refused'),
        'png-cut-short.png': (png(300, 200, [b'\xff' * 300] * 200)[:60], 'any'),
        'jpeg-of-nothing.jpg': (b'\xff\xd8\xff\xe0' + b'\0' * 2000, 'refused'),
    }


def main(directory):
    target = Path(directory)
    target.mkdir(parents=True, exist_ok=True)
    for name, (data, outcome) in files().items():
        (target / name).write_bytes(data)
        print(f'{outcome}\t{name}\t{len(data)}')


if __name__ == '__main__':
    main(sys.argv[1])
