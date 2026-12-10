#!/usr/bin/env python3
"""Tests for the conversion pilot worker (convert.py). Standard library only.

The tests that run Poppler are skipped when it is missing. The others need
nothing beyond Python. Every PDF here is written by the test itself or is one
of the #105 fixtures, so no real document is involved.

Run: python3 services/web/modules/conversion-pilot/worker/test_convert.py
"""

import hashlib
import json
import os
from pathlib import Path
import shutil
import signal
import struct
import subprocess
import sys
import time
from tempfile import TemporaryDirectory
import textwrap
import unittest
import zlib

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
WORKER = HERE / 'convert.py'
FIXTURES = HERE.parents[4] / 'doc/testing/fixtures/recognition-105'
sys.path.insert(0, str(HERE))
import convert  # noqa: E402

POPPLER = all(shutil.which(tool) for tool in ('pdfinfo', 'pdftotext', 'pdftohtml', 'pdfimages', 'pdffonts', 'pdftoppm'))
needs_poppler = unittest.skipUnless(POPPLER, 'Poppler command-line tools are not installed')
needs_fixtures = unittest.skipUnless(FIXTURES.is_dir(), 'the #105 fixtures are not in this checkout')


# --------------------------------------------------------------------------
# PDFs written by hand, including encrypted ones


PAD = bytes.fromhex('28BF4E5E4E758A4164004E56FFFA01082E2E00B6D0683E802F0CA9FE6453697A')


def rc4(key, data):
    state = list(range(256))
    j = 0
    for i in range(256):
        j = (j + state[i] + key[i % len(key)]) % 256
        state[i], state[j] = state[j], state[i]
    i = j = 0
    out = bytearray()
    for byte in data:
        i = (i + 1) % 256
        j = (j + state[i]) % 256
        state[i], state[j] = state[j], state[i]
        out.append(byte ^ state[(state[i] + state[j]) % 256])
    return bytes(out)


def make_pdf(path, pages, encrypt=None, size=(595, 842)):
    """Write a PDF with one line of Helvetica text per entry in pages.

    encrypt=(user, owner) protects it with the standard security handler,
    revision 2 (40-bit RC4): with a user password it cannot be opened without
    one; with only an owner password it opens but stays encrypted.
    """
    objects = {3: b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'}
    streams = {}
    kids, number = [], 4
    for line in pages:
        streams[number] = b'BT /F1 12 Tf 72 700 Td (%s) Tj ET' % line.encode()
        objects[number + 1] = (b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %d %d] /Resources << /Font << /F1 3 0 R >> >> '
                               b'/Contents %d 0 R >>' % (size[0], size[1], number))
        kids.append(number + 1)
        number += 2
    file_id = hashlib.md5(str(path).encode()).digest()
    trailer = b''
    key = None
    if encrypt:
        user, owner = (value.encode() for value in encrypt)
        permissions = -4
        owner_value = rc4(hashlib.md5((owner + PAD)[:32]).digest()[:5], (user + PAD)[:32])
        key = hashlib.md5((user + PAD)[:32] + owner_value + struct.pack('<i', permissions) + file_id).digest()[:5]
        objects[number] = (b'<< /Filter /Standard /V 1 /R 2 /O <%s> /U <%s> /P %d >>'
                           % (owner_value.hex().encode(), rc4(key, PAD).hex().encode(), permissions))
        trailer = b' /Encrypt %d 0 R' % number
    for object_number, data in streams.items():
        if key:
            data = rc4(hashlib.md5(key + object_number.to_bytes(3, 'little') + b'\x00\x00').digest()[:10], data)
        objects[object_number] = b'<< /Length %d >>\nstream\n' % len(data) + data + b'\nendstream'
    objects[1] = b'<< /Type /Catalog /Pages 2 0 R >>'
    objects[2] = b'<< /Type /Pages /Kids [%s] /Count %d >>' % (b' '.join(b'%d 0 R' % kid for kid in kids), len(kids))
    out = bytearray(b'%PDF-1.4\n')
    offsets = {}
    for key_number in sorted(objects):
        offsets[key_number] = len(out)
        out += b'%d 0 obj\n' % key_number + objects[key_number] + b'\nendobj\n'
    start = len(out)
    count = max(objects) + 1
    out += b'xref\n0 %d\n0000000000 65535 f \n' % count
    out += b''.join(b'%010d 00000 n \n' % offsets[key_number] for key_number in range(1, count))
    out += (b'trailer\n<< /Size %d /Root 1 0 R /ID [<%s> <%s>]%s >>\nstartxref\n%d\n%%%%EOF\n'
            % (count, file_id.hex().encode(), file_id.hex().encode(), trailer, start))
    Path(path).write_bytes(bytes(out))
    return Path(path)


