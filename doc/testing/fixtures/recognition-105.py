#!/usr/bin/env python3
"""Synthetic ground truth for photo and PDF page recognition.

generate DIR   compiles the fixture sources with pdfTeX, renders and degrades
               pages, and writes the fixtures and manifest.json to a new DIR.
check DIR      verifies a fixture directory against its manifest.

Both commands expect the platform's pinned TeX Live image with Pillow added;
doc/testing/recognition-ground-truth-105.md has the exact image and commands.
"""

import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import random
import re
import subprocess
from tempfile import TemporaryDirectory

import PIL
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont


SEED = 105
EPOCH = '1796169600'  # 2026-12-02 00:00 UTC, fixes the dates pdfTeX writes
SP_PER_BP = 65536 * 72.27 / 72
NOTES_DPI = 200
SCAN_DPI = 150
CHECK_DPI = 100
SIZE_LIMIT = 5 * 1024 * 1024
TIMEOUT = 180

PHOTO_SIZE = (1200, 1600)
PAGE_QUAD = [(196, 158), (1032, 118), (1106, 1462), (128, 1500)]  # top-left, top-right, bottom-right, bottom-left
SHADOW = [(1200, 860), (1010, 930), (860, 1050), (720, 1230), (640, 1600), (1200, 1600)]
SHADOW_STRENGTH = 0.5
PHOTO_BLUR = 0.8
PHOTO_NOISE = 4
PHOTO_QUALITY = 85
SCAN_SKEW = 1.1  # degrees, counter-clockwise
SCAN_QUALITY = 72
PASTED = ('q5-pasted-text', 'q5-pasted-eq')

FILES = ('phone-photo.jpg', 'notes-flat.png', 'two-column.pdf', 'mixed-scan.pdf')
SOURCES = ('handwritten-notes.tex', 'two-column.tex', 'mixed-source.tex')


# --------------------------------------------------------------------------
# Region bookkeeping shared by all three TeX sources. \gtrecord writes the
# pdfTeX position of a box at shipout together with its width, height and
# depth, so every region's coordinates come from the typesetter itself.
REGION_MACROS = r'''\pdftrailerid{}
\pdfsuppresswarningpagegroup=1
\makeatletter
\newwrite\gtout
\immediate\openout\gtout=\jobname.regions
\AtBeginDocument{\immediate\write\gtout{paper \number\paperwidth\space\number\paperheight}}
\newsavebox\gtbox
\providecommand\gtblank{}
\newcommand\gtrecord[1]{%
  \edef\gt@write{\noexpand\write\gtout{#1 \noexpand\thepage\space
    \noexpand\number\noexpand\pdflastxpos\space\noexpand\number\noexpand\pdflastypos\space
    \number\wd\gtbox\space\number\ht\gtbox\space\number\dp\gtbox}}%
  \pdfsavepos\gt@write
  \@expandtwoargs\in@{,#1,}{,\gtblank,}%
  \ifin@\hbox to \wd\gtbox{\vrule width 0pt height \ht\gtbox depth \dp\gtbox\hss}\else\usebox\gtbox\fi}
\makeatother
\newcommand\gtblock[3][\linewidth]{\par\noindent\sbox\gtbox{\parbox[b]{#1}{#3}}\gtrecord{#2}\par}
\newcommand\gtcentred[3][\linewidth]{\par\noindent\sbox\gtbox{#3}\makebox[#1]{\gtrecord{#2}}\par}
\newcommand\gtinline[2]{\sbox\gtbox{#2}\gtrecord{#1}}
\newcommand\gtequation[2]{\par\vspace{3pt}\noindent\refstepcounter{equation}\sbox\gtbox{$\displaystyle #2$}%
  \makebox[\linewidth]{\hfil\gtrecord{#1}\hfil\llap{\gtinline{#1-number}{(\theequation)}}}\par\vspace{3pt}}
'''

NOTES_PREAMBLE = r'''\documentclass{article}
\usepackage[paperwidth=148mm,paperheight=210mm,left=24mm,right=10mm,top=20mm,bottom=8mm]{geometry}
\usepackage[T1]{fontenc}
\usepackage{amsmath}
\usepackage{eulervm}
\usepackage{graphicx,xcolor,tikz,eso-pic}
\usepackage[normalem]{ulem}
\pagestyle{empty}
\definecolor{paper}{RGB}{250,246,232}
\definecolor{rule}{RGB}{160,188,224}
\definecolor{margin}{RGB}{222,126,126}
\definecolor{ink}{RGB}{22,38,116}
\AddToShipoutPictureBG{\AtPageLowerLeft{\begin{tikzpicture}[x=1mm,y=1mm]
  \fill[paper] (0,0) rectangle (148,210);
  \foreach \y in {10,17.5,...,190} \draw[rule,line width=0.4pt] (0,\y) -- (148,\y);
  \draw[margin,line width=0.6pt] (20,0) -- (20,210);
\end{tikzpicture}}}
\newcommand\jw[3]{\raisebox{#2pt}{\rotatebox{#1}{#3}}}
'''

TWO_COLUMN_PREAMBLE = r'''\documentclass[10pt,twocolumn]{article}
\usepackage[a4paper,left=18mm,right=18mm,top=24mm,bottom=22mm,columnsep=8mm,headsep=6mm]{geometry}
\usepackage[T1]{fontenc}
\usepackage{lmodern,amsmath,amssymb,booktabs,fancyhdr}
\input{glyphtounicode}\pdfgentounicode=1
\hyphenpenalty=10000 \exhyphenpenalty=10000 \sloppy
\setlength\parskip{4pt}
\pagestyle{fancy}\fancyhf{}\renewcommand\headrulewidth{0pt}\setlength\headheight{14pt}
\fancyhead[L]{\small\gtinline{running-left}{Synthetic recognition fixture}}
\fancyhead[R]{\small\gtinline{running-right}{Two-column test page}}
\fancyfoot[C]{\gtinline{page-number}{\thepage}}
'''

MIXED_PREAMBLE = r'''\documentclass[11pt]{article}
\usepackage[a4paper,margin=25mm]{geometry}
\usepackage[T1]{fontenc}
\usepackage{lmodern,amsmath,amssymb,booktabs,fancyhdr}
\input{glyphtounicode}\pdfgentounicode=1
\hyphenpenalty=10000 \exhyphenpenalty=10000 \sloppy
\setlength\parskip{6pt}
\pagestyle{fancy}\fancyhf{}\renewcommand\headrulewidth{0pt}
\fancyfoot[C]{\gtinline{page-\thepage}{\thepage}}
'''

ASSEMBLY = r'''\documentclass{article}
\usepackage[paperwidth=%(w).4fbp,paperheight=%(h).4fbp,margin=0pt]{geometry}
\usepackage{graphicx,eso-pic}
\pagestyle{empty}
\pdftrailerid{}
\pdfsuppresswarningpagegroup=1
\pdfinfo{/Title (Synthetic worksheet with digital, scanned and pasted pages)}
\newcommand\place[3]{\put(0,0){\hbox to 0pt{\kern#1bp\raise#2bp\hbox{#3}\hss}}}
\begin{document}
\AddToShipoutPictureBG*{\place{0}{0}{\includegraphics[page=1]{mixed-digital.pdf}}}\null\newpage
\AddToShipoutPictureBG*{\place{0}{%(sy).4f}{\includegraphics[width=%(sw).4fbp,height=%(sh).4fbp]{scan-page-2.jpg}}}\null\newpage
\AddToShipoutPictureBG*{\place{0}{0}{\includegraphics[page=3]{mixed-blanked.pdf}}%%
\place{%(px).4f}{%(py).4f}{\includegraphics[width=%(pw).4fbp,height=%(ph).4fbp]{pasted-page-3.png}}}\null
\end{document}
'''


