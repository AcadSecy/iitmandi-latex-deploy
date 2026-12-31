"""Tests of the Word import. They need Python only:

    python3 services/clsi/word-import/test/test_convert.py

With latexmk and TeX Live installed, COMPILE=1 also compiles the samples.
"""

import io
import json
import os
import re
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import time
import tracemalloc
import unittest
from unittest import mock
from xml.etree import ElementTree
import zipfile
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]

import samples  # noqa: E402
from samples import CENTER  # noqa: E402
from docx import (NUMBERS, SPACES, build, caption, cell, field, fence, frac, item, level, link, mark, math,  # noqa: E402
                  math_para, matrix, mr, note, numbering, p, picture, png, r, section, shape, styles, sup, table,
                  zotero)
from wordimport.charts import to_pgfplots  # noqa: E402
from wordimport.convert import convert  # noqa: E402
from wordimport.errors import MESSAGES, ImportRefused  # noqa: E402
from wordimport.fields import eq_field  # noqa: E402
from wordimport.images import (PictureProblem, check_png, lzw_gif, lzw_tiff,  # noqa: E402
                               read_gif, read_tiff)
from wordimport.krutidev import to_unicode  # noqa: E402
from wordimport.metafile import SlotTable, wmf_to_pdf  # noqa: E402
from wordimport.omml import Omml  # noqa: E402
from wordimport.package import NS, Package  # noqa: E402
from wordimport.symbols import math_char, one_power  # noqa: E402
from wordimport.text import Escaper  # noqa: E402

CONVERT = os.path.join(os.path.dirname(HERE), 'convert.py')