def make_png(path, width, height):
    """A plain grey PNG of the given size."""
    def chunk(kind, data):
        return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))
    rows = b''.join(b'\x00' + b'\x80' * width for _ in range(height))
    data = (convert.PNG_SIGNATURE + chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 0, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b''))
    Path(path).write_bytes(data)
    return Path(path)


STUB = '''
import json, sys, time
mode = sys.argv[1]
if mode == 'never-ready':
    time.sleep(60)
print(json.dumps({"ready": True, "name": "stub-recognizer"}), flush=True)
for line in sys.stdin:
    image = json.loads(line)["image"]
    if mode == 'hang':
        time.sleep(60)
    elif mode == 'error':
        print(json.dumps({"error": "cannot read " + image.rsplit("/", 1)[-1]}), flush=True)
    else:
        print(json.dumps({"tex": "x^2 + y^2 = z^2"}), flush=True)
'''


class Job:
    """A scratch directory with one input file, run through the worker as the web module runs it."""

    def __init__(self, test, source=None, data=None):
        self.work = TemporaryDirectory(prefix='conversion-test-')
        test.addCleanup(self.work.cleanup)
        self.scratch = Path(self.work.name) / 'job'
        self.scratch.mkdir()
        self.input = self.scratch / 'input'
        if source is not None:
            shutil.copy(source, self.input)
        else:
            self.input.write_bytes(data)
        self.tmp = Path(self.work.name) / 'tmp'
        self.tmp.mkdir()

    def stub(self, mode):
        script = Path(self.work.name) / 'stub.py'
        script.write_text(STUB)
        return json.dumps([sys.executable, '-I', str(script), mode])

    def run(self, *options, timeout=120):
        env = {'PATH': os.environ['PATH'], 'LANG': 'C.UTF-8', 'HOME': str(self.scratch), 'TMPDIR': str(self.tmp)}
        process = subprocess.run([sys.executable, '-I', '-B', str(WORKER), str(self.input), str(self.scratch), *options],
                                 capture_output=True, text=True, env=env, cwd=self.scratch, timeout=timeout)
        self.status = process.returncode
        self.stderr = process.stderr
        return json.loads(process.stdout)


# --------------------------------------------------------------------------
# Without Poppler


