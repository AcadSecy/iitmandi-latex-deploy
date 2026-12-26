#!/usr/bin/env python3
"""PDF to LaTeX worker: read one PDF or photo and describe it for a LaTeX draft.

It runs only inside the container that CLSI makes for each file
(services/clsi/app/js/PdfToLatexSandbox.js): no network, nothing mounted, an
unprivileged user, a read-only root, and limits on memory, CPU, processes, time
and output. That container is what keeps a hostile file away from everything
else. The limits here only make a difficult file end with a clear message.

    python3 -I -B convert.py --input-bytes N [--max-pages N] ... < FILE

The file comes in on standard input. Standard output is a series of frames,
each one line of JSON, followed by "bytes" bytes of data where that is given:

    {"type": "progress", "step": "reading", "done": 3, "total": 20}
    {"type": "preview", "page": 3, "width": 778, "height": 1100, "bytes": 81234}
    {"type": "result", "bytes": 5678}

The data of the result is JSON. {"ok": true, ...} lists the blocks of each page
(see layout.py), notes on what to check, and what could not be read.
{"ok": false, "code": ..., "message": ...} refuses the file.

Text comes from the PDF's own characters (glyphs.py) or, for scans, photos and
Devanagari, whose text layer is seldom in reading order, from Tesseract
(ocr.py). Formulas become LaTeX only when typesetting that LaTeX gives the same
picture (verify.py).
"""

import argparse
import json
import os
from pathlib import Path
import re
import resource
import signal
import subprocess
import sys
import threading
import time

sys.path.insert(0, str(Path(__file__).resolve().parent))
import page_routing  # noqa: E402  (page limits and ink detection, from #132)

MIB = 1024 * 1024
PNG_SIGNATURE = b'\x89PNG\r\n\x1a\n'
# JPEG start-of-frame markers carry the image size; C4, C8 and CC are other segments
JPEG_FRAMES = {0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF}
MAX_IMAGE_PIXELS = 120_000_000  # one image; an A3 page at 600 dpi is 70 million
MAX_GLYPHS = 900_000  # all pages; later pages are shown as pictures
PAGE_SECONDS = 25  # reading the characters of one page
TOOL_SECONDS = 30  # one run of a Poppler tool
OCR_SECONDS = 60  # one page
HANDWRITING_SECONDS = 90  # one page
OCR_MAX_PIXELS = 12_000_000
PREVIEW_PIXELS = 1100
FINISH_SECONDS = 8  # kept back at the end for building the result
SURE_PAGE = 82  # confidence (0 to 100) below which a page may stand on its head
DEVANAGARI_SHARE = 0.12


class Refusal(Exception):
    """The upload is refused; code tells the web module which message to show."""

    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


class TooSlow(Exception):
    """One step took longer than it may."""


def log_trouble():
    """One line on standard error for whoever runs the server. It says nothing about what the file holds."""
    kind, _, trace = sys.exc_info()
    while trace and trace.tb_next:
        trace = trace.tb_next
    where = f'{Path(trace.tb_frame.f_code.co_filename).name}:{trace.tb_lineno}' if trace else '?'
    print(f'{kind.__name__} at {where}', file=sys.stderr)


# --------------------------------------------------------------------------
# Bounds


def limit_resources(memory_mb, file_mb=256):
    """Limits for this process and the tools it starts, below the container's own."""
    for limit, value in ((resource.RLIMIT_AS, memory_mb * MIB), (resource.RLIMIT_FSIZE, file_mb * MIB), (resource.RLIMIT_CORE, 0)):
        _, hard = resource.getrlimit(limit)
        if hard != resource.RLIM_INFINITY:
            value = min(value, hard)
        resource.setrlimit(limit, (value, hard))
    sys.setrecursionlimit(2000)


def memory_limit_mb():
    """The container's memory limit, or 1024 outside one."""
    for path in ('/sys/fs/cgroup/memory.max', '/sys/fs/cgroup/memory/memory.limit_in_bytes'):
        try:
            value = int(Path(path).read_text())
        except (OSError, ValueError):
            continue
        if value < 1 << 45:
            return value // MIB
    return 1024


