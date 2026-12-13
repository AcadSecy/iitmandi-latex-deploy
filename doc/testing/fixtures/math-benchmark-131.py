#!/usr/bin/env python3
"""Benchmark cropped formula recognition on synthetic crops (issue #131).

Subcommands:
  crops       Render the built-in synthetic formulas with TeX Live into PNG crops and a manifest.
  run         Run one recogniser over a manifest. Record exact and normalised TeX matches, an
              optional rendered comparison, cold and warm latency and sampled CPU and RAM.
  serve-stub  A stub recogniser that speaks the worker protocol, to test the subprocess path.
  strokes     POST each case of a stroke fixture (handwriting-106/cases.json, issue #106) to a
              handwriting recogniser URL and report the match rate per category and device.

Standard library only. `crops` and `run --render` need pdflatex and pdftoppm. The tesseract
baseline needs the tesseract binary with English data. No recogniser here downloads anything.
"""

import argparse
import importlib
import importlib.util
import json
import math
import os
import platform
import re
import resource
import selectors
import shlex
import shutil
import signal
import statistics
import struct
import subprocess
import sys
import threading
import time
import urllib.request
from datetime import datetime, timezone
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory


# Synthetic formulas only. Each tuple is (id, category, TeX as typed by a person).
FORMULAS = (
    ('energy', 'inline', r'E = mc^2'),
    ('pythagoras', 'scripts', r'x^2 + y^2 = z^2'),
    ('indices', 'scripts', r'a_{i,j}^{(k)} = b_i c_j'),
    ('quadratic', 'fraction', r'x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}'),
    ('continued', 'fraction', r'\frac{1}{1 + \frac{1}{x}}'),
    ('sum', 'large-operator', r'\sum_{k=1}^{n} k = \frac{n(n+1)}{2}'),
    ('gaussian', 'large-operator', r'\int_0^\infty e^{-x^2}\,dx = \frac{\sqrt{\pi}}{2}'),
    ('limit', 'large-operator', r'\lim_{x \to 0} \frac{\sin x}{x} = 1'),
    ('greek', 'symbols', r'\alpha + \beta \leq \gamma \cdot \delta'),
    ('accents', 'symbols', r'\hat{\theta} = \bar{x} + \vec{v}'),
    ('delimiters', 'delimiters', r'\left( \frac{a}{b} \right)^2 = \left| z \right|'),
    ('matrix', 'matrix', r'A = \begin{pmatrix} a & b \\ c & d \end{pmatrix}'),
    ('cases', 'matrix', r'f(x) = \begin{cases} x & x \geq 0 \\ -x & x < 0 \end{cases}'),
    ('aligned', 'multiline', r'\begin{aligned} a &= b + c \\ d &= e - f \end{aligned}'),
    ('bayes', 'text', r'P(A \mid B) = \frac{P(B \mid A)\,P(A)}{P(B)} \text{ if } P(B) > 0'),
)
DEFAULT_DPI = (300, 150, 100)
DEFAULT_ROTATION = (3,)  # degrees, rendered at ROTATION_DPI to imitate a slightly skewed photo crop
ROTATION_DPI = 150

TEMPLATE = (
    '\\documentclass[border=6pt]{standalone}\n'
    '\\usepackage{amsmath,amssymb,graphicx}\n'
    '\\begin{document}\n'
    '@OPEN@$\\displaystyle @FORMULA@$@CLOSE@\n'
    '\\end{document}\n'
)
# Recogniser output is untrusted. Never let it read or write files or run programs.
TEX_ENV = {'openin_any': 'p', 'openout_any': 'p', 'shell_escape': 'f'}
UNSAFE = re.compile(
    r'\^\^|\\(?:input|include|openin|openout|read|write|immediate|catcode|def|edef|gdef|xdef|let|'
    r'futurelet|newcommand|renewcommand|providecommand|csname|special|directlua|latelua|'
    r'usepackage|RequirePackage|documentclass|end\s*\{\s*document|includegraphics|jobname|'
    r'pdf[a-z]*|everyjob|everymath|everydisplay|scantokens|expandafter|uppercase|lowercase)(?![A-Za-z])'
)

MIB = 1024 * 1024
PAGE = os.sysconf('SC_PAGE_SIZE')
TICKS = os.sysconf('SC_CLK_TCK')


# ---------------------------------------------------------------- TeX normalisation and scoring

TOKEN = re.compile(
    r'\\(?:text|textrm|textit|textbf|textnormal|mbox)\s*\{[^{}]*\}'
    r'|\\(?:begin|end)\s*\{[A-Za-z*]+\}'
    r'|\\[A-Za-z]+\*?|\\.|\S',
    re.S,
)
SPACING = {
    r'\,', r'\;', r'\:', r'\!', r'\ ', r'\quad', r'\qquad', '~', r'\displaystyle', r'\textstyle',
    r'\limits', r'\nolimits', r'\nonumber', r'\notag',
}
SIZERS = {
    r'\left', r'\right', r'\middle', r'\big', r'\Big', r'\bigg', r'\Bigg', r'\bigl', r'\bigr',
    r'\Bigl', r'\Bigr', r'\biggl', r'\biggr', r'\Biggl', r'\Biggr',
}
SYNONYMS = {
    r'\dfrac': r'\frac', r'\tfrac': r'\frac', r'\le': r'\leq', r'\ge': r'\geq', r'\ne': r'\neq',
    r'\to': r'\rightarrow', r'\gets': r'\leftarrow', r'\lbrace': r'\{', r'\rbrace': r'\}',
    r'\vert': '|', r'\lvert': '|', r'\rvert': '|', r'\Vert': r'\|', r'\lVert': r'\|',
    r'\rVert': r'\|', r'\lbrack': '[', r'\rbrack': ']', r'\land': r'\wedge', r'\lor': r'\vee',
    r'\lnot': r'\neg',
}
OPERATORS = {
    'sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh',
    'tanh', 'log', 'ln', 'lg', 'exp', 'lim', 'liminf', 'limsup', 'max', 'min', 'sup', 'inf',
    'det', 'dim', 'ker', 'deg', 'gcd', 'arg', 'Pr', 'hom',
}


