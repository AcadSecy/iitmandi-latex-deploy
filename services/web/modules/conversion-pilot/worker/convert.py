#!/usr/bin/env python3
"""Conversion pilot worker (#143): read one uploaded PDF or photo for a LaTeX draft.

The web module (app/src/ConversionJobManager.mjs) runs this once per job in a
child process, with a scratch directory of the job's own, and deletes that
directory afterwards whatever the outcome:

    python3 -I -B convert.py INPUT SCRATCH [--max-bytes N] [--max-pages N] ...

It prints one JSON object on standard output. {"ok": true, ...} describes every
page: its route from page_routing.py (#132), the text in reading order, the
areas that need recognition, review warnings and a preview image in SCRATCH.
{"ok": false, "code": ..., "message": ...} refuses the file, with exit status 2.

Bounds. The file type comes from the first bytes, never from the name. Size,
page count, page size and pixel limits are checked before any page is read.
This process and the Poppler tools it starts run under soft limits on memory,
CPU time and the size of files they write, and every Poppler call has its own
timeout. The web module kills the job at its timeout or when the user cancels:
SIGTERM makes this process stop the tool it is waiting for, then SIGKILL
follows. An audit hook refuses every socket, so nothing here can send a
document anywhere. Standard library and Poppler only.

Recognition. No recognizer is approved yet (#131), so scanned pages, image
areas without a text layer and photos are reported as needing recognition and
are left out of the draft. --recognizer names a local process that speaks
#131's worker protocol: it prints {"ready": true, ...} once loaded, then answers
each {"image": "/path.png"} line with {"tex": ...} or {"error": ...}. Only an
approved recognizer belongs there.
"""

import argparse
import json
import os
from pathlib import Path
import resource
import selectors
import signal
import subprocess
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parent))
import page_routing  # noqa: E402  (the #132 router, beside this file)

MIB = 1024 * 1024
PNG_SIGNATURE = b'\x89PNG\r\n\x1a\n'
# JPEG start-of-frame markers carry the image size; C4, C8 and CC are other segments
JPEG_FRAMES = {0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF}


class Refusal(Exception):
    """The upload is refused; code tells the web module which message to show."""

    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


# --------------------------------------------------------------------------
# Isolation


def forbid_network():
    """Refuse every socket in this process. Audit hooks cannot be removed once added."""

    def hook(event, _args):
        if event.startswith('socket.'):
            raise PermissionError(f'the conversion worker may not use the network ({event})')

    sys.addaudithook(hook)


def limit_resources(memory_mb, cpu_seconds, file_mb):
    """Soft limits for this process and the Poppler tools it starts, which inherit them.

    Only the soft limits are set, so that a recognizer can be given its own (see Recognizer).
    """
    for limit, value in ((resource.RLIMIT_AS, memory_mb * MIB), (resource.RLIMIT_CPU, cpu_seconds),
                         (resource.RLIMIT_FSIZE, file_mb * MIB), (resource.RLIMIT_CORE, 0)):
        _, hard = resource.getrlimit(limit)
        if hard != resource.RLIM_INFINITY:
            value = min(value, hard)
        resource.setrlimit(limit, (value, hard))
    try:
        os.nice(10)  # leave the CPU to the editor and compiles first
    except OSError:
        pass


def stop_on_sigterm():
    """Turn SIGTERM into SystemExit.

    page_routing.run() kills the process group of the tool it is waiting for on any exception,
    so a cancelled or timed-out job leaves no Poppler process behind.
    """

    def handler(signum, _frame):
        raise SystemExit(128 + signum)

    signal.signal(signal.SIGTERM, handler)


# --------------------------------------------------------------------------
# File type and size


