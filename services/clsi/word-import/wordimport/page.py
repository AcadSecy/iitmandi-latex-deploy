"""Page settings, and the document around the text."""

import re

from .fonts import font_setup
from .model import Break, Para, Section, Tab, Table, Text, plain, walk
from .package import NS, q
from .structure import Float, Heading, visible
from .text import one_line
from .styles import VAL, W, integer, measure, on

V = '{' + NS['v'] + '}'


class Settings:
    """What one <w:sectPr> says, in points."""

    def __init__(self, element, before=None):
        def number(parent, name, default):
            if parent is None:
                return default
            value = measure(parent.get(W + name))
            return default if value is None else value / 20

        find = (lambda name: element.find(W + name)) if element is not None else (lambda name: None)
        size, margins, columns = find('pgSz'), find('pgMar'), find('cols')
        self.width = number(size, 'w', 595.3)
        self.height = number(size, 'h', 841.9)
        self.landscape = self.width > self.height
        self.top = abs(number(margins, 'top', 72))
        self.bottom = abs(number(margins, 'bottom', 72))
        self.left = max(number(margins, 'left', 72), 0) + max(number(margins, 'gutter', 0), 0)
        self.right = max(number(margins, 'right', 72), 0)
        self.header_at = number(margins, 'header', 36)
        self.footer_at = number(margins, 'footer', 36)
        if self.width - self.left - self.right < 60 or self.height - self.top - self.bottom < 60:
            self.width, self.height = max(self.width, 300), max(self.height, 300)
            self.left = self.right = self.width * .12
            self.top = self.bottom = self.height * .1
        self.columns = 1
        self.gap = 36
        self.rule = False
        if columns is not None:
            self.columns = min(max(integer(columns.get(W + 'num'), 1), 1), 6)
            self.gap = number(columns, 'space', 36)
            self.rule = (columns.get(W + 'sep') or '') in ('1', 'true')
        kind = find('type')
        self.kind = kind.get(VAL) if kind is not None else 'nextPage'
        self.title_page = bool(on(find('titlePg')))
        numbers = find('pgNumType')
        self.format = numbers.get(W + 'fmt') if numbers is not None else None
        self.start = integer(numbers.get(W + 'start')) if numbers is not None else None
        borders = find('pgBorders')
        self.borders = borders is not None and any(
            (side.get(VAL) or 'none') not in ('none', 'nil') for side in borders)
        align = find('vAlign')
        self.middle = align is not None and align.get(VAL) == 'center'
        self.parts = dict(before.parts) if before else {}
        for item in element if element is not None else ():
            if item.tag in (W + 'headerReference', W + 'footerReference'):
                place = 'header' if item.tag.endswith('headerReference') else 'footer'
                self.parts[place, item.get(W + 'type') or 'default'] = item.get(q('r:id'))

    @property
    def text_width(self):
        return self.width - self.left - self.right

    @property
    def text_height(self):
        return self.height - self.top - self.bottom

    def look(self):
        return tuple(round(v) for v in (self.width, self.height, self.top, self.bottom,
                                        self.left, self.right))


PAPERS = {(595, 842): 'a4paper', (612, 792): 'letterpaper', (612, 1008): 'legalpaper',
          (420, 595): 'a5paper', (842, 1191): 'a3paper', (516, 729): 'b5paper'}
FORMATS = {'lowerRoman': 'roman', 'upperRoman': 'Roman', 'lowerLetter': 'alph',
           'upperLetter': 'Alph', 'decimal': 'arabic'}


