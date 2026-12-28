#!/usr/bin/env python3
"""Tests for the PDF to LaTeX worker.

They need what the worker needs: Poppler, Tesseract with English and Hindi,
pdfminer, NumPy, Pillow and TeX. Tests whose tool is missing are skipped, and
the last line says so. Every file is made here or is a fixture of the project,
so no real document is involved.

Run: python3 services/web/modules/conversion-pilot/worker/test_convert.py
"""

import io
import json
import os
import random
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
FIXTURES = HERE.parents[4] / 'doc/testing/fixtures/recognition-105'
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent / 'test/sandbox'))
import make_files  # noqa: E402

try:
    import numpy as np
    import pdfminer  # noqa: F401
    from PIL import Image
    PACKAGES = True
except ImportError:
    PACKAGES = False

try:
    import ocr  # noqa: E402
    HAS_OCR_UNIT = True
except ImportError:
    HAS_OCR_UNIT = False

POPPLER = all(shutil.which(tool) for tool in ('pdfinfo', 'pdfimages', 'pdftoppm'))
TESSERACT = bool(shutil.which('tesseract'))
TEX = bool(shutil.which('pdflatex'))
needs_worker = unittest.skipUnless(PACKAGES and POPPLER, 'pdfminer, NumPy, Pillow or Poppler is not installed')
needs_ocr = unittest.skipUnless(PACKAGES and POPPLER and TESSERACT, 'Tesseract is not installed')
needs_tex = unittest.skipUnless(PACKAGES and POPPLER and TEX, 'TeX is not installed')
needs_fixtures = unittest.skipUnless(FIXTURES.is_dir(), 'the #105 fixtures are not in this checkout')


def read_frames(output):
    """The worker's output as [(header, data)]."""
    frames, stream = [], io.BytesIO(output)
    while line := stream.readline():
        header = json.loads(line)
        frames.append((header, stream.read(header['bytes']) if 'bytes' in header else None))
    return frames


class Conversion:
    def __init__(self, data, *options, seconds=60):
        with tempfile.TemporaryDirectory() as work:
            started = time.monotonic()
            done = subprocess.run([sys.executable, '-B', str(HERE / 'convert.py'), '--input-bytes', str(len(data)), '--work', work,
                                   '--seconds', str(seconds), *options],
                                  input=data, stdout=subprocess.PIPE, stderr=subprocess.PIPE, cwd=work, timeout=seconds + 30, check=False)
            self.seconds = time.monotonic() - started
        self.status, self.errors = done.returncode, done.stderr.decode()
        self.frames = read_frames(done.stdout)
        self.result = json.loads(self.frames[-1][1])
        self.code = self.result.get('code')

    @property
    def pages(self):
        return self.result['pages']

    def blocks(self, kind=None):
        return [b for page in self.pages for b in page['blocks'] if kind is None or b['type'] == kind]

    def text(self):
        return '\n'.join(''.join(run['t'] for run in block.get('runs') or []) for block in self.blocks())

    def notes(self):
        return [note['code'] for page in self.pages for note in page['notes']]


CACHE = {}


def typeset(body, preamble='', options='11pt,a4paper', engine='pdflatex'):
    """The PDF of a LaTeX document. The same document is typeset once."""
    source = rf'\documentclass[{options}]{{article}}\usepackage{{amsmath,amssymb,graphicx,booktabs}}{preamble}\begin{{document}}{body}\end{{document}}'
    if source not in CACHE:
        with tempfile.TemporaryDirectory() as work:
            Path(work, 'a.tex').write_text(source, 'utf-8')
            subprocess.run([engine, '-interaction=nonstopmode', '-halt-on-error', 'a.tex'], cwd=work, stdout=subprocess.DEVNULL,
                           stdin=subprocess.DEVNULL, check=True, timeout=60)
            CACHE[source] = Path(work, 'a.pdf').read_bytes()
    return CACHE[source]


def picture_of(pdf, dpi=200):
    with tempfile.TemporaryDirectory() as work:
        Path(work, 'a.pdf').write_bytes(pdf)
        subprocess.run(['pdftoppm', '-r', str(dpi), '-gray', '-png', '-singlefile', 'a.pdf', 'a'], cwd=work, check=True)
        return Image.open(io.BytesIO(Path(work, 'a.png').read_bytes())).convert('L')


def saved(image, form='JPEG', **options):
    data = io.BytesIO()
    image.save(data, form, **options)
    return data.getvalue()


PROSE = ('The committee met in the second week of March to discuss the plan for the new library building. '
         'Most members agreed that the reading room should face the garden, because the light there is softer in the afternoon. '
         'The architect presented three designs and explained how each of them would use the slope of the hill. ')
WORDS = {word.strip('.,').lower() for word in PROSE.split() if len(word) > 4}


def words_found(text):
    """The share of the words of PROSE that are in text."""
    found = {word.strip('.,').lower() for word in text.split()}
    return len(WORDS & found) / len(WORDS)


# --------------------------------------------------------------------------


@needs_worker
class AwkwardFiles(unittest.TestCase):
    """Every broken, oversized, encrypted or hostile file ends with a clear answer."""

    CODES = {
        'not-a-pdf.pdf': 'unsupported-type', 'one-byte.pdf': 'unsupported-type', 'only-a-header.pdf': 'malformed', 'cut-short.pdf': 'malformed',
        'noise.pdf': 'malformed', 'password.pdf': 'encrypted', 'owner-password.pdf': 'encrypted', 'too-many-pages.pdf': 'too-many-pages',
        'huge-page.pdf': 'page-too-large', 'image-bomb.pdf': 'too-many-pixels', 'png-bomb.png': 'too-many-pixels',
        'jpeg-of-nothing.jpg': 'malformed', 'png-cut-short.png': 'malformed', 'wrong-sums.png': 'malformed',
    }
    SLOW = {'stream-bomb.pdf', 'text-bomb.pdf'}  # run in the container: test/sandbox/run_files.mjs

    def test_each_file_gets_an_answer(self):
        for name, (data, outcome) in make_files.files().items():
            if name in self.SLOW:
                continue
            with self.subTest(name):
                done = Conversion(data, '--max-pages', '50')
                self.assertNotEqual(done.code, 'unexpected', done.errors)
                if outcome == 'refused':
                    self.assertEqual((done.status, done.code), (2, self.CODES[name]))
                elif outcome == 'done':
                    self.assertEqual((done.status, done.result['ok']), (0, True))
                    self.assertTrue(done.blocks())
                self.assertLess(done.seconds, 20)

    def test_text_that_looks_like_latex_stays_text(self):
        done = Conversion(make_files.files()['tex-in-text.pdf'][0])
        self.assertIn(r'\input{/etc/passwd}', done.text())
        self.assertFalse([run for block in done.blocks() for run in block.get('runs', []) if 'm' in run])

    def test_a_file_that_ends_early(self):
        whole = make_files.files()['good.pdf'][0]
        with tempfile.TemporaryDirectory() as work:
            done = subprocess.run([sys.executable, '-B', str(HERE / 'convert.py'), '--input-bytes', str(len(whole) + 5), '--work', work],
                                  input=whole, stdout=subprocess.PIPE, cwd=work, check=False)
        self.assertEqual(json.loads(read_frames(done.stdout)[-1][1])['code'], 'malformed')

    def test_no_time(self):
        done = Conversion(make_files.files()['good.pdf'][0], seconds=1)
        self.assertTrue(done.code == 'timeout' or 'no-time' in done.notes(), done.result)

    def test_a_font_that_is_not_where_the_table_says(self):
        """Without its font, the characters of a line would come out in the wrong order."""
        whole = make_files.document([b'BT /F1 11 Tf 72 700 Td [(The qu) 40 (ick bro) 40 (wn fox ju) 40 (mps over the la) 40 (zy dog.)] TJ ET'])
        place = whole.index(b'\n3 0 obj') + 1
        for wrong in (place + 2, place - 9, len(whole) + 50):
            with self.subTest(wrong):
                damaged = whole.replace(b'%010d 00000 n' % place, b'%010d 00000 n' % wrong)
                self.assertNotEqual(damaged, whole)
                done = Conversion(damaged)
                self.assertIn('The quick brown fox jumps over the lazy dog.', done.text())
                self.assertNotIn('recognised', done.notes())

    def test_random_damage(self):
        """Files with a few bytes changed never crash the worker."""
        whole = make_files.document([make_files.text_page(make_files.PROSE)] * 2)
        random.seed(7)
        for _ in range(12):
            data = bytearray(whole)
            for _ in range(random.randint(1, 30)):
                data[random.randrange(9, len(data))] = random.randrange(256)
            done = Conversion(bytes(data))
            self.assertNotEqual(done.code, 'unexpected', done.errors)


@needs_worker
class Frames(unittest.TestCase):
    def test_progress_previews_and_result(self):
        done = Conversion(make_files.document([make_files.text_page(make_files.PROSE)] * 3))
        kinds = [header['type'] for header, _ in done.frames]
        self.assertEqual(kinds[-1], 'result')
        self.assertEqual(kinds.count('result'), 1)
        reading = [(h['done'], h['total']) for h, _ in done.frames if h['type'] == 'progress' and h['step'] == 'reading']
        self.assertEqual(reading, [(0, 3), (1, 3), (2, 3), (3, 3)])
        previews = [(h['page'], h['height'], data) for h, data in done.frames if h['type'] == 'preview']
        self.assertEqual([page for page, _, _ in previews], [1, 2, 3])
        for _, height, data in previews:
            self.assertEqual(Image.open(io.BytesIO(data)).size[1], height)

    def test_errors_do_not_repeat_what_the_file_says(self):
        done = Conversion(b'%PDF-1.7 a secret in the file')
        self.assertNotIn('secret', done.errors)


@needs_tex
class Layout(unittest.TestCase):
    def test_short_paragraphs_with_space_between_them(self):
        """Minutes and letters, as Word prints them: more steps between paragraphs than between lines."""
        lines = ['Date: 12 November', 'Venue: the board room', 'Item one: the calendar', 'Classes begin in January.', 'Feedback opens in April.']
        done = Conversion(typeset(r'\parskip=14pt\parindent=0pt ' + '\n\n'.join([*lines, PROSE, 'The meeting ended.'])))
        self.assertEqual(len(done.blocks()), len(lines) + 2, done.text())

    def test_structure(self):
        done = Conversion(typeset(r'\title{A plan for the library}\author{A. Member}\date{}\maketitle\section{First things}' + PROSE +
                                  r'\begin{itemize}\item the garden\item the hill\end{itemize}\subsection{Costs}' + PROSE + r'Text\footnote{A small note.} ends.'
                                  r'\begin{enumerate}\item one\item two\end{enumerate}'))
        headings = [(b['level'], b['number'], ''.join(r['t'] for r in b['runs'])) for b in done.blocks('heading')]
        self.assertEqual(headings, [(0, None, 'A plan for the library'), (1, '1', 'First things'), (2, '1.1', 'Costs')])
        self.assertEqual(len(done.blocks('author')), 1)
        self.assertEqual([''.join(r['t'] for r in b['runs']) for b in done.blocks('item')], ['the garden', 'the hill', 'one', 'two'])
        self.assertEqual(''.join(r['t'] for r in done.blocks('footnote')[0]['runs']).strip(), 'A small note.')
        self.assertEqual(words_found(done.text()), 1)

    def test_words_broken_at_the_line_end_are_joined(self):
        done = Conversion(typeset(r'\hyphenation{char-ac-ter-i-sa-tion}\parbox{4cm}{' + 'The characterisation of materials needs patience. ' * 6 + '}'))
        self.assertNotRegex(done.text(), r'[a-z]- ?[a-z]')
        self.assertEqual(done.text().count('characterisation'), 6)

    def test_two_columns_are_read_one_after_the_other(self):
        done = Conversion(typeset('Start ' + (PROSE + r'\par ') * 9 + 'Finish', options='10pt,twocolumn'))
        self.assertEqual(done.pages[0]['columns'], 2)
        self.assertIn('columns', done.notes())
        self.assertEqual(done.text().count('The committee met in the second week of March'), 9)
        self.assertGreater(done.text().find('Finish'), done.text().find('Start'))

    def test_a_right_column_with_a_table_and_little_text(self):
        """The text of the left column goes on beside the table, whose caption keeps to itself."""
        table = r'\begin{table}[h]\centering\caption{Angle and rain}\begin{tabular}{|l|r|}\hline Site & Angle \\ \hline North & 32 \\ \hline\end{tabular}\end{table}'
        done = Conversion(typeset(r'\title{Slopes and the rain that falls on them}\author{A. Member \and B. Guest}\date{}\maketitle ' +
                                  PROSE + r'\par ' + PROSE + r'\par Last words on the left.\newpage' + table, options='10pt,twocolumn,a4paper'))
        self.assertEqual(done.pages[0]['columns'], 2)
        self.assertIn('columns', done.notes())
        self.assertEqual([b['type'] for b in done.blocks()], ['heading', 'author', 'paragraph', 'paragraph', 'paragraph', 'table'])
        self.assertEqual(''.join(run['t'] for run in done.blocks('table')[0]['caption']).strip(), 'Angle and rain')

    def test_short_lines_stay_apart(self):
        done = Conversion(typeset(r'\parindent=0pt To\\The Head of the Library\\[8pt]' + PROSE + r'\par (A. Member)\\Secretary'))
        self.assertEqual([''.join(run['t'] for run in b['runs']).strip() for b in done.blocks() if len(b['runs'][0]['t']) < 40],
                         ['To', 'The Head of the Library', '(A. Member)', 'Secretary'])

    def test_a_footnote_close_under_the_text(self):
        """The line above it is not the bar of a fraction."""
        done = Conversion(typeset(r'\vspace*{14cm}\parindent=0pt ' + PROSE + r'\par for each run.\par\nointerlineskip\vskip5pt\hrule width3cm\vskip3pt'
                                  r'{\footnotesize\textsuperscript{1}A small note about the hill.\par}'))
        self.assertEqual([''.join(run['t'] for run in b['runs']).strip() for b in done.blocks('footnote')], ['A small note about the hill.'])
        self.assertIn('for each run.', done.text())

    def test_a_wide_fraction_is_not_a_footnote_line(self):
        """A denominator with small print stands in the middle under its bar, not as a footnote."""
        for tex in (r'\frac{a+b+c+d}{x_i^2}', r'\frac{a+b+c+d}{\frac{1}{2}}'):
            with self.subTest(tex):
                done = Conversion(typeset(PROSE + r'\[' + tex + r'\]' + PROSE))
                [block] = done.blocks('equation')
                self.assertTrue(block['verified'], block['tex'])

    def test_a_list_after_a_full_line(self):
        done = Conversion(typeset(r'\noindent\hbox to\textwidth{The plan for the new library building has\hfil these two parts}'
                                  r'\begin{enumerate}\item the garden\item the hill\end{enumerate}'))
        self.assertEqual([b['label'] for b in done.blocks('item')], ['1.', '2.'])

    def test_tables(self):
        table = r'\begin{tabular}{lrr}\toprule Metal & Theory & Measured\\ \midrule Copper & 25.0 & 25.4\\ Steel & 24.8 & 25.9\\ \bottomrule\end{tabular}'
        done = Conversion(typeset(PROSE + r'\begin{table}[h]\centering\caption{Temperatures}' + table + r'\end{table}' + PROSE))
        [block] = done.blocks('table')
        self.assertEqual([[''.join(r['t'] for r in cell) for cell in row] for row in block['rows']],
                         [['Metal', 'Theory', 'Measured'], ['Copper', '25.0', '25.4'], ['Steel', '24.8', '25.9']])
        self.assertEqual(block['label']['number'], '1')
        self.assertEqual(''.join(r['t'] for r in block['caption']), 'Temperatures')

    def test_a_frame_around_text_is_not_a_figure(self):
        done = Conversion(typeset(r'\noindent\fbox{\parbox{12cm}{' + PROSE + r'}}\par ' + PROSE))
        self.assertFalse(done.blocks('figure'))
        self.assertEqual(done.text().count('committee'), 2)

    def test_a_drawing_is_shown_as_it_is(self):
        done = Conversion(typeset(PROSE + r'\par\vbox to 90pt{\vfil\pdfliteral{0 0 m 50 90 100 90 200 10 c S 0 20 m 60 0 90 80 180 60 c S}\hbox to 200pt{}}\par ' + PROSE))
        self.assertEqual(len(done.blocks('figure')), 1)

    def test_code_keeps_its_indentation(self):
        done = Conversion(typeset(PROSE + '\\begin{verbatim}\nfor x in y:\n    print(x)\n\\end{verbatim}\n' + PROSE))
        self.assertEqual(done.blocks('code')[0]['lines'], ['for x in y:', '    print(x)'])

    def test_tightly_set_words_stay_apart(self):
        done = Conversion(typeset(r'\spaceskip=0.13em ' + PROSE))
        self.assertGreater(words_found(done.text()), 0.95)

    def test_page_numbers_and_running_titles_are_left_out_and_named(self):
        body = r'\pagestyle{headings}\section{Long part}' + (PROSE + r'\par ') * 40
        done = Conversion(typeset(body))
        self.assertGreater(len(done.pages), 2)
        self.assertIn('left-out', done.notes())
        self.assertEqual(sum('LONG PART' in ''.join(r['t'] for r in b['runs']) for b in done.blocks('paragraph')), 0)