def strip_math(text):
    """Remove one or more outer math wrappers such as $...$, \\[...\\] or an equation environment."""
    text = text.strip()
    while True:
        for start, end in (('$$', '$$'), ('$', '$'), ('\\[', '\\]'), ('\\(', '\\)')):
            if len(text) >= len(start) + len(end) and text.startswith(start) and text.endswith(end):
                text = text[len(start):len(text) - len(end)].strip()
                break
        else:
            match = re.fullmatch(r'\\begin\{(equation\*?|displaymath|math)\}(.*)\\end\{\1\}', text, re.S)
            if not match:
                return text
            text = match.group(2).strip()


def tokenize(tex):
    tex = re.sub(r'(?<!\\)%[^\n]*', '', tex)
    tokens = []
    for token in TOKEN.findall(tex):
        if len(token) > 2 and token.endswith('}') and '{' in token:
            name, _, body = token.partition('{')
            token = name.strip() + '{' + re.sub(r'\s+', ' ', body)
        tokens.append(token)
    return tokens


def normalise(tex):
    """Token list that ignores spelling differences which do not change the typeset formula.

    It drops spacing and delimiter-sizing commands, maps synonyms, folds \\operatorname{sin}
    into \\sin and removes braces around a single token. It is deliberately lenient, so the
    rendered comparison remains the authoritative visual check when TeX Live is available.
    """
    tokens = tokenize(strip_math(tex))
    out = []
    index = 0
    while index < len(tokens):
        token = tokens[index]
        if token in SIZERS:
            index += 2 if index + 1 < len(tokens) and tokens[index + 1] == '.' else 1
            continue
        if token not in SPACING:
            out.append(SYNONYMS.get(token, token))
        index += 1
    folded = []
    index = 0
    while index < len(out):
        if out[index] in (r'\operatorname', r'\operatorname*') and index + 1 < len(out) and out[index + 1] == '{':
            end = out.index('}', index + 1) if '}' in out[index + 1:] else -1
            name = ''.join(out[index + 2:end]) if end > 0 else ''
            if name.isalpha():
                folded.append('\\' + name if name in OPERATORS else r'\operatorname{' + name + '}')
                index = end + 1
                continue
        folded.append(out[index])
        index += 1
    changed = True
    while changed:
        changed = False
        result = []
        index = 0
        while index < len(folded):
            if (folded[index] == '{' and index + 2 < len(folded) and folded[index + 2] == '}'
                    and folded[index + 1] not in ('{', '}')):
                result.append(folded[index + 1])
                index += 3
                changed = True
            else:
                result.append(folded[index])
                index += 1
        folded = result
    return folded


def levenshtein(reference, actual):
    previous = list(range(len(actual) + 1))
    for row, ref_token in enumerate(reference, 1):
        current = [row]
        for column, token in enumerate(actual, 1):
            current.append(min(current[-1] + 1, previous[column] + 1, previous[column - 1] + (ref_token != token)))
        previous = current
    return previous[-1]


def score(expected, predicted):
    reference, hypothesis = normalise(expected), normalise(predicted)
    edits = levenshtein(reference, hypothesis)
    return {
        'exact': predicted.strip() == expected.strip(),
        'normalised': reference == hypothesis,
        'token_edits': edits,
        'reference_tokens': len(reference),
        'token_error_rate': round(edits / max(len(reference), 1), 4),
    }


# ---------------------------------------------------------------- TeX Live rendering

def run_tool(args, timeout, cwd=None, env=None):
    """Run a command in its own process group, kill the group on timeout and return stdout."""
    with subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE, cwd=cwd, env=env,
                          start_new_session=True) as process:
        try:
            output, errors = process.communicate(timeout=timeout)
        except BaseException:
            os.killpg(process.pid, signal.SIGKILL)
            process.communicate()
            raise
    if process.returncode:
        detail = (errors or output).decode(errors='replace').strip()[-400:]
        raise RuntimeError(f'{Path(args[0]).name} exited {process.returncode}: {detail}')
    return output.decode(errors='replace')


def tool_version(args):
    try:
        result = subprocess.run(args, capture_output=True, text=True, timeout=30)
    except (OSError, subprocess.TimeoutExpired) as error:
        return f'unavailable ({error})'
    lines = (result.stdout or result.stderr).strip().splitlines()
    return lines[0] if lines else 'unknown'


def compile_formula(tex, directory, name, timeout, angle=None):
    source = directory / f'{name}.tex'
    wrapper = ('', '') if angle is None else (f'\\rotatebox{{{angle:g}}}{{', '}')
    source.write_text(TEMPLATE.replace('@OPEN@', wrapper[0]).replace('@CLOSE@', wrapper[1]).replace('@FORMULA@', tex))
    run_tool(['pdflatex', '-no-shell-escape', '-interaction=nonstopmode', '-halt-on-error', source.name],
             timeout, cwd=directory, env={**os.environ, **TEX_ENV})
    return directory / f'{name}.pdf'


def rasterise(pdf, base, dpi, png):
    args = ['pdftoppm', '-r', str(dpi), '-gray', '-singlefile', *(['-png'] if png else []), str(pdf), str(base)]
    run_tool(args, 60)
    return base.parent / (base.name + ('.png' if png else '.pgm'))  # not with_suffix: ids may contain dots


def png_size(path):
    header = path.read_bytes()[:24]
    if header[:8] != b'\x89PNG\r\n\x1a\n' or header[12:16] != b'IHDR':
        raise ValueError(f'{path} is not a PNG file')
    return struct.unpack('>II', header[16:24])


def read_pgm(path):
    data = path.read_bytes()
    fields, index = [], 0
    while len(fields) < 4:
        while data[index:index + 1].isspace():
            index += 1
        if data[index:index + 1] == b'#':
            while data[index:index + 1] not in (b'\n', b''):
                index += 1
            continue
        start = index
        while data[index:index + 1] and not data[index:index + 1].isspace():
            index += 1
        fields.append(data[start:index])
    magic, width, height, maxval = fields[0], int(fields[1]), int(fields[2]), int(fields[3])
    if magic != b'P5' or maxval > 255:
        raise ValueError(f'{path} is not an 8-bit binary PGM file')
    index += 1
    return width, height, data[index:index + width * height]


