#!/usr/bin/env python3
"""Unit tests for outlines.py (TrueType and CFF glyph height extraction)."""

import struct
import sys
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import outlines  # noqa: E402


def build_sfnt(tables):
    """Wrap {tag_bytes: payload_bytes} in a minimal TrueType or OpenType container."""
    magic = b'OTTO' if b'CFF ' in tables else b'\x00\x01\x00\x00'
    header = magic + struct.pack('>HHHH', len(tables), 0, 0, 0)
    offset = 12 + 16 * len(tables)
    directory = bytearray()
    body = bytearray()
    for tag, payload in tables.items():
        directory += struct.pack('>4sIII', tag, 0, offset, len(payload))
        body += payload
        offset += len(payload)
    return header + bytes(directory) + bytes(body)


def build_ttf(glyph_boxes, cmap_subtable=None, units=1000, long_loca=False):
    head = bytearray(54)
    struct.pack_into('>H', head, 18, units)
    struct.pack_into('>H', head, 50, 1 if long_loca else 0)
    glyf = bytearray()
    offsets = [0]
    for box in glyph_boxes:
        if box is not None:
            glyf += struct.pack('>5h', 1, *box)
        offsets.append(len(glyf))
    if long_loca:
        loca = b''.join(struct.pack('>I', off) for off in offsets)
    else:
        loca = b''.join(struct.pack('>H', off // 2) for off in offsets)
    tables = {b'head': bytes(head), b'loca': loca, b'glyf': bytes(glyf)}
    if cmap_subtable is not None:
        tables[b'cmap'] = struct.pack('>HHHHI', 0, 1, 3, 1, 12) + cmap_subtable
    return build_sfnt(tables)


def cff_index(items):
    if not items:
        return struct.pack('>H', 0)
    offsets = [1]
    for item in items:
        offsets.append(offsets[-1] + len(item))
    off_size = 2 if offsets[-1] <= 0xffff else 4
    fmt = '>H' if off_size == 2 else '>I'
    return (
        struct.pack('>HB', len(items), off_size)
        + b''.join(struct.pack(fmt, off) for off in offsets)
        + b''.join(items)
    )


def cff_int(value):
    if -107 <= value <= 107:
        return bytes([value + 139])
    if 108 <= value <= 1131:
        v = value - 108
        return bytes([247 + (v >> 8), v & 0xff])
    if -1131 <= value <= -108:
        v = -value - 108
        return bytes([251 + (v >> 8), v & 0xff])
    return b'\x1d' + struct.pack('>i', value)


def build_cff(charstrings, global_subrs=(), local_subrs=(), font_matrix=None, cid=False, fd_select=None, charset=None):
    header = bytes([1, 0, 4, 1])
    name_idx = cff_index([b'Test'])
    str_idx = cff_index([])
    gsubr_idx = cff_index(list(global_subrs))
    cs_idx = cff_index(list(charstrings))
    subr_idx = cff_index(list(local_subrs)) if local_subrs else b''

    priv_bytes = b''
    if local_subrs:
        # Subrs offset (op 19) relative to start of Private DICT
        priv_bytes = cff_int(0) + b'\x13'
        priv_bytes = cff_int(len(priv_bytes)) + b'\x13'

    matrix_bytes = b''
    if font_matrix is not None:
        matrix_bytes = b''.join(font_matrix) + b'\x0c\x07'

    base_len = len(header) + len(name_idx) + len(str_idx) + len(gsubr_idx)

    # Fixed-size 5-byte integer placeholders for offsets
    def enc32(val):
        return b'\x1d' + struct.pack('>i', val)

    def make_top(cs_off, priv_off=0, fd_array_off=0, fd_select_off=0, charset_off=0):
        out = bytearray(matrix_bytes)
        if cid:
            out += enc32(1) + enc32(2) + enc32(0) + b'\x0c\x1e'  # ROS
            out += enc32(charset_off) + b'\x0f'
            out += enc32(fd_array_off) + b'\x0c\x24'
            out += enc32(fd_select_off) + b'\x0c\x25'
        out += enc32(cs_off) + b'\x11'
        if not cid and priv_bytes:
            out += enc32(len(priv_bytes)) + enc32(priv_off) + b'\x12'
        return bytes(out)

    top_len = len(make_top(0))
    after_top = base_len + len(cff_index([bytes(top_len)]))
    cs_off = after_top
    cursor = cs_off + len(cs_idx)
    priv_off = fd_array_off = fd_select_off = charset_off = 0
    tail = bytearray()
    if cid:
        charset_off = cursor
        charset_bytes = charset if charset is not None else bytes([0]) + b''.join(struct.pack('>H', i) for i in range(1, len(charstrings)))
        tail += charset_bytes
        cursor += len(charset_bytes)
        fd_select_off = cursor
        fd_bytes = fd_select if fd_select is not None else bytes([0]) + bytes([0] * len(charstrings))
        tail += fd_bytes
        cursor += len(fd_bytes)
        fd_array_off = cursor
        fd0 = matrix_bytes
        fd_idx = cff_index([fd0])
        tail += fd_idx
        cursor += len(fd_idx)
    elif priv_bytes:
        priv_off = cursor
        tail += priv_bytes + subr_idx
        cursor += len(priv_bytes) + len(subr_idx)

    top_idx = cff_index([make_top(cs_off, priv_off, fd_array_off, fd_select_off, charset_off)])
    return header + name_idx + top_idx + str_idx + gsubr_idx + cs_idx + bytes(tail)


class TrueTypeTests(unittest.TestCase):
    def test_short_and_long_loca_extents(self):
        for long_loca in (False, True):
            with self.subTest(long_loca=long_loca):
                data = build_ttf([None, (0, -250, 500, 750)], units=1000, long_loca=long_loca)
                font = outlines.open_font(data)
                with self.assertRaises(outlines.NotKnown):
                    font.extent(0)
                self.assertEqual(font.extent(1), (-0.25, 0.75))

    def test_zero_units_per_em_is_rejected(self):
        with self.assertRaises(outlines.NotKnown):
            outlines.open_font(build_ttf([(0, 0, 100, 100)], units=0))

    def test_cmap_formats_0_4_and_6(self):
        # Format 0: byte code 65 -> glyph 3
        cmap0 = bytearray(262)
        struct.pack_into('>HHH', cmap0, 0, 0, 262, 0)
        cmap0[6 + 65] = 3
        self.assertEqual(outlines.open_font(build_ttf([], bytes(cmap0))).glyph_of_code(65), 3)

        # Format 6: trimmed table starting at 65 -> glyph 4
        cmap6 = struct.pack('>HHHHHH', 6, 12, 0, 65, 1, 4)
        self.assertEqual(outlines.open_font(build_ttf([], cmap6)).glyph_of_code(65), 4)

        # Format 4: range 0xf020..0xf021 mapped with idDelta=5 -> low-byte 0x20 -> 0xf025? mod 0x10000
        # Use direct delta from 0x41 ('A') -> glyph 7 (delta = 7 - 65)
        seg_count_x2 = 4
        delta = (7 - 65) & 0xffff
        cmap4 = struct.pack(
            '>HHHHHHH' + 'HH' + 'H' + 'HH' + 'HH' + 'HH',
            4, 32, 0, seg_count_x2, 4, 1, 0,
            0x41, 0xffff,
            0,
            0x41, 0xffff,
            delta, 1,
            0, 0,
        )
        font = outlines.open_font(build_ttf([], cmap4))
        self.assertEqual(font.glyph_of_code(0x41), 7)


class CffTests(unittest.TestCase):
    def test_basic_rlineto_and_endchar_height(self):
        # rmoveto(0, -200), rlineto(100, 900), endchar
        cs = cff_int(0) + cff_int(-200) + b'\x15' + cff_int(100) + cff_int(900) + b'\x05' + b'\x0e'
        font = outlines.open_font(build_cff([cs]))
        bottom, top = font.extent(0)
        self.assertAlmostEqual(bottom, -0.2, places=9)
        self.assertAlmostEqual(top, 0.7, places=9)

    def test_empty_glyph_raises_not_known(self):
        cs = cff_int(10) + cff_int(20) + b'\x15' + b'\x0e'
        font = outlines.open_font(build_cff([cs]))
        with self.assertRaises(outlines.NotKnown):
            font.extent(0)

    def test_bcd_real_handles_negative_exponent_in_font_matrix(self):
        # FontMatrix real operands: 0x1e prefix + BCD nibbles (0x0a='.', 0x0e='-', 0x0f=end)
        pos = bytes([0x1e, 0x0a, 0x00, 0x2f])
        neg = bytes([0x1e, 0xe0, 0xa0, 0x02, 0xff])
        zero = bytes([0x1e, 0x0f])
        font = outlines.open_font(
            build_cff([cff_int(500) + b'\x07' + b'\x0e'], font_matrix=[pos, zero, zero, pos, zero, zero])
        )
        self.assertAlmostEqual(font.extent(0)[1], 1.0, places=9)
        # Verify Cff.dictionary decodes negative BCD reals without crashing
        raw = neg + b'\x01'
        cff = outlines.Cff.__new__(outlines.Cff)
        cff.data = raw
        self.assertEqual(cff.dictionary(0, len(raw)), {1: [-0.002]})

    def test_local_and_global_subroutines_and_recursion_limit(self):
        # Subr 0 draws vlineto(600), return (11)
        subr0 = cff_int(600) + b'\x07' + b'\x0b'
        # Main calls local subr (-107 -> index 0) then global subr (-107 -> index 0)
        gsubr0 = cff_int(200) + b'\x07' + b'\x0b'
        main = cff_int(-107) + b'\x0a' + cff_int(-107) + b'\x1d' + b'\x0e'
        font = outlines.open_font(build_cff([main], global_subrs=[gsubr0], local_subrs=[subr0]))
        self.assertEqual(font.extent(0), (0.0, 0.8))

        # Infinite recursion hits MAX_CALLS and raises NotKnown
        loop = cff_int(-107) + b'\x0a' + b'\x0b'
        with self.assertRaises(outlines.NotKnown):
            outlines.open_font(build_cff([cff_int(-107) + b'\x0a' + b'\x0e'], local_subrs=[loop])).extent(0)

    def test_curves_flex_and_hintmask(self):
        # hstem (1) with 2 args -> 1 hint (1 mask byte), hintmask (19) skips 1 byte, then rrcurveto (8)
        curve = (
            cff_int(0) + cff_int(100) + b'\x01'
            + b'\x13\xff'
            + cff_int(0) + cff_int(100) + cff_int(50) + cff_int(300) + cff_int(50) + cff_int(-100) + b'\x08'
            + b'\x0e'
        )
        font = outlines.open_font(build_cff([curve]))
        self.assertEqual(font.extent(0), (0.0, 0.4))

        # vhcurveto (30) with trailing dyf (5 args): dy1=200, dx2=10, dy2=300, dx3=20, dyf=-50 -> 0 -> 200 -> 500 -> 450
        vh = cff_int(200) + cff_int(10) + cff_int(300) + cff_int(20) + cff_int(-50) + b'\x1e\x0e'
        self.assertEqual(outlines.open_font(build_cff([vh])).extent(0), (0.0, 0.5))

        # hflex (34): dx1=10, dx2=20, dy2=250, dx3=10, dx4=10, dx5=20, dx6=10
        hflex = b''.join(cff_int(v) for v in (10, 20, 250, 10, 10, 20, 10)) + b'\x0c\x22\x0e'
        self.assertEqual(outlines.open_font(build_cff([hflex])).extent(0), (0.0, 0.25))

    def test_cid_fdselect_format_3_and_charset_ranges(self):
        cs0 = cff_int(100) + b'\x07\x0e'
        cs1 = cff_int(400) + b'\x07\x0e'
        # FDSelect format 3: 1 range [0, 2) -> FD 0
        fd_select = struct.pack('>BHHBH', 3, 1, 0, 0, 2)
        # Charset format 1: range starting at CID 50, nLeft=0 (so CID 50 -> glyph 1)
        charset = struct.pack('>BHB', 1, 50, 0)
        cff = build_cff([cs0, cs1], cid=True, fd_select=fd_select, charset=charset)
        font = outlines.open_font(cff)
        self.assertEqual(font.glyph_of(50), 1)
        self.assertAlmostEqual(font.extent(font.glyph_of(50))[1], 0.4, places=9)

    def test_bcd_real_edge_cases_and_reserved_nibble(self):
        def decode(data):
            cff = outlines.Cff.__new__(outlines.Cff)
            cff.data = b'\x1e' + data + b'\x01'
            return cff.dictionary(0, len(cff.data))[1][0]

        self.assertEqual(decode(bytes([0xff])), 0.0)
        self.assertEqual(decode(bytes([0xe1, 0x2a, 0x5f])), -12.5)
        self.assertAlmostEqual(decode(bytes([0x1a, 0x5c, 0x2f])), 0.015, places=9)
        self.assertAlmostEqual(decode(bytes([0x1a, 0x5b, 0xe2, 0xff])), 0.015, places=9)
        self.assertEqual(decode(bytes([0x1a, 0x5b, 0x2f])), 150.0)
        with self.assertRaises(outlines.NotKnown):
            decode(bytes([0xd1, 0xff]))

    def test_step_stack_and_random_input_limits(self):
        import random

        # Stack overflow (> 520 operands) raises NotKnown
        too_many = cff_int(1) * 521 + b'\x0e'
        with self.assertRaises(outlines.NotKnown):
            outlines.open_font(build_cff([too_many])).extent(0)

        # Bad CFF INDEX offset size raises NotKnown
        bad_idx = bytes([1, 0, 4, 1, 0, 1, 5])
        with self.assertRaises(outlines.NotKnown):
            outlines.open_font(bad_idx)

        # Empty input and random bytes fail cleanly with ordinary exceptions
        with self.assertRaises((ValueError, KeyError, IndexError, struct.error)):
            outlines.open_font(b'')

        rng = random.Random(42)
        for _ in range(200):
            blob = rng.randbytes(rng.randint(0, 128))
            try:
                font = outlines.open_font(blob)
                font.extent(0)
            except (ValueError, KeyError, IndexError, struct.error, TypeError, ZeroDivisionError):
                pass


if __name__ == '__main__':
    unittest.main()
