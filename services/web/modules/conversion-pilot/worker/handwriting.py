"""Reads a page of handwritten notes in English: lines of text, formulas inside them and on their own.

convert.py calls read() for pages that Tesseract cannot make sense of. Everything runs on the CPU
inside the sealed container, from files the image already holds (/opt/handwriting, put there by
modules/handwriting-input/recognizer/install.sh):

- PP-OCRv6 small, detection and recognition (Apache-2.0), finds the lines and reads their letters
- wordfreq's English list (CC BY-SA 4.0) corrects a word when its shape allows a commoner one
- InkTeX v4-Mini (CC BY-NC-SA 4.0) reads the formulas

About one word in five and one formula in four is still wrong, so a line that is mostly unsure is
shown as a picture, and the draft asks the user to check the rest.
"""
import gzip
import os
import re
import sys
import time
from pathlib import Path

HOME = Path(os.environ.get('HANDWRITING_HOME', '/opt/handwriting'))
sys.path[:0] = [str(Path(__file__).resolve().parents[2] / 'handwriting-input/recognizer'), str(HOME / 'lib')]

import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402

import ink_reader  # noqa: E402
import picture_reader  # noqa: E402

PAGE_SIDE = 1280  # the detector sees a page this many pixels long
STEEPEST = 0.35  # radians a line may slope
# How much a commoner word is preferred (its log10 frequency counts this much), and the log10
# frequency given to a word that is not in the list
PREFER, UNLISTED, RAREST = 1.2, -10.0, -6.7
SURE_WORD, SURE_FORMULA = 0.7, 0.5
SPELLING = {'leq': 'le', 'geq': 'ge', 'rightarrow': 'to', 'Longleftrightarrow': 'Leftrightarrow', 'varnothing': 'emptyset', 'vert': 'mid',
            'lvert': 'mid', 'rvert': 'mid', 'Vert': 'parallel', 'bot': 'perp', 'ast': '*', 'lbrack': '[', 'rbrack': ']', 'dag': 'dagger',
            'textrm': 'mathrm', 'textbf': 'mathbf', 'longmapsto': 'mapsto', 'varpropto': 'propto'}


# ---------------------------------------------------------------- finding the lines

def session(path, threads):
    import onnxruntime as ort
    options = ort.SessionOptions()
    options.intra_op_num_threads, options.inter_op_num_threads = threads, 1
    options.enable_cpu_mem_arena = False
    return ort.InferenceSession(str(path), options, providers=['CPUExecutionProvider'])


def blobs(mask):
    """The connected parts of a mask, each as rows of (y, start, end)."""
    parent, runs, before = [], [], []

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for y, row in enumerate(mask):
        change = np.diff(np.concatenate([[0], row.view(np.int8), [0]]))
        now, first = [], 0
        for start, end in zip(np.flatnonzero(change == 1), np.flatnonzero(change == -1)):
            i = len(parent)
            parent.append(i)
            runs.append((y, start, end))
            now.append((start, end, i))
            while first < len(before) and before[first][1] < start:
                first += 1
            for above in before[first:]:
                if above[0] > end:
                    break
                parent[find(above[2])] = find(i)
        before = now
    parts = {}
    for i, run in enumerate(runs):
        parts.setdefault(find(i), []).append(run)
    return [np.array(part) for part in parts.values()]