INK = bytes(1 if value < 128 else 0 for value in range(256))


def ink_rows(width, height, pixels):
    """Binarise a grey image and crop it to the bounding box of its ink."""
    rows = [pixels[y * width:(y + 1) * width].translate(INK) for y in range(height)]
    inked = [y for y, row in enumerate(rows) if 1 in row]
    if not inked:
        return ()
    left = min(rows[y].find(1) for y in inked)
    right = max(rows[y].rfind(1) for y in inked)
    return tuple(rows[y][left:right + 1] for y in range(inked[0], inked[-1] + 1))


def bitmap_difference(reference, actual):
    """Fraction of differing pixels when both ink boxes have the same size, otherwise None."""
    if not reference or not actual or len(reference) != len(actual) or len(reference[0]) != len(actual[0]):
        return None
    differing = sum(a != b for ref_row, row in zip(reference, actual) for a, b in zip(ref_row, row))
    return differing / (len(reference) * len(reference[0]))


class Renderer:
    """Typeset expected and predicted TeX the same way and compare the ink bitmaps."""

    def __init__(self, dpi=150, tolerance=0.0, timeout=30):
        missing = [tool for tool in ('pdflatex', 'pdftoppm') if not shutil.which(tool)]
        if missing:
            raise SystemExit(f'--render needs {", ".join(missing)} on PATH')
        self.dpi, self.tolerance, self.timeout = dpi, tolerance, timeout
        self.scratch = TemporaryDirectory(prefix='math-render-131-')
        self.cache = {}

    def bitmap(self, tex):
        if tex not in self.cache:
            if UNSAFE.search(tex):
                self.cache[tex] = ('rejected', None)
            else:
                name = f'f{len(self.cache)}'
                try:
                    pdf = compile_formula(tex, Path(self.scratch.name), name, self.timeout)
                    pgm = rasterise(pdf, Path(self.scratch.name) / name, self.dpi, png=False)
                    self.cache[tex] = ('ok', ink_rows(*read_pgm(pgm)))
                except (RuntimeError, subprocess.TimeoutExpired, ValueError):
                    self.cache[tex] = ('failed', None)
        return self.cache[tex]

    def compare(self, expected, predicted):
        status, reference = self.bitmap(strip_math(expected))
        if status != 'ok':
            raise RuntimeError(f'reference formula did not typeset: {expected}')
        predicted = strip_math(predicted)
        status, actual = self.bitmap(predicted) if predicted else ('empty', None)
        if status != 'ok':
            return {'compiles': False, 'render_match': False, 'render_status': status, 'ink_difference': None}
        difference = bitmap_difference(reference, actual)
        return {
            'compiles': True,
            'render_match': difference is not None and difference <= self.tolerance,
            'render_status': 'ok' if difference is not None else 'size differs',
            'ink_difference': None if difference is None else round(difference, 5),
        }

    def close(self):
        self.scratch.cleanup()


# ---------------------------------------------------------------- recognisers

class Recogniser:
    """Interface for a cropped-formula recogniser.

    load() is timed as the cold start and should load weights; recognise() receives the path of
    one PNG crop and returns TeX; describe() returns version, weights and licence details for
    the report; close() releases resources. Recognisers never see the expected TeX.
    """

    name = 'recogniser'

    def load(self):
        pass

    def recognise(self, image):
        raise NotImplementedError

    def describe(self):
        return {'name': self.name}

    def close(self):
        pass


RESPELLINGS = {r'\frac': r'\dfrac', r'\leq': r'\le', r'\geq': r'\ge', r'\to': r'\rightarrow'}


def respell(tex):
    """An equivalent spelling that typesets identically in display style.

    Tokens are spaced, single-character scripts are braced and a few commands are swapped for
    synonyms. \\frac becomes \\dfrac only outside braces: inside a fraction \\dfrac is larger.
    If none of that changes the text, an explicit \\displaystyle is prefixed.
    """
    out, depth = [], 0
    for token in tokenize(tex):
        if out and out[-1] in ('^', '_') and len(token) == 1 and token.isalnum():
            token = '{' + token + '}'
        depth += (token == '{') - (token == '}')
        out.append(token if token == r'\frac' and depth else RESPELLINGS.get(token, token))
    text = ' '.join(out)
    return text if text != tex.strip() else r'\displaystyle ' + text


def misspell(tex):
    """A different but valid formula: the last letter or digit is replaced, or + 1 appended."""
    tokens = tokenize(tex)
    for index in range(len(tokens) - 1, -1, -1):
        token = tokens[index]
        if len(token) == 1 and token.isdigit():
            tokens[index] = str((int(token) + 1) % 10)
            return ' '.join(tokens)
        if len(token) == 1 and token.isalpha():
            tokens[index] = 'q' if token != 'q' else 'w'
            return ' '.join(tokens)
    return ' '.join(tokens) + ' + 1'


class StubRecogniser(Recogniser):
    """Test double. It looks the answer up by image path, so it only exercises the harness."""

    name = 'stub'
    MODES = ('oracle', 'equivalent', 'wrong', 'empty', 'unbalanced')

    def __init__(self, truth, mode='mixed', delay='0', load_delay='0', ballast_mib='0'):
        if mode not in (*self.MODES, 'mixed'):
            raise SystemExit(f'stub mode must be one of {", ".join((*self.MODES, "mixed"))}')
        self.truth, self.mode = truth, mode
        self.order = {path: index for index, path in enumerate(truth)}
        self.delay, self.load_delay, self.ballast_mib = float(delay), float(load_delay), int(ballast_mib)
        self.ballast = None

    def load(self):
        time.sleep(self.load_delay)
        if self.ballast_mib:
            self.ballast = bytearray(b'\x01') * (self.ballast_mib * MIB)

    def recognise(self, image):
        time.sleep(self.delay)
        key = str(image)
        tex = self.truth[key]
        mode = self.MODES[self.order[key] % len(self.MODES)] if self.mode == 'mixed' else self.mode
        return {
            'oracle': lambda: tex,
            'equivalent': lambda: respell(tex),
            'wrong': lambda: misspell(tex),
            'empty': lambda: '',
            'unbalanced': lambda: '{' + tex,
        }[mode]()

    def describe(self):
        return {'name': self.name, 'mode': self.mode, 'delay_s': self.delay, 'load_delay_s': self.load_delay,
                'ballast_mib': self.ballast_mib, 'note': 'test double that reads the manifest answers'}