class PageSettings:
    def __init__(self, writer, reader):
        self.writer = writer
        self.reader = reader
        self.styles = {}
        self.preamble = []
        self.head_height = 0
        self.watermark = None
        self.main_style = None

    # -- the whole document -----------------------------------------------------

    def document(self, blocks):
        """The body of the document, section by section."""
        writer = self.writer
        parts = [[]]
        settings = []
        for block in blocks:
            if isinstance(block, Section):
                settings.append(Settings(block.props, settings[-1] if settings else None))
                parts.append([])
            else:
                parts[-1].append(block)
        if not settings:
            settings.append(Settings(None))
        while len(parts) > len(settings):
            extra = parts.pop()
            parts[len(settings) - 1] += extra
        weights = [sum(len(plain(k)) for k in writer.all_kids(p)) + len(p) for p in parts]
        upright = [i for i, s in enumerate(settings) if not s.landscape] or range(len(settings))
        self.main = settings[max(upright, key=lambda i: weights[i])]
        self.settings = settings
        if any(s.borders for s in settings):
            writer.report.add('page-border')
        out = []
        style = None
        number_format = 'arabic'
        for index, (part, page) in enumerate(zip(parts, settings)):
            from .writer import Context
            columns = page.columns
            width = page.text_width
            if columns > 1:
                width = (width - page.gap * (columns - 1)) / columns
            ctx = Context(base=writer.base, width=width, height=page.text_height,
                          columns=columns)
            text = writer.flow(part, ctx)
            front = []
            if index and page.kind != 'continuous':
                front.append(r'\clearpage')
            made = self.page_style(page)
            if page is self.main:
                self.main_style = made
            text = text.replace('%TITLESTYLE%', made)
            if made != style and (index == 0 or page.kind != 'continuous'):
                front.append(f'\\pagestyle{{{made}}}')
                style = made
            if page.title_page and (index == 0 or page.kind != 'continuous'):
                front.append(f'\\thispagestyle{{{self.page_style(page, "first")}}}')
            wanted = FORMATS.get(page.format or 'decimal', 'arabic')
            if (wanted != number_format or page.start is not None) and page.kind != 'continuous' or \
                    index == 0 and (wanted != 'arabic' or page.start not in (None, 1)):
                if wanted != number_format:
                    front.append(f'\\pagenumbering{{{wanted}}}')
                    number_format = wanted
                if page.start is not None and page.start != 1 or index and page.start == 1:
                    front.append(f'\\setcounter{{page}}{{{page.start}}}')
            if not text.strip():
                continue
            if columns > 1:
                writer.need('multicol')
                self.columns_gap = page.gap
                self.columns_rule = page.rule
                text = f'\\begin{{multicols}}{{{columns}}}\\raggedcolumns\n{text}\n\\end{{multicols}}'
            if page.landscape and not self.main.landscape:
                writer.need('pdflscape')
                text = f'\\begin{{landscape}}\n{text}\n\\end{{landscape}}'
                front = [f for f in front if f != r'\clearpage']
            elif index and page.kind != 'continuous' and page.look() != self.main.look() or \
                    index == 0 and page.look() != self.main.look() and \
                    len(settings) > 1 and settings[1].kind != 'continuous':
                front.append(f'\\newgeometry{{{self.margins(page)}}}')
                text += '\n\n\\clearpage\n\\restoregeometry'
            if page.middle and columns == 1:
                text = f'\\vspace*{{\\fill}}\n{text}\n\\vspace*{{\\fill}}'
            out.append('\n'.join([*front, '', text]) if front else text)
        self.default_format = settings[0].format
        return '\n\n'.join(out)

    @staticmethod
    def margins(page, more=''):
        def cm(value):
            return f'{value / 28.3465:.3g}cm'
        return (f'top={cm(page.top)}, bottom={cm(page.bottom)}, '
                f'left={cm(page.left)}, right={cm(page.right)}' + more)

    # -- headers and footers ------------------------------------------------------

    def page_style(self, page, kind='default'):
        """The name of a page style with this section's header and footer."""
        content = []
        for place in ('header', 'footer'):
            relation = page.parts.get((place, kind))
            content.append(self.part(relation, page) if relation else ('', '', ''))
        if not any(any(part) for part in content):
            return 'empty'
        key = repr(content)
        if key in self.styles:
            return self.styles[key]
        name = 'word' + 'abcdefghijklmnopqrstuvwxyz'[len(self.styles) % 26] * (
            len(self.styles) // 26 + 1)
        self.styles[key] = name
        self.writer.need('fancyhdr')
        lines = [f'\\fancypagestyle{{{name}}}{{%', '  \\fancyhf{}%',
                 '  \\renewcommand{\\headrulewidth}{0pt}%']
        for command, sides in zip(('fancyhead', 'fancyfoot'), content):
            for letter, text in zip('LCR', sides):
                if text:
                    lines.append(f'  \\{command}[{letter}]{{{text}}}%')
        lines.append('}')
        self.preamble.append('\n'.join(lines))
        return name

    def part(self, identifier, page):
        """The left, middle and right of a header or footer."""
        reader = self.reader
        writer = self.writer
        relation = reader.package.relationships(reader.package.main).get(identifier)
        tree = reader.package.xml(relation.target) if relation and not relation.external else None
        if tree is None:
            return '', '', ''
        self.find_watermark(tree)
        blocks = reader.story(reader.package.name(relation.target), tree)
        from .writer import Context
        ctx = Context(base=writer.base, width=page.text_width, height=page.text_height,
                      table=1, notes=[], bare=True)
        sides = [[], [], []]
        height = 0
        for block in blocks:
            if isinstance(block, Table):
                text = writer.tables.tabular(block, ctx)
                if text:
                    sides[1].append(text)
                    height += 14 * len(block.rows)
                continue
            if not isinstance(block, Para) or not visible(block):
                continue
            height += self.height_of(block, page)
            groups = [[]]
            for node in block.kids:
                if isinstance(node, Tab):
                    if node.kind in ('center', 'right'):
                        while len(groups) < {'center': 2, 'right': 3}[node.kind]:
                            groups.append([])
                    elif len(groups) < 3:
                        groups.append([])
                elif isinstance(node, Break) and node.kind != 'line':
                    continue
                else:
                    groups[-1].append(node)
            align = block.props.get('align') or 'left'
            if len(groups) == 1:
                index = {'center': 1, 'right': 2}.get(align, 0)
                sides[index].append(self.words(groups[0], block, ctx))
            else:
                if len(groups) == 2 and align != 'center' and not self.has_center_tab(block):
                    groups = [groups[0], [], groups[1]]
                for index, group in enumerate(groups):
                    if group:
                        sides[index].append(self.words(group, block, ctx))
        self.head_height = max(self.head_height, height)
        return tuple(self.stack([t for t in side if t.strip()], letter)
                     for side, letter in zip(sides, 'lcr'))

    @staticmethod
    def has_center_tab(block):
        return any(s[1] == 'center' for s in block.props.get('tabs') or ())

    def words(self, kids, block, ctx):
        writer = self.writer
        # Numbering such as "Page 1 of 10" stays as it is
        return one_line(writer.inline(kids, ctx))

    @staticmethod
    def stack(texts, letter):
        if len(texts) <= 1:
            return ''.join(texts)
        return f'\\begin{{tabular}}[b]{{@{{}}{letter}@{{}}}}' + r' \\ '.join(texts) + r'\end{tabular}'

    @staticmethod
    def height_of(block, page):
        most = 13
        for node in walk(block.kids):
            size = getattr(node, 'height', None)
            if size:
                width = getattr(node, 'width', None) or 0
                if width > page.text_width:
                    size = size * page.text_width / width
                most = max(most, size)
            if isinstance(node, Text):
                most = max(most, (node.fmt.get('size') or 10) * 1.25)
        return most

    def find_watermark(self, tree):
        for path in tree.iter(V + 'textpath'):
            text = (path.get('string') or '').strip()
            if text and self.watermark is None and len(text) < 60:
                self.watermark = text
                self.writer.report.add('watermark', text)

    # -- the preamble -----------------------------------------------------------------

    def project(self, body, name, bib):
        writer = self.writer
        structure = writer.structure
        needs = writer.needs
        main = self.main
        size = structure.size
        kind = 'report' if writer.report_class else 'article'
        options = []
        if abs(size - writer.class_size) < 1.6:
            options.append(f'{writer.class_size}pt')
        else:
            best = min((8, 9, 14, 17, 20), key=lambda s: abs(s - size))
            kind = 'ext' + kind
            options.append(f'{best}pt')
        paper = PAPERS.get((round(min(main.width, main.height)), round(max(main.width, main.height))))
        if paper is None:
            for (w, h), found in PAPERS.items():
                if abs(w - min(main.width, main.height)) < 6 and abs(h - max(main.width, main.height)) < 6:
                    paper = found
        if paper:
            options.append(paper)
        if main.landscape:
            options.append('landscape')
        if writer.title_look and writer.report_class:
            options.append('notitlepage')
        out = [f'% Imported from {comment(name)}',
               '% What was changed or left out is listed in import-notes.txt',
               f'\\documentclass[{", ".join(options)}]{{{kind}}}', '']
        used = body + '\n'.join(self.preamble)
        headings = self.heading_formats()
        engine = 'lualatex' if writer.escape.unicode else 'pdflatex'
        setup = font_setup(structure.font, writer.escape, used)
        # Before the fonts: newtxmath and newpxmath have the symbols of
        # amssymb too, and stop with an error when it comes after them
        setup.insert(1 if engine == 'pdflatex' else 2, r'\usepackage{amsmath, amssymb}')
        out += setup
        geometry = self.margins(main)
        if not paper:
            geometry = f'paperwidth={main.width:.0f}pt, paperheight={main.height:.0f}pt, ' + geometry
        if self.head_height:
            head = min(max(self.head_height, 14), main.height * .3)
            gap = max(main.top - main.header_at - head, 6)
            if main.header_at + head + gap > main.top:
                geometry = geometry.replace(
                    self.margins(main).split(',')[0],
                    f'top={(main.header_at + head + gap) / 28.3465:.3g}cm')
            geometry += f', headheight={head:.0f}pt, headsep={gap:.0f}pt'
            geometry += f', footskip={max(main.bottom - main.footer_at, 12):.0f}pt'
        out.append(f'\\usepackage[{geometry}]{{geometry}}')
        for command, package in (
                (r'\\(?:xleftrightarrow|xRightarrow|xLeftarrow|xLeftrightarrow|xrightleftharpoons|'
                 r'underrightarrow|underleftarrow|overleftrightarrow|smash)', 'mathtools'),
                (r'\\cancel', 'cancel'), (r'\\(?:l|r)lbracket|\\rrbracket', 'stmaryrd'),
                (r'\\iddots', 'mathdots'), (r'\\rupee', 'tfrupee'), (r'\\oii', 'esint')):
            if re.search(command + r'(?![A-Za-z])' if package != 'esint' else command, used):
                out.append(f'\\usepackage{{{package}}}')
        if r'\oiiint' in used:
            out.append(r'\providecommand{\oiiint}{\mathop{\oint\!\oint\!\oint}}')

        def package(key, line):
            if key in needs:
                out.append(line)

        if needs & {'xcolor', 'colortbl', 'tikz', 'pgfplots', 'highlight', 'highlight-lua', 'titlesec'} or \
                'HTML' in used:
            out.append(r'\usepackage[table]{xcolor}')
        if needs & {'graphicx', 'adjustbox', 'missing'}:
            out.append(r'\usepackage{graphicx}')
        package('adjustbox', r'\usepackage[export]{adjustbox}')
        tables = sorted(n[7:] for n in needs if n.startswith('column-'))
        if 'array' in needs or tables:
            out.append(r'\usepackage{array}')
        package('longtable', r'\usepackage{longtable}')
        package('multirow', r'\usepackage{multirow}')
        package('float', r'\usepackage{float}')
        if needs & {'float', 'caption', 'longtable'}:
            out.append(r'\usepackage{caption}')
        package('enumitem', r'\usepackage{enumitem}')
        if 'underline' in needs:
            out.append(r'\usepackage[normalem]{ulem}')
        package('highlight', r'\usepackage{soul}')
        package('highlight-lua', r'\usepackage{luacolor, lua-ul}')
        package('titling', r'\usepackage{titling}')
        package('framed', r'\usepackage{framed}')
        package('changepage', r'\usepackage{changepage}')
        package('multicol', r'\usepackage{multicol}')
        package('pdflscape', r'\usepackage{pdflscape}')
        package('fvextra', r'\usepackage{fvextra}')
        if 'pgfplots' in needs:
            out.append(r'\usepackage{pgfplots}' + '\n' + r'\pgfplotsset{compat=1.18}')
        elif 'tikz' in needs:
            out.append(r'\usepackage{tikz}')
        if 'tikz' in needs:
            out.append(r'\usetikzlibrary{arrows.meta}')
        package('fancyhdr', r'\usepackage{fancyhdr}')
        package('lastpage', r'\usepackage{lastpage}')
        package('endnotes', r'\usepackage{endnotes}')
        if self.watermark:
            out.append(r'\usepackage{draftwatermark}')
            out.append(f'\\SetWatermarkText{{{writer.escape(self.watermark)}}}')
            scale = min(max(5 / max(len(self.watermark), 1), .25), 1)
            out.append(f'\\SetWatermarkScale{{{scale:.2g}}}')
        if 'natbib' in needs and len(bib):
            style = max(set(writer.cite_styles), key=writer.cite_styles.count) \
                if writer.cite_styles else 'numbers'
            option = {'numbers': 'numbers, sort&compress', 'super': 'super, sort&compress',
                      'authoryear': 'authoryear, round'}[style]
            out.append(f'\\usepackage[{option}]{{natbib}}')
            self.bib_style = 'plainnat' if style == 'authoryear' else 'unsrtnat'
        captions = self.caption_look()
        if headings:
            out.append(r'\usepackage{titlesec}')
        out += self.spacing(structure)
        out.append(r'\usepackage{xurl}')
        out.append(r'\usepackage[hidelinks]{hyperref}')
        out.append('')
        out += self.definitions(tables)
        out += writer.title_look
        out += headings
        out += captions
        out += self.counters()
        out += self.preamble
        if self.main_style and writer.report_class and headings:
            out.append(f'\\assignpagestyle{{\\chapter}}{{{self.main_style}}}')
        while out and not out[-1]:
            out.pop()
        head = '\n'.join(out)
        ending = ''
        if len(bib):
            shown = f'\\bibliographystyle{{{getattr(self, "bib_style", "unsrtnat")}}}\n\\bibliography{{references}}'
            if '%BIBLIOGRAPHY%' in body:
                body = body.replace('%BIBLIOGRAPHY%', shown, 1).replace('%BIBLIOGRAPHY%', '')
            else:
                ending += '\n\n' + shown
        else:
            body = body.replace('%BIBLIOGRAPHY%', '')
        if writer.endnotes:
            ending += '\n\n\\theendnotes'
        return head, body, ending, engine

    def spacing(self, structure):
        out = []
        stretch = structure.line * 1.15 / 1.2
        if stretch > 1.07 or stretch < .9:
            out.append(r'\usepackage{setspace}')
            out.append(f'\\setstretch{{{min(max(stretch, .8), 3):.2f}}}')
        gap = min(structure.gap / 20, 24)
        if structure.first > 60:
            out.append(f'\\setlength{{\\parindent}}{{{structure.first / 567:.3g}cm}}')
            if gap >= 2:
                out.append(f'\\setlength{{\\parskip}}{{{gap:.0f}pt plus 1pt}}')
        else:
            out.append(f'\\usepackage[skip={max(gap, 2):.0f}pt plus 1pt, indent=0pt]{{parskip}}')
        return out

    def definitions(self, tables):
        needs = self.writer.needs
        out = []
        if tables:
            out.append('% Table columns as wide as a part of the line: L left, C centred, R right;'
                       ' K, M, N the same, centred from top to bottom')
        looks = {'L': (r'\raggedright', 'p'), 'C': (r'\centering', 'p'), 'R': (r'\raggedleft', 'p'),
                 'K': (r'\raggedright', 'm'), 'M': (r'\centering', 'm'), 'N': (r'\raggedleft', 'm')}
        for name in tables:
            command, kind = looks[name]
            out.append(f'\\newcolumntype{{{name}}}[1]{{>{{{command}\\let\\newline\\\\\\arraybackslash}}'
                       f'{kind}{{\\dimexpr #1\\linewidth-2\\tabcolsep-1.2\\arrayrulewidth\\relax}}}}')
        if 'array' in needs:
            out.append(r'\renewcommand{\arraystretch}{1.2}')
        if 'enumitem' in needs:
            out.append(r'\setlist{noitemsep, topsep=2pt}')
        if 'deep-lists' in needs:
            out.append(r'''\setlistdepth{9}
\renewlist{enumerate}{enumerate}{9}
\setlist[enumerate]{label=\arabic*.}
\setlist[enumerate,1]{label=\arabic*.}
\setlist[enumerate,2]{label=(\alph*)}
\setlist[enumerate,3]{label=\roman*.}
\setlist[enumerate,4]{label=\Alph*.}
\renewlist{itemize}{itemize}{9}
\setlist[itemize]{label=\textbullet}''')
        if 'missing' in needs:
            out.append('% Marks the place of a picture that could not be used: width, height, what it was')
            out.append(r'''\newcommand{\missingpicture}[3]{\fbox{\begin{minipage}[c][#2][c]{#1}%
  \centering\small #3\end{minipage}}}''')
        if 'picbreak' in needs:
            out.append('% Between pictures in a row: the next one goes to a new line when there is no room')
            out.append(r'\newcommand{\picbreak}{\hfil\penalty0\hfilneg}')
        if 'hanglabel' in needs:
            out.append('% A paragraph with its label in the margin: indent, width of the label, label')
            out.append(r'''\newcommand{\hanglabel}[3]{\noindent\hspace*{#1}%
  \hangindent=\dimexpr #1+#2\relax\hangafter=1 \makebox[#2][l]{#3}\ignorespaces}''')
        for name, value in sorted(self.writer.colors.items()):
            out.append(f'\\definecolor{{{name}}}{{HTML}}{{{value}}}')
        if 'multicol' in needs:
            out.append(f'\\setlength{{\\columnsep}}{{{self.columns_gap:.0f}pt}}')
            if self.columns_rule:
                out.append(r'\setlength{\columnseprule}{0.4pt}')
        return out

    def heading_formats(self):
        """Headings look as they do in Word: size, weight, colour, place."""
        writer = self.writer
        first = {}
        for block in writer.blocks:
            if isinstance(block, Heading) and block.kids:
                command = writer.command(block.level)
                if command not in first and (block.number or not writer.headings_numbered or
                                             command not in writer.shapes):
                    first[command] = block
        out = []
        for command in writer.commands:
            block = first.get(command)
            if block is None:
                continue
            words = [n for n in walk(block.kids) if isinstance(n, Text) and n.text.strip()]
            if not words:
                continue
            fmt = max(words, key=lambda n: len(n.text)).fmt
            size = fmt.get('size') or writer.size
            look = f'\\normalfont\\fontsize{{{size:g}}}{{{size * 1.2:.3g}}}\\selectfont'
            look += r'\bfseries' if fmt.get('b') else ''
            look += r'\itshape' if fmt.get('i') else ''
            color = fmt.get('color') or ''
            if color and color != '000000':
                writer.need('titlesec')
                look += f'\\color[HTML]{{{color}}}'
            align = block.para.props.get('align')
            look += {'center': r'\filcenter', 'right': r'\filleft'}.get(align, '')
            label = f'\\the{command}' + (block.after or '')
            if command == 'chapter':
                if block.chapter:
                    out.append(f'\\titleformat{{\\chapter}}[display]{{{look}}}'
                               f'{{\\chaptertitlename\\ \\thechapter}}{{0.5ex}}{{}}')
                else:
                    out.append(f'\\titleformat{{\\chapter}}[hang]{{{look}}}{{{label}}}{{0.6em}}{{}}')
                out.append(r'\titlespacing*{\chapter}{0pt}{0pt}{3ex}')
            elif command in ('paragraph', 'subparagraph'):
                out.append(f'\\titleformat{{\\{command}}}[hang]{{{look}}}{{{label}}}{{0.6em}}{{}}')
                out.append(f'\\titlespacing*{{\\{command}}}{{0pt}}{{1.5ex plus 0.5ex}}{{0.5ex}}')
            else:
                out.append(f'\\titleformat{{\\{command}}}{{{look}}}{{{label}}}{{0.6em}}{{}}')
        return out

    def caption_look(self):
        """Captions as in Word: weight, slant, size and what follows the number."""
        writer = self.writer
        found = []
        for block in writer.every(Float):
            words = [n for n in walk(block.caption.kids) if isinstance(n, Text) and n.text.strip()]
            if words:
                fmt = words[0].fmt
                same = {(bool(n.fmt.get('b')), bool(n.fmt.get('i'))) for n in words}
                look = [n for n, key in (('bf', 'b'), ('it', 'i')) if fmt.get(key)] \
                    if len(same) == 1 else []
                found.append((tuple(look), writer.size_command(fmt.get('size') or writer.size),
                              block.caption.after))
        if not found:
            return []
        look, size, after = max(set(found), key=found.count)
        options = []
        fonts = [*look, *([size] if size in ('scriptsize', 'footnotesize', 'small', 'large') else [])]
        if fonts:
            options.append(f'font={{{", ".join(fonts)}}}')
        separator = {'.': 'period', '-': 'endash', '–': 'endash', '': 'quad'}.get(after)
        if separator:
            options.append(f'labelsep={separator}')
        if not options:
            return []
        writer.need('caption')
        return [f'\\captionsetup{{{", ".join(options)}}}']

    def counters(self):
        writer = self.writer
        out = []
        depth = {'chapter': 0, 'section': 1, 'subsection': 2, 'subsubsection': 3,
                 'paragraph': 4, 'subparagraph': 5}
        headings = any(isinstance(b, Heading) for b in writer.blocks)
        if headings:
            if not writer.headings_numbered:
                out.append(f'\\setcounter{{secnumdepth}}{{{-1 if writer.report_class else 0}}}')
            else:
                deepest = max((depth[c] for c in writer.shapes), default=1)
                usual = 2 if writer.report_class else 3
                if deepest != usual:
                    out.append(f'\\setcounter{{secnumdepth}}{{{deepest}}}')
        for command, (parts, shape) in writer.shapes.items():
            index = writer.commands.index(command)
            if not writer.headings_numbered or (parts == index + 1 and shape == 'arabic'):
                continue
            pieces = [f'\\{shape}{{{command}}}']
            for higher in reversed(writer.commands[:index]):
                if len(pieces) >= parts:
                    break
                above = writer.shapes.get(higher, (1, 'arabic'))[1]
                pieces.append(f'\\{above}{{{higher}}}')
            if index == 0 and 'Alph' == shape and (
                    any(f == r'\appendix' for f in writer.fixes.values())
                    or getattr(writer, 'appendix_at', None) is not None):
                continue
            out.append(f'\\renewcommand{{\\the{command}}}{{{".".join(reversed(pieces))}}}')
        top = writer.commands[0]
        for kind, shape in writer.float_shape.items():
            if not shape['count']:
                continue
            within = writer.report_class
            if shape['dotted'] and not within and writer.top_numbered:
                out.append(f'\\counterwithin{{{kind}}}{{{top}}}')
            elif not shape['dotted'] and within:
                out.append(f'\\counterwithout{{{kind}}}{{{top}}}')
            if shape['roman']:
                out.append(f'\\renewcommand{{\\the{kind}}}{{\\Roman{{{kind}}}}}')
        numbered = 'begin{equation}' in getattr(writer, 'body_text', '')
        if numbered:
            if writer.equations_dotted and not writer.report_class and writer.top_numbered:
                out.append(f'\\counterwithin{{equation}}{{{top}}}')
            elif not writer.equations_dotted and writer.report_class:
                out.append(f'\\counterwithout{{equation}}{{{top}}}')
        names = {}
        for block in writer.every(Float):
            word = block.caption.word.strip()
            names.setdefault(block.kind, []).append(word)
        for kind, words in names.items():
            best = max(set(words), key=words.count)
            usual = {'figure': 'Figure', 'table': 'Table'}[kind]
            if best != usual:
                out.append(f'\\renewcommand{{\\{kind}name}}{{{writer.escape(best)}}}')
        return out


def comment(text):
    return re.sub(r'[\r\n\x0b\x0c\u0085\u2028\u2029%]+', ' ', text)[:120]