class Case(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.mkdtemp(prefix='word-import-')
        self.addCleanup(shutil.rmtree, self.folder)
        self.path = os.path.join(self.folder, 'test.docx')

    def project(self, *body, **options):
        build(self.path, ''.join(body), **options)
        return self.converted()

    def converted(self):
        project = convert(self.path, 'test.docx')
        self.report = {item['text']: item for item in project.report.summary()['items']}
        self.engine = project.engine
        self.files = project.files
        return project

    def text(self, *body, **options):
        """What stands between \\begin{document} and \\end{document}."""
        self.project(*body, **options)
        return self.files['main.tex'].split('\\begin{document}')[1].split('\\end{document}')[0]

    def refused(self, data=None):
        if data is not None:
            with open(self.path, 'wb') as file:
                file.write(data)
        with self.assertRaises(ImportRefused) as caught:
            convert(self.path, 'test.docx')
        self.assertIn(caught.exception.code, MESSAGES)
        return caught.exception.code

    def said(self, words):
        self.assertTrue(any(words in text for text in self.report),
                        f'{words!r} is not in {list(self.report)}')


class Samples(Case):
    """Whole documents, as students and offices write them."""

    def sample(self, name):
        samples.ALL[name](self.path)
        self.converted()
        return '\n'.join(v for k, v in sorted(self.files.items()) if k.endswith('.tex'))

    def test_thesis(self):
        tex = self.sample('thesis')
        self.assertEqual(self.engine, 'lualatex')
        for piece in (
                r'\chapter{Introduction}', r'\section{Aim of the work}', r'\subsection{Numerical details}',
                r'\tableofcontents', r'\begin{itemize}', r'\pagenumbering{roman}', r'\pagenumbering{arabic}',
                r'\footnote{The grid had cells of 90', r'\citep{smith2019,muller2015}', r'\bibliography{references}',
                r'\eqref{', r'Figure~\ref{fig:', r'\caption{Factor of safety for three slopes}',
                r'\multirow{', r'\multicolumn{2}', r'\sum_{i=1}^{n}', 'सड़क की ढलानों', r'Rock \& scree'):
            self.assertIn(piece, tex)
        # the typed contents and numbers are LaTeX's now
        self.assertNotIn('Chapter 1 Introduction', tex)
        self.assertNotIn('Figure 2.1', tex)
        bib = self.files['references.bib']
        self.assertEqual(bib.count('@'), 2)
        self.assertIn('Himalaya', bib)

    def test_notice(self):
        tex = self.sample('notice')
        self.assertEqual(self.engine, 'lualatex')
        for piece in ('सूचना', 'INDIAN INSTITUTE OF EXAMPLE', r'\begin{enumerate}', '500', r'\includegraphics'):
            self.assertIn(piece, tex)

    def test_other_samples(self):
        for name in ('question-paper', 'report', 'article', 'flowchart'):
            with self.subTest(name):
                tex = self.sample(name)
                self.assertEqual(self.engine, 'pdflatex')
                self.assertEqual(tex.count(r'\begin{document}'), 1)

    def test_the_same_bytes_each_time(self):
        # doc/testing/word-import-92.md gives the hashes of these files
        written = []
        for now in (1_000_000_000, 1_700_000_000):
            with mock.patch('time.time', return_value=now):
                paths = samples.write_all(self.folder)
            written.append({})
            for name, path in paths.items():
                with open(path, 'rb') as file:
                    written[-1][name] = file.read()
        for name in samples.ALL:
            with self.subTest(name):
                self.assertTrue(written[0][name] == written[1][name], 'the bytes changed')

    def test_every_picture_has_a_file(self):
        for name in samples.ALL:
            with self.subTest(name):
                tex = self.sample(name)
                used = set(re.findall(r'\\(?:adj)?includegraphics(?:\[.*?\])?\{([^{}]+)\}', tex))
                self.assertLessEqual(used, set(self.files))

    def test_groups_and_environments_are_closed(self):
        for name in samples.ALL:
            with self.subTest(name):
                tex = re.sub(r'(?<!\\)%.*', '', self.sample(name)).replace(r'\\', '')
                bare = re.sub(r'\\[{}]', '', tex)
                self.assertEqual(bare.count('{'), bare.count('}'))
                opened = []
                for kind, environment in re.findall(r'\\(begin|end)\{([a-zA-Z*]+)\}', tex):
                    if kind == 'begin':
                        opened.append(environment)
                    else:
                        self.assertEqual(opened.pop(), environment)
                self.assertEqual(opened, [])


class Content(Case):
    def test_nested_list_restarts_only_at_the_selected_level(self):
        roman = NUMBERS[2].replace('<w:lvlText', '<w:lvlRestart w:val="1"/><w:lvlText')
        tex = self.text(item('Prepare the meter.', 1),
                        item('Check the scale.', 1, 1), item('Read it.', 1, 2),
                        item('Check the display.', 1, 1), item('Record it.', 1, 2),
                        item('Use the spare meter.', 1),
                        item('Check the scale.', 1, 1), item('Read it again.', 1, 2),
                        parts={'numbering': numbering([*NUMBERS[:2], roman])})
        self.assertIn('\\begin{enumerate}[start=2]\n      \\item Record it.', tex)
        self.assertEqual(tex.count('[start=2]'), 1)
        self.assertIn('\\begin{enumerate}\n      \\item Read it again.', tex)

    def test_lists_are_counted_and_a_list_in_a_list_is_part_of_it(self):
        project = self.project(item('Open the cabinet.', 1), item('Check the seal.', 1, 1),
                               p('Then go outside.'), p('Wait there.'), item('Rope'), item('Lamp'),
                               parts={'numbering': numbering(NUMBERS)})
        self.assertEqual(project.report.summary()['counts']['lists'], 2)
        self.assertNotIn('lists', self.project(p('No list.')).report.summary()['counts'])

    def test_two_lists_of_one_definition_go_on_counting(self):
        # Word keeps the next number with the definition, not with the list
        numbers = numbering(NUMBERS).replace(
            '</w:numbering>',
            '<w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>')
        tex = self.text(item('Open the cabinet.', 1), item('Check the seal.', 1),
                        p('Then go outside.'), p('Wait there.'),
                        item('Close the case.', 2), parts={'numbering': numbers})
        self.assertIn('\\begin{enumerate}[start=3]\n  \\item Close the case.', tex)

    def test_nested_list_uses_its_start_override_after_a_restart(self):
        numbers = numbering(NUMBERS).replace(
            '</w:num>',
            '<w:lvlOverride w:ilvl="1"><w:startOverride w:val="3"/></w:lvlOverride></w:num>')
        tex = self.text(item('Prepare the meter.', 1), item('Check the scale.', 1, 1),
                        item('Use the spare meter.', 1), item('Check its scale.', 1, 1),
                        parts={'numbering': numbers})
        self.assertEqual(tex.count('\\begin{enumerate}[start=3]'), 2)

    def test_inline_text_box_stays_between_its_surrounding_runs(self):
        tex = self.text(p('Before the notice. ',
                          shape('rect', 0, 0, 200, 35, 'Keep the door locked.', inline=True),
                          ' After the notice.'))
        self.assertLess(tex.index('Before the notice.'), tex.index('Keep the door locked.'))
        self.assertLess(tex.index('Keep the door locked.'), tex.index('After the notice.'))

    def test_citation_without_source_reports_fallback(self):
        tex = self.text(p('The limits are set by ',
                          field('CITATION Office2025', '(Office, 2025)'), '.'))
        self.assertIn('The limits are set by (Office, 2025).', tex)
        self.said('citation could not be rebuilt')

    def test_characters_that_mean_something_to_latex(self):
        tex = self.text(p('100% of $5 & #1_a {b} ~ ^ \\ "q" <i>'))
        self.assertIn(r'100\% of \$5 \& \#1\_a \{b\}', tex)

    def test_text_is_never_a_command(self):
        tex = self.text(p(r'\write18{rm -rf /} \input{/etc/passwd} \end{document}'),
                        p(r('x', '<w:b/>'), r'\immediate'), p(r'\catcode`\%=12'))
        self.assertNotRegex(tex, r'\\(write|input|end\{document|immediate|catcode)')
        self.assertIn('passwd', tex)

    def test_names_and_addresses_are_never_commands(self):
        address = 'https://example.org/a_b%20c?d=1&e={x}\\input{y}#z'
        tex = self.text(p(link('l1', 'the page')), p(link('l2', 'a script')),
                        p(picture('one', alt='100% \\input{x} [a,b] {')),
                        links={'l1': address, 'l2': 'javascript:alert(1)'},
                        media={'one': ('media/a}\\input{b.png', png())})
        self.assertIn(r'\href{https://example.org/a_b\%2520c' if '%2520' in tex else r'\href{https://example.org/a_b', tex)
        self.assertNotIn('\\input', tex)
        self.assertNotIn('javascript', tex)
        self.assertTrue(all(re.fullmatch(r'[\w./-]+', name) for name in self.files))

    def test_comments_stay_comments(self):
        self.project(p('Text', '<w:r><w:commentReference w:id="0"/></w:r>'),
                     comments={0: ('Eve\n\\input{x}', 'one\ntwo\u2028\\input{y}\x85three')})
        for line in self.files['main.tex'].split('\n'):
            if '\\input' in line:
                self.assertTrue(line.lstrip().startswith('%'), line)

    def test_pictures_with_the_same_name(self):
        body = [p(picture('one'), props=CENTER), caption('Figure', '1', 'First', 'f1'),
                p(picture('two'), props=CENTER), caption('Figure', '2', 'Second', 'f2'),
                p(picture('one')), p('See ', field('REF f2 \\h', 'Figure 2'), '.')]
        first, second = png(9, 9, (1, 2, 3)), png(9, 9, (4, 5, 6))
        tex = self.text(*body, media={'one': ('media/a/image.png', first), 'two': ('media/b/image.png', second)})
        self.assertIn('figures/image.png', self.files)
        self.assertIn('figures/image-2.png', self.files)
        self.assertEqual(self.files['figures/image.png'], first)
        self.assertEqual(self.files['figures/image-2.png'], second)
        # a picture that is used twice is stored once
        self.assertEqual(tex.count('{figures/image.png}'), 2)
        label = re.search(r'\\caption\{Second\}\\label\{([^}]+)\}', tex).group(1)
        self.assertIn(f'\\ref{{{label}}}', tex)

    def test_pictures_whose_names_differ_only_in_case(self):
        self.project(p(picture('one')), p(picture('two')),
                     media={'one': ('media/Image.png', png(9, 9, (1, 2, 3))),
                            'two': ('media/image.PNG', png(9, 9, (4, 5, 6)))})
        names = [n.lower() for n in self.files if n.startswith('figures/')]
        self.assertEqual(len(names), 2)
        self.assertEqual(len(set(names)), 2)

    def test_merged_cells(self):
        rows = [[cell('A', span=2, width=4000), cell('B', merge='start')],
                ['C', 'D', cell('', merge='more')], ['E', 'F', 'G']]
        tex = self.text(table(rows, [2000, 2000, 2000]))
        self.assertRegex(tex, r'\\multicolumn\{2\}\{[^}]*\}\{A\}')
        self.assertRegex(tex, r'\\multirow\{2\}\{\*\}\{B\}')
        self.assertIn(r'\cline{1-2}', tex)
        for line in tex.split('\n'):
            if line.rstrip().endswith('\\\\') and 'multicolumn' not in line:
                self.assertEqual(line.count('&'), 2, line)

    def test_a_row_longer_than_a_page_is_not_cut_off(self):
        words = 'A long answer that goes on. ' * 400
        tex = self.text(table([['Question', 'Answer'], ['1', words], ['2', 'short']], [2000, 6000]))
        self.said('longer than a page')
        self.assertEqual(tex.count('A long answer'), 400)
        for part in re.findall(r'\\begin\{tabular\}.*?\\end\{tabular\}', tex, re.S):
            self.assertNotIn('A long answer', part)

    def test_a_long_table_can_break(self):
        rows = [['No.', 'Name']] + [[str(n), f'Name {n}'] for n in range(120)]
        tex = self.text(table(rows, [2000, 4000], header=True))
        self.assertIn(r'\begin{longtable}', tex)
        self.assertIn(r'\endhead', tex)

    def test_line_breaks_in_cells(self):
        tex = self.text(table([['one\ntwo\n\nthree', 'x' * 90]], [2000, 6000]))
        inside = tex[tex.index('one'):tex.index('three')]
        self.assertNotIn('\\\\', inside)
        self.assertIn('\\newline', inside)

    def test_boxes_in_cells(self):
        tex = self.text(table([[cell(p(shape('rect', 0, 0, 90, 30, 'boxed'))), 'b']], [2000, 2000]))
        for line in tex.split('\n'):
            # a % in the middle of a line would hide the rest of it
            self.assertNotRegex(line, r'(?<!\\)%\s*\\')

    def test_loose_shapes_become_one_drawing(self):
        tex = self.text(
            p(shape('rect', 100, 0, 100, 30, 'Start'), shape('straightConnector1', 150, 30, 0, 30, arrow=True)),
            p(shape('ellipse', 100, 50, 100, 30, 'End')), p(), p(), p('After.'))
        self.assertEqual(tex.count(r'\begin{tikzpicture}'), 1)
        self.assertIn('->', tex)
        self.assertLess(tex.index('End'), tex.index('After.'))
        self.said('redrawn with TikZ')

    def test_contents_that_the_document_does_not_have(self):
        entries = [p(f'{n}. Chapter about subject {n}\t{n}', style='TOC1') for n in range(1, 6)]
        tex = self.text(*entries, p('Only this.'))
        self.assertNotIn(r'\tableofcontents', tex)
        self.assertIn('Chapter about subject 3', tex)
        self.said('kept as text')

    def test_equations(self):
        tex = self.text(p('Here ', math(sup('x', '2')), ' and'),
                        p(math_para('A=', fence(matrix([['1', '0'], ['0', '1']]), '[', ']'), '+', frac('a', 'b'))),
                        p(math(fence(mr('<5%'), '(', ')'))))
        self.assertIn('$x^{2}$', tex.replace('x^2', 'x^{2}'))
        self.assertIn(r'\begin{bmatrix}', tex)
        self.assertIn(r'\frac{a}{b}', tex)
        self.assertIn(r'\%', tex)

    def test_raised_and_lowered_letters(self):
        tex = self.text(p('The product βᵀx, 5ᵗʰ, Tₘₐₓ, nᵝ and H₂O, m⁻¹ in '),
                        p(math(mr('βᵀx⁻¹+a₁₂')), ' ', math(mr('xᵝᵀ')), ' ',
                          math(mr('xᵝᵗ')), ' ', math(mr('xᵦᵢ'))))
        for piece in (r'$\beta$\textsuperscript{T}x', r'5\textsuperscript{t}\textsuperscript{h}',
                      r'n\textsuperscript{$\beta$}', r'H\textsubscript{2}O',
                      r'\beta^{T}x^{-1}+a_{12}',
                      r'x^{\beta T}', r'x^{\beta t}', r'x_{\beta i}'):
            self.assertIn(piece, tex)
        self.assertEqual(math_char('㎛'), r'\mu m')

    def test_ranges_of_sections_and_figures(self):
        def heads(*names):
            return ''.join(p(name, style=f'Heading{depth}') + p('Some words.') for depth, name in names)
        body = heads((1, 'One'), (2, 'First'), (2, 'Second'), (1, 'Two'))
        levels = [level(0, 'decimal', '%1', 0, 'Heading1'), level(1, 'decimal', '%1.%2', 0, 'Heading2')]
        in_list = '<w:numPr><w:numId w:val="1"/></w:numPr>'
        numbered = {'parts': {'numbering': numbering(levels), 'styles': styles(heading=in_list)}}
        tex = self.text(body, p('See Sections 1–2, Sections 1.1-1.2, Sections 1–7 and Section 1.2.'), **numbered)
        label = {name: re.search(r'\{%s\}\s*\\label\{([^}]+)\}' % name, tex).group(1)
                 for name in ('One', 'First', 'Second', 'Two')}
        self.assertIn('Sections~\\ref{%s}--\\ref{%s}, Sections~\\ref{%s}--\\ref{%s}, Sections 1--7 and '
                      'Section~\\ref{%s}.' % tuple(label[n] for n in ('One', 'Two', 'First', 'Second', 'Second')), tex)
        figures = [p(picture('one'), props=CENTER) + caption('Figure', str(n), f'Name {n}') for n in (1, 2, 3)]
        tex = self.text(*figures, p('See Figures 1–3 and Figures 3–1.'), media={'one': ('media/image.png', png(9, 9, (1, 2, 3)))})
        ends = [re.search(r'\{Name %d\}\s*\\label\{([^}]+)\}' % n, tex).group(1) for n in (1, 3)]
        self.assertIn('Figures~\\ref{%s}--\\ref{%s} and Figures 3--1' % tuple(ends), tex)

    def test_interleaved_and_prime_scripts_in_math(self):
        tex = self.text(
            p('In ', math(mr('x⁻₁²')), ' ', math(mr('a₁ˣ₂')), ' ', math(mr("f'²")), ' ', math(mr('f²′')),
              ' ', math(sup('x', '2'), mr('′')), ' ', math(sup('f', "'"), mr('²'))))
        for piece in (r'$x^{-2}_{1}$', r'$a_{12}^{x}$', r"${f'}^{2}$", r"${f^{2}}'$", r"${x^{2}}'$"):
            self.assertIn(piece, tex)
        self.assertEqual(one_power(r'x^{\mathrm{a}}^{\mathrm{b}}'), r'x^{\mathrm{a}\mathrm{b}}')
        self.assertEqual(one_power(r"\left(\left(a\right)\right)^{2}'"), r"{\left(\left(a\right)\right)^{2}}'")
        self.assertEqual(one_power(r"\text{user's}^{2}"), r"\text{user's}^{2}")

    def test_one_power_edge_cases(self):
        cases = [
            # Escaped braces and escaped symbols after earlier scripts
            (r"x^{2} + \{b\}^{3}'", r"x^{2} + {\{b\}^{3}}'"),
            (r"\left(a\right)^{2} + \left\{b\right\}^{3}'", r"\left(a\right)^{2} + {\left\{b\right\}^{3}}'"),
            (r"x_{1} + \{y\}^{2}'", r"x_{1} + {\{y\}^{2}}'"),
            (r"x^{2} + \}^{3}'", r"x^{2} + {\}^{3}}'"),
            (r"x^{2} + \%^{3}'", r"x^{2} + {\%^{3}}'"),
            (r"x^{2} + \{a^{2}\}^{3}'", r"x^{2} + {\{a^{2}\}^{3}}'"),
            (r"\{x + {y\}\}^{3}'", r"\{x + {y\}{\}^{3}}'"),
            (r"x^{2} + \\{b\}^{3}'", r"x^{2} + \\{b{\}^{3}}'"),
            (r"x^{2} + \\{b}^{3}'", r"x^{2} + \\{{b}^{3}}'"),
            (r"x^{2} + \\alpha^{3}'", r"x^{2} + \\alph{a^{3}}'"),
            (r"\\text{a}^{2}'", r"\\text{{a}^{2}}'"),
            # Leading scripts and escaped-brace bases
            (r"\left\{a\right\}^{2}'", r"{\left\{a\right\}^{2}}'"),
            (r"\{x\}^{2}'", r"{\{x\}^{2}}'"),
            (r"^{2}'", r"{{}^{2}}'"),
            (r"_{1}^{2}'", r"{{}_{1}^{2}}'"),
            (r"^{2}_{1}'", r"{{}^{2}_{1}}'"),
            (r"^{2}'^{3}", r"{{{}^{2}}'}^{3}"),
            # Double backslash is not split
            (r"\\^{2}'", r"\\{{}^{2}}'"),
            (r"x^{2} + \\^{3}'", r"x^{2} + \\{{}^{3}}'"),
            (r"x^{2} + \\\\^{3}'", r"x^{2} + \\\\{{}^{3}}'"),
            # Trailing backslash in a merged script stays braced
            ('x^2^\\', 'x^{2\\ }'),
            ('x_1_\\', 'x_{1\\ }'),
            (r"x^{3}^{2\\}", r"x^{32\\}"),
            # Adjacent groups with leading commands
            (r"\frac{1}{2}^{2}'", r"{\frac{1}{2}^{2}}'"),
            (r"\sqrt[3]{x}^{2}'", r"{\sqrt[3]{x}^{2}}'"),
            # Nested groups and script contents
            (r"a^{b^{c}^{d}}", r"a^{b^{cd}}"),
            (r"a^{b^{c}^{d}}'", r"{a^{b^{cd}}}'"),
            (r"\frac{x^{a}^{b}}{y^{c}^{d}}", r"\frac{x^{ab}}{y^{cd}}"),
            (r"{\left(a\right)^{2}'}", r"{{\left(a\right)^{2}}'}"),
            (r"\text{a^b^c}^{d^{e}^{f}}", r"\text{a^b^c}^{d^{ef}}"),
            (r"\operatorname{a^b^c}", r"\operatorname{a^b^c}"),
            (r"\mbox{a^b^c}", r"\mbox{a^b^c}"),
            (r"a^{2} + \left(x\right)^{3}'", r"a^{2} + {\left(x\right)^{3}}'"),
            (r"\\left(x\right)^{2}'", r"\\left(x\right){{}^{2}}'"),
            (r"\left(a\rightx^{2}'", r"\left(a{\rightx^{2}}'"),
            # Clashes created by joining script parts, text after ^, Hindi and empty input
            (r"x^{a^{b}^{c}}^'", r"x^{{a^{bc}}'}"),
            (r"x^{a^{2}}^{'}", r"x^{{a^{2}}'}"),
            (r"\frac{a}{b}^2^^^{a^{b}^{c}}", r"\frac{a}{b}^{2^{abc}}"),
            (r"\frac{^2'}{x}", r"\frac{{{}^{2}}'}{x}"),
            ("{^2'", "{{{}^{2}}'"),
            (r"^\mbox{m^2^3}", r"^\mbox{m^2^3}"),
            (r"^\mbox{m^2^3}^{2}''", r"{{}^{\mbox{m^2^3}2}}''"),
            (r"x^\text{a}^{2}'", r"{x^{\text{a}2}}'"),
            (r"x^{2} + \text{क}^{3}'", r"x^{2} + {\text{क}^{3}}'"),
            (r"वेग^{a}^{b}", r"वेग^{ab}"),
            ('', ''),
        ]
        for source, expected in cases:
            with self.subTest(source=source):
                self.assertEqual(one_power(source), expected)
        self.assertEqual(eq_field(r"EQ \s\up 2(2)'", lambda x: x), r"{{}^{2}}'")
        self.assertEqual(eq_field(r'EQ \s\up 2(x\s\up 2(a)\s\up 2(b))', lambda x: x), r"^{x^{ab}}")
        self.assertEqual(eq_field(r"EQ \s\up 2(a\s\up 2(b))\s\up 2(')", lambda x: x), r"^{{a^{b}}'}")
        # Deeply adjacent groups and nested braces do not raise RecursionError
        self.assertEqual(one_power('{x}' * 1000 + "^2'"), '{x}' * 999 + "{{x}^{2}}'")
        self.assertEqual(one_power('a^{' * 1000 + 'x' + '}' * 1000), 'a^{' * 1000 + 'x' + '}' * 1000)
        self.assertEqual(one_power('{' * 1000 + 'a^b^c' + '}' * 1000), '{' * 1000 + 'a^b^c' + '}' * 1000)
        # Nested and unclosed \left/\right and backslash runs finish in linear time
        nested = r'\left(' * 1000 + 'x' + r'\right)' * 1000 + "^2'"
        unclosed = r'\right)' * 1000 + "^2'"
        backslashes = r'x^{2} + ' + '\\' * 2000 + r"\right)^{2}'"
        start = time.monotonic()
        self.assertEqual(one_power(nested), '{' + r'\left(' * 1000 + 'x' + r'\right)' * 1000 + "^{2}}'")
        self.assertEqual(one_power(unclosed), r'\right)' * 1000 + "{{}^{2}}'")
        self.assertEqual(one_power(backslashes), r'x^{2} + ' + '\\' * 2000 + r"\right){{}^{2}}'")
        self.assertLess(time.monotonic() - start, 0.25)

    def test_bold_and_script_raised_letters_in_math(self):
        tex = self.text(
            p('In ', math(mr('x⁻¹', '<m:sty m:val="b"/>')), ' ',
              math(mr('x⁻₁²', '<m:sty m:val="b"/>')), ' ',
              math(mr('a₁₂', '<m:sty m:val="b"/>')), ' ',
              math(mr('25℃', '<m:sty m:val="b"/>')), ' ',
              math(mr('AᵀB', '<m:scr m:val="script"/>')), ' ',
              math(mr('Rⁿ', '<m:scr m:val="double-struck"/>')), ' ',
              math(mr('ᵀ', '<m:sty m:val="b"/>'))))
        for piece in (r'$\mathbf{x}^{\boldsymbol{-}\mathbf{1}}$',
                      r'$\mathbf{x}^{\boldsymbol{-}\mathbf{2}}_{\mathbf{1}}$',
                      r'$\mathbf{a}_{\mathbf{12}}$',
                      r'$\mathbf{25}^{\boldsymbol{\circ}}\mathrm{C}$',
                      r'$\mathcal{A}^{T}\mathcal{B}$',
                      r'$\mathbb{R}^{n}$',
                      r'$^{\boldsymbol{T}}$'):
            self.assertIn(piece, tex)

    def test_plural_ranges_do_not_collapse_to_dotted_refs(self):
        levels = [level(0, 'decimal', '%1', 0, 'Heading1'),
                  level(1, 'decimal', '%1.%2', 0, 'Heading2'),
                  level(2, 'decimal', '%1.%2.%3', 0, 'Heading3')]
        in_list = '<w:numPr><w:numId w:val="1"/></w:numPr>'
        numbered = {'parts': {'numbering': numbering(levels), 'styles': styles(heading=in_list)}}
        body = (
            p('One', style='Heading1') + p('Sub', style='Heading2') + p('Subsub', style='Heading3')
            + p('Two', style='Heading1') + p('TwoSub', style='Heading2')
            + p(picture('f1'), props=CENTER) + caption('Figure', '1.1', 'Fig one')
            + p(picture('f2'), props=CENTER) + caption('Figure', '1.2', 'Fig two')
            + caption('Table', '1.1', 'Tab one') + table([['a'], ['1']], [2000])
            + caption('Table', '1.2', 'Tab two') + table([['b'], ['2']], [2000])
            + p(math_para('a=1'), '\t(1.1)') + p(math_para('b=2'), '\t(1.2)')
            + p('Figures 1–2, Figs. 1-2, Tables 1–2, Eqs. 1–2, Equations 1-2, '
                'Sections 2-1, Sections 1-1, Sections 1-1-1, Figure 1-2.')
        )
        tex = self.text(body, media={'f1': ('media/f1.png', png(9, 9, (1, 2, 3))),
                                     'f2': ('media/f2.png', png(9, 9, (4, 5, 6)))}, **numbered)
        fig12 = re.search(r'\{Fig two\}\s*\\label\{([^}]+)\}', tex).group(1)
        self.assertIn(
            f'Figures 1--2, Figs. 1-2, Tables 1--2, Eqs. 1--2, Equations 1-2, '
            f'Sections 2-1, Sections 1-1, Sections 1-1-1, Figure~\\ref{{{fig12}}}.', tex)

    def test_paren_spaced_and_parenthesized_cross_refs(self):
        levels = [level(0, 'decimal', '%1', 0, 'Heading1')]
        in_list = '<w:numPr><w:numId w:val="1"/></w:numPr>'
        numbered = {'parts': {'numbering': numbering(levels), 'styles': styles(heading=in_list)}}
        body = (
            p('First', style='Heading1') + p('Second', style='Heading1')
            + ''.join(p(math_para(f'x={n}'), f'\t({n})') for n in range(1, 6))
            + p(picture('f1'), props=CENTER) + caption('Figure', '1', 'Plot one')
            + p(picture('f2'), props=CENTER) + caption('Figure', '2', 'Plot two')
            + p('Eqs. (3)-(5), Eqs. (3)–(5), Eqs. (1-2), Eqs. (3)-(9), '
                'Sections 1 – 2, Section 1 - 2, (see Fig. 2).')
        )
        tex = self.text(body, media={'f1': ('media/f1.png', png(9, 9, (1, 2, 3))),
                                     'f2': ('media/f2.png', png(9, 9, (4, 5, 6)))}, **numbered)
        first = re.search(r'\{First\}\s*\\label\{([^}]+)\}', tex).group(1)
        second = re.search(r'\{Second\}\s*\\label\{([^}]+)\}', tex).group(1)
        fig2 = re.search(r'\{Plot two\}\s*\\label\{([^}]+)\}', tex).group(1)
        self.assertIn(
            f'Eqs.~\\eqref{{eq:3}}--\\eqref{{eq:5}}, Eqs.~\\eqref{{eq:3}}--\\eqref{{eq:5}}, '
            f'Eqs.~\\eqref{{eq:1}}--\\eqref{{eq:2}}, Eqs. (3)-(9), '
            f'Sections~\\ref{{{first}}}--\\ref{{{second}}}, Section~\\ref{{{first}}} - 2, '
            f'(see Fig.~\\ref{{{fig2}}}).', tex)

    def test_lists_of_cross_references(self):
        levels = [level(0, 'decimal', '%1', 0, 'Heading1')]
        in_list = '<w:numPr><w:numId w:val="1"/></w:numPr>'
        numbered = {'parts': {'numbering': numbering(levels), 'styles': styles(heading=in_list)}}
        body = (
            p('First', style='Heading1') + p('Second', style='Heading1')
            + ''.join(p(math_para(f'x={n}'), f'\t({n})') for n in range(1, 4))
            + ''.join(p(picture(f'f{n}'), props=CENTER) + caption('Figure', str(n), f'Fig {n}')
                      for n in range(1, 4))
            + ''.join(caption('Table', str(n), f'Tab {n}') + table([['a'], [str(n)]], [2000])
                      for n in (2, 4))
            + p('Figs. 2 and 3; Figures 1, 2 and 3; Figures 1, 2, and 3; Figures 1, 2 and 9; '
                'Sections 1 to 2; Sections 1 to 9; Sections 2 to 1; '
                'Tables 2 & 4; Tables 2 & 9; Eqs. (1), (2) and (3); Eqs. (1, 2 and 3); '
                'Figs. 1-2 and 3; Sections 1, 2 and I will; Figures 1 and a note; '
                'Section I explain; Sections 1 – 2 – 3.')
        )
        media = {f'f{n}': (f'media/f{n}.png', png(9, 9, (n, 2, 3))) for n in range(1, 4)}
        tex = self.text(body, media=media, **numbered)
        s1 = re.search(r'\{First\}\s*\\label\{([^}]+)\}', tex).group(1)
        s2 = re.search(r'\{Second\}\s*\\label\{([^}]+)\}', tex).group(1)
        f = {n: re.search(r'\{Fig %d\}\s*\\label\{([^}]+)\}' % n, tex).group(1) for n in range(1, 4)}
        t = {n: re.search(r'\{Tab %d\}\s*\\label\{([^}]+)\}' % n, tex).group(1) for n in (2, 4)}
        expected = (
            f'Figs.~\\ref{{{f[2]}}} and \\ref{{{f[3]}}}; '
            f'Figures~\\ref{{{f[1]}}}, \\ref{{{f[2]}}} and \\ref{{{f[3]}}}; '
            f'Figures~\\ref{{{f[1]}}}, \\ref{{{f[2]}}}, and \\ref{{{f[3]}}}; '
            'Figures 1, 2 and 9; '
            f'Sections~\\ref{{{s1}}} to \\ref{{{s2}}}; '
            'Sections 1 to 9; Sections 2 to 1; '
            f'Tables~\\ref{{{t[2]}}} \\& \\ref{{{t[4]}}}; '
            'Tables 2 \\& 9; '
            r'Eqs.~\eqref{eq:1}, \eqref{eq:2} and \eqref{eq:3}; '
            r'Eqs.~(\ref{eq:1}, \ref{eq:2} and \ref{eq:3}); '
            f'Figs.~\\ref{{{f[1]}}}--\\ref{{{f[2]}}} and \\ref{{{f[3]}}}; '
            f'Sections~\\ref{{{s1}}}, \\ref{{{s2}}} and I will; '
            f'Figures~\\ref{{{f[1]}}} and a note; '
            'Section I explain; Sections 1 -- 2 -- 3.'
        )
        self.assertIn(expected, tex)

    def test_raised_greek_modifiers(self):
        tex = self.text(p('xᵅ yˠ ', math(mr('xᵅ+yˠ'))))
        self.assertIn(r'x\textsuperscript{$\alpha$}', tex)
        self.assertIn(r'y\textsuperscript{$\gamma$}', tex)
        self.assertIn(r'x^{\alpha}+y^{\gamma}', tex)
        self.assertNotIn('[latin small letter', tex)

    def test_trademark_and_servicemark_in_equations(self):
        tex = self.text(p(math(mr('a™+b℠'))))
        self.assertIn(r'a\text{\texttrademark}+b\text{\textsuperscript{SM}}', tex)
        self.assertNotIn('^{TM}', tex)
        self.assertNotIn('^{SM}', tex)

    def test_per_ten_thousand_sign(self):
        tex = self.text(p('Rate 5‱ today.'))
        self.assertIn(r'Rate 5\textpertenthousand{} today.', tex)
        self.assertNotIn('[per ten thousand sign]', tex)

    def test_hindi_picture_alt_text(self):
        tex = self.text(
            p('हिन्दी पाठ'),
            p(picture('one', alt='हिन्दी चित्र: सड़क की ढलानें, काँप')),
            p(picture('two', alt='हिन्दी {x} \\input{y}')),
            media={'one': ('media/one.png', png(9, 9, (1, 2, 3))),
                   'two': ('media/two.png', png(9, 9, (4, 5, 6)))})
        self.assertEqual(self.engine, 'lualatex')
        self.assertIn('alt={हिन्दी चित्र: सड़क की ढलानें; काँप}', tex)
        self.assertIn('alt={हिन्दी x input y}', tex)

    def test_caption_does_not_link_to_itself(self):
        media = {'f1': ('media/f1.png', png(9, 9, (1, 2, 3))),
                 'f2': ('media/f2.png', png(9, 9, (4, 5, 6)))}
        tex = self.text(
            p(picture('f1'), props=CENTER), caption('Figure', '1.1', 'Plot one'),
            p(picture('f2'), props=CENTER),
            caption('Figure', '1.2', 'Fig 1.2 compares with Fig. 1.1 and Figs. 1.1 and 1.2.'),
            media=media)
        label11 = re.search(r'\\caption\{Plot one\}\\label\{([^}]+)\}', tex).group(1)
        self.assertIn(
            f'Fig 1.2 compares with Fig.~\\ref{{{label11}}} and Figs. 1.1 and 1.2.', tex)

    def test_appendix_and_annexure_headings_and_refs(self):
        with self.subTest('standalone Appendix A then Appendix B'):
            tex = self.text(
                p('1 Intro', style='Heading1'),
                p('Appendix A', style='Heading1'),
                p('See Section 1, Appendix A, Appendix B and Appendices A and B.'),
                p('Appendix B: Data', style='Heading1'))
            s1 = re.search(r'\\section\{Intro\}\s*\\label\{([^}]+)\}', tex).group(1)
            la = re.search(r'\\section\*\{Appendix A\}\s*\\phantomsection\s*\\addcontentsline\{toc\}\{section\}\{Appendix A\}\s*\\label\{([^}]+)\}', tex).group(1)
            lb = re.search(r'\\section\{Data\}\s*\\label\{([^}]+)\}', tex).group(1)
            self.assertIn(f'\\appendix\n\\section*{{Appendix A}}', tex)
            self.assertIn(f'\\setcounter{{section}}{{1}}\n\\section{{Data}}', tex)
            self.assertIn(
                f'See Section~\\ref{{{s1}}}, \\hyperref[{la}]{{Appendix~A}}, '
                f'Appendix~\\ref{{{lb}}} and Appendices~\\hyperref[{la}]{{A}} and \\ref{{{lb}}}.', tex)

        with self.subTest('Annexure 2 does not collide with Section 2'):
            tex = self.text(
                p('1 Intro', style='Heading1'),
                p('2 Methods', style='Heading1'),
                p('Annexure 1: Forms', style='Heading1'),
                p('Annexure 2: Raw Data', style='Heading1'),
                p('See Section 2 and Annexure 2.'))
            preamble = self.files['main.tex'].split('\\begin{document}')[0]
            self.assertNotIn(r'\renewcommand{\thesection}{\Alph{section}}', preamble)
            self.assertIn('\\appendix\n\\section*{1\\quad Forms}', tex)
            m2 = re.search(r'\\section\{Methods\}\s*\\label\{([^}]+)\}', tex).group(1)
            a2 = re.search(r'\\section\*\{2\\quad Raw Data\}\s*\\phantomsection\s*\\addcontentsline\{toc\}\{section\}\{2\\quad Raw Data\}\s*\\label\{([^}]+)\}', tex).group(1)
            self.assertIn(f'See Section~\\ref{{{m2}}} and \\hyperref[{a2}]{{Annexure~2}}.', tex)

        with self.subTest('standalone Appendix A merges with following title heading'):
            tex = self.text(
                p('1 Intro', style='Heading1'),
                p('Appendix A', style='Heading1'),
                p('Proofs', style='Heading1'),
                p('See Appendix A.'))
            la = re.search(r'\\section\{Proofs\}\s*\\label\{([^}]+)\}', tex).group(1)
            self.assertIn(f'\\appendix\n\\section{{Proofs}}\n\\label{{{la}}}', tex)
            self.assertIn(f'See Appendix~\\ref{{{la}}}.', tex)

        with self.subTest('unnumbered document with only Appendix A'):
            tex = self.text(
                p('Appendix A', style='Heading1'),
                p('See Appendix A.'))
            la = re.search(r'\\section\{Appendix A\}\s*\\phantomsection\\label\{([^}]+)\}', tex).group(1)
            self.assertIn(f'\\appendix\n\\section{{Appendix A}}', tex)
            self.assertIn(f'See \\hyperref[{la}]{{Appendix~A}}.', tex)

        with self.subTest('standalone Annexure 2 without title'):
            tex = self.text(
                p('1 Intro', style='Heading1'),
                p('2 Methods', style='Heading1'),
                p('Annexure 2', style='Heading1'),
                p('See Section 2 and Annexure 2.'))
            m2 = re.search(r'\\section\{Methods\}\s*\\label\{([^}]+)\}', tex).group(1)
            a2 = re.search(r'\\section\*\{Annexure 2\}\s*\\phantomsection\s*\\addcontentsline\{toc\}\{section\}\{Annexure 2\}\s*\\label\{([^}]+)\}', tex).group(1)
            self.assertIn('\\appendix\n\\section*{Annexure 2}', tex)
            self.assertIn(f'See Section~\\ref{{{m2}}} and \\hyperref[{a2}]{{Annexure~2}}.', tex)

        with self.subTest('duplicate Appendix A stays plain text'):
            tex = self.text(
                p('1 Intro', style='Heading1'),
                p('Appendix A: First', style='Heading1'),
                p('Appendix A: Second', style='Heading1'),
                p('See Appendix A.'))
            self.assertIn('See Appendix A.', tex)

    def test_plan_headings_tie_is_deterministic(self):
        build(self.path, p('1 First', style='Heading1') + p('I. Second', style='Heading1'))
        script = (
            'import json, sys; '
            f'sys.path[:0] = [{os.path.dirname(HERE)!r}]; '
            'from wordimport.convert import convert; '
            f'p = convert({self.path!r}); '
            'print(p.files["main.tex"])'
        )
        outputs = []
        for seed in ('0', '1', '2', '42', '99', '12345'):
            env = dict(os.environ, PYTHONHASHSEED=seed)
            done = subprocess.run([sys.executable, '-I', '-B', '-c', script],
                                  capture_output=True, text=True, env=env, check=True)
            outputs.append(done.stdout)
        self.assertEqual(len(set(outputs)), 1)
        # First-seen shape ('arabic') wins the 1-1 tie against 'Roman'
        self.assertNotIn(r'\renewcommand{\thesection}{\Roman{section}}', outputs[0])

    def test_duplicate_equation_number_is_not_linked(self):
        tex = self.text(
            p(math_para('a=1'), '\t(1)'),
            p(math_para('b=2'), '\t(1)'),
            p(math_para('c=3'), '\t(2)'),
            p('See Eq. (1), Eq. (2) and Eqs. (1)-(2).'))
        self.assertIn(r'See Eq. (1), Eq.~\eqref{eq:2} and Eqs. (1)-(2).', tex)

    def test_accented_greek_words_in_text(self):
        tex = self.text(p('Words: λόγος, Ελλάδα, ἀλήθεια, γνῶσις, τῷ, λο\u0301γος.'))
        self.assertEqual(self.engine, 'lualatex')
        for word in ('λόγος', 'Ελλάδα', 'ἀλήθεια', 'γνῶσις', 'τῷ'):
            self.assertIn(word, tex)
        self.assertNotIn('[greek', tex)
        self.assertNotIn(r'$\lambda$', tex)
        preamble = self.files['main.tex'].split('\\begin{document}')[0]
        self.assertIn(r'\babelprovide[import, onchar=ids fonts]{greek}', preamble)
        self.assertIn('Liberation Serif', preamble)
        self.assertIn('FreeSerif.otf', preamble)
        # Unaccented Greek symbols alone stay on pdflatex
        self.text(p('Angle α and β.'))
        self.assertEqual(self.engine, 'pdflatex')

    def test_combining_accents_in_text(self):
        tex = self.text(p('x̄ X̄ θ̂ σ̂ α̃ v⃗ p̂ i̇ काँप'))
        self.assertEqual(self.engine, 'lualatex')
        for piece in (r'\={x}', r'\={X}', r'$\hat{\theta}$', r'$\hat{\sigma}$',
                      r'$\tilde{\alpha}$', r'$\vec{v}$', r'\^{p}', r'\.{\i}', 'काँप'):
            self.assertIn(piece, tex)

    def test_table_caption_and_cell_footnotes_stay_paired(self):
        above = self.text(
            p(r('Table 1: Above'), note(1), style='Caption'),
            table([[p('A', note(2)), 'B']], [3000, 3000]),
            notes={1: 'Caption note.', 2: 'Cell note.'})
        self.assertIn('\\addtocounter{footnote}{-2}%\n'
                      '\\stepcounter{footnote}\\footnotetext{Caption note.}%\n'
                      '\\stepcounter{footnote}\\footnotetext{Cell note.}', above)
        below = self.text(
            table([[p('A', note(2)), 'B']], [3000, 3000]),
            p(r('Table 1: Below'), note(1), style='Caption'),
            notes={1: 'Caption note.', 2: 'Cell note.'})
        self.assertIn('\\addtocounter{footnote}{-2}%\n'
                      '\\stepcounter{footnote}\\footnotetext{Cell note.}%\n'
                      '\\stepcounter{footnote}\\footnotetext{Caption note.}', below)

    def test_eq_field_super_and_sub_scripts(self):
        tex = self.text(
            p('In ', field(r'EQ \s\up 4(2)', '2'), ' ',
              field(r'EQ \s\do 2(i)', 'i'), ' ',
              field(r'EQ \s\up8(n)', 'n'), ' ',
              field(r'EQ x\s\up 2(2)', 'x2'), ' ',
              field(r'EQ \s\up 4(a)\s\up 4(b)', 'ab'), ' ',
              field(r'EQ \a\al(x,y)', 'xy')))
        for piece in (r'$^{2}$', r'$_{i}$', r'$^{n}$', r'$x^{2}$', r'$^{ab}$',
                      r'\begin{matrix}x \\ y\end{matrix}'):
            self.assertIn(piece, tex)

    def test_deep_enumerate_keeps_default_labels(self):
        deep = [level(n, ['decimal', 'lowerLetter', 'lowerRoman', 'upperLetter', 'decimal'][n],
                      f'%{n + 1}.') for n in range(5)]
        self.project(*(item(f'L{n}', 1, n) for n in range(5)),
                     parts={'numbering': numbering(deep), 'styles': styles()})
        preamble = self.files['main.tex'].split('\\begin{document}')[0]
        for line in (r'\setlist[enumerate,1]{label=\arabic*.}',
                     r'\setlist[enumerate,2]{label=(\alph*)}',
                     r'\setlist[enumerate,3]{label=\roman*.}',
                     r'\setlist[enumerate,4]{label=\Alph*.}'):
            self.assertIn(line, preamble)

    def test_hindi_and_latin_together(self):
        tex = self.text(p('नमस्ते duniya १२३ ', r('मोटा', '<w:b/>')))
        self.assertEqual(self.engine, 'lualatex')
        self.assertIn(r'\textbf{मोटा}', tex)
        self.assertIn('fontspec', self.files['main.tex'])

    def test_symbols_are_loaded_before_the_font(self):
        self.project(p(r('Fees', '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/>')))
        tex = self.files['main.tex']
        self.assertLess(tex.index('amssymb'), tex.index('newtxmath'))

    def test_a_break_at_the_start_of_an_item(self):
        tex = self.text(item('One', 2), item('Two', 2).replace('<w:t', '<w:br w:type="page"/><w:t', 1))
        self.assertRegex(tex, r'One\s+\\newpage\s+\\item Two')

    def test_contents_that_latex_cannot_make_stay(self):
        style = '<w:style w:type="paragraph" w:styleId="TOCHeading"><w:name w:val="TOC Heading"/></w:style>'
        tex = self.text(p('Abstract', style='TOCHeading'), p('Some words.'), parts={'styles': styles(more=style)})
        self.assertIn('Abstract', tex)
        tex = self.text(p(field(r'TOC \\o "1-3"', 'Rules of the hostel'), style='TOC1'), p('Some words.'))
        self.assertIn('Rules of the hostel', tex)
        self.assertNotIn('tableofcontents', tex)

    def test_japanese_and_korean_have_their_own_fonts(self):
        self.project(p('日本語のテスト、漢字とカタカナ。'))
        self.assertIn('日本語のテスト、漢字とカタカナ。', self.files['main.tex'])
        self.assertIn('HaranoAjiMincho', self.files['main.tex'])
        self.assertNotIn('Fandol', self.files['main.tex'])
        self.project(p('한국어 中文'))
        self.assertIn('UnBatang', self.files['main.tex'])
        self.assertIn('FandolSong', self.files['main.tex'])

    def test_letters_that_a_listing_cannot_hold(self):
        code = '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/>'
        tex = self.text(p(r('for x:', code)), p(r('  Δ = α  + 1', code)))
        self.assertNotIn('Verbatim', tex)
        self.assertIn(r'\alpha', tex)
        self.assertIn('Verbatim', self.text(p(r('for x:', code)), p(r('  d = é', code))))

    def test_a_comment_in_the_last_cell(self):
        remark = ('<w:commentRangeStart w:id="0"/>' + r('x') + '<w:commentRangeEnd w:id="0"/>'
                  '<w:r><w:commentReference w:id="0"/></w:r>')
        tex = self.text(table([['A', p(remark)], ['B', 'C']], [2000, 2000]), comments={0: ('Asha', 'Why?')})
        for line in tex.split('\n'):
            self.assertNotRegex(line, r'% Comment.*\\\\')

    def test_a_bracket_after_a_line_break(self):
        self.assertIn('{}[Encl.]', self.text(p(r('Yours'), '<w:r><w:br/></w:r>', r('[Encl.]'))))

    def test_scripts_that_babel_does_not_know(self):
        self.project(p('ਪੰਜਾਬੀ'), p('ગુજરાતી'))
        self.assertIn("script_blocks['Guru']", self.files['main.tex'])
        self.assertIn("script_blocks['Gujr']", self.files['main.tex'])

    def test_fonts_that_a_plain_tex_live_does_not_have(self):
        arial = {'styles': samples.styles('Arial', 22)}
        for text, language, ours, other in (
                ('सूचना', 'hindi', 'Noto Sans Devanagari', 'Shobhika-Regular.otf'),
                ('বাংলা', 'bengali', 'Noto Sans Bengali', 'FreeSerif.otf'),
                ('اردو', 'arabic', 'Noto Sans Arabic', 'Amiri-Regular.ttf'),
                ('Русский', 'russian', 'Liberation Sans', 'FreeSerif.otf')):
            with self.subTest(language):
                self.project(p(text), parts=arial)
                there, missing = self.files['main.tex'].split(f'\\IfFontExistsTF{{{ours}}}{{%')[1].split('}{%')[:2]
                self.assertEqual(there.count(f'\\babelfont[{language}]'), 3)
                self.assertIn(f'{{{ours}}}', there)
                self.assertEqual(missing.count(f'{{{other}}}'), 3)

    def test_the_word_on_an_arrow(self):
        tex = self.text(p(shape('rect', 0, 0, 80, 20, 'Pass?'), shape('rect', 0, 60, 80, 20, 'Done'),
                          shape('straightConnector1', 40, 20, 1, 40, 'Yes', arrow=True)))
        self.assertRegex(tex, r'\\node\[fill=white[^\]]*\] at \([^)]*\) \{.*Yes')

    def test_how_a_word_is_read(self):
        ruby = '<w:r><w:ruby><w:rt>' + r('kan') + '</w:rt><w:rubyBase>' + r('KAN') + '</w:rubyBase></w:ruby></w:r>'
        self.assertIn('KAN (kan)', self.text(p(ruby)))

    def test_prose_in_a_typewriter_font(self):
        code = '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/>'
        tex = self.text(p(r('Long words. ' * 30, code)), p(r('More words. ' * 30, code)))
        self.assertNotIn('Verbatim', tex)

    def test_vietnamese_letters(self):
        self.assertIn('Mười', self.text(p('Mười')))
        self.assertEqual(self.engine, 'lualatex')

    def test_kruti_dev_becomes_unicode(self):
        for typed, meant in {
                'fgUnh': 'हिन्दी', 'izkS|ksfxdh': 'प्रौद्योगिकी', 'fo\'ofo|ky;': 'विश्वविद्यालय',
                'deZpkjh': 'कर्मचारी', 'fuekZ.k': 'निर्माण', 'jk"Vªh;': 'राष्ट्रीय', 'fuEufyf[kr': 'निम्नलिखित',
                'bZ\'oj': 'ईश्वर', ',sfrgkfld': 'ऐतिहासिक', 'iM+rk': 'पड़ता', 'fl)kar': 'सिद्धांत',
                'la[;k 12@2026 ¼Hkkx&1½A': 'संख्या 12/2026 (भाग-1)।'}.items():
            self.assertEqual(to_unicode(typed), meant)
        kruti = '<w:rFonts w:ascii="Kruti Dev 010" w:hAnsi="Kruti Dev 010"/>'
        # Word cuts words into runs anywhere
        tex = self.text(p(r('f', kruti), r('gUnh ', kruti + '<w:b w:val="0"/>'), r('Hindi')))
        self.assertIn('हिन्दी Hindi', tex)
        self.assertEqual(self.engine, 'lualatex')
        self.said('Kruti Dev')
        self.project(p(r('ÖæÚUÌ', '<w:rFonts w:ascii="Chanakya" w:hAnsi="Chanakya"/>')))
        self.said('Type it again')

    def test_older_hindi_letters_in_a_private_area(self):
        def private(text):
            return ''.join(chr(0xF000 + c) for c in text.encode('cp1252'))

        kruti = '<w:rFonts w:ascii="Kruti Dev 010" w:hAnsi="Kruti Dev 010"/>'
        tex = self.text(p(r(private('fgUnh åƒ„'), kruti)))
        self.assertIn('हिन्दी ०१२', tex)
        self.said('Kruti Dev')
        tex = self.text(p(r(private('fg'), '<w:rFonts w:ascii="Chanakya" w:hAnsi="Chanakya"/>')))
        self.assertIn('fg', tex)
        self.said('Type it again')

    def test_and_in_the_name_of_an_organisation(self):
        self.project(p(zotero('(Wiley, 2020)', {
            'id': 'a', 'type': 'book', 'title': 'Book', 'issued': {'date-parts': [[2020]]},
            'author': [{'literal': 'John Wiley and Sons'}, {'family': 'Doe', 'given': 'Jane'},
                       {'literal': 'Taylor and Francis'}]})))
        self.assertIn('author = {{John Wiley and Sons} and Doe, Jane and {Taylor and Francis}},',
                      self.files['references.bib'])

    def test_chart_with_a_second_scale_is_not_drawn_on_the_first(self):
        def drawn(second, *axes):
            series = ('<c:ser><c:val><c:numLit><c:ptCount val="1"/><c:pt idx="0"><c:v>{}</c:v></c:pt>'
                      '</c:numLit></c:val></c:ser>')
            kinds = f'<c:bar3DChart>{series.format(20)}</c:bar3DChart>'
            if second:
                kinds += f'<c:lineChart>{series.format(.9)}</c:lineChart>'
            tree = ElementTree.fromstring(
                f'<c:chartSpace {SPACES}><c:chart><c:plotArea>{kinds}'
                + ''.join(f'<c:{a}/>' for a in axes) + '</c:plotArea></c:chart></c:chartSpace>')
            return to_pgfplots(tree, 300, 200, lambda _: None, str) is not None

        self.assertTrue(drawn(True, 'catAx', 'valAx'))
        self.assertFalse(drawn(True, 'catAx', 'valAx', 'valAx'))
        self.assertFalse(drawn(True, 'catAx', 'valAx', 'valAx', 'catAx'))
        # The third axis is only the depth
        self.assertTrue(drawn(False, 'catAx', 'valAx', 'serAx'))

    def test_notes_with_several_paragraphs(self):
        tex = self.text(p('Word', note(1), '.'), notes={1: p('One.') + p('Two.')})
        self.assertRegex(tex, r'\\footnote\{One\.\s*(?:\\par)?\s*Two\.\}')

    def test_tracked_changes_are_as_if_accepted(self):
        tex = self.text('<w:p><w:r><w:t xml:space="preserve">Pay </w:t></w:r>'
                        '<w:del w:id="1" w:author="A"><w:r><w:delText>10</w:delText></w:r></w:del>'
                        '<w:ins w:id="2" w:author="A"><w:r><w:t>20</w:t></w:r></w:ins></w:p>')
        self.assertIn('Pay 20', tex)
        self.assertNotIn('10', tex)
        self.said('tracked change')

    def test_hidden_text_is_left_out_and_reported(self):
        tex = self.text(p('Seen ', r('secret', '<w:vanish/>')))
        self.assertNotIn('secret', tex)
        self.assertNotIn('secret', self.files['import-notes.txt'])
        self.said('Hidden text')

    def test_page_layout(self):
        self.project(p('Text'), last=section(landscape=True, margins=720))
        self.assertRegex(self.files['main.tex'], r'landscape')
        self.assertRegex(self.files['main.tex'], r'left=1\.27cm')

    def test_a_broken_picture_leaves_a_frame(self):
        tex = self.text(p('Before', picture('one', alt='The map')), p('After'),
                        media={'one': ('media/image1.png', png()[:40])})
        self.assertIn(r'\missingpicture', tex)
        self.assertIn('After', tex)
        self.assertFalse([n for n in self.files if n.startswith('figures/')])
        self.said('damaged or missing')

    def test_the_report_is_in_the_project(self):
        self.project(p(r('x', '<w:vanish/>'), 'y'))
        self.assertIn('Left out', self.files['import-notes.txt'])

    def test_vertical_cell_with_multiple_lines_uses_minipage(self):
        vertical = '<w:textDirection w:val="btLr"/>'
        tex = self.text(
            table([
                [cell(p('Line 1') + p('Line 2'), props=vertical), cell('Right')],
                [cell(p('Top\nBot'), props=vertical), cell('Also')],
                [cell(p('One') + p('Two', props='<w:jc w:val="center"/>'), props=vertical), cell('Mid')],
                [cell(p('Plain'), props=vertical), cell('Single')],
            ], [2000, 4000])
        )
        self.assertRegex(
            tex, r'\\rotatebox\{90\}\{\\begin\{minipage\}\{\\linewidth\}\s*Line 1\n\nLine 2\s*\\end\{minipage\}\}')
        self.assertRegex(
            tex, r'\\rotatebox\{90\}\{\\begin\{minipage\}\{\\linewidth\}\s*Top\\newline\nBot\s*\\end\{minipage\}\}')
        self.assertRegex(
            tex, r'\\rotatebox\{90\}\{\\begin\{minipage\}\{\\linewidth\}\s*One\n\n\{\\centering Two\\par\}\s*\\end\{minipage\}\}')
        self.assertIn(r'\rotatebox{90}{Plain}', tex)

    def test_hmerge_keeps_text_and_pictures_from_continued_cell(self):
        pic = png(20, 10)
        body = (
            '<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>'
            '<w:tr>'
            '<w:tc><w:tcPr><w:hMerge w:val="restart"/></w:tcPr>' + p('First') + '</w:tc>'
            '<w:tc><w:tcPr><w:hMerge/></w:tcPr>' + p('Second') + p(picture('rPic', 1, 0.5)) + '</w:tc>'
            '<w:tc><w:tcPr/>' + p('Third') + '</w:tc>'
            '</w:tr>'
            '<w:tr>' + cell('A') + cell('B') + cell('C') + '</w:tr>'
            '</w:tbl>'
        )
        tex = self.text(body, media={'rPic': ('media/p.png', pic)})
        self.assertIn('First', tex)
        self.assertIn('Second', tex)
        self.assertIn('figures/p.png', tex)
        self.assertIn(r'\multicolumn{2}', tex)

    def test_single_paragraph_and_simple_toc_fields_become_tableofcontents(self):
        toc_style = (
            '<w:style w:type="paragraph" w:styleId="TOCHeading">'
            '<w:name w:val="TOC Heading"/><w:basedOn w:val="Heading1"/></w:style>'
        )
        with self.subTest('sdt-single-para'):
            tex = self.text(
                '<w:sdt><w:sdtPr><w:docPartObj><w:docPartGallery w:val="Table of Contents"/></w:docPartObj></w:sdtPr>'
                '<w:sdtContent>'
                + p('Table of Contents', style='TOCHeading')
                + p('<w:r><w:fldChar w:fldCharType="begin"/></w:r>'
                    '<w:r><w:instrText xml:space="preserve"> TOC \\o "1-3" </w:instrText></w:r>'
                    '<w:r><w:fldChar w:fldCharType="separate"/></w:r>'
                    + r('Intro\t1')
                    + '<w:r><w:fldChar w:fldCharType="end"/></w:r>')
                + '</w:sdtContent></w:sdt>'
                + p('Intro', style='Heading1') + p('Body.'),
                parts={'styles': styles(more=toc_style)},
            )
            self.assertIn(r'\renewcommand{\contentsname}{Table of Contents}', tex)
            self.assertIn(r'\tableofcontents', tex)
            self.assertNotIn('Intro\\quad 1', tex)
            self.said('table of contents')
        with self.subTest('fldSimple'):
            tex = self.text(
                p('<w:fldSimple w:instr=" TOC \\o &quot;1-3&quot; \\h ">'
                  + r('Intro\t1') + '</w:fldSimple>')
                + p('Intro', style='Heading1') + p('Body.'),
            )
            self.assertIn(r'\tableofcontents', tex)
            self.assertNotIn('Intro\\quad 1', tex)
            self.said('table of contents')
        with self.subTest('un-updated-single-para-toc'):
            tex = self.text(
                p('<w:r><w:fldChar w:fldCharType="begin"/></w:r>'
                  '<w:r><w:instrText xml:space="preserve"> TOC \\o "1-3" </w:instrText></w:r>'
                  '<w:r><w:fldChar w:fldCharType="end"/></w:r>')
                + p('Intro', style='Heading1') + p('Body.'),
            )
            self.assertIn(r'\tableofcontents', tex)
            self.said('table of contents')

    def test_text_beside_a_contents_field_is_kept(self):
        tex = self.text(
            p(r('Important lead-in text: ')
              + '<w:r><w:fldChar w:fldCharType="begin"/></w:r>'
              '<w:r><w:instrText xml:space="preserve"> TOC \\o "1-3" </w:instrText></w:r>'
              '<w:r><w:fldChar w:fldCharType="separate"/></w:r>'
              + r('Intro\t1')
              + '<w:r><w:fldChar w:fldCharType="end"/></w:r>')
            + p('Intro', style='Heading1') + p('Body.'),
        )
        self.assertIn('Important lead-in text:', tex)
        self.assertNotIn(r'\tableofcontents', tex)

    def test_block_level_comment_range_start_is_kept(self):
        body = (
            '<w:commentRangeStart w:id="10"/>'
            + p('After body comment.')
            + '<w:commentRangeEnd w:id="10"/>'
            + '<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/></w:tblGrid>'
            '<w:tr><w:tc><w:tcPr/><w:commentRangeStart w:id="11"/>' + p('Cell A') + '</w:tc>'
            '<w:tc><w:tcPr/>' + p('Cell B') + '</w:tc></w:tr></w:tbl>'
            + p('First ', props='<w:rPr><w:del w:id="1"/></w:rPr>')
            + '<w:commentRangeStart w:id="12"/>'
            + p('Second.')
            + '<w:commentRangeStart w:id="13"/>'
            + p('Dedup.', '<w:r><w:commentReference w:id="13"/></w:r>')
        )
        tex = self.text(body, comments={
            10: ('Alice', 'Body-level comment'),
            11: ('Bob', 'Cell-level comment'),
            12: ('Carol', 'Between joined paragraphs'),
            13: ('Dave', 'Emitted once'),
        })
        self.assertEqual(tex.count('% Comment (Alice): Body-level comment'), 1)
        self.assertEqual(tex.count('% Comment (Bob): Cell-level comment'), 1)
        self.assertEqual(tex.count('% Comment (Carol): Between joined paragraphs'), 1)
        self.assertEqual(tex.count('% Comment (Dave): Emitted once'), 1)
        self.assertIn('First Second.', tex)
        self.said('4 comments from Word')

    def test_emf_with_hindi_text_reports_format_not_damaged(self):
        label = 'हिन्दी चित्र'.encode('utf-16-le')
        rec_base = 76
        pad = (4 - len(label) % 4) % 4
        rec_size = rec_base + len(label) + pad
        ext = struct.pack(
            '<II 4i I ff ii III 4i I',
            84, rec_size, 0, 0, 200, 100, 1, 1.0, 1.0,
            10, 20, len('हिन्दी चित्र'), rec_base, 0, 0, 0, 200, 100, 0,
        ) + label + b'\0' * pad
        eof = struct.pack('<II III', 14, 20, 0, 16, 20)
        hdr = struct.pack(
            '<II 4i 4i 4s I I I H H I II 2i 2i',
            1, 88, 0, 0, 200, 100, 0, 0, 5080, 2540,
            b' EMF', 0x10000, 88 + len(ext) + len(eof), 3, 1, 0, 0, 0, 0,
            200, 100, 50, 25,
        )
        tex = self.text(p(picture('rEmf', 4, 2, 'hindi diagram')),
                        media={'rEmf': ('media/hindi.emf', hdr + ext + eof)})
        self.assertIn(r'\missingpicture', tex)
        self.assertIn('Picture: hindi diagram', tex)
        self.said('format that LaTeX can’t use')


class Hostile(Case):
    """Files that were made to do harm, or are broken."""

    def archive(self, files, method=zipfile.ZIP_DEFLATED):
        data = io.BytesIO()
        with zipfile.ZipFile(data, 'w', method) as archive:
            for name, content in files.items():
                archive.writestr(name, content)
        return data.getvalue()

    def word(self, body, head='', **more):
        return self.archive({
            '[Content_Types].xml': '<Types/>',
            'word/document.xml': f'{head}<w:document {SPACES}><w:body>{body}</w:body></w:document>', **more})

    def compound(self, *names):
        """The start of an OLE file with some directory names."""
        return (b'\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1' + bytes(504) + b''.join(
            n.encode('utf-16-le').ljust(128, b'\0') for n in names))

    def test_what_is_not_a_word_file(self):
        for code, data in {
                'empty': b'', 'old-doc': self.compound('Root Entry', 'WordDocument'),
                'protected': self.compound('EncryptionInfo', 'EncryptedPackage'),
                'rights-managed': self.compound('DRMEncryptedDataSpace', 'EncryptedPackage'),
                'excel': self.compound('Workbook'), 'rtf': b'{\\rtf1 x}', 'pdf': b'%PDF-1.7\n',
                'not-word': b'just text', 'damaged': b'PK\x03\x04' + bytes(60)}.items():
            with self.subTest(code):
                self.assertEqual(self.refused(data), code)
        self.assertEqual(self.refused(self.archive({'xl/workbook.xml': '<a/>'})), 'excel')
        self.assertEqual(self.refused(self.archive({
            'mimetype': 'application/vnd.oasis.opendocument.text'})), 'odt')
        self.assertEqual(self.refused(self.archive({'a.txt': 'x'})), 'not-word')

    def test_a_file_that_was_cut_short(self):
        samples.ALL['thesis'](self.path)
        with open(self.path, 'rb') as file:
            data = file.read()
        for part in (.2, .5, .9, .99):
            with self.subTest(part):
                self.assertEqual(self.refused(data[:int(len(data) * part)]), 'damaged')

    def test_changed_bytes_never_crash_it(self):
        samples.ALL['report'](self.path)
        with open(self.path, 'rb') as file:
            data = file.read()
        for step in range(60):
            broken = bytearray(data)
            at = (step * 7919) % len(data)
            broken[at:at + 8] = bytes((step * 37 + i) % 256 for i in range(8))
            with open(self.path, 'wb') as file:
                file.write(broken)
            try:
                convert(self.path)
            except ImportRefused:
                pass

    def test_entities_are_refused(self):
        bomb = '<!DOCTYPE x [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;">]>'
        outside = '<!DOCTYPE x [<!ENTITY a SYSTEM "file:///etc/passwd">]>'
        for head in (bomb, outside):
            data = self.word('<w:p><w:r><w:t>&a;</w:t></w:r></w:p>', head)
            self.assertEqual(self.refused(data), 'damaged')
            utf16 = self.archive({
                '[Content_Types].xml': '<Types/>',
                'word/document.xml': (f'<?xml version="1.0" encoding="UTF-16"?>{head}<w:document {SPACES}>'
                                      '<w:body/></w:document>').encode('utf-16')})
            self.assertIn(self.refused(utf16), ('damaged', 'no-content'))

    def test_a_zip_bomb_is_refused(self):
        big = b'<w:p/>' * (20 * 1024 * 1024)
        data = self.word('', **{'word/styles.xml': big})
        self.assertLess(len(data), 1024 * 1024)
        self.assertEqual(self.refused(self.archive({
            '[Content_Types].xml': '<Types/>', 'word/document.xml': big})), 'too-large')

    def test_a_directory_that_lies_about_sizes(self):
        big = b' ' * (90 * 1024 * 1024)
        data = bytearray(self.archive({'[Content_Types].xml': '<Types/>', 'word/document.xml': big}))
        place = data.rindex(b'PK\x01\x02')
        struct.pack_into('<I', data, place + 24, 100)
        self.assertIn(self.refused(bytes(data)), ('damaged', 'too-large'))

    def test_very_deep_nesting(self):
        deep = '<w:tbl><w:tr><w:tc>' * 3000 + '<w:p/>' + '</w:tc></w:tr></w:tbl>' * 3000
        self.assertIn(self.refused(self.word(deep)), ('too-complex', 'no-content'))
        maths = '<m:e>' * 5000 + '</m:e>' * 5000
        self.assertIn(self.refused(self.word(f'<w:p><m:oMath>{maths}</m:oMath></w:p>')),
                      ('too-complex', 'no-content'))

    def test_too_many_entries(self):
        files = {f'word/{n}': '' for n in range(20_100)}
        self.assertEqual(self.refused(self.archive(files, zipfile.ZIP_STORED)), 'too-complex')

    def test_names_that_leave_the_folder(self):
        relation = ('<Relationship Id="x" Type="http://schemas.openxmlformats.org/officeDocument/2006/'
                    'relationships/image" Target="{}"/>')
        for target in ('../../../../etc/passwd', '/etc/passwd', 'file:///etc/passwd'):
            with self.subTest(target):
                self.project(p('Text ', picture('x')), raw_rels=relation.format(target))
                self.assertEqual(sorted(self.files), ['import-notes.txt', 'main.tex'])
                self.assertNotIn('root:', self.files['main.tex'])
        self.project(p('Text ', picture('one')), media={'one': ('../../evil.png', png())})
        self.assertTrue(all(not n.startswith(('/', '.')) and '..' not in n for n in self.files))

    def test_nothing_is_fetched(self):
        def refuse(*args, **more):
            raise AssertionError('the network was used')
        relation = ('<Relationship Id="x" Type="http://schemas.openxmlformats.org/officeDocument/2006/'
                    'relationships/image" Target="http://example.org/x.png" TargetMode="External"/>')
        original = socket.socket.connect, socket.getaddrinfo
        socket.socket.connect, socket.getaddrinfo = refuse, refuse
        try:
            tex = self.text(p('Text ', picture('x')), raw_rels=relation)
        finally:
            socket.socket.connect, socket.getaddrinfo = original
        self.assertIn(r'\missingpicture', tex)
        self.said('only linked')

    def test_a_picture_that_says_it_is_huge(self):
        def chunk(kind, body):
            return struct.pack('>I', len(body)) + kind + body + struct.pack('>I', zlib.crc32(kind + body))
        huge = (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', 200_000, 200_000, 8, 2, 0, 0, 0))
                + chunk(b'IDAT', zlib.compress(b'')) + chunk(b'IEND', b''))
        tex = self.text(p('Text ', picture('one')), media={'one': ('media/image1.png', huge)})
        self.assertIn(r'\missingpicture', tex)

    def test_gif_with_invalid_code_size_is_refused(self):
        for bad in (0, 9, 255):
            with self.subTest(code_size=bad):
                with self.assertRaises(PictureProblem) as caught:
                    lzw_gif(b'', bad, 1)
                self.assertEqual(caught.exception.code, 'picture-damaged')
        gif = (b'GIF89a' + struct.pack('<HHBBB', 1, 1, 0x80, 0, 0)
               + b'\x00\x00\x00\xff\xff\xff'
               + b'\x2c' + struct.pack('<HHHHB', 0, 0, 1, 1, 0)
               + b'\x09\x00\x3b')
        with self.assertRaises(PictureProblem) as caught:
            read_gif(gif)
        self.assertEqual(caught.exception.code, 'picture-damaged')

    def _tiff(self, entries, extra=b''):
        data = bytearray(b'II*\x00' + struct.pack('<IH', 8, len(entries)))
        offset_base = 8 + 2 + len(entries) * 12 + 4
        tail = bytearray()
        for tag, kind, values in entries:
            raw = struct.pack(f'<{len(values)}{"H" if kind == 3 else "I"}', *values)
            if len(raw) <= 4:
                data += struct.pack('<HHI', tag, kind, len(values)) + raw.ljust(4, b'\x00')
            else:
                data += struct.pack('<HHII', tag, kind, len(values), offset_base + len(tail))
                tail += raw
        data += b'\x00\x00\x00\x00' + tail + extra
        return bytes(data)

    def test_tiff_with_huge_samples_is_refused_without_allocating(self):
        tiff = self._tiff([
            (256, 4, (1,)), (257, 4, (1,)), (258, 3, (8,)),
            (259, 3, (1,)), (262, 3, (2,)), (273, 4, (0,)),
            (277, 4, (10_000_000,)),
            (279, 4, (0,)),
        ])
        tracemalloc.start()
        try:
            with self.assertRaises(PictureProblem) as caught:
                read_tiff(tiff)
            _, peak = tracemalloc.get_traced_memory()
        finally:
            tracemalloc.stop()
        self.assertEqual(caught.exception.code, 'picture-format')
        self.assertLess(peak, 256 * 1024)

    def test_tiff_stops_reading_strips_after_last_row(self):
        tiff = self._tiff([
            (256, 4, (1,)), (257, 4, (1,)), (258, 3, (8,)),
            (259, 3, (32773,)), (262, 3, (1,)),
            (273, 4, (0,) * 5_000), (278, 4, (1,)), (279, 4, (0,) * 5_000),
        ])
        calls = 0

        def counting_packbits(raw, wanted):
            nonlocal calls
            calls += 1
            return b'\x00' * wanted

        with mock.patch('wordimport.images.packbits', side_effect=counting_packbits):
            read_tiff(tiff)
        self.assertEqual(calls, 1)

    def test_large_xml_parts_are_refused_as_too_large(self):
        pad = b' ' * (28 * 1024 * 1024)
        with open(self.path, 'wb') as file:
            file.write(self.archive({
                '[Content_Types].xml': '<Types/>',
                'word/document.xml': (
                    f'<w:document {SPACES}><w:body><w:p><w:r><w:t>ok</w:t></w:r></w:p>'
                    '</w:body></w:document>').encode() + pad,
                'word/styles.xml': b'<w:styles/>' + pad,
            }))
        with self.assertRaises(ImportRefused) as caught:
            package = Package(self.path)
            package.xml(package.main, required=True)
            package.xml('word/styles.xml')
        self.assertEqual(caught.exception.code, 'too-large')

        many = (f'<w:document {SPACES}><w:body>'.encode()
                + b'<w:p/>' * 1_600_000 + b'</w:body></w:document>')
        with open(self.path, 'wb') as file:
            file.write(self.archive({
                '[Content_Types].xml': '<Types/>',
                'word/document.xml': many,
            }))
        with self.assertRaises(ImportRefused) as caught:
            package = Package(self.path)
            package.xml(package.main, required=True)
        self.assertEqual(caught.exception.code, 'too-large')

    def test_wmf_many_created_objects_stay_fast(self):
        header = (b'\xd7\xcd\xc6\x9a\x00\x00'
                  + struct.pack('<4hH', 0, 0, 100, 100, 1440) + b'\x00' * 6)
        wmf_hdr = struct.pack('<HHHIII', 1, 9, 0x0300, 0, 0, 0)
        pen = struct.pack('<IHhhhI', 8, 0x02FA, 0, 1, 0, 0)
        rect = struct.pack('<IH4h', 7, 0x041B, 50, 50, 0, 0)
        eof = struct.pack('<IH', 3, 0)
        data = header + wmf_hdr + pen * 10_000 + rect + eof
        start = time.monotonic()
        kind, _, pdf = wmf_to_pdf(data, lambda d: None)
        elapsed = time.monotonic() - start
        self.assertEqual(kind, 'pdf')
        self.assertTrue(pdf.startswith(b'%PDF-'))
        self.assertLess(elapsed, 0.5)

        slots = SlotTable()
        slots.store('a')
        slots.store('b')
        slots.store('c')
        self.assertEqual(slots.pop(1), 'b')
        self.assertIsNone(slots.pop(99))
        slots.store('b2')
        slots.store('d')
        self.assertEqual(slots, {0: 'a', 1: 'b2', 2: 'c', 3: 'd'})

    def test_bold_hindi_in_equation_keeps_matras_attached(self):
        import xml.etree.ElementTree as ET
        m = NS['m']
        omml = Omml(text=Escaper({'Devanagari'}))
        element = ET.fromstring(
            f'<m:oMath xmlns:m="{m}"><m:r><m:rPr><m:sty m:val="b"/></m:rPr>'
            '<m:t>वेग</m:t></m:r></m:oMath>')
        self.assertEqual(omml.convert(element), r'\text{वेग}')

    def test_hidden_radical_degree_is_not_printed(self):
        import xml.etree.ElementTree as ET
        m = NS['m']
        element = ET.fromstring(
            f'<m:oMath xmlns:m="{m}"><m:rad>'
            '<m:radPr><m:degHide m:val="1"/></m:radPr>'
            '<m:deg><m:r><m:t>2</m:t></m:r></m:deg>'
            '<m:e><m:r><m:t>x</m:t></m:r></m:e>'
            '</m:rad></m:oMath>')
        self.assertEqual(Omml().convert(element), r'\sqrt{x}')

    def test_comments_in_heading_caption_and_footnote_are_kept_and_separated(self):
        def mark_comment(cid, word):
            return (f'<w:commentRangeStart w:id="{cid}"/>{r(word)}'
                    f'<w:commentRangeEnd w:id="{cid}"/>'
                    f'<w:r><w:commentReference w:id="{cid}"/></w:r>')

        body = (
            p(mark_comment(1, 'Intro'), style='Heading1')
            + p(picture('one'))
            + p(r('Figure 1: '), mark_comment(2, 'Slope'), style='Caption')
            + p('Body', note(1))
        )
        tex = self.text(
            body,
            media={'one': ('media/image1.png', png(10, 10))},
            notes={1: p(mark_comment(3, 'Source'))},
            comments={
                1: ('A', 'heading note'),
                2: ('B', 'caption note'),
                3: ('C', 'first line\nsecond line'),
            },
        )
        self.assertIn('% Comment (A): heading note', tex)
        self.assertIn('% Comment (B): caption note', tex)
        self.assertIn('% Comment (C): first line second line', tex)
        self.said('3 comments from Word')

    def test_block_and_paragraph_mark_tracked_changes_are_reported(self):
        self.project(
            p('First.', props='<w:rPr><w:del w:id="1" w:author="A"/></w:rPr>')
            + p('Second.')
            + '<w:del w:id="2" w:author="A">' + p('Gone.') + '</w:del>'
        )
        self.said('2 tracked changes')

    def test_inserted_paragraph_mark_and_table_row_changes_are_reported(self):
        tex = self.text(
            p('One.', props='<w:rPr><w:ins w:id="1" w:author="A"/></w:rPr>')
            + p('Two.')
            + '<w:tbl><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid>'
            + '<w:tr><w:trPr><w:ins w:id="2" w:author="A"/></w:trPr>'
            + '<w:tc>' + p('Kept row') + '</w:tc></w:tr>'
            + '<w:tr><w:trPr><w:moveFrom w:id="3" w:author="A"/></w:trPr>'
            + '<w:tc>' + p('Moved row') + '</w:tc></w:tr>'
            + '</w:tbl>'
        )
        self.assertIn('One.', tex)
        self.assertIn('Two.', tex)
        self.assertIn('Kept row', tex)
        self.assertNotIn('Moved row', tex)
        self.said('3 tracked changes')

    def test_comments_spanning_paragraphs_and_fields_are_emitted_once(self):
        body = (
            p('<w:commentRangeStart w:id="0"/>', r('First para'))
            + p(r('Second para'), '<w:commentRangeEnd w:id="0"/>'
                '<w:r><w:commentReference w:id="0"/></w:r>')
            + '<w:p><w:commentRangeStart w:id="1"/>'
            '<w:r><w:fldChar w:fldCharType="begin"/></w:r>'
            '<w:r><w:instrText> REF x </w:instrText></w:r>'
            '<w:r><w:fldChar w:fldCharType="separate"/></w:r>'
            '<w:r><w:t>Shown</w:t></w:r>'
            '<w:commentRangeEnd w:id="1"/><w:r><w:commentReference w:id="1"/></w:r>'
            '<w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>'
        )
        tex = self.text(body, comments={
            0: ('Alice', 'Spanning note'),
            1: ('Bob', 'Field note'),
        })
        self.assertEqual(tex.count('% Comment (Alice): Spanning note'), 1)
        self.assertEqual(tex.count('% Comment (Bob): Field note'), 1)
        self.said('2 comments from Word')

    def test_comments_in_title_code_and_references_are_kept(self):
        code = '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/>'
        body = (
            p('<w:commentRangeStart w:id="0"/>', r('My Title'),
              '<w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r>',
              style='Title')
            + p('<w:commentRangeStart w:id="1"/>', r('x = 1', code),
                '<w:commentRangeEnd w:id="1"/><w:r><w:commentReference w:id="1"/></w:r>')
            + p(r('y = 2', code))
            + p('References', style='Heading1')
            + p('<w:commentRangeStart w:id="2"/>', r('[1] A. Smith, 2020.'),
                '<w:commentRangeEnd w:id="2"/><w:r><w:commentReference w:id="2"/></w:r>')
            + p('[2] B. Jones, 2021.')
        )
        tex = self.text(body, parts={'styles': styles()}, comments={
            0: ('A', 'Title note'),
            1: ('B', 'Code note'),
            2: ('C', 'Ref note'),
        })
        self.assertIn('% Comment (A): Title note\n\\title{My Title}', tex)
        self.assertIn('% Comment (B): Code note\n\\begin{Verbatim}', tex)
        self.assertIn('% Comment (C): Ref note\n  \\bibitem{ref1}', tex)
        self.said('3 comments from Word')

    def test_a_comment_changes_nothing_else(self):
        def note_on(number):
            return f'<w:commentRangeStart w:id="{number}"/>'

        equation = math_para('E=m', sup('c', '2'))
        bodies = {
            'equation': lambda n: p(n(0), equation, '\t(1)'),
            'equation in a table': lambda n: table(
                [[cell(p(n(0), equation)), cell(p(n(1), '(1)'))]], [6000, 2000]),
            'drawing': lambda n: (
                p(n(0), shape('rect', 100, 0, 100, 30, 'Start'),
                  shape('straightConnector1', 150, 30, 0, 30, arrow=True))
                + p(n(1), shape('ellipse', 100, 50, 100, 30, 'End')) + p() + p(n(2)) + p()
                + p('Figure 1: The way', style='Caption')),
        }
        for name, body in bodies.items():
            with self.subTest(name):
                plain = self.text(body(lambda number: ''))
                count = body(note_on).count('commentRangeStart')
                tex = self.text(body(note_on), comments={n: ('A', f'note {n}') for n in range(count)})
                for number in range(count):
                    self.assertEqual(tex.count(f'% Comment (A): note {number}\n'), 1)
                self.assertEqual(re.sub(r'% Comment.*\n', '', tex).split(), plain.split())

    def test_comments_on_what_latex_makes_itself_are_kept(self):
        def remark(number):
            return f'<w:commentRangeStart w:id="{number}"/>'

        entries = [p(remark(0) if n == 1 else '', f'{n}. Part {n}\t{n}', style='TOC1') for n in (1, 2)]
        headings = [p(remark(1) if n == 1 else '', f'Part {n}', style='Heading1') + p('Words.')
                    for n in (1, 2)]
        tex = self.text(*entries, *headings, comments={0: ('A', 'Update this'), 1: ('B', 'Heading')})
        self.assertIn(r'\tableofcontents', tex)
        self.assertEqual(tex.count('% Comment (A): Update this\n'), 1)
        self.assertEqual(tex.count('% Comment (B): Heading\n'), 1)
        self.said('2 comments from Word')

    def test_hindi_ref_field_becomes_auto_ref(self):
        tex = self.text(
            p(mark('_Ref_t1', r('तालिका 1')), ': मिट्टी', style='Caption'),
            table([['क', 'ख'], ['1', '2']], [2000, 2000]),
            p('देखें ', field('REF _Ref_t1 \\h', 'तालिका 1'), '।'),
        )
        label = re.search(r'\\caption\{मिट्टी\}\\label\{([^}]+)\}', tex).group(1)
        self.assertIn(f'तालिका~\\ref{{{label}}}', tex)

    def test_tall_16bit_rgba_png_is_refused_without_huge_allocation(self):
        def chunk(kind, body):
            return (struct.pack('>I', len(body)) + kind + body
                    + struct.pack('>I', zlib.crc32(kind + body)))

        huge = (b'\x89PNG\r\n\x1a\n'
                + chunk(b'IHDR', struct.pack('>IIBBBBB', 1, 60_000_000, 16, 6, 0, 0, 0))
                + chunk(b'IDAT', zlib.compress(b'\x00' * 1024))
                + chunk(b'IEND', b''))
        with mock.patch('wordimport.images.zlib.decompressobj') as decompressobj:
            with self.assertRaises(PictureProblem) as caught:
                check_png(huge)
            decompressobj.assert_not_called()
        self.assertEqual(caught.exception.code, 'picture-damaged')

    def test_tiff_lzw_table_stops_growing_at_4096_entries(self):
        bits = 0
        count = 0
        size = 9
        out = bytearray()
        table_len = 258
        for step in range(40_000):
            bits = (bits << size) | 65
            count += size
            while count >= 8:
                count -= 8
                out.append((bits >> count) & 0xFF)
                bits &= (1 << count) - 1
            if step > 0 and table_len < 4096:
                table_len += 1
            length = table_len + 1
            size = 12 if length > 2047 else 11 if length > 1023 else 10 if length > 511 else 9
        if count:
            out.append((bits << (8 - count)) & 0xFF)
        tracemalloc.start()
        try:
            result = lzw_tiff(bytes(out), 40_000)
            _, peak = tracemalloc.get_traced_memory()
        finally:
            tracemalloc.stop()
        self.assertEqual(len(result), 40_000)
        self.assertLess(peak, 2 * 1024 * 1024)


class CommandLine(Case):
    def run_convert(self, source, name='a file.docx'):
        target, report = (os.path.join(self.folder, n) for n in ('out.zip', 'report.json'))
        done = subprocess.run([sys.executable, '-I', '-B', CONVERT, source, target, report, name],
                              capture_output=True, text=True)
        with open(report, encoding='utf-8') as file:
            return done, json.load(file), target

    def test_a_project_and_its_report(self):
        samples.ALL['report'](self.path)
        done, report, target = self.run_convert(self.path)
        self.assertEqual((done.returncode, done.stderr), (0, ''))
        self.assertTrue(report['ok'])
        with zipfile.ZipFile(target) as archive:
            self.assertEqual(sorted(archive.namelist()), report['files'])
            self.assertIn('main.tex', report['files'])
            self.assertIn('a file.docx', archive.read('import-notes.txt').decode())

    def test_a_refusal(self):
        with open(self.path, 'wb') as file:
            file.write(b'%PDF-1.7')
        done, report, target = self.run_convert(self.path)
        self.assertEqual(done.returncode, 0)
        self.assertEqual(report, {'ok': False, 'code': 'pdf', 'message': MESSAGES['pdf']})
        self.assertFalse(os.path.exists(target))


@unittest.skipUnless(os.environ.get('COMPILE') and shutil.which('latexmk'), 'COMPILE=1 needs latexmk')
class Compile(Case):
    def test_samples_compile_without_errors(self):
        for name, make in samples.ALL.items():
            with self.subTest(name):
                make(self.path)
                self.converted()
                folder = os.path.join(self.folder, name)
                for file, data in self.files.items():
                    path = os.path.join(folder, file)
                    os.makedirs(os.path.dirname(path), exist_ok=True)
                    with open(path, 'wb') as out:
                        out.write(data.encode() if isinstance(data, str) else data)
                engine = '-lualatex' if self.engine == 'lualatex' else '-pdf'
                subprocess.run(['latexmk', engine, '-interaction=batchmode', '-file-line-error', 'main.tex'],
                               cwd=folder, capture_output=True)
                with open(os.path.join(folder, 'main.log'), encoding='utf-8', errors='replace') as log:
                    self.assertNotRegex(log.read(), r'(?m)^(?:! |[^\s:]+:\d+: )')
                self.assertTrue(os.path.exists(os.path.join(folder, 'main.pdf')))


if __name__ == '__main__':
    unittest.main()