class TesseractRecogniser(Recogniser):
    """The plain OCR path measured in #71. It is not math-aware and returns Unicode text."""

    name = 'tesseract'

    def __init__(self, binary='tesseract', psm='7', lang='eng', threads='1', timeout='30'):
        self.binary, self.psm, self.lang, self.threads = binary, psm, lang, threads
        self.timeout = float(timeout)

    def recognise(self, image):
        text = run_tool([self.binary, str(image), 'stdout', '--psm', self.psm, '-l', self.lang],
                        self.timeout, env={**os.environ, 'OMP_THREAD_LIMIT': self.threads})
        return ' '.join(text.split())

    def describe(self):
        return {'name': self.name, 'version': tool_version([self.binary, '--version']), 'psm': self.psm,
                'lang': self.lang, 'omp_thread_limit': self.threads, 'math_aware': False}


class CommandRecogniser(Recogniser):
    """Run one command per crop; {image} in argv is replaced by the crop path and stdout is the TeX."""

    name = 'command'

    def __init__(self, argv, timeout='120'):
        if '{image}' not in argv:
            raise SystemExit('command recogniser: argv must contain {image}')
        self.argv, self.timeout = shlex.split(argv), float(timeout)

    def recognise(self, image):
        return run_tool([part.replace('{image}', str(image)) for part in self.argv], self.timeout).strip()

    def describe(self):
        return {'name': self.name, 'argv': self.argv, 'note': 'each crop starts a new process'}