def words_of(runs):
    return ''.join(run.get('t', '') for run in runs or []).strip()


@needs_tex
class WordPages(unittest.TestCase):
    """Pages set out as Word prints them: ruled tables, plain headings, lines that belong together."""

    TIMES = (r'\begin{tabular}{|l|c|p{4cm}|}\hline\multicolumn{3}{|c|}{Winter term}\\ \hline Monday & 9:00 & Physics\\ \cline{2-3} & 10:00 & '
             r'\raggedright Mathematics for the second year\tabularnewline \hline Tuesday & \multicolumn{2}{c|}{no classes}\\ \hline\end{tabular}')

    def test_joined_cells_of_a_ruled_table(self):
        done = Conversion(typeset(PROSE + r'\begin{center}' + self.TIMES + r'\end{center}' + PROSE))
        [block] = done.blocks('table')
        self.assertEqual([[words_of(cell) for cell in row] for row in block['rows']],
                         [['Winter term', '', ''], ['Monday', '9:00', 'Physics'], ['', '10:00', 'Mathematics for the second year'], ['Tuesday', 'no classes', '']])
        self.assertEqual([cell[:4] for cell in block['joined'] if cell[2:4] != [1, 1]], [[0, 0, 1, 3], [1, 0, 2, 1], [3, 1, 1, 2]])
        self.assertEqual(len(block['widths']), 3)
        self.assertGreater(block['widths'][2], block['widths'][1])

    def test_joined_cells_of_a_table_without_upright_lines(self):
        table = (r'\begin{tabular}{lccc}\toprule\raisebox{-1.4ex}[0pt]{Method} & \multicolumn{2}{c}{Error} & \raisebox{-1.4ex}[0pt]{Time}\\ \cmidrule(lr){2-3}'
                 r'& Train & Test &\\ \midrule First & 1.2 & 1.4 & 10\\ Second & 1.1 & 1.3 & 12\\ \midrule\multicolumn{4}{c}{With the new filter}\\ \midrule'
                 r' First & 1.0 & 1.1 & 11\\ \bottomrule\end{tabular}')
        done = Conversion(typeset(PROSE + r'\begin{center}' + table + r'\end{center}' + PROSE))
        [block] = done.blocks('table')
        self.assertEqual([[words_of(cell) for cell in row] for row in block['rows']],
                         [['Method', 'Error', '', 'Time'], ['', 'Train', 'Test', ''], ['First', '1.2', '1.4', '10'], ['Second', '1.1', '1.3', '12'],
                          ['With the new filter', '', '', ''], ['First', '1.0', '1.1', '11']])
        self.assertEqual(sorted(cell[:4] for cell in block['joined']), [[0, 0, 2, 1], [0, 1, 1, 2], [0, 3, 2, 1], [4, 0, 1, 4]])

    def test_text_larger_than_a_long_table_is_not_a_heading(self):
        rows = ''.join(rf'{number} & Hall {number} & near the garden gate\\ \hline ' for number in range(1, 31))
        done = Conversion(typeset(r'{\large ' + PROSE + r'\par}\medskip{\footnotesize\begin{tabular}{|l|l|l|}\hline ' + rows + r'\end{tabular}\par}\medskip{\large ' + PROSE + r'\par}'))
        self.assertEqual(done.blocks('heading'), [])
        self.assertEqual([b['type'] for b in done.blocks()], ['paragraph', 'table', 'paragraph'])
        self.assertEqual(len(done.blocks('table')[0]['rows']), 30)

    def test_a_letterhead_on_each_page_is_kept_once(self):
        mark = r'\vbox to 60pt{\vfil\pdfliteral{0 0 m 50 60 100 60 200 10 c S 0 20 m 60 0 90 50 180 40 c S}\hbox to 200pt{}}'
        done = Conversion(typeset(r'\makeatletter\def\@oddhead{\hfil' + mark + r'\hfil}\makeatother\topmargin=-60pt\headheight=62pt\textheight=600pt ' + (PROSE + r'\par ') * 24))
        self.assertGreater(len(done.pages), 2)
        self.assertEqual([len([b for b in page['blocks'] if b['type'] == 'figure']) for page in done.pages], [1] + [0] * (len(done.pages) - 1))
        self.assertIn('left-out', done.notes())

    def test_a_list_of_names_keeps_its_lines(self):
        names = ['1. Prof. A. Member, Chair', '2. Dr. B. Guest, Library', '3. C. Student, Convener']
        done = Conversion(typeset(r'\parindent=0pt ' + PROSE + r'\par\medskip ' + r'\\'.join(names) + r'\par\medskip ' + PROSE))
        lines = [(b.get('label') or '') + ' ' + words_of(b['runs']) for b in done.blocks() if len(words_of(b['runs'])) < 40]
        self.assertEqual([line.split() for line in lines], [name.split() for name in names])

    def test_a_bold_line_over_plain_text_is_a_heading(self):
        done = Conversion(typeset(r'\parindent=0pt ' + PROSE + r'\par\medskip\textbf{Rules for guests}\par ' + PROSE + r'\par A line with a \textbf{bold} word. ' + PROSE))
        self.assertEqual([words_of(b['runs']) for b in done.blocks('heading')], ['Rules for guests'])

    def test_aligned_equations_belong_together(self):
        done = Conversion(typeset(PROSE + r'\begin{align}a+b&=c+d+e\\ f&=g+h\end{align}' + PROSE + r'\[ x=y \]' + PROSE))
        equations = done.blocks('equation')
        self.assertEqual([bool(b.get('lined')) for b in equations], [False, True, False])
        self.assertEqual([b['number'] for b in equations], ['1', '2', None])

FORMULAS = [
    r'E=mc^{2}', r'\frac{a+b}{c-d}=e', r'x_{n+1}=x_{n}+h', r'\sum_{k=1}^{n}a_{k}b_{k}\le M', r'\int_{0}^{1}e^{-x^{2}}\,dx', r'\sqrt{b^{2}-4ac}',
    r'\alpha+\beta\in\Gamma', r'f(x)=\begin{cases}1&x>0\\0&x\le 0\end{cases}', r'A=\begin{pmatrix}a&b\\c&d\end{pmatrix}', r'\lim_{n\to\infty}\sin(nx)=0', r'\max_{0\le t\le 1}|f(t)|\ne 0', r'\hat{x}+\bar{y}+\vec{v}=\dot{z}',
    r'E(X)=\int_{-\infty}^{\infty}x\frac{1}{\sigma\sqrt{2\pi}}e^{-\frac{(x-\mu)^2}{2\sigma^2}}\,dx',
    r'\left(\frac{n\pi x}{a}\right)', r'\frac{\partial^{2}T}{\partial x^{2}}=0',
]

OPENTYPE_FORMULAS = [
    r'\sum_{n=1}^{\infty}\frac{1}{n^2}=\frac{\pi^2}{6}', r'\bigcup_{n=1}^{\infty}[a-n,a)=(-\infty,a)',
    r'\sqrt{b^2-4ac}\le\left(\frac{a+b}{2}\right)^2', r'f(x)=\begin{pmatrix}a&b\\c&d\end{pmatrix}\begin{pmatrix}x\\y\end{pmatrix}',
    r'\int_0^1 x^2\,dx=\frac13', r"(fg)'=f'g+fg',\quad y''\neq 0", r'\hat{x}+\bar{y}+\vec{v}=\dot{z}',
    r'|x|=\begin{cases}x&\text{if }x\ge 0\\-x&\text{if }x<0\end{cases}',
]


@needs_tex
class Formulas(unittest.TestCase):
    def test_displayed_formulas_come_back(self):
        """Typeset, read, and typeset again: what is called verified looks the same."""
        done = Conversion(typeset(''.join(PROSE + r'\[' + tex + r'\]' for tex in FORMULAS)))
        blocks = done.blocks('equation')
        self.assertEqual(len(blocks), len(FORMULAS))
        good = [block for block in blocks if block['verified']]
        self.assertGreaterEqual(len(good), len(FORMULAS) - 1, [b['tex'] for b in blocks if not b['verified']])

    @unittest.skipUnless(shutil.which('xelatex') and shutil.which('kpsewhich') and
                         subprocess.run(['kpsewhich', 'latinmodern-math.otf'], stdout=subprocess.DEVNULL, check=False).returncode == 0,
                         'XeTeX or its maths font is not installed')
    def test_formulas_in_an_opentype_font_come_back(self):
        """As Word, LuaLaTeX and XeLaTeX print them: one font with every size of bracket, sum and root."""
        done = Conversion(typeset(''.join(PROSE + r'\[' + tex + r'\]' for tex in OPENTYPE_FORMULAS),
                                  r'\usepackage{unicode-math}\setmathfont{latinmodern-math.otf}', engine='xelatex'))
        blocks = done.blocks('equation')
        self.assertEqual(len(blocks), len(OPENTYPE_FORMULAS))
        self.assertEqual([b['tex'] for b in blocks if not b['verified']], [])
        self.assertIn(r'\sum_{n = 1}^{\infty}', blocks[0]['tex'][0])
        self.assertIn(r'\begin{pmatrix}', blocks[3]['tex'][0])

    def test_formulas_next_to_lim_and_max_in_words(self):
        """Only the words lim, max, ... have something under them: not 'minimum' above a line with exponents."""
        text = r'the minimum supply of information limits a detail of ' * 12
        body = r'\parbox{6cm}{\lineskiplimit=-9pt\baselineskip=12pt ' + ' '.join(f'{word} $x^{{2}}$' for word in text.split()) + '}'
        done = Conversion(typeset(body))
        words = ''.join(run['t'] if 'm' not in run else ' ' for block in done.blocks() for run in block.get('runs') or []).split()
        self.assertGreater(sum(word in text.split() for word in words), 0.97 * len(text.split()), done.text())

    def test_wrong_readings_are_not_taken_as_right(self):
        """A reading with a small mistake in it must not be confirmed."""
        import convert
        import verify
        wrong = [
            (r'E=mc^{2}', r'E=mc2'), (r'E=mc^{2}', r'E=mc_{2}'), (r'E=mc^{2}', r'E=mc^{3}'), (r'\frac{a+b}{c-d}=e', r'\frac{c-d}{a+b}=e'),
            (r'\frac{a+b}{c-d}=e', r'a+bc-d=e'), (r'x_{n+1}=x_{n}+h', r'x_{n}+1=x_{n}+h'), (r'x_{n+1}=x_{n}+h', r'x_{n+1}=x_{n}-h'),
            (r'\sqrt{b^{2}-4ac}', r'\sqrt{b^{2}}-4ac'), (r'\sqrt{b^{2}-4ac}', r'b^{2}-4ac'), (r'\sum_{k=1}^{n}a_{k}', r'\sum_{n}^{k=1}a_{k}'),
            (r'\alpha+\beta', r'a+\beta'), (r'a<b', r'a>b'), (r'\begin{pmatrix}a&b\\c&d\end{pmatrix}', r'\begin{pmatrix}a&c\\b&d\end{pmatrix}'),
            (r'x+y', r'x+y+z'), (r'x+y+z', r'x+y'), (r'\bar{x}', r'x'),
        ]
        with tempfile.TemporaryDirectory() as work:
            work = Path(work)
            right = verify.typeset([(tex, r'\displaystyle') for tex, _ in wrong], work, 60)
            entries = lambda which: [(pair[which], r'\displaystyle', page.glyphs, page.rules, 10.0) for pair, page in zip(wrong, right)]
            self.assertEqual(verify.confirm(entries(0), work, 60), [True] * len(wrong))
            confirmed = verify.confirm(entries(1), work, 60)
        self.assertEqual([pair for pair, good in zip(wrong, confirmed) if good], [])
        self.assertTrue(convert)

    def test_formulas_that_do_not_compile_are_found(self):
        import verify
        with tempfile.TemporaryDirectory() as work:
            self.assertEqual(verify.compiles([r'x^{2}', r'x^a^b', r'\frac{a}{b}', r'\nosuchcommand', '', 'a}{b', r'\left( x', r'y'], Path(work), 60),
                             [True, False, True, False, False, False, False, True])