class Source:
    """A TeX source under construction and the ground truth of its regions."""

    def __init__(self, preamble):
        self.lines = [preamble.rstrip('\n')]
        self.specs = {}

    def add(self, line):
        self.lines.append(line)

    def region(self, rid, kind, tex='', text=None, transcribe=True, **extra):
        if rid in self.specs:
            raise ValueError(f'duplicate region {rid}')
        if text is None and kind != 'equation':
            if '$' in tex or '\\' in tex:
                raise ValueError(f'{rid}: give the plain text of TeX with markup')
            text = tex
        spec = {'kind': kind, 'transcribe': transcribe}
        if tex:
            spec['tex'] = tex
        if text is not None:
            spec['text'] = text
        spec.update(extra)
        self.specs[rid] = spec

    def heading(self, rid, tex, style, number=None, width=None, centred=False):
        self.region(rid, 'heading', tex, f'{number} {tex}' if number else None, **({'number': number} if number else {}))
        label = rf'{number}\quad {tex}' if number else tex
        command = r'\gtcentred' if centred else r'\gtblock'
        option = f'[{width}]' if width else ''
        self.add(rf'{command}{option}{{{rid}}}{{{style}{label}}}')

    def paragraph(self, rid, tex, text=None, indent=False, style='', width=None):
        self.region(rid, 'paragraph', tex, text)
        option = f'[{width}]' if width else ''
        lead = r'\hspace*{1em}' if indent else ''
        self.add(rf'\gtblock{option}{{{rid}}}{{{style}{lead}{tex}}}')

    def display(self, rid, tex, number=None):
        if number:
            self.region(rid, 'equation', tex, display=True, number=str(number))
            self.region(f'{rid}-number', 'equation-number', text=f'({number})', transcribe=False, of=rid)
            self.add(rf'\gtequation{{{rid}}}{{{tex}}}')
        else:
            self.region(rid, 'equation', tex, display=True)
            self.add(r'\vspace{2pt}')
            self.add(rf'\gtcentred{{{rid}}}{{$\displaystyle {tex}$}}')
            self.add(r'\vspace{2pt}')

    def centred(self, rid, kind, tex, text=None, style=''):
        self.region(rid, kind, tex, text)
        self.add(rf'\gtcentred{{{rid}}}{{{style}{tex}}}')

    def text(self):
        return '\n'.join(self.lines) + '\n'


# --------------------------------------------------------------------------
# Fixture content. Everything here is invented for the fixtures.

NOTES = (
    ('h1', 'heading', 'Heat equation on a rod'),
    ('p1', 'paragraph', r'Take a rod of length $L$ with both ends held at zero temperature. The temperature $u(x,t)$ satisfies',
     'Take a rod of length L with both ends held at zero temperature. The temperature u(x,t) satisfies'),
    ('e1', 'equation', r'\frac{\partial u}{\partial t} = \alpha \frac{\partial^2 u}{\partial x^2}, \quad 0 < x < L'),
    ('p2', 'paragraph', r'with $u(0,t) = u(L,t) = 0$. Separating variables gives',
     'with u(0,t) = u(L,t) = 0. Separating variables gives'),
    ('e2', 'equation', r'u(x,t) = \sum_{n=1}^{\infty} b_n \sin\left(\frac{n \pi x}{L}\right) e^{-\alpha (n \pi / L)^2 t}'),
    ('s1', 'struck', 'try a cosine series first'),
    ('p3', 'paragraph', r'The coefficients come from the initial profile $f(x)$:',
     'The coefficients come from the initial profile f(x):'),
    ('e3', 'equation', r'b_n = \frac{2}{L} \int_0^L f(x) \sin\left(\frac{n \pi x}{L}\right) \, dx'),
    ('p4', 'paragraph', 'Two interior grid points give the matrix'),
    ('e4', 'equation', r'A = \begin{pmatrix} 2 & -1 \\ -1 & 2 \end{pmatrix}, \quad \det A = 3'),
    ('p5', 'paragraph', 'Its eigenvalues are 1 and 3, and the explicit scheme stays stable while'),
    ('e5', 'equation', r'\frac{\alpha \, \Delta t}{(\Delta x)^2} \le \frac{1}{2}'),
)


def jitter(tex, rng):
    """Give every word of a handwritten line its own small tilt and baseline shift."""
    words = re.findall(r'(?:\$[^$]*\$|[^\s$])+', tex)
    if ' '.join(words) != ' '.join(tex.split()):
        raise ValueError(f'cannot split {tex!r} into words')
    return ' '.join(r'\jw{%.2f}{%.2f}{%s}' % (rng.uniform(-2.2, 2.2), rng.uniform(-0.9, 0.9), word) for word in words)


def notes_source():
    rng = random.Random(SEED)
    source = Source(NOTES_PREAMBLE + REGION_MACROS)
    source.add(r'\begin{document}')
    source.add(r'\color{ink}\usefont{T1}{augie}{m}{n}\fontsize{14.4}{21.3}\selectfont')
    source.add(r'\setlength\parskip{2.5mm}')
    for rid, kind, tex, *plain in NOTES:
        text = plain[0] if plain else None
        if kind == 'heading':
            source.region(rid, kind, tex, text)
            source.add(r'\gtblock{%s}{\hspace*{2mm}\rotatebox{%.2f}{\fontsize{20}{24}\selectfont %s}}'
                       % (rid, rng.uniform(-1.2, 0.4), tex))
        elif kind == 'paragraph':
            source.region(rid, kind, tex, text)
            source.add(r'\gtblock{%s}{\raggedright %s}' % (rid, jitter(tex, rng)))
        elif kind == 'equation':
            source.region(rid, kind, tex, display=True)
            source.add(r'\par\noindent\hspace*{%.1fmm}\gtinline{%s}{\scalebox{1.08}{\rotatebox{%.2f}{$\displaystyle %s$}}}\par'
                       % (rng.uniform(5, 13), rid, rng.uniform(-1.6, 1.6), tex))
        else:
            source.region(rid, kind, '', tex, transcribe=False)
            source.add(r'\gtblock{%s}{\hspace*{5mm}\rotatebox{%.2f}{\sout{%s}}}' % (rid, rng.uniform(-0.8, 0.8), tex))
    source.add(r'\end{document}')
    return source


def plate_rows():
    """Centre temperature of the plate as odd terms are added (exact value 1/4)."""
    rows, total = [], 0.0
    for n in (1, 3, 5, 7):
        total += 4 / (n * math.pi * math.sinh(n * math.pi)) * math.sin(n * math.pi / 2) * math.sinh(n * math.pi / 2)
        mantissa, exponent = f'{abs(total - 0.25):.1e}'.split('e')
        rows.append((str(n), f'{total:.5f}', mantissa, int(exponent)))
    return rows