class Line:
    """A strip of the page along one written line, which may slope."""

    def __init__(self, xs, ys, grow=1.6):
        self.middle = np.array([xs.mean(), ys.mean()])
        at = np.stack([xs, ys]) - self.middle[:, None]
        (xx, xy), (_, yy) = at @ at.T
        slope = 0.5 * np.arctan2(2 * xy, xx - yy)
        if abs(slope) > STEEPEST or np.ptp(xs) < 2 * np.ptp(ys):
            slope = 0.0
        self.along = np.array([np.cos(slope), np.sin(slope)])
        self.down = np.array([-self.along[1], self.along[0]])
        a, b = self.along @ at, self.down @ at
        # The detector marks the middle of the writing; grow the strip to hold all of it
        long, tall = np.ptp(a) + 1, np.ptp(b) + 1
        more = grow * long * tall / (2 * (long + tall))
        self.span, self.rise = (a.min() - more, a.max() + more), (b.min() - more, b.max() + more)

    @property
    def height(self):
        return self.rise[1] - self.rise[0]

    def box(self, start=0.0, end=1.0):
        """The upright box around the strip, or around the part from `start` to `end` of its length."""
        a = self.span[0] + np.array([start, end]) * (self.span[1] - self.span[0])
        corners = [self.middle + self.along * p + self.down * q for p in a for q in self.rise]
        return [*np.min(corners, axis=0), *np.max(corners, axis=0)]

    def cut(self, page, height=None, start=0.0, end=1.0):
        """The strip, or a part of its length, as a level grey picture."""
        wide = (end - start) * (self.span[1] - self.span[0])
        scale = height / self.height if height else 1.0
        size = max(8, round(wide * scale)), height or max(8, round(self.height))
        corner = self.middle + self.along * (self.span[0] + start * (self.span[1] - self.span[0])) + self.down * self.rise[0]
        step, picture = 1 / scale, page
        if step >= 2:
            picture = page.reduce(int(step))
            corner, step = corner / int(step), step / int(step)
        return np.asarray(picture.transform(size, Image.Transform.AFFINE, (
            self.along[0] * step, self.down[0] * step, corner[0], self.along[1] * step, self.down[1] * step, corner[1]),
            Image.Resampling.BICUBIC, fillcolor=page.paper))


def find_lines(page, detector):
    shrink = min(1.0, PAGE_SIDE / max(page.size))
    size = [max(32, round(side * shrink / 32) * 32) for side in page.size]
    x = np.asarray(page.resize(size, Image.Resampling.BILINEAR), np.float32) / 127.5 - 1
    chance = detector.run(None, {detector.get_inputs()[0].name: np.repeat(x[None, None], 3, axis=1)})[0][0, 0]
    mask = chance > 0.3
    mask[1:] |= mask[:-1].copy()
    mask[:, 1:] |= mask[:, :-1].copy()
    lines = []
    for part in blobs(mask):
        wide = part[:, 2] - part[:, 1]
        if wide.sum() < 30 or sum(chance[y, a:b].sum() for y, a, b in part) < 0.5 * wide.sum():
            continue
        xs = np.concatenate([np.arange(a, b) for _, a, b in part]) * page.size[0] / size[0]
        lines.append(Line(xs, np.repeat(part[:, 0], wide) * page.size[1] / size[1]))
    return lines


# ---------------------------------------------------------------- reading words

def word_list(path):
    """{word: log10 frequency} from wordfreq's file: a msgpack list whose place n holds the words of -n/100."""
    data, words, at, place = gzip.open(path).read(), {}, 0, -1

    def head():
        nonlocal at
        code = data[at]
        at += 1
        for low, high, kind in ((0x80, 0x90, 'map'), (0x90, 0xa0, 'list'), (0xa0, 0xc0, 'text')):
            if low <= code < high:
                return kind, code - low
        if code < 0x80:
            return 'number', code
        kind, size = {0xd9: ('text', 1), 0xda: ('text', 2), 0xdc: ('list', 2), 0xdd: ('list', 4), 0xde: ('map', 2)}[code]
        at += size
        return kind, int.from_bytes(data[at - size:at], 'big')

    head()
    for _ in range(2 * head()[1]):  # what the file says about itself
        kind, size = head()
        at += size if kind == 'text' else 0
    while at < len(data):
        place += 1
        for _ in range(head()[1]):
            size = head()[1]
            word = data[at:at + size].decode()
            at += size
            if -place / 100 >= RAREST and re.fullmatch(r"[a-z]{2,}('[a-z]+)?|[ai]", word):
                words[word] = -place / 100
    return words