class Clock:
    """The time left for the whole file."""

    def __init__(self, seconds):
        self.end = time.monotonic() + seconds

    def left(self):
        return self.end - time.monotonic() - FINISH_SECONDS

    def allow(self, seconds):
        """At most this many seconds for one step; raises TooSlow when the time is up."""
        left = self.left()
        if left < 1:
            raise TooSlow('no time left')
        return min(seconds, left)


class alarm:
    """Interrupt Python code that runs too long, such as pdfminer in a loop.

    A thread keeps the time, since the container's seccomp profile has no
    interval timers. The signal reaches the main thread between two bytecodes.
    """

    def __init__(self, seconds):
        self.seconds = seconds
        self.done = threading.Event()
        self.active = False

    def __enter__(self):
        def stop(_signal, _frame):
            if self.active:
                raise TooSlow('took too long')

        self.previous = signal.signal(signal.SIGUSR1, stop)
        self.active = True
        target = threading.get_ident()

        def wait():
            if not self.done.wait(self.seconds):
                signal.pthread_kill(target, signal.SIGUSR1)

        threading.Thread(target=wait, daemon=True).start()

    def __exit__(self, *_exc):
        self.active = False
        self.done.set()


def watch(output, seconds):
    """Last resort: end the process with a clear answer when even the steps' own limits did not."""

    def wait():
        time.sleep(seconds)
        output.result({'ok': False, 'code': 'timeout', 'message': f'not finished after {seconds:.0f} s'}, wait=False)
        os._exit(3)

    threading.Thread(target=wait, daemon=True).start()


def run(args, timeout=TOOL_SECONDS, stdin=None):
    """Run one tool and return what it prints. Its errors become a RouteError or TooSlow."""
    name = Path(args[0]).name
    try:
        done = subprocess.run(args, stdin=stdin or subprocess.DEVNULL, capture_output=True, timeout=timeout, check=False)
    except subprocess.TimeoutExpired:
        raise TooSlow(f'{name} took longer than {timeout:.0f} s') from None
    if done.returncode:
        detail = (done.stderr.decode('utf-8', 'replace').strip().splitlines() or [''])[-1][:300]
        code = 'encrypted' if 'password' in detail.lower() else 'memory' if done.returncode == -9 else 'unreadable'
        raise page_routing.RouteError(f'{name} exited {done.returncode}: {detail}', code)
    return done.stdout


page_routing.run = run  # its own starts a session for each tool, which the container's seccomp profile refuses


# --------------------------------------------------------------------------
# Input and output


class Output:
    def __init__(self, stream):
        self.stream = stream
        self.lock = threading.Lock()
        self.finished = False

    def frame(self, header, data=None):
        with self.lock:
            if self.finished:
                return
            self.write(header, data)

    def write(self, header, data):
        if data is not None:
            header = {**header, 'bytes': len(data)}
        self.stream.write(json.dumps(header).encode() + b'\n')
        if data is not None:
            self.stream.write(data)
        self.stream.flush()

    def progress(self, step, done, total):
        self.frame({'type': 'progress', 'step': step, 'done': done, 'total': total})

    def result(self, result, wait=True):
        if not self.lock.acquire(timeout=-1 if wait else 2):
            return
        try:
            if not self.finished:
                self.write({'type': 'result'}, json.dumps(result, ensure_ascii=False).encode('utf-8', 'replace'))
                self.finished = True
        finally:
            self.lock.release()


def receive(stream, count, path):
    """Copy exactly count bytes of standard input to path."""
    left = count
    with open(path, 'wb') as target:
        while left:
            chunk = stream.read(min(left, MIB))
            if not chunk:
                raise Refusal('malformed', 'the file did not arrive whole')
            target.write(chunk)
            left -= len(chunk)


def sniff(path):
    """'pdf', 'png' or 'jpeg' from the first bytes, never from the name."""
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
# Reading pages


class Languages:
    """Which language Tesseract reads. A page that reads badly as English is tried as Hindi with English."""

    def __init__(self):
        self.current = 'eng'

    def order(self, hint):
        if hint:
            return [hint]
        return [self.current, *(name for name in ('eng', 'hin+eng') if name != self.current)]