class WorkerRecogniser(Recogniser):
    """Keep one model process alive and talk to it in JSON lines.

    The worker loads its model, then prints {"ready": true, ...details}. For each request line
    {"image": "/path/crop.png"} it prints {"tex": "..."} or {"error": "..."}. It exits when
    stdin closes. Loading is timed until the ready line, so cold and warm latency stay separate.
    """

    name = 'worker'

    def __init__(self, argv, timeout='120', ready_timeout='900'):
        self.argv, self.timeout, self.ready_timeout = shlex.split(argv), float(timeout), float(ready_timeout)
        self.process, self.details, self.buffer = None, {}, b''

    def load(self):
        self.process = subprocess.Popen(self.argv, stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        self.selector = selectors.DefaultSelector()
        self.selector.register(self.process.stdout, selectors.EVENT_READ)
        message = self.receive(self.ready_timeout)
        if message.get('ready') is not True:
            raise RuntimeError(f'worker did not report ready: {message}')
        self.details = {key: value for key, value in message.items() if key != 'ready'}

    def receive(self, timeout):
        deadline = time.monotonic() + timeout
        while b'\n' not in self.buffer:
            remaining = deadline - time.monotonic()
            if remaining <= 0 or not self.selector.select(remaining):
                self.stop()
                raise TimeoutError(f'worker gave no answer within {timeout:g} s')
            chunk = os.read(self.process.stdout.fileno(), 65536)
            if not chunk:
                code = self.process.wait()
                self.release()
                raise RuntimeError(f'worker exited with status {code}')
            self.buffer += chunk
        line, _, self.buffer = self.buffer.partition(b'\n')
        return json.loads(line)

    def recognise(self, image):
        if self.process is None:
            raise RuntimeError('worker is not running')
        self.process.stdin.write(json.dumps({'image': str(image)}).encode() + b'\n')
        self.process.stdin.flush()
        reply = self.receive(self.timeout)
        if 'error' in reply:
            raise RuntimeError(f'worker: {reply["error"]}')
        return reply['tex']

    def release(self):
        if self.process:
            for stream in (self.process.stdin, self.process.stdout):
                try:
                    stream.close()
                except OSError:
                    pass
            self.selector.close()
            self.process = None

    def stop(self):
        if self.process:
            self.process.kill()
            self.process.wait()
            self.release()

    def close(self):
        if self.process:
            try:
                self.process.stdin.close()
                self.process.wait(timeout=10)
            except (OSError, subprocess.TimeoutExpired):
                self.process.kill()
                self.process.wait()
            self.release()

    def describe(self):
        return {'name': self.name, 'argv': self.argv, 'worker': self.details}


BUILTIN = {'tesseract': TesseractRecogniser, 'command': CommandRecogniser, 'worker': WorkerRecogniser}


def make_recogniser(spec, options, items):
    """Built-in name, or path/to/plugin.py:ClassName, or package.module:ClassName."""
    options = {key.replace('-', '_'): value for key, value in options.items()}
    if spec == 'stub':
        return StubRecogniser({str(item['image']): item['tex'] for item in items}, **options)
    if spec in BUILTIN:
        return BUILTIN[spec](**options)
    target, _, class_name = spec.rpartition(':')
    if not target or not class_name:
        raise SystemExit(f'unknown recogniser {spec!r}; use stub, {", ".join(BUILTIN)} or module:Class')
    if target.endswith('.py'):
        module_spec = importlib.util.spec_from_file_location('recogniserplugin', target)
        module = importlib.util.module_from_spec(module_spec)
        module_spec.loader.exec_module(module)
    else:
        module = importlib.import_module(target)
    return getattr(module, class_name)(**options)


# ---------------------------------------------------------------- CPU and RAM sampling

CHILDREN_FILES = Path(f'/proc/{os.getpid()}/task/{os.getpid()}/children').exists()


def child_map():
    """Parent to children map from a full /proc scan, for kernels without children files."""
    children = {}
    for entry in os.listdir('/proc'):
        if entry.isdigit():
            try:
                with open(f'/proc/{entry}/stat') as handle:
                    parent = int(handle.read().rsplit(')', 1)[1].split()[1])
            except (OSError, ValueError, IndexError):
                continue
            children.setdefault(parent, []).append(int(entry))
    return children


def descendants(root):
    found, pending = [], [root]
    scanned = None if CHILDREN_FILES else child_map()
    while pending:
        pid = pending.pop()
        found.append(pid)
        if scanned is not None:
            pending.extend(scanned.get(pid, ()))
            continue
        try:
            tasks = os.listdir(f'/proc/{pid}/task')
        except OSError:
            continue
        for task in tasks:
            try:
                with open(f'/proc/{pid}/task/{task}/children') as handle:
                    pending.extend(int(child) for child in handle.read().split())
            except OSError:
                pass
    return found


def process_usage(pid):
    """(resident bytes, CPU seconds) for one process, or None if it has gone."""
    try:
        with open(f'/proc/{pid}/statm') as handle:
            rss = int(handle.read().split()[1]) * PAGE
        with open(f'/proc/{pid}/stat') as handle:
            fields = handle.read().rsplit(')', 1)[1].split()
        return rss, (int(fields[11]) + int(fields[12])) / TICKS
    except (OSError, ValueError, IndexError):
        return None


class Sampler:
    """Background sampler of the summed RSS of this process and all of its descendants."""

    def __init__(self, interval):
        self.root, self.interval = os.getpid(), interval
        self.lock, self.stopping = threading.Lock(), threading.Event()
        self.peak = self.count = 0
        self.thread = threading.Thread(target=self.loop, daemon=True)

    def sample(self):
        usage = {}
        for pid in descendants(self.root):
            value = process_usage(pid)
            if value:
                usage[pid] = value
        rss = sum(value[0] for value in usage.values())
        with self.lock:
            self.peak, self.count = max(self.peak, rss), self.count + 1
        return usage

    def loop(self):
        while not self.stopping.wait(self.interval):
            self.sample()

    def reset(self):
        with self.lock:
            self.peak = self.count = 0

    def start(self):
        self.thread.start()

    def stop(self):
        self.stopping.set()
        self.thread.join()


def cpu_seconds(usage):
    return usage.ru_utime + usage.ru_stime


class Phase:
    """Wall time, CPU time of the process tree and sampled peak RSS for one block of work.

    CPU time adds this process, reaped children (kernel accounting) and the CPU used during
    the phase by children that are still alive, such as a persistent worker.
    """

    def __init__(self, sampler):
        self.sampler, self.result = sampler, None

    def __enter__(self):
        self.sampler.reset()
        self.live = {pid: value[1] for pid, value in self.sampler.sample().items() if pid != self.sampler.root}
        self.own = resource.getrusage(resource.RUSAGE_SELF)
        self.children = resource.getrusage(resource.RUSAGE_CHILDREN)
        self.start = time.perf_counter()
        return self

    def __exit__(self, *exc):
        wall = time.perf_counter() - self.start
        own = resource.getrusage(resource.RUSAGE_SELF)
        children = resource.getrusage(resource.RUSAGE_CHILDREN)
        usage = self.sampler.sample()
        live = sum(value[1] - self.live.get(pid, 0.0) for pid, value in usage.items() if pid != self.sampler.root)
        cpu = (cpu_seconds(own) - cpu_seconds(self.own) + cpu_seconds(children) - cpu_seconds(self.children)
               + max(live, 0.0))
        with self.sampler.lock:
            peak, count = self.sampler.peak, self.sampler.count
        self.result = {
            'wall_s': round(wall, 4),
            'cpu_s': round(cpu, 3),
            'cpu_cores': round(cpu / wall, 2) if wall >= 0.05 else None,  # too noisy for shorter phases
            'peak_rss_mib': round(peak / MIB, 1),
            'samples': count,
        }
        return False


# ---------------------------------------------------------------- manifest, environment, summary

def load_manifest(path):
    data = json.loads(path.read_text())
    entries = data['items'] if isinstance(data, dict) else data
    items, seen = [], set()
    for entry in entries:
        tex = next((entry[key] for key in ('tex', 'expected_tex', 'expected') if key in entry), None)
        image = (path.parent / entry['image']).resolve()
        item_id = str(entry.get('id', image.stem))
        if not isinstance(tex, str) or not image.is_file() or item_id in seen:
            raise SystemExit(f'manifest entry {item_id}: needs a unique id, an existing image and expected TeX')
        seen.add(item_id)
        items.append({'id': item_id, 'image': image, 'tex': tex,
                      'category': str(entry.get('category', 'uncategorised')), 'dpi': entry.get('dpi'),
                      'variant': str(entry.get('variant', 'upright'))})
    if not items:
        raise SystemExit('manifest has no items')
    return items


def read_first(path, prefix=None):
    try:
        for line in Path(path).read_text().splitlines():
            if prefix is None:
                return line.strip()
            if line.startswith(prefix):
                return line.split(':', 1)[1].strip()
    except OSError:
        return None
    return None


def environment(labels):
    mem_total = read_first('/proc/meminfo', 'MemTotal')
    return {
        'started_utc': datetime.now(timezone.utc).isoformat(timespec='seconds'),
        'python': platform.python_version(),
        'platform': platform.platform(),
        'cpu_model': read_first('/proc/cpuinfo', 'model name'),
        'logical_cpus': os.cpu_count(),
        'usable_cpus': len(os.sched_getaffinity(0)),
        'cgroup_cpu_max': read_first('/sys/fs/cgroup/cpu.max'),
        'cgroup_memory_max': read_first('/sys/fs/cgroup/memory.max'),
        'mem_total': mem_total,
        'thread_env': {key: os.environ[key] for key in
                       ('OMP_NUM_THREADS', 'OMP_THREAD_LIMIT', 'MKL_NUM_THREADS', 'OPENBLAS_NUM_THREADS')
                       if key in os.environ},
        'labels': labels,
    }


def latency_stats(values):
    if not values:
        return None
    ordered = sorted(values)
    p90 = ordered[min(len(ordered) - 1, max(0, math.ceil(0.9 * len(ordered)) - 1))]
    return {'n': len(values), 'median_s': round(statistics.median(ordered), 4), 'p90_s': round(p90, 4),
            'max_s': round(ordered[-1], 4), 'mean_s': round(statistics.fmean(ordered), 4)}


def group(results, key, match_key, min_rate, latency_ok):
    groups = {}
    for row in results:
        groups.setdefault(str(row[key]), []).append(row)
    table = {}
    for name, rows in sorted(groups.items()):
        rate = sum(1 for row in rows if row[match_key]) / len(rows)
        table[name] = {
            'crops': len(rows),
            'exact': sum(1 for row in rows if row['exact']),
            'normalised': sum(1 for row in rows if row['normalised']),
            'render_match': sum(1 for row in rows if row.get('render_match')) if match_key == 'render_match' else None,
            'match_rate': round(rate, 3),
            'supported': rate >= min_rate and latency_ok,
        }
    return table


def summarise(results, phases, cold, warm, rendered, min_rate, max_p90):
    match_key = 'render_match' if rendered else 'normalised'
    warm_stats = latency_stats(warm)
    latency_ok = warm_stats is None or warm_stats['p90_s'] <= max_p90
    by_category = group(results, 'category', match_key, min_rate, latency_ok)
    return {
        'crops': len(results),
        'errors': sum(1 for row in results if row['error']),
        'unstable': sum(1 for row in results if not row['stable']),
        'exact': sum(1 for row in results if row['exact']),
        'normalised': sum(1 for row in results if row['normalised']),
        'compiles': sum(1 for row in results if row.get('compiles')) if rendered else None,
        'render_match': sum(1 for row in results if row.get('render_match')) if rendered else None,
        'mean_token_error_rate': round(statistics.fmean(row['token_error_rate'] for row in results), 4),
        'latency': {'load_s': phases['load']['wall_s'], 'first_crop_s': round(cold, 4),
                    'cold_start_s': round(phases['load']['wall_s'] + cold, 4), 'warm': warm_stats},
        'decision_basis': {'match': match_key, 'min_match_rate': min_rate, 'max_warm_p90_s': max_p90,
                           'warm_latency_within_budget': latency_ok},
        'by_category': by_category,
        'by_dpi': group(results, 'dpi', match_key, min_rate, latency_ok),
        'by_variant': group(results, 'variant', match_key, min_rate, latency_ok),
        'supported_categories': [name for name, row in by_category.items() if row['supported']],
        'unsupported_categories': [name for name, row in by_category.items() if not row['supported']],
    }


def markdown(report):
    summary, phases = report['summary'], report['phases']
    recogniser = report['recogniser']
    lines = [
        f"Recogniser: {recogniser.get('name')} {recogniser.get('version', '')}".rstrip(),
        f"Crops: {summary['crops']}, errors {summary['errors']}, unstable across passes {summary['unstable']}",
        f"Exact {summary['exact']}, normalised {summary['normalised']}"
        + (f", compiles {summary['compiles']}, rendered match {summary['render_match']}"
           if summary['render_match'] is not None else ', rendered comparison not run')
        + f"; mean token error rate {summary['mean_token_error_rate']}",
    ]
    latency, warm = summary['latency'], summary['latency']['warm'] or {}
    lines.append(f"Load {latency['load_s']} s, first crop {latency['first_crop_s']} s, warm median "
                 f"{warm.get('median_s')} s, p90 {warm.get('p90_s')} s, max {warm.get('max_s')} s")
    for name, phase in phases.items():
        cores = 'n/a' if phase['cpu_cores'] is None else phase['cpu_cores']
        lines.append(f"{name}: wall {phase['wall_s']} s, CPU {phase['cpu_s']} s ({cores} cores), "
                     f"peak RSS {phase['peak_rss_mib']} MiB over {phase['samples']} samples")
    for title, key in (('Category', 'by_category'), ('DPI', 'by_dpi'), ('Variant', 'by_variant')):
        lines += ['', f'| {title} | Crops | Exact | Normalised | Rendered | Supported |',
                  '| --- | --- | --- | --- | --- | --- |']
        for name, row in summary[key].items():
            rendered = '-' if row['render_match'] is None else row['render_match']
            lines.append(f"| {name} | {row['crops']} | {row['exact']} | {row['normalised']} | {rendered} | "
                         f"{'yes' if row['supported'] else 'no'} |")
    return '\n'.join(lines)


def parse_pairs(pairs):
    result = {}
    for pair in pairs or ():
        key, separator, value = pair.partition('=')
        if not separator:
            raise SystemExit(f'expected key=value, got {pair!r}')
        result[key] = value
    return result


# ---------------------------------------------------------------- subcommands

def make_crops(args):
    known = {formula_id for formula_id, _, _ in FORMULAS}
    unknown = sorted(set(args.formula or ()) - known)
    if unknown:
        raise SystemExit(f'unknown formula id: {", ".join(unknown)}; choose from {", ".join(sorted(known))}')
    formulas = [row for row in FORMULAS if not args.formula or row[0] in args.formula]
    rotations = DEFAULT_ROTATION if args.rotate is None else [angle for angle in args.rotate if angle]
    directory = args.directory
    directory.mkdir(parents=True, exist_ok=False)
    items = []

    def add(pdf, item_id, formula_id, category, tex, dpi, variant):
        png = rasterise(pdf, directory / item_id, dpi, png=True)
        width, height = png_size(png)
        items.append({'id': item_id, 'formula': formula_id, 'category': category, 'dpi': dpi, 'variant': variant,
                      'image': png.name, 'tex': tex, 'width': width, 'height': height,
                      'sha256': sha256(png.read_bytes()).hexdigest()})

    with TemporaryDirectory(prefix='math-crops-131-') as work:
        for formula_id, category, tex in formulas:
            pdf = compile_formula(tex, Path(work), formula_id, 60)
            for dpi in args.dpi or DEFAULT_DPI:
                add(pdf, f'{formula_id}-{dpi}', formula_id, category, tex, dpi, 'upright')
            for angle in rotations:
                variant = f'rot{angle:g}'
                pdf = compile_formula(tex, Path(work), f'{formula_id}-{variant}', 60, angle=angle)
                add(pdf, f'{formula_id}-{ROTATION_DPI}-{variant}', formula_id, category, tex, ROTATION_DPI, variant)
    manifest = {
        'source': 'Synthetic formulas typeset by math-benchmark-131.py; no user documents.',
        'generator': {'pdflatex': tool_version(['pdflatex', '--version']),
                      'pdftoppm': tool_version(['pdftoppm', '-v']), 'template': TEMPLATE,
                      'rotation_dpi': ROTATION_DPI},
        'items': items,
    }
    (directory / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
    print(f'Wrote {len(items)} crops and {directory / "manifest.json"}')


def run_benchmark(args):
    items = load_manifest(args.manifest)
    recogniser = make_recogniser(args.recogniser, parse_pairs(args.option), items)
    renderer = Renderer(args.render_dpi, args.render_tolerance) if args.render else None
    outputs = {item['id']: [] for item in items}
    latencies = {item['id']: [] for item in items}
    errors, phases = {}, {}

    def call(item):
        start = time.perf_counter()
        try:
            text = recogniser.recognise(item['image'])
            if not isinstance(text, str):
                raise TypeError(f'recogniser returned {type(text).__name__}, not str')
        except Exception as error:  # a failed crop is a result, not a harness failure
            text = None
            errors.setdefault(item['id'], f'{type(error).__name__}: {error}')
        latencies[item['id']].append(time.perf_counter() - start)
        outputs[item['id']].append(text)

    sampler = Sampler(args.sample_interval)
    sampler.start()
    baseline_rss = sum(value[0] for value in sampler.sample().values())
    try:
        with Phase(sampler) as phase:
            recogniser.load()
        phases['load'] = phase.result
        with Phase(sampler) as phase:
            call(items[0])
        phases['cold'] = phase.result
        with Phase(sampler) as phase:
            for pass_index in range(args.passes):
                for index, item in enumerate(items):
                    if pass_index or index:
                        call(item)
        phases['warm'] = phase.result
        description = recogniser.describe()  # after timing, so a version probe cannot warm caches
    finally:
        recogniser.close()
        sampler.stop()
    # Read before the optional render pass, whose pdflatex children would otherwise be counted.
    harness_maxrss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024
    child_maxrss = resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss / 1024

    cold = latencies[items[0]['id']][0]
    warm = [value for item in items for value in latencies[item['id']]][1:]
    results = []
    for item in items:
        predictions = outputs[item['id']]
        predicted = predictions[0]
        row = {'id': item['id'], 'category': item['category'], 'dpi': item['dpi'], 'variant': item['variant'],
               'expected': item['tex'],
               'predicted': predicted, 'error': errors.get(item['id']), 'stable': len(set(predictions)) == 1,
               'latency_s': [round(value, 4) for value in latencies[item['id']]]}
        row.update(score(item['tex'], predicted or ''))
        if renderer:
            row.update(renderer.compare(item['tex'], predicted or ''))
        results.append(row)
    if renderer:
        renderer.close()

    report = {
        'harness': {'script': Path(__file__).name, 'sha256': sha256(Path(__file__).read_bytes()).hexdigest(),
                    'passes': args.passes, 'sample_interval_s': args.sample_interval,
                    'render': {'dpi': args.render_dpi, 'tolerance': args.render_tolerance,
                               'pdflatex': tool_version(['pdflatex', '--version']),
                               'pdftoppm': tool_version(['pdftoppm', '-v'])} if args.render else None},
        'environment': environment(parse_pairs(args.label)),
        'manifest': {'path': str(args.manifest), 'sha256': sha256(args.manifest.read_bytes()).hexdigest(),
                     'crops': len(items)},
        'recogniser': description,
        'phases': phases,
        'memory': {'baseline_rss_mib': round(baseline_rss / MIB, 1),
                   'harness_maxrss_mib': round(harness_maxrss, 1),
                   'largest_child_maxrss_mib': round(child_maxrss, 1)},
        'summary': summarise(results, phases, cold, warm, bool(renderer), args.min_match_rate, args.max_warm_p90),
        'items': results,
    }
    if args.out:
        args.out.write_text(json.dumps(report, indent=2, ensure_ascii=False) + '\n')
    print(markdown(report))
    return report


def serve_stub(args):
    items = load_manifest(args.manifest)
    stub = StubRecogniser({str(item['image']): item['tex'] for item in items}, mode=args.mode,
                          delay=args.delay, load_delay=args.load_delay, ballast_mib=args.ballast_mib)
    stub.load()
    print(json.dumps({'ready': True, 'name': 'stub-worker', 'mode': args.mode}), flush=True)
    for line in sys.stdin:
        try:
            reply = {'tex': stub.recognise(Path(json.loads(line)['image']))}
        except Exception as error:
            reply = {'error': f'{type(error).__name__}: {error}'}
        print(json.dumps(reply), flush=True)


def match_strokes(case, answer, max_latex):
    """Rules normalised, forbid and safe of the stroke fixture. Returns (ok, reason)."""
    if not 0 < len(answer) <= max_latex:
        return False, 'length'
    if UNSAFE.search(answer):
        return False, 'unsafe'
    got = normalise(answer)
    if any(token in got for token in case['forbid']):
        return False, 'forbidden token'
    if any(got == normalise(want) for want in [case['expected_latex'], *case['accept']]):
        return True, 'match'
    return False, 'differs'


def score_strokes(fixture, url, headers):
    """POST every case to a recogniser and score it. The first request is the cold one."""
    matching, max_latex = fixture['matching'], fixture['limits']['max_latex_length']
    rows, cold, warm = [], None, []
    for case in fixture['cases']:
        request = urllib.request.Request(url, json.dumps({'strokes': case['strokes']}).encode(),
                                         {'Content-Type': 'application/json', **headers})
        start = time.monotonic()
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                answer = json.loads(response.read())
            error = None
        except (OSError, ValueError) as err:
            answer, error = {}, str(err)
        if not isinstance(answer, dict):
            answer, error = {}, 'answer is not a JSON object'
        elapsed = time.monotonic() - start
        if cold is None:
            cold = elapsed
        else:
            warm.append(elapsed)
        latex = answer.get('latex') if isinstance(answer.get('latex'), str) else ''
        ok, reason = match_strokes(case, latex, max_latex) if not error else (False, 'error')
        rows.append({'id': case['id'], 'category': case['category'], 'device': case['device']['name'],
                     'latex': latex, 'confidence': answer.get('confidence'), 'ok': ok,
                     'reason': error or reason, 'error': bool(error), 'seconds': round(elapsed, 4)})
    stats = latency_stats(warm)
    latency_ok = stats is None or stats['p90_s'] <= matching['max_warm_p90_s']
    table = {}
    for key in ('category', 'device'):
        for name in sorted({r[key] for r in rows}):
            group = [r for r in rows if r[key] == name]
            rate = sum(r['ok'] for r in group) / len(group)
            table.setdefault(key, {})[name] = {
                'cases': len(group), 'matched': sum(r['ok'] for r in group), 'match_rate': round(rate, 3),
                'supported': rate >= matching['min_match_rate'] and latency_ok}
    return {'url': url, 'cases': len(rows), 'errors': sum(r['error'] for r in rows),
            'matched': sum(r['ok'] for r in rows), 'latency': {'first_s': round(cold or 0, 4), 'warm': stats},
            'by_category': table['category'], 'by_device': table['device'], 'results': rows}


def strokes_markdown(report):
    warm = report['latency']['warm'] or {}
    lines = [f"Recogniser: {report['url']}",
             f"Cases: {report['cases']}, matched {report['matched']}, errors {report['errors']}",
             f"First request {report['latency']['first_s']} s, warm median {warm.get('median_s')} s, "
             f"p90 {warm.get('p90_s')} s, max {warm.get('max_s')} s"]
    for title, key in (('Category', 'by_category'), ('Device', 'by_device')):
        lines += ['', f'| {title} | Cases | Matched | Rate | Supported |', '| --- | --- | --- | --- | --- |']
        for name, row in report[key].items():
            lines.append(f"| {name} | {row['cases']} | {row['matched']} | {row['match_rate']} | "
                         f"{'yes' if row['supported'] else 'no'} |")
    misses = [r for r in report['results'] if not r['ok']]
    if misses:
        lines += ['', '| Case | Answer | Reason |', '| --- | --- | --- |']
        lines += [f"| {r['id']} | `{r['latex']}` | {r['reason']} |" for r in misses]
    return '\n'.join(lines)


def run_strokes(args):
    headers = dict([[part.strip() for part in args.header.split(':', 1)]]) if args.header else {}
    report = score_strokes(json.loads(args.cases.read_text(encoding='utf-8')), args.url, headers)
    if args.out:
        args.out.write_text(json.dumps(report, indent=1) + '\n', encoding='utf-8')
    print(strokes_markdown(report))
    return report


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest='command', required=True)

    crops = commands.add_parser('crops', help='render the synthetic crops and manifest')
    crops.add_argument('directory', type=Path, help='new directory for the crops (must not exist)')
    crops.add_argument('--dpi', type=int, action='append', help=f'repeatable; default {DEFAULT_DPI}')
    crops.add_argument('--rotate', type=float, action='append', metavar='DEGREES',
                       help=f'extra rotated crop at {ROTATION_DPI} DPI, repeatable; default {DEFAULT_ROTATION}; 0 for none')
    crops.add_argument('--formula', action='append', metavar='ID', help='only these built-in formulas, repeatable')
    crops.set_defaults(handler=make_crops)

    run = commands.add_parser('run', help='benchmark one recogniser')
    run.add_argument('manifest', type=Path)
    run.add_argument('--recogniser', required=True,
                     help='stub, tesseract, command, worker, path/to/plugin.py:Class or module:Class')
    run.add_argument('--option', action='append', metavar='KEY=VALUE', help='constructor option, repeatable')
    run.add_argument('--passes', type=int, default=3, help='passes over the crops; default 3')
    run.add_argument('--render', action='store_true', help='also typeset predictions and compare bitmaps')
    run.add_argument('--render-dpi', type=int, default=150)
    run.add_argument('--render-tolerance', type=float, default=0.0, help='allowed fraction of differing pixels')
    run.add_argument('--sample-interval', type=float, default=0.05, help='RSS sampling interval in seconds')
    run.add_argument('--min-match-rate', type=float, default=0.95, help='per-category rate to call it supported')
    run.add_argument('--max-warm-p90', type=float, default=3.0, help='warm p90 latency budget in seconds')
    run.add_argument('--label', action='append', metavar='KEY=VALUE', help='build or host note for the report')
    run.add_argument('--out', type=Path, help='write the full JSON report here')
    run.set_defaults(handler=run_benchmark)

    stub = commands.add_parser('serve-stub', help='stub worker for testing the worker protocol')
    stub.add_argument('--manifest', type=Path, required=True)
    stub.add_argument('--mode', default='mixed')
    stub.add_argument('--delay', default='0')
    stub.add_argument('--load-delay', default='0')
    stub.add_argument('--ballast-mib', default='0')
    stub.set_defaults(handler=serve_stub)

    strokes = commands.add_parser('strokes', help='score a handwriting recogniser URL on a stroke fixture')
    strokes.add_argument('cases', type=Path, help='stroke fixture, e.g. handwriting-106/cases.json')
    strokes.add_argument('--url', required=True, help='recogniser endpoint that takes POST { strokes }')
    strokes.add_argument('--header', metavar='"NAME: VALUE"', help='one extra request header')
    strokes.add_argument('--out', type=Path, help='write the full JSON report here')
    strokes.set_defaults(handler=run_strokes)

    args = parser.parse_args(argv)
    if getattr(args, 'passes', 1) < 1:
        parser.error('--passes must be at least 1')
    return args.handler(args)


if __name__ == '__main__':
    main()