class Words:
    """Reads the words of one line."""

    def __init__(self, home, threads):
        self.model = session(home / 'text/PP-OCRv6_rec_small.onnx', threads)
        self.symbols = ['', *self.model.get_modelmeta().custom_metadata_map['character'].splitlines(), ' ']
        self.places = {symbol: i for i, symbol in enumerate(self.symbols) if len(symbol) == 1}
        # Only what an English page holds, or the nearest Chinese character would win now and then
        self.kept = np.array([0] + [i for i, s in enumerate(self.symbols) if len(s) == 1 and ' ' <= s <= '~'])
        self.common = word_list(home / 'text/large_en.msgpack.gz')
        lengths = {}
        for word in self.common:
            lengths.setdefault(len(word), []).append(word)
        self.sorted = {n: (words, np.array([list(w.encode()) for w in words], np.uint8)) for n, words in lengths.items()}

    def near(self, word, most):
        """The listed words at most `most` letters away from `word`."""
        found = []
        for n in range(max(1, len(word) - most), len(word) + most + 1):
            words, letters = self.sorted.get(n, ([], None))
            if not words:
                continue
            before = np.repeat(np.arange(n + 1, dtype=np.int8)[None], len(words), axis=0)
            for i, letter in enumerate(word.encode()):
                now = np.empty_like(before)
                now[:, 0] = i + 1
                changed = before[:, :-1] + (letters != letter)
                for j in range(n):
                    now[:, j + 1] = np.minimum(np.minimum(changed[:, j], before[:, j + 1] + 1), now[:, j] + 1)
                before = now
            found += [words[k] for k in np.flatnonzero(before[:, -1] <= most)]
        return found

    def fit(self, logs, words):
        """How well each word fits the columns `logs`: the log probability of all ways to spell it there."""
        spelled = [[self.places[c] for c in word] for word in words]
        states = np.zeros((len(words), 2 * max(map(len, spelled)) + 1), int)
        for row, places in zip(states, spelled):
            row[1:2 * len(places):2] = places
        ends, rows = np.array([2 * len(places) for places in spelled]), np.arange(len(words))
        skip = np.zeros(states.shape, bool)
        skip[:, 3::2] = states[:, 3::2] != states[:, 1:-2:2]
        total = np.full(states.shape, -1e9)
        total[:, :2] = logs[0][states[:, :2]]
        for column in logs[1:]:
            new = total.copy()
            new[:, 1:] = np.logaddexp(new[:, 1:], total[:, :-1])
            new[:, 2:] = np.logaddexp(new[:, 2:], np.where(skip[:, 2:], total[:, :-2], -1e9))
            total = new + column[states]
        return np.logaddexp(total[rows, ends], total[rows, ends - 1])

    def better(self, word, logs):
        """The likeliest word for these columns, and how sure that is."""
        low = word.lower()
        options = {word: self.common.get(low, UNLISTED)}
        for other in self.near(low, 1 if len(low) < 3 else 2 if len(low) < 8 else 3):
            options.setdefault(other.capitalize() if word[0].isupper() else other, self.common[other])
        names = list(options)
        chances = self.fit(logs, names) + PREFER * np.log(10) * np.array(list(options.values()))
        best = int(np.argmax(chances))
        return names[best], float(1 / np.exp(chances - chances[best]).sum())

    def read(self, strip):
        """The words in a strip 48 pixels high: [(text, sureness 0 to 1, start, end, after a space)].

        start and end are shares of the strip's length.
        """
        x = np.asarray(strip, np.float32) / 127.5 - 1
        chance = self.model.run(None, {self.model.get_inputs()[0].name: np.repeat(x[None, None], 3, axis=1)})[0][0]
        picks, columns = self.kept[np.argmax(chance[:, self.kept], axis=1)], len(chance)
        logs = np.log(np.maximum(chance, 1e-8))
        logs[:, 0] = np.logaddexp(logs[:, 0], logs[:, self.places[' ']])
        words, last, spaced = [[]], 0, {0}
        for column, pick in enumerate(picks):
            if pick and pick != last:
                if self.symbols[pick] in ' -' and words[-1]:
                    words.append([])
                if self.symbols[pick] == ' ':
                    spaced.add(len(words) - 1)
                else:
                    words[-1].append([self.symbols[pick], column, column + 1, chance[column, pick]])
                if self.symbols[pick] == '-':
                    words.append([])
            elif pick and words[-1]:
                words[-1][-1][2] = column + 1
            last = pick
        words = words if words[-1] else words[:-1]
        found = []
        for k, word in enumerate(words):
            text, sure = ''.join(letter[0] for letter in word), float(np.mean([letter[3] for letter in word]))
            parts = re.fullmatch(r"([^A-Za-z]*)([A-Za-z][A-Za-z']*[A-Za-z])([^A-Za-z]*)", text)
            if parts and not parts[2].isupper():
                first, end = parts.span(2)
                start = word[first - 1][2] if first else words[k - 1][-1][2] if k else 0
                stop = word[end][1] if end < len(word) else words[k + 1][0][1] if k + 1 < len(words) else columns
                if stop - start > 1:
                    middle, sure = self.better(parts[2], logs[start:stop])
                    text = parts[1] + middle + parts[3]
            found.append((text, sure, word[0][1] / columns, word[-1][2] / columns, k in spaced))
        return found