class TypeAndSize(unittest.TestCase):
    def test_type_comes_from_the_first_bytes_not_the_name(self):
        for data, expected in [(b'%PDF-1.7\n', 'pdf'), (convert.PNG_SIGNATURE + b'rest', 'png'),
                               (b'\xff\xd8\xff\xe0rest', 'jpeg')]:
            job = Job(self, data=data)
            self.assertEqual(convert.sniff(job.input), expected)
        for data in (b'<html><body>notes.pdf</body></html>', b'PK\x03\x04zip', b'GIF89a'):
            with self.subTest(data=data[:6]):
                result = Job(self, data=data).run()
                self.assertEqual(result, {'ok': False, 'code': 'unsupported-type',
                                          'message': 'only PDF, PNG and JPEG files can be converted'})

    def test_empty_and_oversized_files(self):
        self.assertEqual(Job(self, data=b'').run()['code'], 'malformed')
        job = Job(self, data=b'%PDF-1.4\n' + b'0' * 2000)
        result = job.run('--max-bytes', '1000')
        self.assertEqual((job.status, result['code']), (2, 'too-large'))

    @needs_fixtures
    def test_image_sizes_come_from_the_header(self):
        jpeg = (FIXTURES / 'phone-photo.jpg').read_bytes()
        self.assertEqual(convert.image_size(jpeg, 'jpeg'), (1200, 1600))
        png = (FIXTURES / 'notes-e1.png').read_bytes()
        self.assertEqual(convert.image_size(png, 'png'), (487, 121))

    @needs_fixtures
    def test_damaged_images_are_refused(self):
        jpeg = (FIXTURES / 'phone-photo.jpg').read_bytes()
        png = (FIXTURES / 'notes-e1.png').read_bytes()
        for name, data in [('truncated JPEG', jpeg[:len(jpeg) // 2]), ('JPEG without a frame', b'\xff\xd8\xff\xd9'),
                           ('truncated PNG', png[:len(png) // 2]), ('PNG without IHDR', convert.PNG_SIGNATURE + b'x' * 40)]:
            with self.subTest(name):
                result = Job(self, data=data).run()
                self.assertEqual(result['code'], 'malformed', result)

    def test_pixel_limit_for_photos(self):
        work = TemporaryDirectory()
        self.addCleanup(work.cleanup)
        image = make_png(Path(work.name) / 'grey.png', 400, 300)
        job = Job(self, source=image)
        result = job.run('--max-pixels', str(400 * 300 - 1))
        self.assertEqual(result['code'], 'too-many-pixels')
        self.assertIn('400 x 300', result['message'])
        self.assertTrue(Job(self, source=image).run('--max-pixels', str(400 * 300))['ok'])


class Photos(unittest.TestCase):
    def setUp(self):
        work = TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.image = make_png(Path(work.name) / 'grey.png', 64, 48)

    def test_without_a_recognizer_a_photo_needs_recognition_that_is_unavailable(self):
        job = Job(self, source=self.image)
        result = job.run()
        self.assertTrue(result['ok'])
        self.assertEqual((result['kind'], result['format'], result['recognizer']), ('image', 'png', None))
        self.assertEqual(result['pages'][0]['parts'], [{'ocr': 1, 'box': [0, 0, 64, 48], 'whole': True,
                                                        'status': 'unavailable'}])
        self.assertEqual(sorted(path.name for path in job.scratch.iterdir()), ['input'])

    def test_a_recognizer_that_speaks_the_131_protocol(self):
        job = Job(self, source=self.image)
        result = job.run('--recognizer', job.stub('answer'))
        self.assertEqual(result['recognizer'], {'name': 'stub-recognizer'})
        self.assertEqual(result['pages'][0]['parts'][0]['status'], 'recognised')
        self.assertEqual(result['pages'][0]['parts'][0]['tex'], 'x^2 + y^2 = z^2')

    def test_recognizer_errors_and_hangs_fail_the_region_only(self):
        job = Job(self, source=self.image)
        part = job.run('--recognizer', job.stub('error'))['pages'][0]['parts'][0]
        self.assertEqual(part, {'ocr': 1, 'box': [0, 0, 64, 48], 'whole': True, 'status': 'failed',
                                'error': 'cannot read input'})
        job = Job(self, source=self.image)
        started = time.monotonic()
        part = job.run('--recognizer', job.stub('hang'), '--recognizer-timeout', '1')['pages'][0]['parts'][0]
        self.assertLess(time.monotonic() - started, 20)
        self.assertEqual(part['status'], 'failed')
        self.assertIn('no answer within 1 s', part['error'])

    def test_a_recognizer_that_never_gets_ready_is_stopped(self):
        job = Job(self, source=self.image)
        result = job.run('--recognizer', job.stub('never-ready'), '--recognizer-ready-timeout', '1', timeout=30)
        part = result['pages'][0]['parts'][0]
        self.assertEqual(part['status'], 'failed')
        self.assertIn('did not start', part['error'])
        self.assertIn('no answer within 1 s', part['error'])
        stray = subprocess.run(['pgrep', '-f', f'{job.work.name}/stub.py never-ready'], capture_output=True, text=True)
        self.assertEqual(stray.stdout.strip(), '', 'the recognizer outlived the worker')
        job = Job(self, source=self.image)
        part = job.run('--recognizer', json.dumps(['/nonexistent/recognizer']))['pages'][0]['parts'][0]
        self.assertEqual(part['status'], 'failed')


class Isolation(unittest.TestCase):
    def python(self, code, **options):
        return subprocess.Popen([sys.executable, '-I', '-B', '-c', f'import sys; sys.path.insert(0, {str(HERE)!r})\n'
                                 + textwrap.dedent(code)], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                                **options)

    def test_the_worker_cannot_open_a_socket(self):
        process = self.python('''
            import convert, socket, urllib.request
            convert.forbid_network()
            for attempt in (lambda: socket.socket(), lambda: socket.create_connection(('127.0.0.1', 9)),
                            lambda: socket.getaddrinfo('example.org', 443),
                            lambda: urllib.request.urlopen('http://127.0.0.1:9/')):
                try:
                    attempt()
                    print('opened')
                except OSError as error:  # urllib wraps the refusal in URLError
                    print('refused' if 'may not use the network' in str(error) else 'other', error)
        ''')
        output, errors = process.communicate(timeout=30)
        self.assertEqual(output.count('refused'), 4, output + errors)
        self.assertNotIn('opened', output)

    def test_limits_reach_the_tools_the_worker_starts(self):
        process = self.python('''
            import convert, subprocess
            convert.limit_resources(512, 60, 8)
            print(subprocess.run(['sh', '-c', 'ulimit -v; ulimit -t; ulimit -f'], capture_output=True, text=True).stdout)
        ''')
        output, errors = process.communicate(timeout=30)
        # ulimit -f counts 512-byte blocks in POSIX sh
        self.assertEqual(output.split(), [str(512 * 1024), '60', str(8 * 2048)], errors)

    def test_sigterm_stops_the_tool_the_worker_is_waiting_for(self):
        process = self.python('''
            import convert, page_routing
            convert.stop_on_sigterm()
            page_routing.run(['sleep', '60'])
        ''')
        child = None
        for _ in range(100):
            children = subprocess.run(['pgrep', '-P', str(process.pid), 'sleep'], capture_output=True, text=True)
            if children.stdout.strip():
                child = int(children.stdout.split()[0])
                break
            time.sleep(0.05)
        self.assertIsNotNone(child, 'the tool did not start')
        process.send_signal(signal.SIGTERM)
        process.communicate(timeout=10)
        self.assertEqual(process.returncode, 128 + signal.SIGTERM)
        time.sleep(0.2)
        self.assertFalse(Path(f'/proc/{child}').exists() and
                         Path(f'/proc/{child}/stat').read_text().split()[2] != 'Z', 'the tool is still running')


# --------------------------------------------------------------------------
# With Poppler


@needs_poppler
class Pdfs(unittest.TestCase):
    def setUp(self):
        work = TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.directory = Path(work.name)

    def pdf(self, name, pages, **options):
        return make_pdf(self.directory / name, pages, **options)

    def test_text_pages_with_previews_in_bounds(self):
        job = Job(self, source=self.pdf('notes.pdf', ['First page of the synthetic notes.', 'Second page, more text.']))
        result = job.run('--preview-pixels', '500')
        self.assertTrue(result['ok'])
        self.assertEqual([page['route'] for page in result['pages']], ['text', 'text'])
        self.assertEqual(result['pages'][0]['parts'][0]['text'], 'First page of the synthetic notes.')
        for page in result['pages']:
            preview = page['preview']
            self.assertEqual(max(preview['width'], preview['height']), 500)
            self.assertTrue((job.scratch / 'previews' / preview['file']).is_file())
        self.assertEqual(sorted(path.name for path in job.tmp.iterdir()), [], 'temporary files left outside scratch')

    def test_page_count_and_page_size_limits(self):
        result = Job(self, source=self.pdf('long.pdf', ['one', 'two', 'three'])).run('--max-pages', '2')
        self.assertEqual(result['code'], 'too-many-pages')
        self.assertIn('3 pages, over the 2 page limit', result['message'])
        poster = self.pdf('poster.pdf', ['A0 poster'], size=(2384, 3370))
        self.assertEqual(Job(self, source=poster).run()['code'], 'page-too-large')

    def test_encrypted_pdfs_are_refused(self):
        for name, encrypt in [('needs a password to open', ('open-sesame', 'owner')),
                              ('opens but is encrypted', ('', 'owner'))]:
            with self.subTest(name):
                pdf = self.pdf('locked.pdf', ['Locked synthetic page.'], encrypt=encrypt)
                job = Job(self, source=pdf)
                result = job.run()
                self.assertEqual((job.status, result['code']), (2, 'encrypted'), result)

    def test_malformed_pdfs_are_refused(self):
        whole = self.pdf('notes.pdf', ['A page that will be cut short.']).read_bytes()
        for name, data in [('header then garbage', b'%PDF-1.4\n' + os.urandom(3000)),
                           ('only the header', b'%PDF-1.7\n%%EOF\n'),
                           ('cut before the page tree', whole[:60])]:
            with self.subTest(name):
                job = Job(self, data=data)
                result = job.run()
                self.assertEqual((job.status, result['code']), (2, 'malformed'), result)

    @needs_fixtures
    def test_fixtures_route_and_leave_recognition_unavailable(self):
        result = Job(self, source=FIXTURES / 'mixed-scan.pdf').run()
        self.assertEqual([page['route'] for page in result['pages']], ['text', 'ocr', 'mixed'])
        statuses = [[part.get('status', 'text') for part in page['parts']] for page in result['pages']]
        self.assertEqual(statuses, [['text'], ['unavailable'], ['text', 'unavailable', 'unavailable', 'text']])
        self.assertIn('no-text-layer', [warning['code'] for warning in result['pages'][1]['warnings']])
        two = Job(self, source=FIXTURES / 'two-column.pdf').run()
        self.assertIn('columns', [warning['code'] for warning in two['pages'][0]['warnings']])

    @needs_fixtures
    def test_areas_go_to_the_recognizer_when_one_is_configured(self):
        job = Job(self, source=FIXTURES / 'mixed-scan.pdf')
        result = job.run('--recognizer', job.stub('answer'))
        recognised = [part for page in result['pages'] for part in page['parts'] if 'ocr' in part]
        self.assertEqual([part['status'] for part in recognised], ['recognised'] * 3)
        self.assertEqual(sorted(path.name for path in (job.scratch / 'areas').iterdir()),
                         ['page-2.png', 'page-3-area-1.png', 'page-3-area-2.png'])


if __name__ == '__main__':
    unittest.main(verbosity=2)