def sniff(path):
    """'pdf', 'png' or 'jpeg' from the first bytes, as the router checks for PDFs."""
    with open(path, 'rb') as handle:
        head = handle.read(1024)
    if b'%PDF-' in head:
        return 'pdf'
    if head.startswith(PNG_SIGNATURE):
        return 'png'
    if head.startswith(b'\xff\xd8\xff'):
        return 'jpeg'
    raise Refusal('unsupported-type', 'only PDF, PNG and JPEG files can be converted')


def image_size(data, kind):
    """Width and height from a PNG or JPEG header, without decoding the image."""
    if kind == 'png':
        if len(data) < 33 or data[12:16] != b'IHDR' or not data.rstrip(b'\x00').endswith(b'IEND\xaeB`\x82'):
            raise Refusal('malformed', 'the PNG file is damaged or incomplete')
        width, height = int.from_bytes(data[16:20], 'big'), int.from_bytes(data[20:24], 'big')
    else:
        width = height = None
        index = 2
        while index + 4 <= len(data):
            if data[index] != 0xFF:
                break
            marker = data[index + 1]
            if marker == 0xFF:  # fill byte
                index += 1
                continue
            if marker == 0x01 or 0xD0 <= marker <= 0xD8:  # markers without a length
                index += 2
                continue
            if marker in (0xD9, 0xDA):  # end of image or start of scan before any frame
                break
            length = int.from_bytes(data[index + 2:index + 4], 'big')
            if marker in JPEG_FRAMES and index + 9 <= len(data):
                height = int.from_bytes(data[index + 5:index + 7], 'big')
                width = int.from_bytes(data[index + 7:index + 9], 'big')
                break
            index += 2 + length
        if width is None or b'\xff\xd9' not in data[-4096:]:
            raise Refusal('malformed', 'the JPEG file is damaged or incomplete')
    if not width or not height:
        raise Refusal('malformed', f'the {kind.upper()} file has no image size')
    return width, height


# --------------------------------------------------------------------------
# Recognizer