# ---------------------------------------------------------------- words or formula

def spoken(words):
    return ''.join(' ' * (word[4] and k > 0) + word[0] for k, word in enumerate(words))


def is_formula(text):
    """Whether what the word reader made of a few signs calls for the formula reader."""
    if re.fullmatch(r"\W*(\(?[ivx0-9]{1,3}[).]|&|([A-Za-z][.-]){1,3}[A-Za-z]?\.?)\W*", text):
        return False  # a number at the start of a line, an "and", or i.e. and its like
    return re.search(r'[0-9=+<>^/|]|(?<![A-Za-z])[A-Za-z](?![A-Za-z])', text) is not None


def is_word(text, common):
    core = re.sub(r"[^a-z']", '', text.lower())
    return len(core) > 1 and core in common and (text.isupper() or not re.search('[a-z][A-Z]', text)) and re.fullmatch(r"[(\['\"]*[A-Za-z']+[)\]'\".,:;!?]*", text) is not None or text in ('a', 'A', 'I')


def allowed(latex):
    """The formula with the commands a draft may hold, or None. DraftText.mjs has the last word."""
    latex = re.sub(r'\\([A-Za-z]+)', lambda m: '\\' + SPELLING[m[1]] if SPELLING.get(m[1], '').isalpha() else SPELLING.get(m[1], m[0]), latex)
    return None if re.search(r'[^\x20-\x7e]|[$%#~"@]|\\(mbox|not|stackrel|cal|bf)\b', latex) else latex


def rows_of(latex):
    """One string for each line of working."""
    block = re.fullmatch(r'\\begin\{aligned\}(.*)\\end\{aligned\}', latex)
    return [row.replace('&', '').strip() for row in re.split(r'\\\\', block[1])] if block else [latex]


class Page:
    """Holds the picture as Line.cut and find_lines need it."""

    def __init__(self, path):
        with Image.open(path) as opened:
            self.picture = opened.convert('L')
        self.size, self.paper = self.picture.size, int(np.median(np.asarray(self.picture.reduce(4))))
        self.resize, self.reduce = self.picture.resize, self.picture.reduce
        self.transform = self.picture.transform