def two_column_source():
    source = Source(TWO_COLUMN_PREAMBLE + REGION_MACROS)
    source.region('running-left', 'furniture', text='Synthetic recognition fixture', transcribe=False)
    source.region('running-right', 'furniture', text='Two-column test page', transcribe=False)
    source.add(r'\begin{document}')
    source.add(r'\twocolumn[{')
    source.heading('title', 'Cooling of a thin square plate', r'\LARGE\bfseries ', width=r'\textwidth', centred=True)
    source.add(r'\vspace{3pt}')
    source.region('byline', 'paragraph', 'Synthetic fixture for page recognition tests')
    source.add(r'\gtcentred[\textwidth]{byline}{\normalsize Synthetic fixture for page recognition tests}')
    source.add(r'\vspace{8pt}')
    source.paragraph(
        'abstract',
        r'\textbf{Abstract.} We find the steady temperature of a thin square plate whose top edge is held hot '
        r'while the other three edges stay at zero. The page tests reading order across two columns, numbered '
        r'equations, a table and running headers. Every number in it is computed, but none describes a real experiment.',
        'Abstract. We find the steady temperature of a thin square plate whose top edge is held hot while the other '
        'three edges stay at zero. The page tests reading order across two columns, numbered equations, a table and '
        'running headers. Every number in it is computed, but none describes a real experiment.',
        style=r'\small ', width=r'\textwidth')
    source.add(r'\vspace{10pt}')
    source.add(r'}]')
    source.heading('h1', 'Introduction', r'\large\bfseries ', number='1')
    source.paragraph('p1', r'A thin square plate of side $a$ loses no heat through its faces, so its temperature depends '
                     r'only on the two coordinates in its plane. This page exists to test how page recognition handles '
                     r'two columns, numbered equations and a small table.',
                     'A thin square plate of side a loses no heat through its faces, so its temperature depends '
                     'only on the two coordinates in its plane. This page exists to test how page recognition handles '
                     'two columns, numbered equations and a small table.')
    source.paragraph('p2', r'In steady state the temperature $T(x,y)$ satisfies Laplace\textquoteright s equation',
                     'In steady state the temperature T(x,y) satisfies Laplace’s equation', indent=True)
    source.display('e1', r'\nabla^2 T = \frac{\partial^2 T}{\partial x^2} + \frac{\partial^2 T}{\partial y^2} = 0', 1)
    source.paragraph('p3', r'on the square $0 \le x, y \le a$, with the boundary values',
                     'on the square 0 ≤ x, y ≤ a, with the boundary values')
    source.display('e2', r'\begin{gathered} T(x,a) = T_0, \\ T(0,y) = T(a,y) = T(x,0) = 0. \end{gathered}', 2)
    source.heading('h2', 'Method', r'\large\bfseries ', number='2')
    source.paragraph('p4', 'Separating the variables and expanding the hot edge in a sine series gives')
    source.display('e3', r'\begin{aligned} T(x,y) &= \sum_{n=1}^{\infty} c_n \sin\frac{n \pi x}{a} \sinh\frac{n \pi y}{a}, \\ '
                   r'c_n &= \begin{cases} \dfrac{4 T_0}{n \pi \sinh n \pi}, & n \text{ odd}, \\ 0, & n \text{ even}. \end{cases} '
                   r'\end{aligned}', 3)
    source.paragraph('p5', 'The series converges slowly near the hot edge, where each term is largest, and quickly at '
                     'the centre of the plate.')
    source.add(r'\newpage')
    source.paragraph('p6', r'Table 1 lists the centre temperature as odd terms are added. By symmetry its exact value is '
                     r'$T_0/4$: four copies of the problem, each with a different hot edge, add up to a plate held at $T_0$ everywhere.',
                     'Table 1 lists the centre temperature as odd terms are added. By symmetry its exact value is T0/4: '
                     'four copies of the problem, each with a different hot edge, add up to a plate held at T0 everywhere.')
    source.add(r'\vspace{4pt}')
    source.centred('caption1', 'caption', 'Table 1: Centre temperature by largest term.', style=r'\small ')
    rows = plate_rows()
    tabular = (r'\begin{tabular}{ccc} \toprule Largest $n$ & $T(a/2, a/2)/T_0$ & Error \\ \midrule '
               + ' '.join(rf'{n} & {value} & ${m} \times 10^{{{e}}}$ \\' for n, value, m, e in rows)
               + r' \bottomrule \end{tabular}')
    table_text = '\n'.join(['Largest n | T(a/2, a/2)/T0 | Error']
                           + [f'{n} | {value} | {m} × 10^{e}' for n, value, m, e in rows])
    source.region('table1', 'table', tabular, table_text)
    source.add(rf'\gtcentred{{table1}}{{{tabular}}}')
    source.add(r'\vspace{4pt}')
    source.heading('h3', 'Results', r'\large\bfseries ', number='3')
    source.paragraph('p7', 'Three odd terms already give the centre value to five decimal places. Near the corners of the '
                     'hot edge the boundary values jump, and the partial sums overshoot there however many terms are kept.')
    source.paragraph('p8', r'A recognizer should read the left column before the right one, keep equation numbers with their '
                     r'equations and leave out the running header and the page number.',
                     'A recognizer should read the left column before the right one, keep equation numbers with their '
                     'equations and leave out the running header and the page number.', indent=True)
    source.region('page-number', 'furniture', text='1', transcribe=False)
    source.add(r'\end{document}')
    return source


def partial_sums():
    rows, total, k = [], 0.0, 0
    for n in (1, 2, 5, 10, 100):
        while k < n:
            k += 1
            total += 1 / k ** 2
        rows.append((str(n), f'{total:.4f}', f'{math.pi ** 2 / 6 - total:.4f}'))
    return rows


def mixed_source():
    source = Source(MIXED_PREAMBLE + REGION_MACROS)
    source.add(r'\begin{document}')
    source.heading('title', 'Worksheet 4: series and integrals', r'\Large\bfseries ', centred=True)
    source.paragraph('intro', 'Answer every question on this sheet. The sheet is synthetic and exists only to test page '
                     'recognition; it is not coursework.')
    source.heading('q1', 'Question 1', r'\large\bfseries ')
    source.paragraph('q1-text', r'Show that the geometric series converges when $|r| < 1$ and find its sum.',
                     'Show that the geometric series converges when |r| < 1 and find its sum.')
    source.display('q1-eq', r'\sum_{k=0}^{\infty} r^k = \frac{1}{1 - r}')
    source.heading('q2', 'Question 2', r'\large\bfseries ')
    source.paragraph('q2-text', 'Evaluate the integral below and state the substitution you used.')
    source.display('q2-eq', r'\int_0^1 x \, e^{x^2} \, dx = \frac{e - 1}{2}')
    source.add(r'\newpage')
    source.heading('q3', 'Question 3', r'\large\bfseries ')
    source.paragraph('q3-text', r'The partial sums $S_n$ in Table 1 add the first $n$ terms of $1/k^2$.',
                     'The partial sums Sₙ in Table 1 add the first n terms of 1/k².')
    source.centred('q3-caption', 'caption', r'Table 1: Partial sums of $1/k^2$.', 'Table 1: Partial sums of 1/k².')
    tabular = (r'\begin{tabular}{rcc} \toprule $n$ & $S_n$ & $\pi^2/6 - S_n$ \\ \midrule '
               + ' '.join(rf'{n} & {s} & {d} \\' for n, s, d in partial_sums())
               + r' \bottomrule \end{tabular}')
    source.region('q3-table', 'table', tabular, '\n'.join(['n | Sₙ | π²/6 − Sₙ'] + [' | '.join(row) for row in partial_sums()]))
    source.add(rf'\gtcentred{{q3-table}}{{{tabular}}}')
    source.paragraph('q3-text2', 'Compare the last row with the limit')
    source.display('q3-eq', r'\sum_{k=1}^{\infty} \frac{1}{k^2} = \frac{\pi^2}{6} \approx 1.6449.')
    source.heading('q4', 'Question 4', r'\large\bfseries ')
    source.paragraph('q4-text', 'Find the eigenvalues of the matrix below. Both are whole numbers.')
    source.display('q4-eq', r'B = \begin{bmatrix} 4 & 1 \\ 2 & 3 \end{bmatrix}')
    source.add(r'\newpage')
    source.heading('q5', 'Question 5', r'\large\bfseries ')
    source.paragraph('q5-text', 'Use the identity proved in the handout extract below.')
    source.paragraph('q5-pasted-text', r'Prove by induction on $n$ that', 'Prove by induction on n that')
    source.display('q5-pasted-eq', r'\sum_{k=1}^{n} k^3 = \left( \frac{n(n+1)}{2} \right)^2')
    source.paragraph('q5-text2', 'Then evaluate the sum of the first ten cubes:')
    source.display('q5-eq', r'\sum_{k=1}^{10} k^3 = 3025')
    for page in (1, 2, 3):
        source.region(f'page-{page}', 'furniture', text=str(page), transcribe=False)
    source.add(r'\end{document}')
    return source