@needs_ocr
@needs_tex
class Scans(unittest.TestCase):
    """The same page, photographed in every way that people photograph pages."""

    @classmethod
    def setUpClass(cls):
        cls.page = picture_of(typeset(r'\section*{Plan}' + (PROSE + r'\par ') * 4))

    def check(self, image, least=0.9, **options):
        done = Conversion(saved(image, **options))
        self.assertTrue(done.result['ok'])
        self.assertEqual(done.pages[0]['route'], 'ocr')
        self.assertGreaterEqual(words_found(done.text()), least)
        return done

    def test_flat(self):
        done = self.check(self.page, quality=80)
        self.assertEqual(done.pages[0]['turn'], 0)
        self.assertIn('recognised', done.notes())
        self.assertEqual(''.join(r['t'] for r in done.blocks('heading')[0]['runs']), 'Plan')

    @needs_tex
    def test_bold_headings_of_the_same_size(self):
        """In a scan, only the thickness of the strokes tells a bold heading from the text."""
        page = picture_of(typeset(r'\parindent=0pt ' + PROSE + r'\par\medskip\textbf{Rules for guests}\par\medskip ' + PROSE + r'\par\medskip\textbf{Opening hours}\par\medskip ' + PROSE))
        done = self.check(page)
        self.assertEqual([words_of(b['runs']) for b in done.blocks('heading')], ['Rules for guests', 'Opening hours'])

    def test_tilted(self):
        for degrees in (3.5, -9):
            with self.subTest(degrees):
                self.check(self.page.rotate(degrees, expand=True, fillcolor=250, resample=Image.BICUBIC))

    def test_turned(self):
        for degrees, turn in ((90, 270), (180, 180), (270, 90)):
            with self.subTest(degrees):
                done = self.check(self.page.rotate(degrees, expand=True))
                self.assertEqual(done.pages[0]['turn'], turn)
                self.assertIn('turned', done.notes())

    def test_as_the_camera_stores_it(self):
        exif = Image.Exif()
        exif[0x0112] = 6  # the camera was held upright, its picture lies on its side
        done = self.check(self.page.rotate(90, expand=True), exif=exif)
        self.assertEqual(done.pages[0]['turn'], 270)

    def test_dim_and_unevenly_lit(self):
        width, height = self.page.size
        light = np.linspace(0.2, 0.7, width)[None, :] * np.linspace(1, 0.6, height)[:, None]
        self.check(Image.fromarray((np.asarray(self.page) * light).astype('uint8')))

    def test_low_resolution(self):
        width, height = self.page.size
        self.check(self.page.resize((width // 2, height // 2), Image.BICUBIC))

    def test_on_a_dark_table_at_an_angle(self):
        import picture
        width, height = self.page.size
        size = int(width * 1.3), int(height * 1.25)
        corners = [(size[0] * .12, size[1] * .09), (size[0] * .87, size[1] * .06), (size[0] * .93, size[1] * .95), (size[0] * .06, size[1] * .9)]
        data = tuple((matrix := picture.homography(corners, [(0, 0), (width, 0), (width, height), (0, height)])).ravel()[:8] / matrix[2, 2])
        sheet = self.page.transform(size, Image.PERSPECTIVE, data, Image.BICUBIC, fillcolor=45)
        done = self.check(sheet)
        # Parts are cut from the photo itself, so their places are in the photo
        for block in done.blocks('paragraph'):
            x0, y0, x1, y1 = block['area']
            self.assertTrue(0.06 * 595 < x0 < x1 < 0.95 * 595)

    def test_an_empty_page(self):
        done = Conversion(saved(Image.new('L', (1200, 1600), 240)))
        self.assertEqual(done.pages[0]['route'], 'picture')

    def test_unsure_words_are_shown_and_not_guessed(self):
        page = picture_of(typeset(PROSE + r'The value $\nabla^{2}\psi_{ij}=\frac{\partial}{\partial t}\Omega^{\alpha}$ is then small. ' + PROSE))
        done = self.check(page)
        cuts = [run for block in done.blocks() for run in block.get('runs', []) if 'cut' in run]
        pictures = done.blocks('picture')
        self.assertTrue(cuts or pictures)

    @needs_fixtures
    def test_fixtures(self):
        done = Conversion((FIXTURES / 'phone-photo.jpg').read_bytes())
        self.assertTrue(done.result['ok'])
        self.assertEqual(done.result['format'], 'jpeg')
        done = Conversion((FIXTURES / 'mixed-scan.pdf').read_bytes())
        self.assertIn('ocr', [page['route'] for page in done.pages])


@needs_worker
class Pictures(unittest.TestCase):
    def test_boxes_find_their_way_back(self):
        """A mark on the page is where the way back says, however the page was turned and tilted."""
        import picture
        page = Image.new('L', (1240, 1754), 255)
        random.seed(3)
        for line in range(30):  # lines of "words", so that there is something to level
            x = 150
            while x < 1050:
                width = random.randint(20, 90)
                page.paste(0, (x, 200 + line * 45, x + width, 214 + line * 45))
                x += width + 14
        mark = (700, 1600, 760, 1640)
        page.paste(0, mark)
        for degrees in (0, 4, 90, -86, 180):
            with self.subTest(degrees), tempfile.TemporaryDirectory() as work:
                turned = page.rotate(degrees, expand=True, fillcolor=255, resample=Image.BICUBIC)
                path = Path(work, 'a.png')
                turned.save(path)
                straight = picture.straighten(path)
                rows, columns = straight.text.shape
                ink = straight.text < 128
                # The mark is the one tall piece of ink
                tall = [(x, y) for y in range(0, rows, 6) for x in range(0, columns, 6) if ink[y:y + 40, x:x + 40].mean() > 0.95]
                self.assertTrue(tall)
                x, y = tall[len(tall) // 2]
                box = straight.back((x, y, x + 40, y + 40))
                part = np.asarray(turned)[int(box[1] * turned.size[1]):int(box[3] * turned.size[1]) or None, int(box[0] * turned.size[0]):int(box[2] * turned.size[0]) or None]
                self.assertLess(part.mean(), 60)


@needs_worker
class HandwritingHook(unittest.TestCase):
    """How an optional handwriting.py is called."""

    READER = '''
def read(path, width, height, seconds, threads):
    assert open(path, 'rb').read(2) == b'P5' and width > 100 and height > 100 and 0 < seconds <= 90 and threads >= 1
    {body}
'''

    def convert(self, body):
        with tempfile.TemporaryDirectory() as program:
            for source in HERE.glob('*.py'):
                shutil.copy(source, program)
            Path(program, 'handwriting.py').write_text(self.READER.format(body=body))
            data = saved(Image.effect_noise((900, 1200), 90))
            with tempfile.TemporaryDirectory() as work:
                done = subprocess.run([sys.executable, '-B', str(Path(program, 'convert.py')), '--input-bytes', str(len(data)), '--work', work, '--seconds', '60'],
                                      input=data, stdout=subprocess.PIPE, stderr=subprocess.PIPE, cwd=work, check=False)
            return json.loads(read_frames(done.stdout)[-1][1])['pages'][0]

    @needs_ocr
    @needs_tex
    def test_its_blocks_are_used_and_its_formulas_tried(self):
        page = self.convert("return [{'type': 'paragraph', 'runs': [{'t': 'by hand '}, {'m': 'x^{2}', 't': 'x2'}, {'m': 'x^a^b', 't': 'xab'}]},"
                            " {'type': 'equation', 'box': [10, 10, 90, 40], 'tex': ['a=b']}]")
        self.assertEqual(page['route'], 'handwriting')
        runs = page['blocks'][0]['runs']
        self.assertEqual([('m' in run, run.get('lost')) for run in runs], [(False, None), (True, None), (False, 1)])
        self.assertTrue(page['blocks'][1]['verified'])

    @needs_ocr
    def test_when_it_cannot_read_or_fails_the_page_is_a_picture(self):
        for body in ('return None', 'raise ValueError("no")'):
            self.assertEqual(self.convert(body)['route'], 'picture')


class OcrBold(unittest.TestCase):
    @unittest.skipUnless(HAS_OCR_UNIT, 'NumPy or pdfminer is not installed')
    def test_two_letter_words_are_not_bold_without_longer_stroke_reference(self):
        width, height = 100, 60
        pixels = bytearray([255] * (width * height))
        for x0 in (12, 42):
            for y in range(12, 38):
                pixels[y * width + x0] = 0
                pixels[y * width + x0 + 1] = 0
        raster = (width, height, bytes(pixels))

        def make_word(text, x0, x1):
            word = ocr.Word()
            word.text, word.confidence = text, 95.0
            word.x0, word.y0, word.x1, word.y1 = x0, 10, x1, 40
            word.line = (1, 1, 1)
            return word

        words = [make_word('in', 10, 30), make_word('to', 40, 60)]
        page, _ = ocr.to_page(words, raster, 1, 595, 842, 300 / 72)
        self.assertTrue(page.glyphs)
        self.assertTrue(all(word.stroke > 0 for word in words))
        self.assertFalse(any(glyph.font.bold for glyph in page.glyphs))
        self.assertFalse(ocr.is_bold(words, 0.0))
        self.assertTrue(ocr.is_bold(words, 0.02))

    @unittest.skipUnless(HAS_OCR_UNIT, 'NumPy or pdfminer is not installed')
    def test_hindi_lines_with_punctuation_are_not_doubtful(self):
        def make_word(text):
            word = ocr.Word()
            word.text, word.confidence = text, 95.0
            word.x0, word.y0, word.x1, word.y1 = 0, 0, 50, 14
            word.line = (1, 1, 1)
            return word

        def make_line(text):
            return [make_word(tok) for tok in text.split()]

        self.assertFalse(ocr.is_doubtful(make_line('सभी छात्रों को सूचित किया जाता है (पुस्तकालय बंद)।')))
        self.assertFalse(ocr.is_doubtful(make_line('समय — सोमवार से शुक्रवार')))
        self.assertFalse(ocr.is_doubtful(make_line('फ़ैसला और आँखें बंद — ज़रूरी सूचना।')))
        self.assertTrue(ocr.is_doubtful(make_line('१ + २ = ३')))
        self.assertTrue(ocr.is_doubtful(make_line('a + b = c')))
        self.assertTrue(ocr.is_doubtful(make_line('E = mc^2')))
        self.assertIsInstance(ocr.is_doubtful([]), bool)
        self.assertFalse(ocr.is_doubtful(make_line(' '.join(['सूचना।'] * 500))))
        for word in ('जाता', 'किया', 'बंद', 'करें', 'होता', 'मंडी'):
            self.assertTrue(ocr.is_prose(make_word(word)), word)
        for non_prose in ('क।ख', '१२३', 'a½b'):
            self.assertFalse(ocr.is_prose(make_word(non_prose)), non_prose)
            self.assertFalse(ocr.is_prose_token(non_prose), non_prose)


class PageRouting(unittest.TestCase):
    """Checks for page_routing.find_gutter without requiring optional worker packages."""

    @staticmethod
    def line(x0, y0, x1, y1, text):
        words = text.split()
        step = (x1 - x0) / max(1, len(words))
        return {
            'box': (x0, y0, x1, y1),
            'words': [{'text': word, 'box': (x0 + i * step, y0, x0 + (i + 1) * step, y1)} for i, word in enumerate(words)],
        }

    def test_four_column_table_is_not_split_into_two_columns(self):
        import page_routing
        lines = []
        for row in range(10):
            y = 100 + row * 20
            lines += [
                self.line(54, y, 80, y + 10, str(row + 1)),
                self.line(100, y, 220, y + 10, f'Item {row + 1}'),
                self.line(310, y, 390, y + 10, f'Lab {row % 5 + 1}'),
                self.line(420, y, 470, y + 10, str((row + 1) * 2)),
            ]
        self.assertIsNone(page_routing.find_gutter(lines, 595))

    def test_two_column_short_centred_title_keeps_true_gutter(self):
        import page_routing
        lines = [
            self.line(255, 60, 340, 76, 'A Brief Note'),
            self.line(278, 84, 317, 96, 'J. Doe'),
        ]
        for row in range(8):
            y = 130 + row * 16
            lines.append(self.line(50, y, 240, y + 10, f'left word {row} alpha beta gamma'))
            lines.append(self.line(315, y, 545, y + 10, f'right word {row} delta epsilon zeta'))
        gutter = page_routing.find_gutter(lines, 595)
        self.assertIsNotNone(gutter)
        self.assertGreater(gutter, 255)
        self.assertLess(gutter, 315)

    def test_narrow_two_column_body_with_wide_headers_keeps_gutter(self):
        import page_routing
        lines = [self.line(54, 30 + i * 12, 541, 40 + i * 12, 'Wide header footer line spanning margin width') for i in range(4)]
        for row in range(10):
            y = 120 + row * 16
            lines.append(self.line(110, y, 270, y + 10, f'left {row} alpha beta gamma'))
            lines.append(self.line(325, y, 485, y + 10, f'right {row} delta epsilon zeta'))
        gutter = page_routing.find_gutter(lines, 595)
        self.assertIsNotNone(gutter)
        self.assertGreaterEqual(gutter, 270)
        self.assertLessEqual(gutter, 325)


@needs_worker
class LayoutDetails(unittest.TestCase):
    """Targeted layout and maths checks that do not require TeX or Tesseract."""

    class Font:
        def __init__(self, name='Times', kind='text', bold=False, italic=False, whole=False, mono=False, caps=False):
            self.name, self.kind, self.bold, self.italic = name, kind, bold, italic
            self.mono, self.caps, self.legacy, self.cut = mono, caps, False, False
            self.whole, self.table = whole, None

    @classmethod
    def add_line(cls, page, x, base, text, size=10.0, font=None, center=None):
        import glyphs
        font = font or cls.Font()
        cw, sw = 0.5 * size, 0.28 * size
        if center is not None:
            x = center - sum(sw if ch == ' ' else cw for ch in text) / 2
        if font.whole:
            for word in text.split(' '):
                if not word:
                    x += sw
                    continue
                width = len(word) * cw
                page.glyphs.append(glyphs.Glyph(word, x, base - 0.75 * size, x + width, base + 0.22 * size, base, size, font))
                x += width + sw
            return
        for ch in text:
            width = sw if ch == ' ' else cw
            if ch != ' ':
                page.glyphs.append(glyphs.Glyph(ch, x, base - 0.75 * size, x + width, base + 0.22 * size, base, size, font))
            x += width

    @staticmethod
    def build(page, recognised=False):
        import layout
        doc = layout.Document()
        entry = doc.add(page, recognised=recognised)
        return layout.PageBlocks(doc, entry, 0).build(), entry

    def test_two_column_short_centred_title_and_authors_stay_in_order(self):
        import glyphs
        page = glyphs.Page(1, 595, 842, 0)
        bold, reg = self.Font(bold=True), self.Font()
        self.add_line(page, 0, 75, 'A Two-Column Study', 16, bold, center=297.5)
        self.add_line(page, 0, 96, 'A. One    B. Two', 11, reg, center=297.5)
        for index in range(6):
            self.add_line(page, 50, 148 + index * 14, f'L{index} northern slope survey line data.', 10, reg)
            self.add_line(page, 315, 148 + index * 14, f'R{index} southern slope survey line data.', 10, reg)
        self.add_line(page, 315, 240, '1. Right column first item.', 10, reg)
        self.add_line(page, 315, 256, '2. Right column second item.', 10, reg)
        blocks, entry = self.build(page)
        self.assertEqual(entry['columns'], 2)
        self.assertEqual(blocks[0]['type'], 'heading')
        self.assertEqual(blocks[0]['level'], 0)
        self.assertEqual(words_of(blocks[0]['runs']), 'A Two-Column Study')
        self.assertEqual(blocks[1]['type'], 'author')
        self.assertEqual(words_of(blocks[1]['runs']), 'A. One B. Two')
        self.assertEqual([b['label'] for b in blocks if b['type'] == 'item'], ['1.', '2.'])

    def test_a_paper_in_the_ieee_style(self):
        """Its abstract, its long headings, and a caption that stands under its own label, over the table."""
        import glyphs
        page = glyphs.Page(1, 612, 792, 0)
        bold, reg, italic = self.Font(bold=True), self.Font(), self.Font(italic=True)

        def small_caps(x, base, text):  # 'WATER' with a large W, as TeX sets it when the font has no small capitals
            for word in text.split(' '):
                for at, char in enumerate(word):
                    size = 10 if char.isupper() else 8
                    self.add_line(page, x, base, char.upper(), size, reg)
                    x += 0.5 * size
                x += 2.8

        self.add_line(page, 0, 70, 'Water on Hill Roads', 24, reg, center=306)
        self.add_line(page, 0, 100, 'First Author and Second Author', 11, reg, center=306)
        self.add_line(page, 49, 140, 'Abstract—We say which of the roads was wet.xxxxxxxx', 10, bold)
        for index in range(3):
            self.add_line(page, 49, 152 + index * 12, f'L{index} the gauges were read each day at eight in the first', 10, reg)
        small_caps(70, 210, 'I. What We Have Learned From It')
        small_caps(120, 222, 'for roads')
        for index in range(3):
            self.add_line(page, 49, 240 + index * 12, f'L{index} the gauges were read each day at eight in the next', 10, reg)
        self.add_line(page, 49, 294, 'A. The gauges on the northern side of the valley and how', 10, italic)
        self.add_line(page, 49, 306, 'they were read', 10, italic)
        for index in range(20):
            self.add_line(page, 49, 322 + index * 12, f'L{index} the gauges were read each day at eight in the last', 10, reg)
        self.add_line(page, 0, 144, 'TABLE I', 8, reg, center=437)
        self.add_line(page, 0, 154, 'Mean depth of water at the four gauges between June and September', 8, reg, center=437)
        self.add_line(page, 0, 164, 'on the days when they could be read', 8, reg, center=437)
        for y in (172, 188, 230):
            page.rules.append((330, y, 544, y + 0.4))
        for y, cells in ((184, ('Gauge', 'Depth')), (200, ('north', '1.25')), (212, ('south', '2.50')), (224, ('west', '3.75'))):
            for x, cell in zip((336, 480), cells):
                self.add_line(page, x, y, cell, 8, reg)
        for index in range(25):
            self.add_line(page, 312, 262 + index * 12, f'R{index} the gauges were read each day at eight in the right', 10, reg)
        blocks, entry = self.build(page)
        self.assertEqual(entry['columns'], 2)
        self.assertEqual([(b['level'], b['number'], words_of(b['runs']).lower()) for b in blocks if b['type'] == 'heading'],
                         [(0, None, 'water on hill roads'), (1, 'I.', 'what we have learned from it for roads'),
                          (2, 'A.', 'the gauges on the northern side of the valley and how they were read')])
        self.assertEqual([words_of(b['runs']) for b in blocks if b['type'] == 'author'], ['First Author and Second Author'])
        table, = [b for b in blocks if b['type'] == 'table']
        self.assertEqual(table['label'], {'word': 'TABLE', 'number': 'I'})
        self.assertEqual(words_of(table['caption']), 'Mean depth of water at the four gauges between June and September '
                                                     'on the days when they could be read')

    def test_large_signs_of_the_times_and_palatino_maths_fonts(self):
        import glyphs
        kinds = {name: next((kind for pattern, _, kind in glyphs.TEX_FONTS if pattern.search(name)), None)
                 for name in ('txexs', 'pxexs', 'txsys', 'pxsys', 'CMEX10', 'NewTXMI')}
        self.assertEqual(kinds, {'txexs': 'big', 'pxexs': 'big', 'txsys': 'symbol', 'pxsys': 'symbol', 'CMEX10': 'big', 'NewTXMI': kinds['NewTXMI']})
        self.assertGreater(glyphs.OMX_DEPTH[213], glyphs.OMX_DEPTH[205])  # a sum on a line of its own, and one in the text
        self.assertTrue(glyphs.SYMBOL_FONT.match('StandardSymL'))
        self.assertFalse(glyphs.SYMBOL_FONT.match('CMSY10'))

    def test_hindi_numbered_list_items_are_not_headings(self):
        import glyphs
        for whole, recognised in ((False, False), (True, True)):
            with self.subTest(recognised=recognised):
                page = glyphs.Page(1, 595, 842, 0)
                bold, reg = self.Font(bold=True, whole=whole), self.Font(whole=whole)
                self.add_line(page, 0, 70, 'सूचना', 14, bold, center=297.5)
                self.add_line(page, 54, 110, 'सभी छात्रों को सूचित किया जाता है।', 11, reg)
                self.add_line(page, 54, 140, '१. पहली शर्त का पालन करें।', 11, reg)
                self.add_line(page, 54, 160, '२. दूसरी शर्त भी आवश्यक है।', 11, reg)
                self.add_line(page, 54, 190, '1. पुस्तकालय नौ बजे खुलेगा।', 11, reg)
                self.add_line(page, 54, 210, '2. पठन कक्ष शाम पाँच बजे बंद होगा।', 11, reg)
                blocks, _ = self.build(page, recognised=recognised)
                self.assertEqual([b['label'] for b in blocks if b['type'] == 'item'], ['१.', '२.', '1.', '2.'])
                self.assertEqual([words_of(b['runs']) for b in blocks if b['type'] == 'heading'], ['सूचना'])

    def test_separate_booktabs_tables_stay_apart(self):
        import glyphs
        for between in ('Table 3: Second table', 'This prose paragraph sits strictly between the two tables without rules.'):
            with self.subTest(between=between):
                page = glyphs.Page(1, 595, 842, 0)
                bold, reg = self.Font(bold=True), self.Font()
                self.add_line(page, 54, 70, 'Intro paragraph that spans across the page before the first table.', 10, reg)
                page.rules += [(54, 90, 450, 90.5), (54, 109, 450, 109.5), (54, 146, 450, 146.5)]
                self.add_line(page, 60, 104, 'Name', 10, bold)
                self.add_line(page, 220, 104, 'Score', 10, bold)
                self.add_line(page, 60, 123, 'Alpha', 10, reg)
                self.add_line(page, 220, 123, '90', 10, reg)
                self.add_line(page, 60, 139, 'Beta', 10, reg)
                self.add_line(page, 220, 139, '80', 10, reg)
                self.add_line(page, 54, 180, between, 10, reg)
                page.rules += [(54, 210, 450, 210.5), (54, 229, 450, 229.5), (54, 266, 450, 266.5)]
                self.add_line(page, 60, 224, 'City', 10, bold)
                self.add_line(page, 220, 224, 'Rain', 10, bold)
                self.add_line(page, 60, 243, 'North', 10, reg)
                self.add_line(page, 220, 243, '100', 10, reg)
                self.add_line(page, 60, 259, 'South', 10, reg)
                self.add_line(page, 220, 259, '80', 10, reg)
                blocks, _ = self.build(page)
                tables = [b for b in blocks if b['type'] == 'table']
                self.assertEqual(len(tables), 2)
                self.assertEqual(len(tables[0]['rows']), 3)
                self.assertEqual(len(tables[1]['rows']), 3)

        # Single booktabs table with a two-line note row right before bottomrule stays one table
        page = glyphs.Page(1, 595, 842, 0)
        bold, reg = self.Font(bold=True), self.Font()
        page.rules += [(54, 80, 450, 80.5), (54, 100, 450, 100.5), (54, 136, 450, 136.5), (54, 175, 450, 175.5)]
        self.add_line(page, 60, 94, 'Method', 10, bold)
        self.add_line(page, 220, 94, 'Error', 10, bold)
        self.add_line(page, 60, 114, 'First', 10, reg)
        self.add_line(page, 220, 114, '1.2', 10, reg)
        self.add_line(page, 60, 128, 'Second', 10, reg)
        self.add_line(page, 220, 128, '1.4', 10, reg)
        self.add_line(page, 60, 150, 'Note: all times were measured on a single core using default flags', 10, reg)
        self.add_line(page, 60, 164, 'and averaged over ten independent runs across all test sets.', 10, reg)
        blocks, _ = self.build(page)
        tables = [b for b in blocks if b['type'] == 'table']
        self.assertEqual(len(tables), 1)
        self.assertEqual(len(tables[0]['rows']), 5)

        # Table whose data cells start with "Table N" or "Fig. N." stays one table
        page = glyphs.Page(1, 595, 842, 0)
        page.rules += [(54, 80, 450, 80.5), (54, 100, 450, 100.5), (54, 130, 450, 130.5), (54, 180, 450, 180.5)]
        self.add_line(page, 60, 94, 'Reference', 10, bold)
        self.add_line(page, 260, 94, 'Count', 10, bold)
        self.add_line(page, 60, 116, 'Table 1:', 10, reg)
        self.add_line(page, 260, 116, '42', 10, reg)
        self.add_line(page, 60, 148, 'Fig. 2.', 10, reg)
        self.add_line(page, 260, 148, '55', 10, reg)
        self.add_line(page, 60, 166, 'Table 3', 10, reg)
        self.add_line(page, 260, 166, '61', 10, reg)
        blocks, _ = self.build(page)
        tables = [b for b in blocks if b['type'] == 'table']
        self.assertEqual(len(tables), 1)
        self.assertEqual(len(tables[0]['rows']), 4)

        # A one-line note overhanging a rule by 2-3 pt stays inside its table
        page = glyphs.Page(1, 595, 842, 0)
        page.rules += [(54, 80, 450, 80.5), (54, 100, 450, 100.5), (54, 130, 450, 130.5), (54, 152, 450, 152.5)]
        self.add_line(page, 60, 94, 'A', 10, bold)
        self.add_line(page, 260, 94, 'B', 10, bold)
        self.add_line(page, 60, 118, '1', 10, reg)
        self.add_line(page, 260, 118, '2', 10, reg)
        self.add_line(page, 52, 143, 'Note: long description filling the whole width of this table row right across the edge.', 10, reg)
        blocks, _ = self.build(page)
        tables = [b for b in blocks if b['type'] == 'table']
        self.assertEqual(len(tables), 1)
        self.assertEqual(len(tables[0]['rows']), 3)

        # A note row with booktabs \addlinespace (1.65 * body) stays inside its table
        page = glyphs.Page(1, 595, 842, 0)
        page.rules += [(54, 80, 450, 80.5), (54, 100, 450, 100.5), (54, 136, 450, 136.5), (54, 158, 450, 158.5)]
        self.add_line(page, 60, 94, 'Method', 10, bold)
        self.add_line(page, 220, 94, 'Error', 10, bold)
        self.add_line(page, 60, 114, 'First', 10, reg)
        self.add_line(page, 220, 114, '1.2', 10, reg)
        self.add_line(page, 60, 128, 'Second', 10, reg)
        self.add_line(page, 220, 128, '1.4', 10, reg)
        self.add_line(page, 60, 153, 'Note: all times were measured on a single core using default flags here.', 10, reg)
        blocks, _ = self.build(page)
        tables = [b for b in blocks if b['type'] == 'table']
        self.assertEqual(len(tables), 1)
        self.assertEqual(len(tables[0]['rows']), 4)

        # A bare "Table 1" data cell with an empty second column stays inside its table
        page = glyphs.Page(1, 595, 842, 0)
        page.rules += [(54, 80, 450, 80.5), (54, 100, 450, 100.5), (54, 130, 450, 130.5), (54, 170, 450, 170.5)]
        self.add_line(page, 60, 94, 'Source', 10, bold)
        self.add_line(page, 260, 94, 'Count', 10, bold)
        self.add_line(page, 60, 116, 'Alpha', 10, reg)
        self.add_line(page, 260, 116, '10', 10, reg)
        self.add_line(page, 60, 150, 'Table 1', 10, reg)
        blocks, _ = self.build(page)
        tables = [b for b in blocks if b['type'] == 'table']
        self.assertEqual(len(tables), 1)
        self.assertEqual(len(tables[0]['rows']), 3)

        # A Hindi caption separates two booktabs tables
        page = glyphs.Page(1, 595, 842, 0)
        page.rules += [(54, 90, 450, 90.5), (54, 109, 450, 109.5), (54, 146, 450, 146.5)]
        self.add_line(page, 60, 104, 'नाम', 10, bold)
        self.add_line(page, 220, 104, 'मान', 10, bold)
        self.add_line(page, 60, 123, 'क', 10, reg)
        self.add_line(page, 220, 123, '90', 10, reg)
        self.add_line(page, 60, 139, 'ख', 10, reg)
        self.add_line(page, 220, 139, '80', 10, reg)
        self.add_line(page, 54, 180, 'तालिका 2: दूसरी तालिका', 10, reg)
        page.rules += [(54, 210, 450, 210.5), (54, 229, 450, 229.5), (54, 266, 450, 266.5)]
        self.add_line(page, 60, 224, 'शहर', 10, bold)
        self.add_line(page, 220, 224, 'वर्षा', 10, bold)
        self.add_line(page, 60, 243, 'मंडी', 10, reg)
        self.add_line(page, 220, 243, '100', 10, reg)
        self.add_line(page, 60, 259, 'शिमला', 10, reg)
        self.add_line(page, 220, 259, '80', 10, reg)
        blocks, _ = self.build(page)
        tables = [b for b in blocks if b['type'] == 'table']
        self.assertEqual(len(tables), 2)

    def test_narrow_two_column_body_with_wide_headers_stays_two_columns(self):
        import glyphs
        page = glyphs.Page(1, 595, 842, 0)
        reg = self.Font()
        for index in range(4):
            self.add_line(page, 54, 30 + index * 12, 'Annual Technical Report of Physics Department and Labs in India 2026 -- Volume 12 Series Notes', 10.2, reg)
        for index in range(14):
            self.add_line(page, 110, 120 + index * 14, f'L{index} short left col words here', 10, reg)
            self.add_line(page, 325, 120 + index * 14, f'R{index} short right col words ok', 10, reg)
        _, entry = self.build(page)
        self.assertEqual(entry['columns'], 2)

    def test_title_case_headings_starting_with_a_or_i_keep_first_word(self):
        import glyphs
        page = glyphs.Page(1, 595, 842, 0)
        bold, reg = self.Font(bold=True), self.Font()
        entries = [
            ('A Plan for Labs', None, 'A Plan for Labs'),
            ('I Saw the Slope', None, 'I Saw the Slope'),
            ('A. Background', 'A.', 'Background'),
            ('A.1 Detail', 'A.1', 'Detail'),
            ('I. First', 'I.', 'First'),
        ]
        for index, (text, _, _) in enumerate(entries):
            self.add_line(page, 54, 80 + index * 32, text, 12, bold)
            self.add_line(page, 54, 96 + index * 32, 'Ordinary body text under the heading.', 10, reg)
        blocks, _ = self.build(page)
        headings = [(b['number'], words_of(b['runs'])) for b in blocks if b['type'] == 'heading']
        self.assertEqual(headings, [(number, title) for _, number, title in entries])

    def test_degree_symbol_avoids_double_superscript(self):
        import glyphs
        import maths
        reg = self.Font()
        math_font = self.Font(name='CMMI10', kind='math', italic=True)
        raised = [
            glyphs.Glyph('9', 10, 2, 15, 10, 10, 10, reg),
            glyphs.Glyph('0', 15.5, 2, 20.5, 10, 10, 10, reg),
            glyphs.Glyph('°', 21, 0, 24, 5, 6.5, 7, reg),
        ]
        self.assertEqual(maths.to_tex(raised, []), r'90^{\circ}')
        baseline = [
            glyphs.Glyph('x', 10, 2, 15, 10, 10, 10, math_font),
            glyphs.Glyph('°', 15.5, 2, 19, 10, 10, 10, reg),
            glyphs.Glyph('2', 19.5, 0, 23, 5, 6.2, 7, reg),
        ]
        self.assertEqual(maths.to_tex(baseline, []), r'x^{\circ}{}^{2}')
        deg_sub_sup = [
            glyphs.Glyph('x', 10, 2, 15, 10, 10, 10, math_font),
            glyphs.Glyph('°', 15.5, 2, 19, 10, 10, 10, reg),
            glyphs.Glyph('1', 19.5, 7, 23, 12, 11.5, 7, reg),
            glyphs.Glyph('2', 19.5, 0, 23, 5, 6.2, 7, reg),
        ]
        self.assertEqual(maths.to_tex(deg_sub_sup, []), r'x^{\circ}_{1}{}^{2}')
        double_deg = [
            glyphs.Glyph('9', 10, 2, 15, 10, 10, 10, reg),
            glyphs.Glyph('°', 15.5, 0, 18.5, 5, 6.5, 7, reg),
            glyphs.Glyph('°', 19, 0, 22, 5, 6.5, 7, reg),
        ]
        self.assertEqual(maths.to_tex(double_deg, []), r'9^{\circ\circ}')

    def test_baseline_rule_underscores_in_identifiers(self):
        import glyphs

        def add_with_rules(page, x, base, text, size, font, rule_w=0.3, gap_l=0.06, gap_r=0.0, y_shift=-0.2, thick=0.4):
            cw = 0.5 * size
            for ch in text:
                if ch == ' ':
                    x += 0.28 * size
                elif ch == '_':
                    rx0 = x + gap_l * size
                    rx1 = rx0 + rule_w * size
                    page.rules.append((rx0, base + y_shift - thick / 2, rx1, base + y_shift + thick / 2))
                    x = rx1 + gap_r * size
                else:
                    page.glyphs.append(glyphs.Glyph(ch, x, base - 0.75 * size, x + cw, base + 0.22 * size, base, size, font))
                    x += cw
            return x

        # OT1 roman and OT1 typewriter rules become underscores; T1/typewriter literal '_' stays
        page = glyphs.Page(1, 595, 842, 0)
        cmr = self.Font(name='CMR10')
        cmtt = self.Font(name='CMTT10', mono=True)
        ectt = self.Font(name='ECTT1000', mono=True)
        add_with_rules(page, 54, 100, 'Call kpca_preimage_rbf here.', 10.0, cmr)
        add_with_rules(page, 54, 120, 'Run ', 10.0, cmr)
        add_with_rules(page, 74, 120, 'load_digits()', 10.0, cmtt, rule_w=0.315, gap_l=0.063)
        self.add_line(page, 54, 140, 'kpca_preimage_rbf', 10.0, ectt)
        blocks, entry = self.build(page)
        self.assertEqual(entry['unsure_rules'], 0)
        texts = [words_of(b.get('runs')) for b in blocks if b['type'] == 'paragraph']
        self.assertIn('Call kpca_preimage_rbf here.', texts)
        self.assertIn('Run load_digits()', texts)
        tt_runs = [r for b in blocks if b['type'] == 'paragraph' for r in b['runs'] if r.get('tt')]
        self.assertIn({'t': 'load_digits()', 'tt': 1}, tt_runs)
        # Keep literal '_' in typewriter line whether emitted as code or paragraph
        import layout
        for block in blocks:
            if block['type'] == 'code':
                layout.finish_code(block)
        all_text = ' '.join(
            [words_of(b.get('runs')) for b in blocks if b['type'] == 'paragraph']
            + [' '.join(b.get('lines', [])) for b in blocks if b['type'] == 'code']
        )
        self.assertEqual(all_text.count('kpca_preimage_rbf'), 2)

        # OT1 typewriter code line with rule underscores survives finish_code
        page = glyphs.Page(1, 595, 842, 0)
        add_with_rules(page, 54, 100, 'load_digits()', 10.0, cmtt, rule_w=0.315, gap_l=0.063)
        blocks, entry = self.build(page)
        self.assertEqual(entry['unsure_rules'], 0)
        [code_block] = [b for b in blocks if b['type'] == 'code']
        layout.finish_code(code_block)
        self.assertEqual(code_block['lines'], ['load_digits()'])

        # Explicit space glyph inside the rule gap does not split the identifier
        page = glyphs.Page(1, 595, 842, 0)
        x = 54.0
        for ch in 'kpca':
            page.glyphs.append(glyphs.Glyph(ch, x, 92.5, x + 5.0, 102.2, 100.0, 10.0, cmr))
            x += 5.0
        page.glyphs.append(glyphs.Glyph(' ', x, 92.5, x + 4.6, 102.2, 100.0, 10.0, cmr))
        page.rules.append((x + 1.6, 99.6, x + 4.6, 100.0))
        x += 4.6
        for ch in 'preimage':
            page.glyphs.append(glyphs.Glyph(ch, x, 92.5, x + 5.0, 102.2, 100.0, 10.0, cmr))
            x += 5.0
        blocks, entry = self.build(page)
        self.assertEqual(entry['unsure_rules'], 0)
        self.assertEqual([words_of(b.get('runs')) for b in blocks if b['type'] == 'paragraph'], ['kpca_preimage'])

        # Real underlines, fraction bar, table lines and footnote line must not become '_'
        page = glyphs.Page(1, 595, 842, 0)
        math_f = self.Font(name='CMMI10', kind='math', italic=True)
        bold = self.Font(name='CMBX10', bold=True)
        self.add_line(page, 54, 80, 'load', 10.0, cmr)
        page.rules.append((54, 81.2, 74, 81.6))  # \underline{load}
        self.add_line(page, 90, 80, 'abc', 10.0, cmr)
        page.rules.append((95, 81.2, 100, 81.6))  # a\underline{b}c
        # Fraction 1 + a/b + 2
        self.add_line(page, 54, 120, '1 +', 10.0, cmr)
        page.glyphs.append(glyphs.Glyph('a', 74, 108, 79, 115, 113.5, 7.0, math_f))
        page.rules.append((73.5, 117.3, 79.5, 117.7))
        page.glyphs.append(glyphs.Glyph('b', 74, 119, 79, 126, 124.5, 7.0, math_f))
        self.add_line(page, 82, 120, '+ 2', 10.0, cmr)
        # Table
        page.rules += [(54, 150, 260, 150.5), (54, 168, 260, 168.5), (54, 196, 260, 196.5)]
        self.add_line(page, 60, 163, 'ColA', 10.0, bold)
        self.add_line(page, 180, 163, 'ColB', 10.0, bold)
        self.add_line(page, 60, 180, 'x', 10.0, cmr)
        self.add_line(page, 180, 180, '1', 10.0, cmr)
        # Footnote line and footnote
        self.add_line(page, 54, 700, 'Body line above the footnote rule.', 10.0, cmr)
        page.rules.append((54, 710, 190, 710.4))
        self.add_line(page, 54, 725, 'Footnote text below the rule.', 8.0, cmr)
        blocks, entry = self.build(page)
        self.assertEqual(entry['unsure_rules'], 0)
        joined = ' '.join(words_of(b.get('runs')) for b in blocks if 'runs' in b)
        self.assertNotIn('_', joined)

        # Short rule underscore inside a table cell is also restored
        page = glyphs.Page(1, 595, 842, 0)
        page.rules += [(54, 80, 320, 80.5), (54, 100, 320, 100.5), (54, 128, 320, 128.5)]
        self.add_line(page, 60, 94, 'Function', 10.0, bold)
        self.add_line(page, 220, 94, 'Count', 10.0, bold)
        add_with_rules(page, 60, 114, 'load_digits()', 10.0, cmtt, rule_w=0.315, gap_l=0.063)
        self.add_line(page, 220, 114, '42', 10.0, cmr)
        blocks, entry = self.build(page)
        [table] = [b for b in blocks if b['type'] == 'table']
        self.assertEqual(words_of(table['rows'][1][0]), 'load_digits()')
        self.assertEqual(entry['unsure_rules'], 0)

        # Ambiguous short baseline rules are not converted and raise unsure_rules
        for label, builder in (
            ('lowered', lambda p: add_with_rules(p, 54, 100, 'a_b', 10.0, cmr, y_shift=1.4)),
            ('trailing', lambda p: add_with_rules(p, 54, 100, 'foo_ bar', 10.0, cmr)),
            ('spaced', lambda p: add_with_rules(p, 54, 100, 'a _ b', 10.0, cmr)),
            ('double', lambda p: add_with_rules(p, 54, 100, 'a__b', 10.0, cmr)),
        ):
            with self.subTest(label=label):
                page = glyphs.Page(1, 595, 842, 0)
                builder(page)
                blocks, entry = self.build(page)
                self.assertGreater(entry['unsure_rules'], 0)
                self.assertNotIn('_', ' '.join(words_of(b.get('runs')) for b in blocks if 'runs' in b))

        # Non-finite rule coordinates and empty pages with rules are handled cleanly
        page = glyphs.Page(1, 595, 842, 0)
        self.add_line(page, 54, 100, 'ab', 10.0, cmr)
        page.rules += [(float('nan'), 99, 62, 100), (54, float('inf'), 62, float('inf'))]
        blocks, entry = self.build(page)
        self.assertEqual(entry['unsure_rules'], 0)
        self.assertEqual([words_of(b.get('runs')) for b in blocks if 'runs' in b], ['ab'])
        empty = glyphs.Page(1, 595, 842, 0)
        empty.rules = [(50, 50, 54, 50.4), (50, 100, 300, 100.4)]
        blocks, entry = self.build(empty)
        self.assertEqual((blocks, entry['unsure_rules']), ([], 0))

    def test_two_line_headings_stay_one_heading(self):
        import glyphs

        def add_body(page, y_start, count=4):
            reg = self.Font(name='CMR10')
            for i in range(count):
                self.add_line(page, 54, y_start + i * 12, 'Ordinary body text fills this line across the page width.', 10.0, reg)

        # Numbered level-1 heading (12pt bold -> line 2 alone would be level 2)
        # Numbered level-2 heading (14.4pt bold -> line 2 alone would be level 1)
        # Numbered level-2 heading (10pt bold -> line 2 alone would be level 3)
        page = glyphs.Page(1, 595, 842, 0)
        bold12 = self.Font(name='CMBX12', bold=True)
        bold10 = self.Font(name='CMBX10', bold=True)
        self.add_line(page, 54, 70, '1. Long Heading About Kernel Principal', 12.0, bold12)
        self.add_line(page, 54, 85, 'Component Analysis', 12.0, bold12)
        add_body(page, 105)
        self.add_line(page, 54, 175, '1.1 Long Subsection Heading Spanning', 14.4, bold12)
        self.add_line(page, 54, 193, 'Across Two Lines', 14.4, bold12)
        add_body(page, 215)
        self.add_line(page, 54, 285, '1.2 Compact Bold Heading That', 10.0, bold10)
        self.add_line(page, 54, 297, 'Continues Here', 10.0, bold10)
        add_body(page, 315)
        # Three-line heading
        self.add_line(page, 54, 385, '1.3 First Line of Heading', 12.0, bold12)
        self.add_line(page, 54, 400, 'Second Line of Heading', 12.0, bold12)
        self.add_line(page, 54, 415, 'Third Line', 12.0, bold12)
        add_body(page, 435)
        # Two numbered headings stay separate
        self.add_line(page, 54, 505, '2. First Numbered Heading', 12.0, bold12)
        self.add_line(page, 54, 520, '3. Second Numbered Heading', 12.0, bold12)
        add_body(page, 540)
        # Different font family at same size and boldness stays separate
        sans12 = self.Font(name='CMSSBX12', bold=True)
        self.add_line(page, 54, 610, '4. Serif Heading Line', 12.0, bold12)
        self.add_line(page, 54, 625, 'Sans Line After It', 12.0, sans12)
        add_body(page, 645)
        import layout
        doc = layout.Document()
        doc_entry = doc.add(page)
        builder = layout.PageBlocks(doc, doc_entry, 0)
        blocks = builder.build()
        self.assertEqual(builder.unsure_headings, 0)
        self.assertEqual(
            [(b['level'], b['number'], words_of(b['runs'])) for b in blocks if b['type'] == 'heading'],
            [
                (1, '1.', 'Long Heading About Kernel Principal Component Analysis'),
                (2, '1.1', 'Long Subsection Heading Spanning Across Two Lines'),
                (2, '1.2', 'Compact Bold Heading That Continues Here'),
                (2, '1.3', 'First Line of Heading Second Line of Heading Third Line'),
                (1, '2.', 'First Numbered Heading'),
                (1, '3.', 'Second Numbered Heading'),
                (1, '4.', 'Serif Heading Line'),
                (2, None, 'Sans Line After It'),
            ],
        )

        # Ambiguous gap (1.7em between same-font heading lines) stays separate and sets unsure_headings
        page = glyphs.Page(1, 595, 842, 0)
        self.add_line(page, 54, 70, 'First Heading Line', 12.0, bold12)
        self.add_line(page, 54, 90.4, 'Second Heading Line', 12.0, bold12)
        add_body(page, 115)
        doc = layout.Document()
        doc_entry = doc.add(page)
        builder = layout.PageBlocks(doc, doc_entry, 0)
        blocks = builder.build()
        self.assertEqual([words_of(b['runs']) for b in blocks if b['type'] == 'heading'], ['First Heading Line', 'Second Heading Line'])
        self.assertEqual(builder.unsure_headings, 1)

        # Bold sentence right under bold heading (heading_level returns None) sets unsure_headings
        page = glyphs.Page(1, 595, 842, 0)
        self.add_line(page, 54, 70, '1.1 Problem Statement', 10.0, bold10)
        self.add_line(page, 54, 82, 'Solve the following kernel problem using Python and report all errors.', 10.0, bold10)
        add_body(page, 102)
        doc = layout.Document()
        doc_entry = doc.add(page)
        builder = layout.PageBlocks(doc, doc_entry, 0)
        blocks = builder.build()
        self.assertEqual([words_of(b['runs']) for b in blocks if b['type'] == 'heading'], ['Problem Statement'])
        self.assertEqual(builder.unsure_headings, 1)

        # Two-line title (level 0) stays one title; Abstract (level 1) after title stays separate with no note
        page = glyphs.Page(1, 595, 842, 0)
        self.add_line(page, 0, 70, 'My Study Title', 16.0, bold12, center=297.5)
        self.add_line(page, 0, 89.2, 'Second Line of Title', 16.0, bold12, center=297.5)
        self.add_line(page, 0, 112, 'Abstract', 12.0, bold12, center=297.5)
        add_body(page, 136)
        doc = layout.Document()
        doc_entry = doc.add(page)
        builder = layout.PageBlocks(doc, doc_entry, 0)
        blocks = builder.build()
        self.assertEqual(
            [(b['level'], words_of(b['runs'])) for b in blocks if b['type'] == 'heading'],
            [(0, 'My Study Title Second Line of Title'), (2, 'Abstract')],
        )
        self.assertEqual(builder.unsure_headings, 0)

        # Small caps vs plain heading at same size and boldness stays separate
        caps12 = self.Font(name='CMBX12', bold=True, caps=True)
        page = glyphs.Page(1, 595, 842, 0)
        self.add_line(page, 54, 70, 'First Heading', 12.0, caps12)
        self.add_line(page, 54, 85, 'Second Heading', 12.0, bold12)
        add_body(page, 105)
        doc = layout.Document()
        doc_entry = doc.add(page)
        builder = layout.PageBlocks(doc, doc_entry, 0)
        blocks = builder.build()
        self.assertEqual([words_of(b['runs']) for b in blocks if b['type'] == 'heading'], ['First Heading', 'Second Heading'])
        self.assertEqual(builder.unsure_headings, 0)

        # Heading line 1 dominated in length by bold mono text still merges with line 2 in main font
        tt_bold12 = self.Font(name='CMTT12', bold=True, mono=True)
        page = glyphs.Page(1, 595, 842, 0)
        self.add_line(page, 54, 70, '1.1 Using ', 12.0, bold12)
        self.add_line(page, 114, 70, 'kpca_preimage_rbf', 12.0, tt_bold12)
        self.add_line(page, 54, 85, 'for digits', 12.0, bold12)
        add_body(page, 105)
        doc = layout.Document()
        doc_entry = doc.add(page)
        builder = layout.PageBlocks(doc, doc_entry, 0)
        blocks = builder.build()
        self.assertEqual(
            [(b['level'], b['number'], words_of(b['runs'])) for b in blocks if b['type'] == 'heading'],
            [(2, '1.1', 'Using kpca_preimage_rbf for digits')],
        )
        self.assertEqual(builder.unsure_headings, 0)

        # Very long consecutive heading lines (>= 260 chars) stay separate and raise unsure_headings
        page = glyphs.Page(1, 595, 842, 0)
        self.add_line(page, 54, 70, '1. ' + 'Alpha ' * 24, 12.0, bold12)
        self.add_line(page, 54, 85, 'Beta ' * 24, 12.0, bold12)
        add_body(page, 105)
        doc = layout.Document()
        doc_entry = doc.add(page)
        builder = layout.PageBlocks(doc, doc_entry, 0)
        blocks = builder.build()
        self.assertEqual(len([b for b in blocks if b['type'] == 'heading']), 2)
        self.assertEqual(builder.unsure_headings, 1)

        # Hindi two-line numbered heading stays one heading
        hfont = self.Font(name='NotoSerifDev-Bold', bold=True)
        rfont = self.Font(name='NotoSerifDev')
        page = glyphs.Page(1, 595, 842, 0)
        self.add_line(page, 54, 70, '१. मुख्य शीर्षक का पहला भाग', 12.0, hfont)
        self.add_line(page, 54, 85, 'दूसरा भाग यहाँ है', 12.0, hfont)
        for i in range(4):
            self.add_line(page, 54, 105 + i * 12, 'यह सामान्य पाठ की पंक्ति है जो पूरे पृष्ठ पर जाती है।', 10.0, rfont)
        doc = layout.Document()
        doc_entry = doc.add(page)
        builder = layout.PageBlocks(doc, doc_entry, 0)
        blocks = builder.build()
        self.assertEqual(
            [(b['level'], b['number'], words_of(b['runs'])) for b in blocks if b['type'] == 'heading'],
            [(1, '१.', 'मुख्य शीर्षक का पहला भाग दूसरा भाग यहाँ है')],
        )
        self.assertEqual(builder.unsure_headings, 0)

    def test_two_column_table_between_equations_caption_separate(self):
        import glyphs

        reg = self.Font(name='CMR10')
        bold = self.Font(name='CMBX10', bold=True)
        math_f = self.Font(name='CMMI10', kind='math', italic=True)

        def add_eq(page, x, base, text, num, right=253):
            cw = 5.0
            for ch in text:
                if ch != ' ':
                    page.glyphs.append(glyphs.Glyph(ch, x, base - 7.5, x + cw, base + 2.2, base, 10.0, math_f if ch.isalpha() else reg))
                x += cw if ch != ' ' else 2.5
            self.add_line(page, right, base, num, 10.0, reg)

        for label, caption_top, caption_size, caption_gap in (
            ('above', True, 10.0, 0),
            ('below-smaller', False, 9.0, 12),
            ('below-short', False, 10.0, 12),
            ('below-spaced', False, 10.0, 22),
        ):
            with self.subTest(label=label):
                page = glyphs.Page(1, 595, 842, 0)
                for i in range(10):
                    self.add_line(page, 50, 80 + i * 12, 'Left column text fills this line up well yes.', 10.0, reg)
                    self.add_line(page, 315, 80 + i * 12, 'Right column text fills this line up well yes.', 10.0, reg)
                add_eq(page, 110, 214, 'a + b = c', '(1)')
                if caption_top:
                    self.add_line(page, 50, 230, 'Table 1: Measured error.', caption_size, reg)
                    top = 240
                else:
                    top = 232
                page.rules += [(50, top, 268, top + 0.5), (50, top + 16, 268, top + 16.5), (50, top + 44, 268, top + 44.5)]
                self.add_line(page, 60, top + 12, 'Name', 10.0, bold)
                self.add_line(page, 180, top + 12, 'Value', 10.0, bold)
                self.add_line(page, 60, top + 28, 'One', 10.0, reg)
                self.add_line(page, 180, top + 28, '10', 10.0, reg)
                self.add_line(page, 60, top + 40, 'Two', 10.0, reg)
                self.add_line(page, 180, top + 40, '20', 10.0, reg)
                if not caption_top:
                    cap_y = top + 62
                    cap_text = 'Table 1: Measured values for two runs here.' if label == 'below-spaced' else 'Table 1: Measured error.'
                    self.add_line(page, 50, cap_y, cap_text, caption_size, reg)
                    sent_y = cap_y + caption_gap
                else:
                    sent_y = top + 62
                self.add_line(page, 50, sent_y, 'Here we give the second relation.', 10.0, reg)
                add_eq(page, 110, sent_y + 20, 'd + e = f', '(2)')
                blocks, entry = self.build(page)
                self.assertEqual(entry['columns'], 2)
                [table] = [b for b in blocks if b['type'] == 'table']
                self.assertNotIn('Here we give the second relation.', words_of(table['caption']))
                self.assertIn('Here we give the second relation.', [words_of(b.get('runs')) for b in blocks if b['type'] == 'paragraph'])
                self.assertEqual([b['number'] for b in blocks if b['type'] == 'equation'], ['1', '2'])

    def build_with_builder(self, page, recognised=False):
        import layout
        doc = layout.Document()
        entry = doc.add(page, recognised=recognised)
        builder = layout.PageBlocks(doc, entry, 0)
        return builder.build(), builder, entry

    @staticmethod
    def add_rule_table(page, x0, top, x1, bold, reg, headers=('Name', 'Value'), rows=(('One', '10'), ('Two', '20'))):
        page.rules += [(x0, top, x1, top + 0.5), (x0, top + 16, x1, top + 16.5), (x0, top + 44, x1, top + 44.5)]
        mid = (x0 + x1) / 2 + 10
        LayoutDetails.add_line(page, x0 + 10, top + 12, headers[0], 10.0, bold)
        LayoutDetails.add_line(page, mid, top + 12, headers[1], 10.0, bold)
        for index, (left, right) in enumerate(rows):
            y = top + 28 + index * 12
            LayoutDetails.add_line(page, x0 + 10, y, left, 10.0, reg)
            LayoutDetails.add_line(page, mid, y, right, 10.0, reg)

    def test_centred_short_caption_above_full_width_sentence(self):
        import glyphs
        reg = self.Font(name='CMR10')
        bold = self.Font(name='CMBX10', bold=True)
        body_line = 'Ordinary body text fills this full line from the left margin all the way to the right margin on this page.'
        full_sentence = 'The committee met in March to discuss the new library plan across all rooms and wings on this floor today.'
        hindi_sentence = 'यहाँ हम सभी केंद्रों के लिए दूसरा संबंध विस्तार से प्रस्तुत करते हैं और उसकी तुलना आज के मानों से करते हैं।'
        # 1-column (body size and equal smaller size) and 2-column
        for label, two_col, cap_size, cap_text, sentence, is_fig in (
            ('one-col-body', False, 10.0, 'Table 1: Measured error.', full_sentence, False),
            ('one-col-small', False, 9.0, 'Table 1: Measured error.', full_sentence + ' Yes indeed.', False),
            ('two-col-body', True, 10.0, 'Table 1: Error.', 'Left column text fills this line up well yes.', False),
            ('one-col-hindi-table', False, 10.0, 'तालिका 1: मापी गई त्रुटि।', hindi_sentence, False),
            ('one-col-hindi-figure', False, 10.0, 'चित्र 2: मापा गया ग्राफ।', hindi_sentence, True),
        ):
            with self.subTest(label=label):
                page = glyphs.Page(1, 595, 842, 0)
                if two_col:
                    for i in range(10):
                        self.add_line(page, 50, 80 + i * 12, 'Left column text fills this line up well yes.', 10.0, reg)
                        self.add_line(page, 315, 80 + i * 12, 'Right column text fills this line up well yes.', 10.0, reg)
                    x0, x1, centre = 50, 268, 153.7
                    top = 216
                else:
                    for i in range(6):
                        self.add_line(page, 54, 80 + i * 12, body_line, 10.0, reg)
                    x0, x1, centre = 54, 541, 297.5
                    top = 180
                if is_fig:
                    page.images.append((54, top, 360, top + 60))
                    cap_y = top + 76
                else:
                    self.add_rule_table(page, x0, top, x1, bold, reg)
                    cap_y = top + 62
                self.add_line(page, 0, cap_y, cap_text, cap_size, reg, center=centre)
                self.add_line(page, x0, cap_y + 12, sentence, cap_size, reg)
                blocks, builder, entry = self.build_with_builder(page)
                self.assertEqual(entry['columns'], 2 if two_col else 1)
                self.assertEqual(builder.unsure_captions, 0)
                [obj] = [b for b in blocks if b['type'] == ('figure' if is_fig else 'table')]
                self.assertNotIn(sentence, words_of(obj['caption']))
                self.assertIn(sentence, [words_of(b.get('runs')) for b in blocks if b['type'] == 'paragraph'])

        # Genuine 2-line centred caption (lowercase continuation) stays joined
        page = glyphs.Page(1, 595, 842, 0)
        for i in range(6):
            self.add_line(page, 54, 80 + i * 12, body_line, 10.0, reg)
        self.add_rule_table(page, 54, 180, 541, bold, reg)
        self.add_line(page, 0, 242, 'Table 1: Measured error across all stations', 10.0, reg, center=297.5)
        self.add_line(page, 0, 254, 'during the summer of 2026.', 10.0, reg, center=297.5)
        self.add_line(page, 54, 266, full_sentence, 10.0, reg)
        blocks, builder, _ = self.build_with_builder(page)
        self.assertEqual(builder.unsure_captions, 0)
        [table] = [b for b in blocks if b['type'] == 'table']
        self.assertEqual(words_of(table['caption']), 'Measured error across all stations during the summer of 2026.')
        self.assertIn(full_sentence, [words_of(b.get('runs')) for b in blocks if b['type'] == 'paragraph'])

        # Full-width caption line 1 with short centred lowercase line 2 stays joined
        full_cap_1 = 'Table 1: Measured error across all northern slope stations recorded carefully from the start of the long'
        page = glyphs.Page(1, 595, 842, 0)
        for i in range(6):
            self.add_line(page, 54, 80 + i * 12, body_line, 10.0, reg)
        self.add_rule_table(page, 54, 180, 541, bold, reg)
        self.add_line(page, 54, 242, full_cap_1, 10.0, reg)
        self.add_line(page, 0, 254, 'summer months of 2026.', 10.0, reg, center=297.5)
        blocks, builder, _ = self.build_with_builder(page)
        self.assertEqual(builder.unsure_captions, 0)
        [table] = [b for b in blocks if b['type'] == 'table']
        self.assertEqual(words_of(table['caption']),
                         'Measured error across all northern slope stations recorded carefully from the start of the long summer months of 2026.')

    def test_full_width_caption_above_sentence_keeps_sentence_out_and_notes(self):
        import glyphs
        reg = self.Font(name='CMR10')
        bold = self.Font(name='CMBX10', bold=True)
        body_line = 'Ordinary body text fills this full line from the left margin all the way to the right margin on this page.'
        full_cap_period = 'Table 1: Measured error across all stations recorded during the summer survey of 2026 across every site.'
        full_cap_plain = 'Table 1: Measured error across all stations recorded during the summer survey of 2026 across every site'
        full_cap_small = 'Table 1: Measured error across all stations recorded during the summer survey of 2026 across every single site here.'
        full_cap_hindi = 'तालिका 1: वर्ष 2026 के ग्रीष्म सर्वेक्षण के दौरान सभी केंद्रों पर मापी गई कुल त्रुटि तथा सभी नमूनों का औसत मान दिया।'
        cases = (
            ('one-col-period', False, False, 10.0, full_cap_period,
             'Here we give the second relation for the model.',
             full_cap_period.removeprefix('Table 1: ')),
            ('one-col-no-period', False, False, 10.0, full_cap_plain,
             'Here we give the second relation for the model.',
             full_cap_plain.removeprefix('Table 1: ')),
            ('one-col-small-equal', False, False, 9.0, full_cap_small,
             'Here we give the second relation for the model.',
             full_cap_small.removeprefix('Table 1: ')),
            ('one-col-above', False, True, 10.0, full_cap_period,
             'Here we give the second relation for the model.',
             full_cap_period.removeprefix('Table 1: ')),
            ('two-col-below', True, False, 10.0,
             'Table 1: Measured values for all runs here.',
             'Here we give the second relation.', 'Measured values for all runs here.'),
            ('two-col-above', True, True, 10.0,
             'Table 1: Measured values for all runs here.',
             'Here we give the second relation.', 'Measured values for all runs here.'),
            ('one-col-hindi', False, False, 10.0, full_cap_hindi,
             'यहाँ हम दूसरा संबंध विस्तार से प्रस्तुत करते हैं।',
             full_cap_hindi.removeprefix('तालिका 1: ')),
        )
        for label, two_col, above, cap_size, cap_text, sentence, expected_cap in cases:
            with self.subTest(label=label):
                page = glyphs.Page(1, 595, 842, 0)
                if two_col:
                    for i in range(10):
                        self.add_line(page, 50, 80 + i * 12, 'Left column text fills this line up well yes.', 10.0, reg)
                        self.add_line(page, 315, 80 + i * 12, 'Right column text fills this line up well yes.', 10.0, reg)
                    x0, x1 = 50, 268
                    cap_y = 216
                else:
                    for i in range(6):
                        self.add_line(page, 54, 80 + i * 12, body_line, 10.0, reg)
                    x0, x1 = 54, 541
                    cap_y = 180
                if above:
                    self.add_line(page, x0, cap_y, cap_text, cap_size, reg)
                    self.add_line(page, x0, cap_y + 12, sentence, cap_size, reg)
                    self.add_rule_table(page, x0, cap_y + 20, x1, bold, reg)
                else:
                    self.add_rule_table(page, x0, cap_y, x1, bold, reg)
                    self.add_line(page, x0, cap_y + 62, cap_text, cap_size, reg)
                    self.add_line(page, x0, cap_y + 74, sentence, cap_size, reg)
                blocks, builder, entry = self.build_with_builder(page)
                self.assertEqual(entry['columns'], 2 if two_col else 1)
                self.assertEqual(builder.unsure_captions, 1)
                [table] = [b for b in blocks if b['type'] == 'table']
                self.assertEqual(words_of(table['caption']), expected_cap)
                self.assertIn(sentence, [words_of(b.get('runs')) for b in blocks if b['type'] == 'paragraph'])

        # Genuine multi-line captions stay joined with no unsure note
        for label, two_col, above, line1, line2, expected in (
            ('one-col-wrap', False, False,
             'Table 1: Measured error across all stations recorded carefully during the summer survey across every in the',
             'northern slope survey area.',
             'Measured error across all stations recorded carefully during the summer survey across every in the northern slope survey area.'),
            ('two-col-above-wrap', True, True,
             'Table 1: Measured values for all runs in the',
             'northern slope area.',
             'Measured values for all runs in the northern slope area.'),
            ('one-col-prep-proper', False, False,
             'Table 1: Measured error across all stations recorded carefully during the summer survey across all sites in',
             'India during 2026.',
             'Measured error across all stations recorded carefully during the summer survey across all sites in India during 2026.'),
            ('one-col-hindi-cont', False, False,
             'तालिका 1: वर्ष 2026 के ग्रीष्म सर्वेक्षण के दौरान सभी केंद्रों पर मापी गई त्रुटि तथा सभी नमूनों का औसत मान और',
             'औसत मान नीचे दिखाए गए हैं।',
             'वर्ष 2026 के ग्रीष्म सर्वेक्षण के दौरान सभी केंद्रों पर मापी गई त्रुटि तथा सभी नमूनों का औसत मान और औसत मान नीचे दिखाए गए हैं।'),
        ):
            with self.subTest(label=label):
                page = glyphs.Page(1, 595, 842, 0)
                if two_col:
                    for i in range(10):
                        self.add_line(page, 50, 80 + i * 12, 'Left column text fills this line up well yes.', 10.0, reg)
                        self.add_line(page, 315, 80 + i * 12, 'Right column text fills this line up well yes.', 10.0, reg)
                    x0, x1, y = 50, 268, 216
                else:
                    for i in range(6):
                        self.add_line(page, 54, 80 + i * 12, body_line, 10.0, reg)
                    x0, x1, y = 54, 541, 180
                if above:
                    self.add_line(page, x0, y, line1, 10.0, reg)
                    self.add_line(page, x0, y + 12, line2, 10.0, reg)
                    self.add_rule_table(page, x0, y + 20, x1, bold, reg)
                else:
                    self.add_rule_table(page, x0, y, x1, bold, reg)
                    self.add_line(page, x0, y + 62, line1, 10.0, reg)
                    self.add_line(page, x0, y + 74, line2, 10.0, reg)
                blocks, builder, _ = self.build_with_builder(page)
                self.assertEqual(builder.unsure_captions, 0)
                [table] = [b for b in blocks if b['type'] == 'table']
                self.assertEqual(words_of(table['caption']), expected)

        # Bold label prefix with regular caption text joins line 2; hanging indent keeps body outside
        page = glyphs.Page(1, 595, 842, 0)
        for i in range(6):
            self.add_line(page, 54, 80 + i * 12, body_line, 10.0, reg)
        self.add_rule_table(page, 54, 180, 541, bold, reg)
        self.add_line(page, 54, 242, 'Table 1:', 10.0, bold)
        self.add_line(page, 94.6, 242, 'Measured error across all stations recorded carefully during the summer survey across every in the', 10.0, reg)
        self.add_line(page, 94.6, 254, 'northern slope survey area.', 10.0, reg)
        self.add_line(page, 54, 266, 'Body text resumes at the left margin here.', 10.0, reg)
        blocks, builder, _ = self.build_with_builder(page)
        self.assertEqual(builder.unsure_captions, 0)
        [table] = [b for b in blocks if b['type'] == 'table']
        self.assertEqual(words_of(table['caption']),
                         'Measured error across all stations recorded carefully during the summer survey across every in the northern slope survey area.')
        self.assertIn('Body text resumes at the left margin here.',
                      [words_of(b.get('runs')) for b in blocks if b['type'] == 'paragraph'])

    def test_caption_ends_on_font_size_indent_or_gap_change(self):
        import glyphs
        reg = self.Font(name='CMR10')
        sans = self.Font(name='CMSS10')
        italic = self.Font(name='CMTI10', italic=True)
        bold = self.Font(name='CMBX10', bold=True)
        body_line = 'Ordinary body text fills this full line from the left margin all the way to the right margin on this page.'
        full_cap = 'Table 1: Measured error across all stations recorded during the summer survey of 2026 across every site in'
        for label, cap_font, cap_size, sent_x, sent_size, gap in (
            ('font-family', sans, 10.0, 54, 10.0, 12),
            ('italic-to-roman', italic, 10.0, 54, 10.0, 12),
            ('bold-to-roman', bold, 10.0, 54, 10.0, 12),
            ('size-change', reg, 9.5, 54, 10.0, 12),
            ('indent-change', reg, 10.0, 74, 10.0, 12),
            ('gap-grew', reg, 10.0, 54, 10.0, 15),
        ):
            with self.subTest(label=label):
                page = glyphs.Page(1, 595, 842, 0)
                for i in range(6):
                    self.add_line(page, 54, 80 + i * 12, body_line, 10.0, reg)
                self.add_rule_table(page, 54, 180, 541, bold, reg)
                self.add_line(page, 54, 242, full_cap, cap_size, cap_font)
                self.add_line(page, sent_x, 242 + gap, 'Here we give the second relation for the model.', sent_size, reg)
                blocks, builder, _ = self.build_with_builder(page)
                self.assertEqual(builder.unsure_captions, 0)
                [table] = [b for b in blocks if b['type'] == 'table']
                self.assertNotIn('Here we give the second relation for the model.', words_of(table['caption']))
                self.assertIn('Here we give the second relation for the model.',
                              [words_of(b.get('runs')) for b in blocks if b['type'] == 'paragraph'])

        # Gap growth relative to a tighter 2-line caption (11pt -> 14pt, below 1.45 * size)
        page = glyphs.Page(1, 595, 842, 0)
        for i in range(6):
            self.add_line(page, 54, 80 + i * 12, body_line, 10.0, reg)
        self.add_rule_table(page, 54, 180, 541, bold, reg)
        self.add_line(page, 54, 242, full_cap, 10.0, reg)
        self.add_line(page, 54, 253, 'northern slope survey stations recorded carefully during the summer survey across every site in', 10.0, reg)
        self.add_line(page, 54, 267, 'Here we give the second relation for the model.', 10.0, reg)
        blocks, builder, _ = self.build_with_builder(page)
        self.assertEqual(builder.unsure_captions, 0)
        [table] = [b for b in blocks if b['type'] == 'table']
        self.assertNotIn('Here we give the second relation for the model.', words_of(table['caption']))
        self.assertIn('Here we give the second relation for the model.',
                      [words_of(b.get('runs')) for b in blocks if b['type'] == 'paragraph'])

    def test_table_reference_sentence_without_separator_stays_text(self):
        import glyphs
        reg = self.Font(name='CMR10')
        bold = self.Font(name='CMBX10', bold=True)
        italic = self.Font(name='CMTI10', italic=True)
        sans = self.Font(name='CMSS10')
        for label, two_col, is_fig, text, trailing_line in (
            ('one-col-standalone', False, False, 'Table 1 reports the measured values below.', False),
            ('one-col-paragraph', False, False, 'Table 1 reports the measured values below.', True),
            ('two-col-paragraph', True, False, 'Table 1 reports the measured values below.', True),
            ('one-col-figure-ref', False, True, 'Figure 2 shows the growth rate below.', True),
            ('one-col-hindi-table-ref', False, False, 'तालिका 1 नीचे मापे गए मान दिखाती है।', False),
            ('one-col-hindi-figure-ref', False, True, 'चित्र 2 इस वृद्धि को दर्शाता है।', False),
        ):
            with self.subTest(label=label):
                page = glyphs.Page(1, 595, 842, 0)
                if two_col:
                    for i in range(10):
                        self.add_line(page, 50, 80 + i * 12, 'Left column text fills this line up well yes.', 10.0, reg)
                        self.add_line(page, 315, 80 + i * 12, 'Right column text fills this line up well yes.', 10.0, reg)
                    x0, x1, top = 50, 268, 216
                else:
                    for i in range(6):
                        self.add_line(page, 54, 80 + i * 12, 'Ordinary body text fills this full line from the left margin to the right margin well.', 10.0, reg)
                    x0, x1, top = 54, 541, 180
                if is_fig:
                    page.images.append((54, top, 360, top + 60))
                    y = top + 76
                else:
                    self.add_rule_table(page, x0, top, x1, bold, reg)
                    y = top + 62
                self.add_line(page, x0, y, text, 10.0, reg)
                if trailing_line:
                    self.add_line(page, x0, y + 12, 'Further details follow in the next paragraph.', 10.0, reg)
                blocks, builder, entry = self.build_with_builder(page)
                self.assertEqual(entry['columns'], 2 if two_col else 1)
                self.assertEqual(builder.unsure_captions, 0)
                [obj] = [b for b in blocks if b['type'] == ('figure' if is_fig else 'table')]
                self.assertIsNone(obj['label'])
                self.assertEqual(obj['caption'], [])
                self.assertTrue(any(text in words_of(b.get('runs')) for b in blocks if b['type'] == 'paragraph'))

        # Bold label alone inside a prose sentence ("**Table 1** reports ...") still stays a sentence
        page = glyphs.Page(1, 595, 842, 0)
        for i in range(6):
            self.add_line(page, 54, 80 + i * 12, 'Ordinary body text fills this full line from the left margin to the right margin well.', 10.0, reg)
        self.add_rule_table(page, 54, 180, 541, bold, reg)
        self.add_line(page, 54, 242, 'Table 1', 10.0, bold)
        self.add_line(page, 91.8, 242, 'reports the measured values below.', 10.0, reg)
        blocks, builder, _ = self.build_with_builder(page)
        self.assertEqual(builder.unsure_captions, 0)
        [table] = [b for b in blocks if b['type'] == 'table']
        self.assertIsNone(table['label'])
        self.assertEqual(table['caption'], [])
        self.assertIn('Table 1 reports the measured values below.',
                      [words_of(b.get('runs')) for b in blocks if b['type'] == 'paragraph'])

        # Real caption above wins over a "Table 1 reports ..." sentence right below
        page = glyphs.Page(1, 595, 842, 0)
        for i in range(6):
            self.add_line(page, 54, 80 + i * 12, 'Ordinary body text fills this full line from the left margin to the right margin well.', 10.0, reg)
        self.add_line(page, 54, 174, 'Table 1: Measured error.', 10.0, reg)
        self.add_rule_table(page, 54, 186, 541, bold, reg)
        self.add_line(page, 54, 240, 'Table 1 reports the measured values below.', 10.0, reg)
        blocks, builder, _ = self.build_with_builder(page)
        self.assertEqual(builder.unsure_captions, 0)
        [table] = [b for b in blocks if b['type'] == 'table']
        self.assertEqual(words_of(table['caption']), 'Measured error.')
        self.assertIn('Table 1 reports the measured values below.',
                      [words_of(b.get('runs')) for b in blocks if b['type'] == 'paragraph'])

        # Standalone centred or other-font line without separator IS taken as caption
        for label, cap_font, cap_size, centre in (
            ('centred', reg, 10.0, 297.5),
            ('italic', italic, 10.0, None),
            ('bold', bold, 10.0, None),
            ('sans', sans, 10.0, None),
            ('smaller', reg, 9.0, None),
        ):
            with self.subTest(label=label):
                page = glyphs.Page(1, 595, 842, 0)
                for i in range(6):
                    self.add_line(page, 54, 80 + i * 12, 'Ordinary body text fills this full line from the left margin to the right margin well.', 10.0, reg)
                self.add_rule_table(page, 54, 180, 541, bold, reg)
                self.add_line(page, 54, 242, 'Table 1 Measured values', cap_size, cap_font, center=centre)
                self.add_line(page, 54, 266, 'Next paragraph after a gap.', 10.0, reg)
                blocks, builder, _ = self.build_with_builder(page)
                self.assertEqual(builder.unsure_captions, 0)
                [table] = [b for b in blocks if b['type'] == 'table']
                self.assertEqual(table['label'], {'word': 'Table', 'number': '1'})
                self.assertEqual(words_of(table['caption']), 'Measured values')

        # Non-standalone other-font line without separator stays outside and is noted
        page = glyphs.Page(1, 595, 842, 0)
        for i in range(6):
            self.add_line(page, 54, 80 + i * 12, 'Ordinary body text fills this full line from the left margin to the right margin well.', 10.0, reg)
        self.add_rule_table(page, 54, 180, 541, bold, reg)
        self.add_line(page, 54, 242, 'Table 1 Measured values', 10.0, italic)
        self.add_line(page, 54, 254, 'for all runs.', 10.0, italic)
        blocks, builder, _ = self.build_with_builder(page)
        self.assertEqual(builder.unsure_captions, 1)
        [table] = [b for b in blocks if b['type'] == 'table']
        self.assertIsNone(table['label'])

        # Full stop, dashes and multi-part Hindi caption numbers are accepted
        for cap_text, expected_num in (
            ('Table 1. Measured error.', '1'),
            ('Table 1 - Measured error.', '1'),
            ('Table 1–Measured error.', '1'),
            ('Table 1—Measured error.', '1'),
            ('तालिका १.२: मापी गई त्रुटि।', '१.२'),
        ):
            with self.subTest(cap_text=cap_text):
                page = glyphs.Page(1, 595, 842, 0)
                for i in range(6):
                    self.add_line(page, 54, 80 + i * 12, 'Ordinary body text fills this full line from the left margin to the right margin well.', 10.0, reg)
                self.add_rule_table(page, 54, 180, 541, bold, reg)
                self.add_line(page, 54, 242, cap_text, 10.0, reg)
                blocks, builder, _ = self.build_with_builder(page)
                self.assertEqual(builder.unsure_captions, 0)
                [table] = [b for b in blocks if b['type'] == 'table']
                self.assertEqual(table['label']['number'], expected_num)

    def test_caption_edge_cases_quotes_bullets_abbrevs_hindi_and_limits(self):
        import glyphs
        reg = self.Font(name='CMR10')
        bold = self.Font(name='CMBX10', bold=True)
        italic = self.Font(name='CMTI10', italic=True)
        mono = self.Font(name='CMTT10', mono=True)
        body_line = 'Ordinary body text fills this full line from the left margin all the way to the right margin on this page.'

        # Opening smart quote after full-width caption stays outside with a note
        page = glyphs.Page(1, 595, 842, 0)
        for i in range(6):
            self.add_line(page, 54, 80 + i * 12, body_line, 10.0, reg)
        self.add_rule_table(page, 54, 180, 541, bold, reg)
        self.add_line(page, 54, 242, 'Table 1: Measured error across all stations recorded during the summer survey of 2026 across every site.', 10.0, reg)
        self.add_line(page, 54, 254, '“Here we quote the second relation.”', 10.0, reg)
        blocks, builder, _ = self.build_with_builder(page)
        self.assertEqual(builder.unsure_captions, 1)
        [table] = [b for b in blocks if b['type'] == 'table']
        self.assertNotIn('quote', words_of(table['caption']))

        # ASCII dash list item after full-width caption stays outside
        page = glyphs.Page(1, 595, 842, 0)
        for i in range(6):
            self.add_line(page, 54, 80 + i * 12, body_line, 10.0, reg)
        self.add_rule_table(page, 54, 180, 541, bold, reg)
        self.add_line(page, 54, 242, 'Table 1: Measured error across all stations recorded during the summer survey of 2026 across every site.', 10.0, reg)
        self.add_line(page, 54, 254, '- first item after table', 10.0, reg)
        blocks, builder, _ = self.build_with_builder(page)
        self.assertEqual(builder.unsure_captions, 0)
        [table] = [b for b in blocks if b['type'] == 'table']
        self.assertNotIn('first item', words_of(table['caption']))

        # Full-width caption ending with an abbreviation (Prof. / fig.) stays joined
        for line1, line2 in (
            ('Table 1: Measured error across all stations recorded during the summer survey of 2026 across all by Prof.', 'Sharma and colleagues.'),
            ('Table 1: Measured error across all stations recorded during the summer survey of 2026 across all in fig.', '2 for all sites.'),
        ):
            with self.subTest(line2=line2):
                page = glyphs.Page(1, 595, 842, 0)
                for i in range(6):
                    self.add_line(page, 54, 80 + i * 12, body_line, 10.0, reg)
                self.add_rule_table(page, 54, 180, 541, bold, reg)
                self.add_line(page, 54, 242, line1, 10.0, reg)
                self.add_line(page, 54, 254, line2, 10.0, reg)
                blocks, builder, _ = self.build_with_builder(page)
                self.assertEqual(builder.unsure_captions, 0)
                [table] = [b for b in blocks if b['type'] == 'table']
                self.assertIn(line2, words_of(table['caption']))

        # Balanced 2-line centred Hindi caption without danda stays joined
        page = glyphs.Page(1, 595, 842, 0)
        for i in range(6):
            self.add_line(page, 54, 80 + i * 12, body_line, 10.0, reg)
        self.add_rule_table(page, 54, 180, 541, bold, reg)
        self.add_line(page, 0, 242, 'तालिका 1: सभी केंद्रों पर मापी गई', 10.0, reg, center=297.5)
        self.add_line(page, 0, 254, 'त्रुटि और औसत मान।', 10.0, reg, center=297.5)
        blocks, builder, _ = self.build_with_builder(page)
        self.assertEqual(builder.unsure_captions, 0)
        [table] = [b for b in blocks if b['type'] == 'table']
        self.assertEqual(words_of(table['caption']), 'सभी केंद्रों पर मापी गई त्रुटि और औसत मान।')

        # Shifted centred line below a centred caption breaks cleanly
        page = glyphs.Page(1, 595, 842, 0)
        for i in range(6):
            self.add_line(page, 54, 80 + i * 12, body_line, 10.0, reg)
        self.add_rule_table(page, 54, 180, 541, bold, reg)
        self.add_line(page, 0, 242, 'Table 1: Measured error.', 10.0, reg, center=260.0)
        self.add_line(page, 0, 254, 'more details here.', 10.0, reg, center=320.0)
        blocks, builder, _ = self.build_with_builder(page)
        self.assertEqual(builder.unsure_captions, 0)
        [table] = [b for b in blocks if b['type'] == 'table']
        self.assertEqual(words_of(table['caption']), 'Measured error.')

        # 7pt italic line without separator sitting 12pt above a 10pt body line does not stand alone
        page = glyphs.Page(1, 595, 842, 0)
        for i in range(6):
            self.add_line(page, 54, 80 + i * 12, body_line, 10.0, reg)
        self.add_rule_table(page, 54, 180, 541, bold, reg)
        self.add_line(page, 54, 242, 'Table 1 Measured values', 7.0, italic)
        self.add_line(page, 54, 254, 'Next body line right below it.', 10.0, reg)
        blocks, builder, _ = self.build_with_builder(page)
        self.assertEqual(builder.unsure_captions, 1)
        [table] = [b for b in blocks if b['type'] == 'table']
        self.assertIsNone(table['label'])

        # Code-heavy page (mostly mono) still treats plain prose "Table 1 reports ..." as a sentence
        page = glyphs.Page(1, 595, 842, 0)
        for i in range(12):
            self.add_line(page, 54, 70 + i * 12, 'for item in items: value = compute_metric(item, default_weight=1)', 10.0, mono)
        self.add_line(page, 54, 226, body_line, 10.0, reg)
        self.add_rule_table(page, 54, 240, 541, bold, reg)
        self.add_line(page, 54, 302, 'Table 1 reports the measured values below.', 10.0, reg)
        blocks, builder, _ = self.build_with_builder(page)
        self.assertEqual(builder.unsure_captions, 0)
        [table] = [b for b in blocks if b['type'] == 'table']
        self.assertIsNone(table['label'])

        # Empty page, zero-size glyph row, and very long caption label number never crash
        empty_blocks, empty_builder, _ = self.build_with_builder(glyphs.Page(1, 595, 842, 0))
        self.assertEqual(empty_blocks, [])
        self.assertEqual(empty_builder.unsure_captions, 0)

        page = glyphs.Page(1, 595, 842, 0)
        for i in range(6):
            self.add_line(page, 54, 80 + i * 12, body_line, 10.0, reg)
        self.add_rule_table(page, 54, 180, 541, bold, reg)
        self.add_line(page, 54, 242, 'Table ' + '1' * 120 + ': Measured error.', 10.0, reg)
        page.glyphs.append(glyphs.Glyph('x', 54, 254, 54, 254, 254, 0.0, reg))
        blocks, _, _ = self.build_with_builder(page)
        [table] = [b for b in blocks if b['type'] == 'table']
        self.assertEqual(words_of(table['caption']), 'Measured error.')


if __name__ == '__main__':
    if not (PACKAGES and POPPLER and TESSERACT and TEX):
        print(f'Some tools are missing: packages {PACKAGES}, Poppler {POPPLER}, Tesseract {TESSERACT}, TeX {TEX}', file=sys.stderr)
    os.environ.setdefault('OMP_THREAD_LIMIT', '2')
    unittest.main()