def runs_of(line, words, page, reader, common):
    """The runs of a line of text. What is not a word between them is read again, as a formula."""
    runs, k = [], 0
    while k < len(words):
        end = k
        while end < len(words) and not is_word(words[end][0], common):
            end += 1
        text, latex = spoken(words[k:end]), None
        if re.fullmatch('[A-Za-z]', text) and words[k][1] >= SURE_WORD:
            latex = text
        elif is_formula(text):
            margin = 0.3 * line.height / (line.span[1] - line.span[0])
            start = max(words[k][2] - margin, words[k - 1][3] if k else 0)
            stop = min(words[end - 1][3] + margin, words[end][2] if end < len(words) else 1)
            found = reader.picture(line.cut(page, start=start, end=stop), seconds=2)
            latex = allowed(found['latex']) if found['confidence'] >= SURE_FORMULA and 'begin' not in found['latex'] else None
        space = ' ' if runs and words[k][4] else ''
        if latex:
            if space:
                runs.append({'t': space})
            runs.append({'m': latex, 't': text})
            k = end
        else:
            end = max(end, k + 1)
            runs.append({'t': space + spoken(words[k:end])})
            k = end
    out = []
    for run in runs:
        if out and 'm' not in run and 'm' not in out[-1]:
            out[-1]['t'] += run['t']
        else:
            out.append(run)
    return out


def read(path, width, height, seconds, threads):
    """Blocks of one handwritten page, or None when it cannot be read (see the module's own notes)."""
    until = time.monotonic() + 0.9 * seconds
    page = Page(path)
    lines = find_lines(page, session(HOME / 'text/PP-OCRv6_det_small.onnx', threads))
    if not lines:
        return None
    reader, words = picture_reader.PictureReader(HOME / 'model', threads), Words(HOME, threads)
    reader.widest = 1024  # to stay inside the container's memory
    points = np.array([width / page.size[0], height / page.size[1]] * 2)
    typical = float(np.median([line.height for line in lines]))
    found = []
    for line in lines:
        said = words.read(line.cut(page, 48))
        known = [text for text, chance, *_ in said if chance >= SURE_WORD and is_word(text, words.common)]
        sure, one = len(known), sum(map(len, known)) > 2 and 2 * len(known) >= len(said) and not is_formula(spoken(said))
        plain = sum(len(re.sub('[^A-Za-z]', '', text)) > 1 for text, *_ in said)
        kind = 'text' if sure >= 2 and sure >= 0.5 * plain or one else 'other'
        found.append({'line': line, 'words': said, 'kind': kind, 'box': line.box()})
    blocks = []
    for item in in_order(found + with_all_ink(found, page, typical), typical):
        if time.monotonic() > until:
            item['kind'] = 'late'
        box = [round(float(v), 1) for v in np.clip(item['box'], 0, [*page.size] * 2) * points]
        if item['kind'] == 'drawing':
            blocks.append({'type': 'figure', 'box': box})
            continue
        if item['kind'] == 'text':
            blocks.append({'type': 'paragraph', 'box': box, 'runs': runs_of(item['line'], item['words'], page, reader, words.common)})
            continue
        if item['kind'] == 'other':
            x0, y0, x1, y1 = (int(v) for v in np.clip(item['box'], 0, [*page.size] * 2))
            formula = reader.picture(np.asarray(page.picture.crop((x0, y0, x1, y1))), seconds=5)
            rows = [allowed(row) for row in rows_of(formula['latex'])]
            if formula['confidence'] >= SURE_FORMULA and all(rows):
                blocks.append({'type': 'equation', 'box': box, 'tex': rows})
                continue
        blocks.append({'type': 'picture', 'box': box})
    return joined(blocks) if any(block['type'] in ('paragraph', 'equation') for block in blocks) else None