MIXED_PAGES = {
    1: ('title', 'intro', 'q1', 'q1-text', 'q1-eq', 'q2', 'q2-text', 'q2-eq', 'page-1'),
    2: ('q3', 'q3-text', 'q3-caption', 'q3-table', 'q3-text2', 'q3-eq', 'q4', 'q4-text', 'q4-eq', 'page-2'),
    3: ('q5', 'q5-text', *PASTED, 'q5-text2', 'q5-eq', 'page-3'),
}


# --------------------------------------------------------------------------
# Running tools

def run(args, cwd, env=None):
    process = subprocess.run(args, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=TIMEOUT, env=env)
    if process.returncode:
        raise RuntimeError(f'{args[0]} exited {process.returncode}:\n'
                           + process.stdout.decode(errors='replace')[-3000:] + process.stderr.decode(errors='replace')[-2000:])
    return process.stdout.decode('utf-8', errors='replace')


def pdflatex(directory, source, jobname=None, prefix=''):
    env = {**os.environ, 'SOURCE_DATE_EPOCH': EPOCH, 'FORCE_SOURCE_DATE': '1'}
    job = jobname or Path(source).stem
    argument = prefix + r'\input{' + source + '}' if prefix else source
    run(['pdflatex', '-interaction=nonstopmode', '-halt-on-error', '-no-shell-escape', '-jobname', job, argument],
        directory, env)
    log = (directory / f'{job}.log').read_text(errors='replace')
    if 'Overfull \\hbox' in log or 'Overfull \\vbox' in log:
        raise RuntimeError(f'{job}: overfull box in the fixture layout')
    return directory / f'{job}.pdf'


def page_count(pdf):
    return int(re.search(r'^Pages:\s+(\d+)', run(['pdfinfo', str(pdf)], pdf.parent), re.M).group(1))


def render(pdf, page, dpi, gray=False):
    with TemporaryDirectory(prefix='recognition-render-') as work:
        target = Path(work) / 'page'
        run(['pdftoppm', '-r', str(dpi), '-f', str(page), '-l', str(page), '-singlefile',
             '-gray' if gray else '-png', str(pdf), str(target)], work)
        image = Image.open(next(Path(work).glob('page.*')))
        image.load()
    return image


def read_regions(path):
    """Return the page size and region boxes in points, from the top-left corner."""
    paper, boxes = None, {}
    for line in path.read_text().splitlines():
        parts = line.split()
        if parts[0] == 'paper':
            paper = [int(value) / SP_PER_BP for value in parts[1:]]
            continue
        rid, (page, x, y, wd, ht, dp) = parts[0], map(int, parts[1:])
        if rid in boxes:
            raise RuntimeError(f'{path.name}: region {rid} was typeset twice')
        height = paper[1]
        boxes[rid] = (page, [x / SP_PER_BP, height - (y + ht) / SP_PER_BP, (x + wd) / SP_PER_BP, height - (y - dp) / SP_PER_BP])
    return paper, boxes


# --------------------------------------------------------------------------
# Geometry

def solve(matrix, vector):
    size = len(vector)
    rows = [[float(value) for value in row] + [float(right)] for row, right in zip(matrix, vector)]
    for column in range(size):
        pivot = max(range(column, size), key=lambda row: abs(rows[row][column]))
        rows[column], rows[pivot] = rows[pivot], rows[column]
        for row in range(size):
            if row != column:
                factor = rows[row][column] / rows[column][column]
                rows[row] = [a - factor * b for a, b in zip(rows[row], rows[column])]
    return [rows[index][size] / rows[index][index] for index in range(size)]


def homography(source, target):
    """Eight coefficients mapping four source points onto four target points."""
    matrix, vector = [], []
    for (x, y), (u, v) in zip(source, target):
        matrix += [[x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]]
        vector += [u, v]
    return solve(matrix, vector)


def project(coefficients, point):
    a, b, c, d, e, f, g, h = coefficients
    x, y = point
    w = g * x + h * y + 1
    return ((a * x + b * y + c) / w, (d * x + e * y + f) / w)


def corners(box):
    left, top, right, bottom = box
    return [(left, top), (right, top), (right, bottom), (left, bottom)]


def rounded(points, digits):
    return [[round(x, digits), round(y, digits)] for x, y in points]


def outer_box(points, digits):
    xs, ys = [x for x, _ in points], [y for _, y in points]
    return [round(min(xs), digits), round(min(ys), digits), round(max(xs), digits), round(max(ys), digits)]


def rotation(angle, centre):
    """Forward map of a counter-clockwise rotation in y-down image coordinates."""
    radians = math.radians(angle)
    cos, sin = math.cos(radians), math.sin(radians)
    cx, cy = centre

    def forward(point):
        x, y = point[0] - cx, point[1] - cy
        return (cx + x * cos + y * sin, cy - x * sin + y * cos)

    inverse = (cos, -sin, cx - cx * cos + cy * sin, sin, cos, cy - cx * sin - cy * cos)
    return forward, inverse


def inside(point, quad, tolerance):
    """Whether a point lies in a convex quadrilateral grown by tolerance."""
    x, y = point
    area = sum(quad[i][0] * quad[i - 3][1] - quad[i - 3][0] * quad[i][1] for i in range(4))
    sign = 1 if area > 0 else -1
    for (x0, y0), (x1, y1) in zip(quad, quad[1:] + quad[:1]):
        length = math.hypot(x1 - x0, y1 - y0)
        if sign * ((x1 - x0) * (y - y0) - (y1 - y0) * (x - x0)) / length < -tolerance:
            return False
    return True


def sample_quad(quad, steps=5):
    (x0, y0), (x1, y1), (x2, y2), (x3, y3) = quad
    for i in range(steps):
        for j in range(steps):
            u, v = (i + 0.5) / steps, (j + 0.5) / steps
            top = (x0 + (x1 - x0) * u, y0 + (y1 - y0) * u)
            bottom = (x3 + (x2 - x3) * u, y3 + (y2 - y3) * u)
            yield (top[0] + (bottom[0] - top[0]) * v, top[1] + (bottom[1] - top[1]) * v)


# --------------------------------------------------------------------------
# Image degradation