class Recognizer:
    """A persistent local recognizer process that speaks #131's worker protocol.

    It runs in its own process group with its own memory limit, no network
    variables and SCRATCH as its home and working directory. It is stopped when
    this process finishes, fails or is cancelled.
    """

    def __init__(self, argv, scratch, timeout, ready_timeout, memory_mb):
        self.argv, self.scratch, self.timeout, self.ready_timeout = argv, scratch, timeout, ready_timeout
        self.memory_mb, self.process, self.buffer, self.details = memory_mb, None, b'', {}
        self.failure = None

    def __enter__(self):
        """Start the recognizer. If it does not start, every region fails with the reason; text still converts."""
        try:
            self.start()
        except Exception as error:
            self.stop()
            self.failure = f'the recognizer did not start: {error}'
            self.details = {'failed': self.failure}
        except BaseException:
            self.stop()
            raise
        return self

    def start(self):
        memory = self.memory_mb * MIB

        def limits():
            _, hard = resource.getrlimit(resource.RLIMIT_AS)
            resource.setrlimit(resource.RLIMIT_AS, (memory if hard == resource.RLIM_INFINITY else min(memory, hard), hard))

        env = {'PATH': os.environ.get('PATH', '/usr/bin:/bin'), 'HOME': str(self.scratch), 'TMPDIR': str(self.scratch),
               'LANG': 'C.UTF-8', 'OMP_NUM_THREADS': os.environ.get('OMP_NUM_THREADS', '2')}
        self.process = subprocess.Popen(self.argv, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                        cwd=self.scratch, env=env, start_new_session=True, preexec_fn=limits)
        self.selector = selectors.DefaultSelector()
        self.selector.register(self.process.stdout, selectors.EVENT_READ)
        message = self.receive(self.ready_timeout)
        if message.get('ready') is not True:
            raise RuntimeError('the recognizer did not report ready')
        self.details = {key: value for key, value in message.items() if key != 'ready' and isinstance(value, (str, int, float))}

    def receive(self, timeout):
        deadline = time.monotonic() + timeout
        while b'\n' not in self.buffer:
            remaining = deadline - time.monotonic()
            if remaining <= 0 or not self.selector.select(remaining):
                raise TimeoutError(f'the recognizer gave no answer within {timeout:g} s')
            chunk = os.read(self.process.stdout.fileno(), 65536)
            if not chunk:
                raise RuntimeError(f'the recognizer exited with status {self.process.wait()}')
            self.buffer += chunk
            if len(self.buffer) > MIB:
                raise RuntimeError('the recognizer sent an answer over 1 MiB')
        line, _, self.buffer = self.buffer.partition(b'\n')
        try:
            return json.loads(line)
        except ValueError:
            raise RuntimeError('the recognizer sent something that is not JSON') from None

    def recognise(self, image):
        """{'status': 'recognised', 'tex': ...} or {'status': 'failed', 'error': ...}. A timeout ends the recognizer."""
        if self.process is None:
            return {'status': 'failed', 'error': self.failure or 'the recognizer stopped after an earlier error'}
        try:
            self.process.stdin.write(json.dumps({'image': str(image)}).encode() + b'\n')
            self.process.stdin.flush()
            reply = self.receive(self.timeout)
        except (OSError, RuntimeError, TimeoutError) as error:
            self.stop()
            return {'status': 'failed', 'error': str(error)}
        if isinstance(reply.get('tex'), str):
            return {'status': 'recognised', 'tex': reply['tex']}
        return {'status': 'failed', 'error': str(reply.get('error', 'no tex in the answer'))[:300]}

    def stop(self):
        if self.process is not None:
            try:
                os.killpg(self.process.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            self.process.wait()
            if getattr(self, 'selector', None) is not None:
                self.selector.close()
            for stream in (self.process.stdin, self.process.stdout):
                try:
                    stream.close()
                except OSError:
                    pass
            self.process = None

    def __exit__(self, *_exc):
        self.stop()


class NoRecognizer:
    details = None

    def __enter__(self):
        return self

    def __exit__(self, *_exc):
        pass

    def recognise(self, _image):
        return {'status': 'unavailable'}


# --------------------------------------------------------------------------
# Converting


def png_size(path):
    header = Path(path).read_bytes()[:24]
    return int.from_bytes(header[16:20], 'big'), int.from_bytes(header[20:24], 'big')


def preview(pdf, page, directory, longest_side):
    """Render one page as a PNG whose longest side is longest_side pixels, for the review screen."""
    stem = directory / f'page-{page}'
    page_routing.run(['pdftoppm', '-png', '-scale-to', str(longest_side), '-f', str(page), '-l', str(page),
                      '-singlefile', str(pdf), str(stem)])
    width, height = png_size(stem.with_suffix('.png'))
    return {'file': stem.with_suffix('.png').name, 'width': width, 'height': height}


def convert_pdf(path, scratch, args, recognizer):
    page_routing.MAX_BYTES = args.max_bytes
    page_routing.MAX_IMAGE_PIXELS = args.max_pixels
    areas = scratch / 'areas' if args.recognizer else None
    try:
        routed = page_routing.route(path, max_pages=args.max_pages, raster_dir=areas)
    except page_routing.RouteError as error:
        code = {'unreadable': 'malformed', 'no-pages': 'malformed', 'not-pdf': 'unsupported-type'}.get(error.code, error.code)
        raise Refusal(code, str(error)) from None
    previews = scratch / 'previews'
    previews.mkdir()
    pages = []
    with recognizer:
        for result in routed['results']:
            regions = {region['id']: region for region in result['ocrRegions']}
            parts = []
            for part in result['parts']:
                if 'ocr' in part:
                    region = regions[part['ocr']]
                    entry = {'ocr': part['ocr'], 'box': part['box'], 'whole': region['whole']}
                    image = areas / region['file'] if areas is not None and 'file' in region else None
                    entry.update(recognizer.recognise(image) if image else {'status': 'unavailable'})
                    parts.append(entry)
                else:
                    parts.append({'text': part['text'], 'box': part['box']})
            pages.append({
                'page': result['page'], 'route': result['route'], 'textLayer': result['textLayer'],
                'size': result['size'], 'rotation': result['rotation'], 'parts': parts,
                'leftOut': [item['text'] for item in result['leftOut']], 'warnings': result['warnings'],
                'quality': result['quality'], 'preview': preview(path, result['page'], previews, args.preview_pixels),
            })
    return {'kind': 'pdf', 'poppler': routed['poppler'], 'recognizer': recognizer.details, 'pages': pages}


def convert_image(path, kind, args, recognizer):
    data = path.read_bytes()
    width, height = image_size(data, kind)
    if width * height > args.max_pixels:
        raise Refusal('too-many-pixels', f'the image has {width} x {height} = {width * height} pixels, over the '
                      f'{args.max_pixels} pixel limit')
    with recognizer:
        part = {'ocr': 1, 'box': [0, 0, width, height], 'whole': True}
        part.update(recognizer.recognise(path))
    page = {'page': 1, 'route': 'photo', 'textLayer': 'none', 'size': [width, height], 'rotation': 0,
            'parts': [part], 'leftOut': [], 'warnings': [], 'quality': {},
            'preview': {'file': None, 'width': width, 'height': height}}
    return {'kind': 'image', 'format': kind, 'recognizer': recognizer.details, 'pages': [page]}


def convert(args):
    path, scratch = Path(args.input), Path(args.scratch)
    size = path.stat().st_size
    if size > args.max_bytes:
        raise Refusal('too-large', f'the file is {size} bytes, over the {args.max_bytes} byte limit')
    if size == 0:
        raise Refusal('malformed', 'the file is empty')
    kind = sniff(path)
    if args.recognizer:
        recognizer = Recognizer(json.loads(args.recognizer), scratch, args.recognizer_timeout,
                                args.recognizer_ready_timeout, args.recognizer_memory_mb)
    else:
        recognizer = NoRecognizer()
    if kind == 'pdf':
        return convert_pdf(path, scratch, args, recognizer)
    return convert_image(path, kind, args, recognizer)


def parser():
    options = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    options.add_argument('input')
    options.add_argument('scratch', help='the job\'s own directory, deleted by the caller afterwards')
    options.add_argument('--max-bytes', type=int, default=page_routing.MAX_BYTES)
    options.add_argument('--max-pages', type=int, default=page_routing.MAX_PAGES)
    options.add_argument('--max-pixels', type=int, default=page_routing.MAX_IMAGE_PIXELS,
                         help='pixels in a photo, or in all the images of a PDF together')
    options.add_argument('--preview-pixels', type=int, default=1100, help='longest side of a page preview')
    options.add_argument('--memory-mb', type=int, default=1024, help='address space of this process and Poppler')
    options.add_argument('--cpu-seconds', type=int, default=300)
    options.add_argument('--file-mb', type=int, default=256, help='largest file this process or Poppler may write')
    options.add_argument('--recognizer', help='JSON list: the command line of a recognizer process (#131 protocol)')
    options.add_argument('--recognizer-timeout', type=float, default=30, help='seconds for one image')
    options.add_argument('--recognizer-ready-timeout', type=float, default=120, help='seconds to load the model')
    options.add_argument('--recognizer-memory-mb', type=int, default=4096)
    return options


def main(argv=None):
    args = parser().parse_args(argv)
    forbid_network()
    stop_on_sigterm()
    limit_resources(args.memory_mb, args.cpu_seconds, args.file_mb)
    try:
        result = {'ok': True, **convert(args)}
    except Refusal as refusal:
        print(json.dumps({'ok': False, 'code': refusal.code, 'message': str(refusal)}))
        return 2
    except MemoryError:
        print(json.dumps({'ok': False, 'code': 'memory', 'message': f'the file needs more than {args.memory_mb} MiB'}))
        return 2
    print(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    sys.exit(main())