class WayBack:
    """From the straightened picture that a page was read from to the original page."""

    def __init__(self, straight, points):
        self.straight = straight
        height, width = straight.text.shape
        pixels = straight.size
        self.photo = points is None
        self.points = points or (595.0, 595.0 * pixels[1] / pixels[0])
        if self.photo:
            self.scale = min(width, height) / 595.0  # pixels for each point
        else:
            corner = straight.matrix @ [width / 2, height / 2, 1.0]
            ahead = straight.matrix @ [width / 2 + 100, height / 2, 1.0]
            corner, ahead = corner / corner[2], ahead / ahead[2]
            step = float(((ahead - corner) ** 2).sum() ** 0.5) / 100
            self.scale = pixels[0] / self.points[0] / max(step, 1e-3)
        self.is_plain = straight.turn == 0 and abs(straight.matrix[0, 1]) + abs(straight.matrix[1, 0]) < 1e-9

    def box(self, box):
        shares = self.straight.back([value * self.scale for value in box])
        return [round(share * side, 1) for share, side in zip(shares, (*self.points, *self.points))]


class Converter:
    def __init__(self, args, output, clock, work):
        self.args, self.output, self.clock, self.work = args, output, clock, work
        self.languages = Languages()
        self.notes = {}  # page number: [(code, details)]
        self.shown = set()  # pages that Poppler could draw, or had no time to

    def note(self, page, code, **details):
        self.notes.setdefault(page, []).append({'code': code, **details})

    # -- scans

    def raster(self, source, number, width, height):
        """A grey picture of a page of a PDF."""
        import ocr
        dpi = min(ocr.DPI, 72 * (OCR_MAX_PIXELS / max(1, width * height)) ** 0.5)
        stem = self.work / 'scan'
        run(['pdftoppm', '-r', f'{dpi:.2f}', '-gray', '-cropbox', '-f', str(number), '-l', str(number), '-singlefile', str(source), str(stem)],
            self.clock.allow(TOOL_SECONDS))
        return stem.with_suffix('.pgm')

    def recognise(self, path, hint=None):
        """(confidence, words) of a picture in the language that fits best."""
        import ocr
        best = None
        for language in self.languages.order(hint):
            output = run(['tesseract', str(path), 'stdout', '-l', language, '--oem', '1', '--psm', '3', '--dpi', '300', 'tsv'],
                         self.clock.allow(OCR_SECONDS))
            words = ocr.read_tsv(output)
            score = ocr.confidence(words)
            if best is None or score > best[0] + 4 and len(words) > 0.5 * len(best[1]):
                best = (score, words, language)
            if score > 78 and len(words) > 3:
                break
        self.languages.current = best[2]
        return best[0], best[1]

    def upright(self, straight, path, score, words, hint):
        """Turn a page that stands on its head or lies on its side, if it is then read better."""
        import picture
        try:
            answer = run(['tesseract', str(path), 'stdout', '--psm', '0'], self.clock.allow(OCR_SECONDS)).decode('utf-8', 'replace')
        except page_routing.RouteError:
            answer = ''  # too few characters to tell
        degrees = re.search(r'Rotate: (\d+)', answer)
        quarters = [4 - int(degrees.group(1)) // 90] if degrees and degrees.group(1) != '0' else []
        for quarter in quarters or [2]:
            other = straight.turned(quarter)
            picture.save(other.text, path)
            other_score, other_words = self.recognise(path, hint)
            if other_score > score + 5 and sum(len(w.text) for w in other_words) > 0.5 * sum(len(w.text) for w in words):
                return other, other_score, other_words
        return straight, score, words

    def scan(self, path, number, points, hint=None, original=None):
        """Read a page from its picture: (Page, areas shown as pictures, handwritten blocks, way back).

        The first is None when no printed text could be read, and the third
        when it is not handwriting that could be read either. points is the
        size of the page in points, or None for a photo, which is taken to be A4.
        """
        import ocr
        import picture
        straight = picture.straighten(path)
        if picture.is_empty(straight):
            return None, [], None, WayBack(straight, points)
        clean = self.work / 'clean.pgm'
        picture.save(straight.text, clean)
        try:
            score, words = self.recognise(clean, hint)
            if score < SURE_PAGE or len(words) < 4:
                straight, score, words = self.upright(straight, clean, score, words, hint)
        finally:
            clean.unlink(missing_ok=True)
        height, width = straight.text.shape
        way_back = WayBack(straight, points)
        scale = way_back.scale

        def by_hand():
            if original is not None and self.usable(original):
                return None, [], None, way_back
            picture.save(straight.grey, clean)
            try:
                return None, [], self.handwriting(clean, number, width / scale, height / scale), way_back
            finally:
                clean.unlink(missing_ok=True)

        if len(words) < 3 or score < ocr.UNSURE_PAGE:
            return by_hand()
        if original is not None and hint and way_back.is_plain and not any(g.font.legacy for g in original.glyphs):
            ocr.correct(words, original, scale)
        pixels = (width, height, bytearray(straight.text.tobytes()))
        page, unsure = ocr.to_page(words, pixels, number, width / scale, height / scale, scale)
        letters = sum(len(g.c) for g in page.glyphs)
        if letters < 0.35 * sum(len(w.text) for w in words):
            return by_hand()  # most of it is guesswork, as with handwriting
        small = shrink(pixels, max(1, round(scale * 72 / 100)))
        rough = small[0] / (width / scale)
        page.rules = ocr.find_rules(small, rough)
        covered = [{'box': (w.x0 / scale, w.y0 / scale, w.x1 / scale, w.y1 / scale)} for w in words]
        _, areas = page_routing.uncovered_ink(small, covered, rough)
        import layout
        gutter = layout.find_gutter([layout.Atom([g]) for g in page.glyphs], page.width)
        unsure, areas = ocr.join_unsure(page, unsure, [area['box'] for area in areas], gutter)
        for box in areas:
            if box[2] - box[0] > 24 and box[3] - box[1] > 24 and not (box[2] - box[0] > 0.93 * page.width and box[3] - box[1] > 0.93 * page.height):
                page.images.append(box)
        return page, unsure, None, way_back

    # -- handwriting

    def handwriting(self, path, number, width, height):
        """The blocks of a handwritten page, from the optional reader handwriting.py, or None.

        path is a grey picture of the page, straightened, width and height its size in points.
        """
        try:
            import handwriting
        except ImportError:
            return None
        try:
            seconds = self.clock.allow(HANDWRITING_SECONDS)
            with alarm(seconds):
                blocks = handwriting.read(str(path), width=width, height=height, seconds=seconds, threads=self.args.threads)
        except MemoryError:
            raise
        except Exception:  # TooSlow included
            return None
        if blocks:
            self.note(number, 'handwriting')
        return blocks or None

    # -- the whole file

    def pdf(self, path):
        import glyphs
        import layout
        page_routing.MAX_BYTES = 1 << 40  # the size was checked before the upload was taken
        page_routing.MAX_PAGE_SIDE = 4000  # points; an A0 poster is 3370 high
        try:
            pages, _ = page_routing.document_info(path, self.args.max_pages)
            self.check_images(path, pages)
        except page_routing.RouteError as error:
            code = {'unreadable': 'malformed', 'no-pages': 'malformed', 'not-pdf': 'unsupported-type'}.get(error.code, error.code)
            raise Refusal(code, str(error)) from None
        sizes = self.page_sizes(path, pages)
        document = layout.Document()
        reader, total, results = None, 0, []
        try:
            with alarm(self.clock.allow(PAGE_SECONDS)):
                reader = glyphs.Reader(path)
        except (Exception, RecursionError):
            pass  # every page is read from its picture
        for number in range(1, pages + 1):
            self.output.progress('reading', number - 1, pages)
            page = None
            if reader is not None and total < MAX_GLYPHS:
                try:
                    with alarm(self.clock.allow(PAGE_SECONDS)):
                        page = reader.next()
                except MemoryError:
                    raise
                except (Exception, RecursionError):
                    page = None
                    reader = self.reopen(glyphs, path, number)
            if page is not None:
                total += len(page.glyphs)
            size = sizes.get(number, (0, 0))
            size = size if min(size) > 1 else (595.0, 842.0)
            if page is not None and min(page.width, page.height) < 1:
                page = None
            results.append(self.page(path, number, page, document, size))
        self.output.progress('reading', pages, pages)
        self.previews(path, pages)
        return self.finish('pdf', document, results)

    def reopen(self, glyphs, path, number):
        """Go on after a page that pdfminer could not read."""
        try:
            with alarm(self.clock.allow(PAGE_SECONDS)):
                reader = glyphs.Reader(path)
                for _ in range(number):
                    next(reader.pages)
                    reader.number += 1
                return reader
        except (Exception, RecursionError):
            return None

    def check_images(self, path, pages):
        """Refuse images that would take a very long time or much memory to decode."""
        listing = run(['pdfimages', '-list', '-f', '1', '-l', str(pages), str(path)]).decode('utf-8', 'replace')
        total = 0
        for line in listing.splitlines()[2:]:
            fields = line.split()
            if len(fields) >= 14 and fields[3].isdigit() and fields[4].isdigit():
                pixels = int(fields[3]) * int(fields[4])
                total += pixels
                if pixels > MAX_IMAGE_PIXELS or total > self.args.max_pixels:
                    raise page_routing.RouteError(f'the images hold over {total} pixels', 'too-many-pixels')

    def page_sizes(self, path, pages):
        """The size of each page as it is shown, from Poppler, for pages that pdfminer cannot read."""
        text = run(['pdfinfo', '-f', '1', '-l', str(pages), str(path)]).decode('utf-8', 'replace')
        sizes = {int(n): (float(w), float(h)) for n, w, h in re.findall(r'Page\s+(\d+) size:\s+([\d.e+]+) x ([\d.e+]+)', text)}
        for number, angle in re.findall(r'Page\s+(\d+) rot:\s+(-?\d+)', text):
            if int(angle) % 180 and int(number) in sizes:
                sizes[int(number)] = sizes[int(number)][::-1]
        return sizes

    def page(self, path, number, page, document, size):
        """Read one page into the document. Returns how it was read."""
        width, height = (page.width, page.height) if page else size
        way, hint = self.choose(page)
        unsure, written, way_back = [], None, None
        if way == 'ocr':
            scanned = picture = None
            try:
                picture = self.raster(path, number, width, height)
                scanned, unsure, written, way_back = self.scan(picture, number, (width, height), hint, page)
            except TooSlow:
                self.note(number, 'no-time')
            except MemoryError:
                raise
            except Exception:
                log_trouble()
            finally:
                if picture is not None:
                    picture.unlink(missing_ok=True)
            if scanned is not None:
                images = page.images if page else []
                page = scanned
                if way_back.is_plain:
                    page.images += [box for box in images if (box[2] - box[0]) * (box[3] - box[1]) < 0.5 * width * height]
                self.note(number, 'recognised')
            elif page is not None and self.usable(page):
                way_back = None
                way = 'text'  # the text layer is better than nothing
                self.note(number, 'poor-text-layer')
            else:
                way = 'handwriting' if written else 'picture'
        if way == 'blank':
            self.note(number, 'blank-page')
        if way in ('picture', 'blank', 'handwriting'):
            import glyphs
            page = glyphs.Page(number, width, height, 0)
            if way == 'picture':
                self.note(number, 'page-as-picture')
        if page.truncated:
            self.note(number, 'too-detailed')
        if page.sideways > 20 and way == 'text':
            self.note(number, 'sideways-text', count=page.sideways)
        try:
            with alarm(self.clock.allow(PAGE_SECONDS)):
                entry = document.add(page, recognised=way == 'ocr')
        except MemoryError:
            raise
        except Exception:
            log_trouble()
            import glyphs
            way, unsure, way_back = 'picture', [], None
            self.note(number, 'page-as-picture')
            entry = document.add(glyphs.Page(number, width, height, 0))
        entry['unsure'], entry['way_back'] = unsure, way_back
        return {'page': number, 'route': way, 'size': [round(width, 2), round(height, 2)], 'written': written}

    @staticmethod
    def usable(page):
        letters = [g for g in page.glyphs if g.c != ' ']
        return len(letters) > 20 and page.unmapped < 0.3 * len(letters)

    def choose(self, page):
        """('text' | 'ocr' | 'blank', language for Tesseract)."""
        if page is None:
            return 'ocr', None
        letters = [g for g in page.glyphs if g.c != ' ']
        page_area = max(1.0, page.width * page.height)
        covered = max(((b[2] - b[0]) * (b[3] - b[1]) for b in page.images), default=0) / page_area
        if not letters and not page.hidden and not page.images and not page.shapes and not page.frames and not page.sideways:
            return ('blank', None) if len(page.rules) < 3 else ('ocr', None)
        if len(letters) < 15 and (covered > 0.2 or page.hidden or page.sideways > 15 or len(page.shapes) > 60):
            return 'ocr', None
        if page.hidden > len(letters) and covered > 0.5:
            return 'ocr', None
        if letters:
            indic = sum(1 for g in letters if '\u0900' <= g.c[0] <= '\u097f') / len(letters)
            legacy = sum(1 for g in letters if g.font.legacy) / len(letters)
            if indic > DEVANAGARI_SHARE or legacy > 0.2:
                return 'ocr', 'hin+eng'
            if page.unmapped > 0.15 * len(letters) or page.sideways > 1.5 * len(letters):
                return 'ocr', None
        return 'text', None

    def previews(self, path, pages):
        """Pictures of the pages for the review screen."""
        side = PREVIEW_PIXELS if pages <= 20 else 900
        for first in range(1, pages + 1, 5):
            self.output.progress('previews', first - 1, pages)
            last = min(pages, first + 4)
            try:
                run(['pdftoppm', '-png', '-cropbox', '-scale-to', str(side), '-f', str(first), '-l', str(last), str(path), str(self.work / 'preview')],
                    self.clock.allow(TOOL_SECONDS))
            except TooSlow:
                self.shown.update(range(first, last + 1))  # not known to be damaged
            except page_routing.RouteError as error:
                if error.code == 'tool-timeout':
                    self.shown.update(range(first, last + 1))
            for picture in sorted(self.work.glob('preview-*.png')):
                data = picture.read_bytes()
                picture.unlink()
                number = int(picture.stem.rsplit('-', 1)[1])
                if len(data) > 24 and data.startswith(PNG_SIGNATURE):
                    self.shown.add(number)
                    self.output.frame({'type': 'preview', 'page': number, 'width': int.from_bytes(data[16:20], 'big'),
                                       'height': int.from_bytes(data[20:24], 'big')}, data)

    def photo(self, path, kind):
        """A photo is one page as wide as A4."""
        import layout
        data = path.read_bytes()
        width, height = image_size(data, kind)
        if width * height > min(MAX_IMAGE_PIXELS, self.args.max_pixels):
            raise Refusal('too-many-pixels', f'the image has {width} x {height} pixels')
        self.output.progress('reading', 0, 1)
        points = 595.0, 595.0 * height / width
        document = layout.Document()
        import glyphs
        page, unsure, way, written, way_back = None, [], 'ocr', None, None
        try:
            page, unsure, written, way_back = self.scan(path, 1, None)
        except MemoryError:
            raise
        except Exception:
            log_trouble()
        if page is not None:
            self.note(1, 'recognised')
        else:
            page, way, unsure = glyphs.Page(1, *points, 0), 'handwriting' if written else 'picture', []
            if not written:
                self.note(1, 'page-as-picture')
        entry = document.add(page, recognised=True)
        entry['unsure'], entry['way_back'] = unsure, way_back
        return {**self.finish('image', document, [{'page': 1, 'route': way, 'size': [round(value, 2) for value in points], 'written': written}], kind), 'format': kind}

    # -- formulas

    def check_formulas(self, results, equations):
        """Mark the formulas whose LaTeX gives the original back."""
        import verify
        inline = [run for result in results for block in result['blocks'] for runs in all_runs(block) for run in runs if 'source' in run]
        displayed = [(block, index) for _, block in equations if block['tex'] for index in range(len(block['tex']))]
        entries = [(block['tex'][index], r'\displaystyle', *block['source'][index]) for block, index in displayed]
        entries += [(run['m'], r'\textstyle', *run['source']) for run in inline]
        confirmed = []
        if entries and self.clock.left() > 3:
            self.output.progress('formulas', 0, len(entries))
            try:
                with alarm(self.clock.allow(90)):
                    confirmed = verify.confirm(entries, self.work, self.clock.allow(60))
            except TooSlow:
                confirmed = []
        confirmed += [False] * (len(entries) - len(confirmed))
        for (block, _), good in zip(displayed, confirmed):
            block['verified'] = block.get('verified', True) and good
        for run, good in zip(inline, confirmed[len(displayed):]):
            run['ok'] = good
            del run['source']
        for _, block in equations:
            block.pop('source', None)

    def check_writing(self, pages):
        """Keep only formulas read from handwriting that can be typeset at all."""
        import verify
        inline = [run for blocks in pages for block in blocks for runs in all_runs(block) for run in runs if 'm' in run]
        displayed = [block for blocks in pages for block in blocks if block.get('tex')]
        formulas = [run['m'] for run in inline] + [tex for block in displayed for tex in block['tex']]
        try:
            good = verify.compiles(formulas, self.work, self.clock.allow(60)) if formulas else []
        except TooSlow:
            good = [False] * len(formulas)
        for run, fine in zip(inline, good):
            if not fine:
                del run['m']
                run['lost'] = 1
            else:
                run['ok'] = True  # the note on the page says to check all of it
        at = len(inline)
        for block in displayed:
            block['verified'] = all(good[at:at + len(block['tex'])])
            at += len(block['tex'])

    def check_pictures(self, kind, results):
        """Find pages that cannot be shown in the draft: TeX is stricter about damaged files than Poppler."""
        import verify
        wanted = []
        for result in results:
            blocks = result['blocks']
            if kind == 'pdf' and result['route'] == 'picture' and result['page'] not in self.shown:
                result['route'], result['blocks'] = 'blank', []
                self.notes[result['page']] = [{'code': 'damaged-page'}]
            elif any(b['type'] in ('figure', 'picture') or b['type'] == 'table' and not b.get('rows') or b['type'] == 'equation' and not b.get('verified')
                     or any('cut' in run for runs in all_runs(b) for run in runs) for b in blocks):
                wanted.append(result['page'])
        if not wanted:
            return
        try:
            good = verify.can_show(self.work / 'input', kind, wanted, self.work, self.clock.allow(TOOL_SECONDS))
        except TooSlow:
            return
        for result in results:
            if result['page'] in wanted and result['page'] not in good:
                result['hidden'] = 1
                self.note(result['page'], 'cannot-show')

    # -- the answer

    def finish(self, kind, document, results, suffix='pdf'):
        import layout
        equations = []
        self.check_writing([result['written'] for result in results if result.get('written')])
        for index, result in enumerate(results):
            entry = document.pages[index]
            number = result['page']
            written = result.pop('written', None)
            if result['route'] == 'handwriting':
                result['blocks'] = written
            elif result['route'] == 'picture':
                result['blocks'] = [{'type': 'picture', 'box': [0, 0, *result['size']], 'whole': 1}]
            else:
                builder = layout.PageBlocks(document, entry, index)
                try:
                    with alarm(max(2, self.clock.left())):
                        result['blocks'] = builder.build()
                        layout.add_pictures(result['blocks'], entry)
                except MemoryError:
                    raise
                except Exception:
                    log_trouble()
                    result['blocks'] = [{'type': 'picture', 'box': [0, 0, *result['size']], 'whole': 1}]
                    self.note(number, 'page-as-picture')
                    builder.left_out = []
                for block in result['blocks']:
                    if block['type'] == 'equation':
                        layout.finish_equation(block, entry['page'])
                        equations.append((number, block))
                    elif block['type'] == 'code':
                        layout.finish_code(block)
                if builder.left_out:
                    self.note(number, 'left-out', text='; '.join(builder.left_out)[:200])
                if builder.unsure_rules:
                    self.note(number, 'check-underscores', count=builder.unsure_rules)
                if builder.unsure_headings:
                    self.note(number, 'check-headings', count=builder.unsure_headings)
                if builder.unsure_captions:
                    self.note(number, 'check-captions', count=builder.unsure_captions)
                if entry['columns'] == 2:
                    self.note(number, 'columns')
            way_back = entry.get('way_back')
            if way_back:
                for block in result['blocks']:
                    for key in ('box', 'area'):
                        if block.get(key) and not block.get('whole'):
                            block[key] = way_back.box(block[key])
                    for runs in all_runs(block):
                        for run in runs:
                            if 'cut' in run:
                                run['cut'] = way_back.box(run['cut'])
                result['size'] = [round(value, 2) for value in way_back.points]
                result['turn'] = way_back.straight.turn
                if way_back.straight.turn:
                    self.note(number, 'turned')
            result['columns'] = entry['columns']
            entry['rows'] = []
        self.check_formulas(results, equations)
        self.check_pictures(suffix, results)
        result = {'ok': True, 'kind': kind, 'body': document.body_size(), 'pages': results}
        for page in results:
            page['notes'] = self.notes.get(page['page'], [])
        return result


def all_runs(block):
    """Every list of runs in a block."""
    for key in ('runs', 'caption'):
        if block.get(key):
            yield block[key]
    for row in block.get('rows') or []:
        yield from row


def shrink(raster, factor):
    """Every factor-th pixel of every factor-th row, keeping dark ones."""
    width, height, pixels = raster
    if factor <= 1:
        return raster
    rows = []
    for y in range(0, height - factor + 1, factor):
        best = None
        for dy in range(factor):
            row = bytes(pixels[(y + dy) * width:(y + dy + 1) * width])
            for dx in range(factor):
                part = row[dx::factor][:width // factor]
                best = part if best is None else bytes(map(min, best, part))
        rows.append(best)
    return width // factor, len(rows), bytearray(b''.join(rows))


def convert(args, output, stream):
    clock = Clock(args.seconds)
    work = Path(args.work)
    path = work / 'input'
    receive(stream, args.input_bytes, path)
    kind = sniff(path)
    converter = Converter(args, output, clock, work)
    return converter.pdf(path) if kind == 'pdf' else converter.photo(path, kind)


def parser():
    options = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    options.add_argument('--input-bytes', type=int, required=True)
    options.add_argument('--work', default='.', help='an empty directory for temporary files')
    options.add_argument('--max-pages', type=int, default=50)
    options.add_argument('--max-pixels', type=int, default=500_000_000, help='pixels of all images together')
    options.add_argument('--seconds', type=int, default=300, help='for the whole file')
    options.add_argument('--threads', type=int, default=1)
    return options


def main(argv=None, stdin=None, stdout=None):
    args = parser().parse_args(argv)
    output = Output(stdout or sys.stdout.buffer)
    memory = memory_limit_mb()
    limit_resources(max(400, int(memory * 0.75)))
    os.environ['OMP_THREAD_LIMIT'] = str(args.threads)
    watch(output, args.seconds)
    try:
        result = convert(args, output, stdin or sys.stdin.buffer)
    except Refusal as refusal:
        result = {'ok': False, 'code': refusal.code, 'message': str(refusal)}
    except TooSlow as error:
        result = {'ok': False, 'code': 'timeout', 'message': str(error)}
    except page_routing.RouteError as error:
        result = {'ok': False, 'code': 'memory' if error.code == 'memory' else 'malformed', 'message': str(error)}
    except MemoryError:
        result = {'ok': False, 'code': 'memory', 'message': f'the file needs more than {memory} MiB'}
    except Exception as error:
        log_trouble()
        result = {'ok': False, 'code': 'unexpected', 'message': type(error).__name__}
    output.result(result)
    return 0 if result['ok'] else 2


if __name__ == '__main__':
    sys.exit(main())