def noise(size, rng, amplitude):
    raw = Image.frombytes('L', size, rng.randbytes(size[0] * size[1]))
    return raw.point(lambda v: v * (2 * amplitude + 1) // 256)


def add_noise(image, rng, amplitude):
    grain = noise(image.size, rng, amplitude)
    if image.mode == 'RGB':
        grain = Image.merge('RGB', (grain, grain, grain))
    return ImageChops.add(image, grain, 1.0, -amplitude)


def multiply(image, gray):
    if image.mode == 'RGB':
        gray = Image.merge('RGB', (gray, gray, gray))
    return ImageChops.multiply(image, gray)


def make_photo(flat, page_size, rng):
    width, height = PHOTO_SIZE
    flat_corners = corners([0, 0, *page_size])
    photo_to_flat = homography(PAGE_QUAD, flat_corners)
    flat_to_photo = homography(flat_corners, PAGE_QUAD)

    desk = Image.new('RGB', PHOTO_SIZE, (118, 84, 56))
    streaks = Image.frombytes('L', (8, 240), rng.randbytes(8 * 240)).resize(PHOTO_SIZE, Image.Resampling.BICUBIC)
    desk = multiply(desk, streaks.point(lambda v: 200 + v * 55 // 255))

    big = Image.new('L', (width * 4, height * 4), 0)
    ImageDraw.Draw(big).polygon([(x * 4, y * 4) for x, y in PAGE_QUAD], fill=255)
    mask = big.resize(PHOTO_SIZE, Image.Resampling.BOX)
    drop = ImageChops.offset(mask.filter(ImageFilter.GaussianBlur(9)), 7, 9)
    desk = multiply(desk, drop.point(lambda v: 255 - v * 110 // 255))
    page = flat.convert('RGB').transform(PHOTO_SIZE, Image.Transform.PERSPECTIVE, photo_to_flat,
                                         Image.Resampling.BICUBIC, fillcolor=(255, 255, 255))
    photo = Image.composite(page, desk, mask)

    light = Image.new('L', (12, 16))
    light.putdata([int(255 * (1 - 0.08 * u / 11 - 0.12 * v / 15 - 0.10 * ((u / 11 - 0.5) ** 2 + (v / 15 - 0.5) ** 2) * 2))
                   for v in range(16) for u in range(12)])
    photo = multiply(photo, light.resize(PHOTO_SIZE, Image.Resampling.BICUBIC))

    shade = Image.new('L', PHOTO_SIZE, 0)
    ImageDraw.Draw(shade).polygon(SHADOW, fill=255)
    shade = shade.filter(ImageFilter.GaussianBlur(45))
    photo = multiply(photo, shade.point(lambda v: round(255 - v * SHADOW_STRENGTH)))
    photo = ImageChops.multiply(photo, Image.new('RGB', PHOTO_SIZE, (255, 244, 226)))
    photo = add_noise(photo.filter(ImageFilter.GaussianBlur(PHOTO_BLUR)), rng, PHOTO_NOISE)
    return photo, shade, flat_to_photo


def degrade_scan(gray, rng, paper, ink, amplitude, blur):
    toned = gray.point(lambda v: round(ink + v * (paper - ink) / 255))
    return add_noise(toned.filter(ImageFilter.GaussianBlur(blur)), rng, amplitude)


# --------------------------------------------------------------------------
# Generation

def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def region_entries(specs, boxes, page):
    return [{'id': rid, **spec} for rid, spec in specs.items() if boxes[rid][0] == page]


def reading_order(entries):
    return [entry['id'] for entry in entries if entry['transcribe']]


def environment(work, image):
    version = run(['pdflatex', '--version'], work).splitlines()[0]
    poppler = subprocess.run(['pdftoppm', '-v'], capture_output=True, text=True, timeout=TIMEOUT).stderr.splitlines()[0]
    return {
        'image': image or 'not recorded',
        'pdftex': version,
        'poppler': poppler,
        'pillow': PIL.__version__,
        'sourceDateEpoch': int(EPOCH),
        'seed': SEED,
    }


def generate(out, image):
    out.mkdir(parents=True, exist_ok=False)
    with TemporaryDirectory(prefix='recognition-105-') as temporary:
        work = Path(temporary)
        sources = {'handwritten-notes.tex': notes_source(), 'two-column.tex': two_column_source(),
                   'mixed-source.tex': mixed_source()}
        for name, source in sources.items():
            (out / name).write_text(source.text())
            (work / name).write_text(source.text())
        fixtures = [*notes_fixtures(work, out, sources['handwritten-notes.tex']),
                    two_column_fixture(work, out, sources['two-column.tex']),
                    mixed_fixture(work, out, sources['mixed-source.tex'])]
        files = {}
        for path in sorted(out.iterdir()):
            files[path.name] = {'bytes': path.stat().st_size, 'sha256': sha256(path)}
        manifest = {
            'description': 'Synthetic ground truth for photo and PDF page recognition. No real coursework or '
                           'personal data. Generated by doc/testing/fixtures/recognition-105.py.',
            'coordinates': 'Image regions are in pixels and PDF regions in points (1/72 inch), measured from the '
                           'top-left corner of the image or page with y increasing downwards; pixel i spans [i, i+1). '
                           'bbox is [left, top, right, bottom]. quad lists the top-left, top-right, bottom-right and '
                           'bottom-left corners after skew or perspective. Boxes are the typeset boxes: paragraphs span '
                           'their full measure, while equations, tables and captions are tight to the typeset formula.',
            'fields': {
                'kind': 'heading, paragraph, equation, table, caption, struck (crossed out), furniture (running '
                        'header or page number) or equation-number',
                'transcribe': 'false for regions a recognizer should leave out of the draft',
                'tex': 'expected LaTeX: paragraph and caption text with inline math, the body of a display '
                       'equation without delimiters, or a complete tabular',
                'text': 'plain Unicode text as a reader would type it, for character error rates',
                'readingOrder': 'transcribed regions of the page in reading order',
                'layer': 'text when the PDF has a text layer for the region, raster when it is only pixels',
                'shadow': 'mean coverage of the simulated cast shadow over the region, 0 to 1',
            },
            'environment': environment(work, image),
            'files': files,
            'fixtures': fixtures,
        }
        (out / 'manifest.json').write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + '\n')


def notes_fixtures(work, out, source):
    pdf = pdflatex(work, 'handwritten-notes.tex')
    if page_count(pdf) != 1:
        raise RuntimeError('the handwritten page must fit on one page')
    paper, boxes = read_regions(work / 'handwritten-notes.regions')
    missing = set(source.specs) ^ set(boxes)
    if missing:
        raise RuntimeError(f'handwritten notes: regions without positions or specs: {sorted(missing)}')
    scale = NOTES_DPI / 72
    page_size = (paper[0] * scale, paper[1] * scale)
    flat = render(pdf, 1, NOTES_DPI).convert('RGB')
    flat.save(out / 'notes-flat.png', optimize=True)

    flat_regions = region_entries(source.specs, boxes, 1)
    for entry in flat_regions:
        entry['bbox'] = [round(value * scale, 1) for value in boxes[entry['id']][1]]

    photo, shade, flat_to_photo = make_photo(flat, page_size, random.Random(SEED + 1))
    photo.save(out / 'phone-photo.jpg', quality=PHOTO_QUALITY, optimize=True)
    photo_regions = []
    for entry in flat_regions:
        quad = [project(flat_to_photo, point) for point in corners(entry['bbox'])]
        cover = sum(shade.getpixel((min(int(x), PHOTO_SIZE[0] - 1), min(int(y), PHOTO_SIZE[1] - 1)))
                    for x, y in sample_quad(quad)) / 25 / 255
        photo_regions.append({**entry, 'quad': rounded(quad, 1), 'bbox': outer_box(quad, 1), 'shadow': round(cover, 2)})

    crops = []
    for entry in flat_regions:
        if entry['kind'] != 'equation':
            continue
        left, top, right, bottom = entry['bbox']
        box = [math.floor(left) - 12, math.floor(top) - 12, math.ceil(right) + 12, math.ceil(bottom) + 12]
        name = f'notes-{entry["id"]}.png'
        flat.crop(box).save(out / name, optimize=True)
        crops.append({'file': name, 'region': entry['id'], 'box': box})

    order = reading_order(flat_regions)
    return [
        {
            'id': 'phone-photo', 'file': 'phone-photo.jpg', 'type': 'photo', 'source': 'handwritten-notes.tex',
            'size': list(PHOTO_SIZE), 'units': 'px',
            'description': 'Handwriting-style notes page photographed at an angle on a desk with a cast shadow. The '
                           'handwriting is typeset (Augie text, Euler maths, per-word tilt), not written by hand.',
            'pageQuad': rounded(PAGE_QUAD, 1),
            'simulation': {
                'flatPage': 'notes-flat.png', 'perspective': 'flat page corners mapped to pageQuad',
                'pageTiltDegrees': round(math.degrees(math.atan2(PAGE_QUAD[1][1] - PAGE_QUAD[0][1], PAGE_QUAD[1][0] - PAGE_QUAD[0][0])), 2),
                'shadowPolygon': [list(point) for point in SHADOW], 'shadowStrength': SHADOW_STRENGTH,
                'shadowBlurRadius': 45, 'illumination': 'darker towards the bottom right and the corners',
                'blurRadius': PHOTO_BLUR, 'noiseAmplitude': PHOTO_NOISE, 'jpegQuality': PHOTO_QUALITY,
            },
            'pages': [{'page': 1, 'textLayer': 'none', 'readingOrder': order, 'regions': photo_regions}],
        },
        {
            'id': 'notes-flat', 'file': 'notes-flat.png', 'type': 'image', 'source': 'handwritten-notes.tex',
            'size': list(flat.size), 'pageSize': [round(value, 3) for value in page_size], 'units': 'px', 'dpi': NOTES_DPI,
            'description': 'The same notes page rendered flat at 200 dpi, before the photo simulation. pageSize is '
                           'the A5 page in pixels; pageQuad of the photo is its image. crops lists equation crops.',
            'crops': crops,
            'pages': [{'page': 1, 'textLayer': 'none', 'readingOrder': order, 'regions': flat_regions}],
        },
    ]


def column(box, paper):
    left, _, right, _ = box
    if left < paper[0] / 2 < right:
        return 'full'
    return 'left' if right < paper[0] / 2 else 'right'


def pdf_regions(specs, boxes, page):
    entries = region_entries(specs, boxes, page)
    for entry in entries:
        entry['bbox'] = [round(value, 2) for value in boxes[entry['id']][1]]
        entry['layer'] = 'text'
    return entries


def two_column_fixture(work, out, source):
    pdf = pdflatex(work, 'two-column.tex')
    if page_count(pdf) != 1:
        raise RuntimeError('the two-column page must fit on one page')
    paper, boxes = read_regions(work / 'two-column.regions')
    missing = set(source.specs) ^ set(boxes)
    if missing:
        raise RuntimeError(f'two-column: regions without positions or specs: {sorted(missing)}')
    (out / 'two-column.pdf').write_bytes(pdf.read_bytes())
    entries = pdf_regions(source.specs, boxes, 1)
    measure = {'left': boxes['p1'][1], 'right': boxes['p6'][1]}
    for entry in entries:
        entry['column'] = column(entry['bbox'], paper)
        bounds = measure.get(entry['column'])
        if bounds and entry['kind'] != 'furniture' and not bounds[0] - 0.5 <= entry['bbox'][0] < entry['bbox'][2] <= bounds[2] + 0.5:
            raise RuntimeError(f'two-column: {entry["id"]} sticks out of its column')
    return {
        'id': 'two-column', 'file': 'two-column.pdf', 'type': 'pdf', 'source': 'two-column.tex', 'units': 'pt',
        'description': 'Typeset two-column page with a full-width title block, numbered equations, a table, a '
                       'running header and a page number.',
        'pages': [{'page': 1, 'size': [round(value, 2) for value in paper], 'textLayer': 'full',
                   'readingOrder': reading_order(entries), 'regions': entries}],
    }


def mixed_fixture(work, out, source):
    digital = pdflatex(work, 'mixed-source.tex', 'mixed-digital')
    blanked = pdflatex(work, 'mixed-source.tex', 'mixed-blanked', r'\def\gtblank{%s}' % ','.join(PASTED))
    if page_count(digital) != 3 or page_count(blanked) != 3:
        raise RuntimeError('the mixed worksheet must have three pages')
    paper, boxes = read_regions(work / 'mixed-digital.regions')
    if read_regions(work / 'mixed-blanked.regions')[1] != boxes:
        raise RuntimeError('blanking the pasted regions moved other regions')
    for page, ids in MIXED_PAGES.items():
        placed = sorted(rid for rid, (number, _) in boxes.items() if number == page)
        if placed != sorted(ids):
            raise RuntimeError(f'mixed page {page} holds {placed}, expected {sorted(ids)}')
    missing = set(source.specs) ^ set(boxes)
    if missing:
        raise RuntimeError(f'mixed: regions without positions or specs: {sorted(missing)}')

    scale = SCAN_DPI / 72
    rng = random.Random(SEED + 2)
    scan = render(digital, 2, SCAN_DPI, gray=True)
    forward, inverse = rotation(SCAN_SKEW, (paper[0] * scale / 2, paper[1] * scale / 2))
    skewed = scan.transform(scan.size, Image.Transform.AFFINE, inverse, Image.Resampling.BICUBIC, fillcolor=255)
    lid = Image.new('L', (48, 1))
    lid.putdata([round(255 * (0.86 + 0.14 * min(x / 40, 1))) for x in range(48)])
    edge = Image.new('L', skewed.size, 255)
    edge.paste(lid.resize((48, skewed.size[1])), (0, 0))
    skewed = multiply(degrade_scan(skewed, rng, 236, 28, 3, 0.6), edge)
    skewed.save(work / 'scan-page-2.jpg', quality=SCAN_QUALITY, optimize=True)

    pasted_boxes = [boxes[rid][1] for rid in PASTED]
    left = math.floor((min(box[0] for box in pasted_boxes) - 6) * scale)
    top = math.floor((min(box[1] for box in pasted_boxes) - 6) * scale)
    right = math.ceil((max(box[2] for box in pasted_boxes) + 6) * scale)
    bottom = math.ceil((max(box[3] for box in pasted_boxes) + 6) * scale)
    page_three = render(digital, 3, SCAN_DPI, gray=True)
    patch = degrade_scan(page_three.crop((left, top, right, bottom)), rng, 226, 35, 3, 0.5)
    patch.save(work / 'pasted-page-3.png', optimize=True)

    (work / 'mixed-assemble.tex').write_text(ASSEMBLY % {
        'w': paper[0], 'h': paper[1],
        'sw': skewed.size[0] / scale, 'sh': skewed.size[1] / scale, 'sy': paper[1] - skewed.size[1] / scale,
        'px': left / scale, 'py': paper[1] - bottom / scale, 'pw': (right - left) / scale, 'ph': (bottom - top) / scale,
    })
    assembled = pdflatex(work, 'mixed-assemble.tex')
    (out / 'mixed-scan.pdf').write_bytes(assembled.read_bytes())

    pages = []
    first = pdf_regions(source.specs, boxes, 1)
    pages.append({'page': 1, 'size': [round(value, 2) for value in paper], 'textLayer': 'full',
                  'readingOrder': reading_order(first), 'regions': first})
    second = pdf_regions(source.specs, boxes, 2)
    for entry in second:
        quad = [tuple(value / scale for value in forward((x * scale, y * scale))) for x, y in corners(entry['bbox'])]
        entry.update(layer='raster', quad=rounded(quad, 2), bbox=outer_box(quad, 2))
    pages.append({'page': 2, 'size': [round(value, 2) for value in paper], 'textLayer': 'none',
                  'scan': {'dpi': SCAN_DPI, 'skewDegrees': SCAN_SKEW, 'skewCentre': 'page centre',
                           'jpegQuality': SCAN_QUALITY, 'tone': 'paper 236, ink 28 of 255, left scanner-lid shadow'},
                  'readingOrder': reading_order(second), 'regions': second})
    third = pdf_regions(source.specs, boxes, 3)
    for entry in third:
        if entry['id'] in PASTED:
            entry['layer'] = 'raster'
    pages.append({'page': 3, 'size': [round(value, 2) for value in paper], 'textLayer': 'partial',
                  'pasted': {'dpi': SCAN_DPI, 'bbox': [round(value / scale, 2) for value in (left, top, right, bottom)],
                             'tone': 'paper 226, ink 35 of 255'},
                  'readingOrder': reading_order(third), 'regions': third})
    return {
        'id': 'mixed-scan', 'file': 'mixed-scan.pdf', 'type': 'pdf', 'source': 'mixed-source.tex', 'units': 'pt',
        'description': 'Three-page worksheet: page 1 keeps its text layer, page 2 is only a skewed 150 dpi scan, and '
                       'page 3 keeps its text layer except for a pasted scan of two regions.',
        'pages': pages,
    }


# --------------------------------------------------------------------------
# Checks

class Checks:
    def __init__(self):
        self.failures = 0

    def report(self, ok, message):
        print(('PASS ' if ok else 'FAIL ') + message)
        self.failures += not ok
        return ok


def quad_of(entry):
    return [tuple(point) for point in entry['quad']] if 'quad' in entry else corners(entry['bbox'])


def ink_outside(image, threshold, regions, per_unit, tolerance):
    """Dark pixels whose centres fall outside every region, and the total number of dark pixels."""
    quads = [quad_of(entry) for entry in regions]
    boxes = [outer_box(quad, 3) for quad in quads]
    width = image.size[0]
    dark = outside = 0
    for index, value in enumerate(image.tobytes()):
        if value >= threshold:
            continue
        dark += 1
        point = ((index % width + 0.5) / per_unit, (index // width + 0.5) / per_unit)
        for box, quad in zip(boxes, quads):
            if (box[0] - tolerance <= point[0] <= box[2] + tolerance and box[1] - tolerance <= point[1] <= box[3] + tolerance
                    and inside(point, quad, tolerance)):
                break
        else:
            outside += 1
    return outside, dark


def tokens(text):
    return re.findall(r'[A-Za-z]{2,}|\d+(?:\.\d+)?', text)


def crop_text(pdf, page, box, work):
    left, top = math.floor(box[0] - 1), math.floor(box[1] - 1)
    width, height = math.ceil(box[2] + 1) - left, math.ceil(box[3] + 1) - top
    return run(['pdftotext', '-f', str(page), '-l', str(page), '-r', '72', '-x', str(left), '-y', str(top),
                '-W', str(width), '-H', str(height), str(pdf), '-'], work)


def overlap(a, b):
    return max(0, min(a[2], b[2]) - max(a[0], b[0])) * max(0, min(a[3], b[3]) - max(a[1], b[1]))


def check_structure(checks, fixture, page):
    entries = page['regions']
    order = page['readingOrder']
    ids = [entry['id'] for entry in entries]
    checks.report(order == [entry['id'] for entry in entries if entry['transcribe']] and len(set(ids)) == len(ids),
                  f'{fixture["id"]} page {page["page"]}: {len(order)} of {len(ids)} regions in reading order, ids unique')
    limit = page.get('size') or fixture['size']
    outside = [entry['id'] for entry in entries
               if not (0 <= entry['bbox'][0] < entry['bbox'][2] <= limit[0] and 0 <= entry['bbox'][1] < entry['bbox'][3] <= limit[1])]
    clashes = [(a['id'], b['id']) for i, a in enumerate(entries) for b in entries[i + 1:]
               if 'quad' not in a and overlap(a['bbox'], b['bbox']) > 0.5]
    checks.report(not outside and not clashes,
                  f'{fixture["id"]} page {page["page"]}: boxes inside the page{", no overlaps" if not clashes else ""}'
                  + (f' (outside: {outside}, overlapping: {clashes})' if outside or clashes else ''))
    if fixture['type'] != 'photo':
        rank = {'full': 0, 'left': 1, 'right': 2}
        keys = [(rank[entry.get('column', 'full')], entry['bbox'][1]) for entry in entries if entry['transcribe']]
        checks.report(keys == sorted(keys), f'{fixture["id"]} page {page["page"]}: reading order runs down each column in turn')


def check_text_layer(checks, directory, fixture, page, work):
    pdf = directory / fixture['file']
    number = page['page']
    whole = run(['pdftotext', '-f', str(number), '-l', str(number), str(pdf), '-'], work)
    has_text = bool(whole.strip())
    checks.report(has_text == (page['textLayer'] != 'none'),
                  f'{fixture["id"]} page {number}: text layer is {page["textLayer"]} ({len(whole.split())} words extracted)')
    matched = total = empty = rasters = 0
    for entry in page['regions']:
        if entry['layer'] == 'raster':
            rasters += 1
            empty += not crop_text(pdf, number, entry['bbox'], work).strip()
        elif entry['kind'] not in ('equation', 'equation-number') and entry.get('text'):
            total += 1
            got, want = tokens(crop_text(pdf, number, entry['bbox'], work)), tokens(entry['text'])
            if entry['kind'] == 'table':
                # pdftotext reads a tabular column by column, so compare the cells and not their order
                got, want = sorted(got), sorted(want)
            if got == want:
                matched += 1
            else:
                print(f'     {entry["id"]}: expected {want}\n     {" " * len(entry["id"])}  got {got}')
    if total:
        checks.report(matched == total, f'{fixture["id"]} page {number}: {matched}/{total} text-layer regions extract '
                                        'the expected words inside their boxes')
    if rasters:
        checks.report(empty == rasters, f'{fixture["id"]} page {number}: {empty}/{rasters} raster regions have no text layer')
    images = run(['pdfimages', '-f', str(number), '-l', str(number), '-list', str(pdf)], work).splitlines()[2:]
    checks.report(len(images) == (1 if page['textLayer'] != 'full' else 0),
                  f'{fixture["id"]} page {number}: {len(images)} embedded raster image(s)')


def expected_document(regions):
    body = []
    for entry in regions:
        if not entry['transcribe']:
            continue
        if entry['kind'] == 'heading':
            body.append(r'\section*{%s}' % entry['tex'])
        elif entry['kind'] == 'equation':
            body.append(r'\[ %s \]' % entry['tex'])
        else:
            body.append(entry['tex'] + '\n')
    return ('\\documentclass{article}\n\\usepackage{amsmath,amssymb,booktabs}\n\\begin{document}\n'
            + '\n'.join(body) + '\n\\end{document}\n')


def correlation(first, second):
    a, b = first.tobytes(), second.tobytes()
    count = len(a)
    mean_a, mean_b = sum(a) / count, sum(b) / count
    covariance = sum((x - mean_a) * (y - mean_b) for x, y in zip(a, b))
    spread = math.sqrt(sum((x - mean_a) ** 2 for x in a) * sum((y - mean_b) ** 2 for y in b))
    return covariance / spread


def detail(image):
    """High-pass grey image, so lighting and shadow matter less than strokes."""
    gray = image.convert('L')
    return ImageChops.subtract(gray.filter(ImageFilter.GaussianBlur(6)), gray, 1.0, 0)


def check_photo(checks, directory, photo_fixture, flat_fixture):
    photo = Image.open(directory / photo_fixture['file'])
    flat = Image.open(directory / flat_fixture['file'])
    width, height = flat.size
    reference = detail(flat).resize((width // 4, height // 4), Image.Resampling.BOX)

    def score(quad):
        coefficients = homography(corners([0, 0, width, height]), quad)
        rectified = photo.transform(flat.size, Image.Transform.PERSPECTIVE, coefficients, Image.Resampling.BICUBIC)
        return correlation(detail(rectified).resize(reference.size, Image.Resampling.BOX), reference)

    quad = [tuple(point) for point in photo_fixture['pageQuad']]
    good = score(quad)
    shifted = score([(x + 12, y + 12) if index == 0 else (x, y) for index, (x, y) in enumerate(quad)])
    checks.report(good > 0.6 and good > shifted + 0.15,
                  f'phone-photo: page rectified from pageQuad matches notes-flat.png (stroke correlation {good:.3f}; '
                  f'{shifted:.3f} with one corner moved 12 px)')
    to_photo = homography(corners([0, 0, *flat_fixture['pageSize']]), quad)
    worst = 0.0
    photo_regions = {entry['id']: entry for entry in photo_fixture['pages'][0]['regions']}
    for entry in flat_fixture['pages'][0]['regions']:
        projected = [project(to_photo, point) for point in corners(entry['bbox'])]
        for (x, y), (u, v) in zip(projected, photo_regions[entry['id']]['quad']):
            worst = max(worst, math.hypot(x - u, y - v))
    checks.report(worst <= 0.5, f'phone-photo: region quads equal the flat boxes mapped through pageQuad '
                                f'(largest difference {worst:.2f} px)')
    shadowed = sorted(entry['id'] for entry in photo_regions.values() if entry['shadow'] >= 0.25)
    checks.report(bool(shadowed), f'phone-photo: regions at least a quarter under the cast shadow: {", ".join(shadowed)}')


def check_crops(checks, directory, flat_fixture):
    flat = Image.open(directory / flat_fixture['file']).convert('RGB')
    same = 0
    for crop in flat_fixture['crops']:
        image = Image.open(directory / crop['file']).convert('RGB')
        same += ImageChops.difference(image, flat.crop(crop['box'])).getbbox() is None
    checks.report(same == len(flat_fixture['crops']), f'notes-flat: {same}/{len(flat_fixture["crops"])} equation crops '
                                                       'are pixel-identical to their boxes in the flat page')


def check(directory, overlay=None):
    checks = Checks()
    manifest = json.loads((directory / 'manifest.json').read_text())
    total = 0
    for name, recorded in manifest['files'].items():
        path = directory / name
        ok = path.exists() and path.stat().st_size == recorded['bytes'] and sha256(path) == recorded['sha256']
        total += path.stat().st_size if path.exists() else 0
        if not ok:
            checks.report(False, f'{name}: missing or changed since the manifest was written')
    binaries = sum(manifest['files'][name]['bytes'] for name in manifest['files'] if not name.endswith('.tex'))
    checks.report(total < SIZE_LIMIT, f'{len(manifest["files"])} files match their recorded SHA-256; {total / 1048576:.2f} MiB '
                                      f'in all, {binaries / 1048576:.2f} MiB binary (limit 5 MiB)')
    fixtures = {fixture['id']: fixture for fixture in manifest['fixtures']}
    with TemporaryDirectory(prefix='recognition-check-') as temporary:
        work = Path(temporary)
        for fixture in manifest['fixtures']:
            for page in fixture['pages']:
                check_structure(checks, fixture, page)

        flat = fixtures['notes-flat']
        image = Image.open(directory / flat['file']).convert('L')
        outside, dark = ink_outside(image, 110, flat['pages'][0]['regions'], 1, 3)
        checks.report(outside == 0 and dark > 0, f'notes-flat: {dark} ink pixels, {outside} outside the region boxes')
        check_crops(checks, directory, flat)
        check_photo(checks, directory, fixtures['phone-photo'], flat)

        for key in ('two-column', 'mixed-scan'):
            fixture = fixtures[key]
            for page in fixture['pages']:
                check_text_layer(checks, directory, fixture, page, work)
                image = render(directory / fixture['file'], page['page'], CHECK_DPI, gray=True)
                outside, dark = ink_outside(image, 128, page['regions'], CHECK_DPI / 72, 1.5)
                limit = dark // 2000 if page['textLayer'] == 'none' else 0
                checks.report(dark > 0 and outside <= limit,
                              f'{key} page {page["page"]}: {dark} ink pixels at {CHECK_DPI} dpi, {outside} outside the '
                              f'region boxes (allowed {limit})')

        for fixture in (fixtures['phone-photo'], fixtures['two-column'], fixtures['mixed-scan']):
            regions = [entry for page in fixture['pages'] for entry in page['regions']]
            name = f'expected-{fixture["id"]}'
            (work / f'{name}.tex').write_text(expected_document(regions))
            try:
                pdflatex(work, f'{name}.tex')
                compiled = True
            except RuntimeError as error:
                compiled = False
                print(error)
            equations = sum(entry['kind'] == 'equation' for entry in regions)
            checks.report(compiled, f'{fixture["id"]}: expected TeX of {sum(e["transcribe"] for e in regions)} regions '
                                     f'({equations} display equations) compiles with pdflatex')
        if overlay:
            draw_overlay(directory, manifest, overlay)
    print(f'{checks.failures} failure(s)')
    return checks.failures


def draw_overlay(directory, manifest, target):
    fixtures = {fixture['id']: fixture for fixture in manifest['fixtures']}
    font_path = run(['kpsewhich', 'texgyreheros-bold.otf'], directory).strip()
    cell = (600, 820)
    panels = []

    def panel(image, scale, entries, quad=None, title=''):
        image = image.convert('RGB')
        image = image.resize((round(image.size[0] * scale), round(image.size[1] * scale)), Image.Resampling.LANCZOS)
        draw = ImageDraw.Draw(image)
        font = ImageFont.truetype(font_path, 15)
        if quad:
            draw.polygon([(x * scale, y * scale) for x, y in quad], outline=(0, 160, 60), width=3)
        order = [entry['id'] for entry in entries if entry['transcribe']]
        for entry in entries:
            points = [(x * scale, y * scale) for x, y in quad_of(entry)]
            colour = (230, 120, 0) if entry.get('layer') == 'raster' else (30, 90, 220)
            if not entry['transcribe']:
                colour = (210, 30, 30)
            draw.polygon(points, outline=colour, width=2)
            label = str(order.index(entry['id']) + 1) if entry['id'] in order else 'x'
            draw.text((points[0][0] + 2, points[0][1] + 1), label, fill=colour, font=font)
        canvas = Image.new('RGB', cell, (255, 255, 255))
        canvas.paste(image, ((cell[0] - image.size[0]) // 2, 26))
        ImageDraw.Draw(canvas).text((8, 4), title, fill=(0, 0, 0), font=font)
        return canvas

    photo = fixtures['phone-photo']
    panels.append(panel(Image.open(directory / photo['file']), 0.48, photo['pages'][0]['regions'], photo['pageQuad'],
                        'phone-photo.jpg: page quad and regions'))
    flat = fixtures['notes-flat']
    panels.append(panel(Image.open(directory / flat['file']), 0.46, flat['pages'][0]['regions'], None,
                        'notes-flat.png (before the photo simulation)'))
    for key in ('two-column', 'mixed-scan'):
        fixture = fixtures[key]
        for page in fixture['pages']:
            image = render(directory / fixture['file'], page['page'], CHECK_DPI)
            entries = [{**entry, 'quad': [[x * CHECK_DPI / 72, y * CHECK_DPI / 72] for x, y in quad_of(entry)]}
                       for entry in page['regions']]
            panels.append(panel(image, 0.67, entries, None, f'{fixture["file"]} page {page["page"]}: text layer {page["textLayer"]}'))
    columns = 3
    rows = math.ceil(len(panels) / columns)
    sheet = Image.new('RGB', (cell[0] * columns, cell[1] * rows), (255, 255, 255))
    for index, image in enumerate(panels):
        sheet.paste(image, ((index % columns) * cell[0], (index // columns) * cell[1]))
    sheet.save(target, quality=80, optimize=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest='command', required=True)
    generator = commands.add_parser('generate')
    generator.add_argument('directory', type=Path)
    generator.add_argument('--image', help='the container image, recorded in the manifest')
    checker = commands.add_parser('check')
    checker.add_argument('directory', type=Path)
    checker.add_argument('--overlay', type=Path, help='also draw the regions and reading order into this JPEG')
    args = parser.parse_args()
    if args.command == 'generate':
        generate(args.directory, args.image)
    else:
        raise SystemExit(1 if check(args.directory.resolve(), args.overlay) else 0)