def joined(blocks):
    """The blocks with lines that run on to the next one joined into paragraphs."""
    texts = [block['box'] for block in blocks if block['type'] == 'paragraph']
    if not texts:
        return blocks
    left, right = min(box[0] for box in texts), max(box[2] for box in texts)
    out, last = [], None
    for block in blocks:
        box = block['box']
        if block['type'] == 'paragraph':
            begins = re.match(r'\W*([ivx0-9]{1,3}|[a-z])[).]', block['runs'][0]['t'])
            runs_on = last and last[2] > left + 0.8 * (right - left) and box[1] - last[3] < 0.5 * (last[3] - last[1])
            if runs_on and not begins:
                before = out[-1]
                before['runs'] += [{'t': ' '}, *block['runs']]
                before['box'] = [min(before['box'][0], box[0]), before['box'][1], max(before['box'][2], box[2]), box[3]]
            else:
                out.append(block)
            last = box
        else:
            out.append(block)
            last = None
    return out


def union(a, b):
    return [min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3])]


def with_all_ink(found, page, typical, step=4):
    """Grow the boxes that are no text to all the ink that touches them, and return what no line holds: drawings."""
    dark = np.asarray(page.picture.reduce(step)) < page.paper - 50
    left, flat = [], []  # flat ones may be ruled lines, so they start no drawing
    for part in blobs(dark):
        box = [step * v for v in (part[:, 1].min(), part[:, 0].min(), part[:, 2].max(), part[:, 0].max() + 1)]
        wide, high = box[2] - box[0], box[3] - box[1]
        if wide > 0.6 * page.size[0] and high < typical or max(wide, high) < 0.3 * typical:
            continue  # a ruled line, or a speck
        middle = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
        if any(item['kind'] == 'text' and item['box'][0] <= middle[0] <= item['box'][2] and item['box'][1] <= middle[1] <= item['box'][3]
               for item in found):
            continue
        touched = [item for item in found if item['kind'] == 'other' and high < 4 * typical and box[0] < item['box'][2] and box[2] > item['box'][0]
                   and box[1] < item['box'][3] and box[3] > item['box'][1]]
        for item in touched[:1]:
            item['box'] = union(item['box'], box)
        if not touched:
            (flat if wide > typical and high < 0.4 * typical else left).append(box)
    drawings = []
    for box in sorted(left, key=lambda b: b[1]):
        near = next((d for d in drawings if box[0] - d[2] < typical and d[0] - box[2] < typical and box[1] - d[3] < typical), None)
        if near:
            near[:] = union(near, box)
        else:
            drawings.append(box)
    for box in flat:
        for drawing in drawings:
            if box[2] - box[0] < 1.5 * (drawing[2] - drawing[0]) and box[0] < drawing[2] and box[2] > drawing[0] and drawing[1] < box[3] and box[1] < drawing[3]:
                drawing[:] = union(drawing, box)
    return [{'kind': 'drawing', 'box': box} for box in drawings if max(box[2] - box[0], box[3] - box[1]) > 1.5 * typical]


def in_order(found, typical):
    """The lines from top to bottom, with neighbouring lines that are no text joined: a formula may be several lines high."""
    found = sorted(found, key=lambda item: item['box'][1] + item['box'][3])
    out = []
    for item in found:
        box = item['box']
        if item['kind'] == 'other':
            for other in out[-3:]:
                a = other['box']
                gap = max(box[1] - a[3], a[1] - box[3])
                beside = min(box[2], a[2]) - max(box[0], a[0]) > -1.5 * typical
                if other['kind'] == 'other' and gap < 0.15 * typical and beside:
                    other['box'] = union(a, box)
                    break
            else:
                out.append(item)
            continue
        out.append(item)
    # Pieces of one written line read from left to right
    out.sort(key=lambda item: (item['box'][1] + item['box'][3]) / 2)
    ordered = []
    for item in out:
        middle = (item['box'][1] + item['box'][3]) / 2
        if ordered and middle - ordered[-1][0] < 0.35 * typical:
            ordered[-1][1].append(item)
        else:
            ordered.append([middle, [item]])
    return [item for _, row in ordered for item in sorted(row, key=lambda i: i['box'][0])]
