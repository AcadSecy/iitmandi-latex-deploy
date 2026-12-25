"""The LaTeX project: main.tex, chapters, references.bib and pictures."""

import re
import unicodedata

from .model import (Auto, Box, Break, Cite, Chart, Drawing, Eq, Link, Mark,
                    Missing, Note, Para, Pic, Ref, Remark, Rule, Section, Seq,
                    Tab, Table, Text, plain, walk)
from .page import PageSettings
from .shapes import tikz
from .structure import (Biblio, Caption, Code, Display, Float, Heading, Item,
                        ListBlock, PICTURES, References, TYPED, Title, Toc,
                        has, only_pictures, roman_value, visible)
from .styles import MONO, letters, roman
from .tables import InParts, TableWriter
from .text import COMMENT, one_line, URL, safe_url, slug, url_argument

SIZE_NAMES = ('tiny', 'scriptsize', 'footnotesize', 'small', 'normalsize',
              'large', 'Large', 'LARGE', 'huge', 'Huge')
SIZE_POINTS = {
    10: (5, 7, 8, 9, 10, 12, 14.4, 17.28, 20.74, 24.88),
    11: (6, 8, 9, 10, 10.95, 12, 14.4, 17.28, 20.74, 24.88),
    12: (6, 8, 10, 10.95, 12, 14.4, 17.28, 20.74, 24.88, 24.88),
}
ORDER = ('size', 'color', 'hl', 'u', 'strike', 'b', 'i', 'sc', 'mono', 'vert')
NOT_ACROSS = {'u': (Break, Note, Pic, Drawing, Chart, Box, Link, Cite, Ref),
              'strike': (Break, Note, Pic, Drawing, Chart, Box, Link, Cite, Ref),
              'hl': (Break, Note, Pic, Eq, Link, Cite, Ref), 'vert': (Break,),
              'mono': (), 'b': (), 'i': (), 'sc': (), 'size': (Break,), 'color': ()}
REF_NUM = r'(?-i:[A-Z])?\d+(?:[.\-–]\d+)*'
APP_NUM = r'(?:(?-i:[A-Z])?\d+(?:[.\-–]\d+)*|(?-i:[IVXLC]+|[A-Z])(?:\.\d+)*)'
REF_SEP = (r'(?:[ \u00a0]*(?:[-–]|,[ \u00a0]*(?:(?:and|&)[ \u00a0]+)?|&)[ \u00a0]*'
           r'|[ \u00a0]+(?:and|to)[ \u00a0]+)')
TAIL_ITEM = re.compile(
    rf'(?P<sep>{REF_SEP})(?P<open>\(?)(?P<number>{APP_NUM})(?P<close>\)?)', re.I)
REF_WORDS = (r'figures?|figs?\.?|tables?|tab\.|equations?|eqs?\.?|eqns?\.?|'
             r'sections?|sec\.|chapters?|चित्र|तालिका|समीकरण')
CROSS = re.compile(
    rf'(?P<word>\b(?:{REF_WORDS}))(?P<gap>[\s\u00a0]*)(?P<open>\(?)'
    rf'(?P<number>{REF_NUM})(?P<close>\)?)'
    rf'(?P<tail>(?:{REF_SEP}\(?{REF_NUM}\)?)+)?'
    r'(?![\w%]|[.\-–]\d)', re.I)
APP_CROSS = re.compile(
    rf'(?P<aword>\b(?:appendi(?:x|ces|xes)|annexures?))(?P<agap>[\s\u00a0]*)(?P<aopen>\(?)'
    rf'(?P<anumber>{APP_NUM})(?P<aclose>\)?)'
    rf'(?P<atail>(?:{REF_SEP}\(?{APP_NUM}\)?)+)?'
    r'(?![\w%]|[.\-–]\d)', re.I)
CITED = re.compile(r'\[\s*(\d{1,3}(?:\s*[,;–-]\s*\d{1,3})*)\s*\]')


class Context:
    """Where a piece of text stands."""

    __slots__ = ('base', 'width', 'height', 'table', 'notes', 'lists',
                 'moving', 'columns', 'plain_cells', 'bare', 'linked', 'skip_label')

    def __init__(self, **values):
        self.base = {}
        self.width = 450
        self.height = 650
        self.table = 0
        # None: footnotes may stand here; a list: they wait until the end
        self.notes = None
        self.lists = 0
        self.moving = False
        self.columns = 1
        self.plain_cells = False
        self.bare = False
        self.linked = False
        self.skip_label = None
        for name, value in values.items():
            setattr(self, name, value)

    def but(self, **values):
        new = Context()
        for name in self.__slots__:
            setattr(new, name, getattr(self, name))
        for name, value in values.items():
            setattr(new, name, value)
        return new


class Writer:
    def __init__(self, reader, structure, blocks, escape, report, images, title=''):
        self.reader = reader
        self.structure = structure
        self.blocks = blocks
        self.escape = escape
        self.report = report
        self.images = images
        self.file_title = title
        self.size = structure.size
        self.class_size = min((10, 11, 12), key=lambda s: abs(s - self.size))
        self.needs = set()
        self.colors = {}
        self.targets = {}
        self.labels = set()
        self.numbers = {}
        self.unnumbered_targets = set()
        self.appendix_at = None
        self.linked = 0
        self.endnotes = False
        self.cite_styles = []
        self.places = {}
        self.title_look = []
        self.printed_bibliography = False
        self.commented = set()
        self.tables = TableWriter(self)
        self.page = PageSettings(self, reader)
        self.base = {'size': self.size, 'font': structure.font}

    def need(self, name):
        self.needs.add(name)

    # ==================================================== planning

    def plan(self):
        headings = [b for b in self.blocks if isinstance(b, Heading)]
        self.plan_class(headings)
        self.plan_headings(headings)
        self.plan_floats()
        self.plan_equations()
        self.plan_items()
        for number, block in enumerate(self.blocks):
            if isinstance(block, References):
                for value, _, marks in block.entries:
                    self.numbers.setdefault('cite', {})[str(value)] = f'ref{value}'
                    for mark in marks:
                        self.targets[mark] = ('cite', f'ref{value}', str(value))

    def every(self, kinds, blocks=None):
        """All blocks of some kinds, in lists too, in reading order."""
        for block in self.blocks if blocks is None else blocks:
            if isinstance(block, kinds):
                yield block
            if isinstance(block, ListBlock):
                for item in block.items:
                    yield from self.every(kinds, item.blocks)

    def plan_class(self, headings):
        top = min((h.level for h in headings), default=1)
        first = [h for h in headings if h.level == top]
        self.top = top
        breaks = 0
        for index, block in enumerate(self.blocks):
            if isinstance(block, Heading) and block.level == top:
                before = self.blocks[index - 1] if index else None
                while isinstance(before, Para) and not visible(before) and index > 1 and \
                        not has(before, Break):
                    index -= 1
                    before = self.blocks[index - 1]
                breaks += bool(block.para.props.get('pagebreak')) or isinstance(
                    before, Section) or isinstance(before, Para) and any(
                        isinstance(k, Break) and k.kind == 'page' for k in walk(before.kids))
        chapters = [h for h in first if h.chapter]
        self.report_class = bool(chapters) or (
            len(first) >= 4 and breaks >= len(first) * .6 and
            self.structure.characters > 30000)
        names = ['section', 'subsection', 'subsubsection', 'paragraph', 'subparagraph']
        self.commands = (['chapter'] if self.report_class else []) + names

    def command(self, level):
        index = min(level - self.top, len(self.commands) - 1)
        return self.commands[index]

    def plan_headings(self, headings):
        numbered = [h for h in headings if h.number]
        self.headings_numbered = len(numbered) * 2 >= len(headings) and bool(numbered) or \
            any(h.chapter for h in headings)
        self.shapes = {}
        for heading in numbered:
            command = self.command(heading.level)
            parts = heading.number.split('.')
            self.shapes.setdefault(command, []).append((len(parts), shape_of(parts[-1])))
        chosen = {}
        for command, found in self.shapes.items():
            chosen[command] = max(dict.fromkeys(found), key=found.count)
        self.shapes = chosen
        counters = {}
        self.fixes = {}
        self.appendix_at = None
        appendix = False
        for heading in headings:
            command = self.command(heading.level)
            heading.label = self.make_label(
                'ch' if command == 'chapter' else 'sec', plain(heading.kids))
            if heading.appendix and command == self.commands[0] and not appendix:
                appendix = True
                counters = {}
                self.appendix_at = id(heading)
                self.fixes[id(heading)] = r'\appendix'
                self.shapes[command] = (1, 'Alph')
            if self.headings_numbered and heading.number:
                index = self.commands.index(command)
                counters[command] = counters.get(command, 0) + 1
                for deeper in self.commands[index + 1:]:
                    counters.pop(deeper, None)
                made = self.heading_number(command, counters)
                wanted = heading.number
                if made != wanted:
                    value = value_of(wanted.split('.')[-1])
                    trial = dict(counters, **{command: value})
                    if value is not None and value >= 0 and self.heading_number(
                            command, trial) == wanted:
                        self.fixes[id(heading)] = (
                            self.fixes.get(id(heading), '') +
                            f'\\setcounter{{{command}}}{{{value - 1}}}').strip()
                        counters = trial
                    else:
                        counters[command] -= 1
                        self.fixes[id(heading)] = 'literal'
                fix = self.fixes.get(id(heading))
                if appendix:
                    self._record_number('appendix', wanted, heading.label)
                    if fix == 'literal':
                        self.unnumbered_targets.add(heading.label)
                    elif not heading.appendix:
                        self.numbers.setdefault('heading', {}).setdefault(wanted, heading.label)
                elif fix != 'literal':
                    self.numbers.setdefault('heading', {}).setdefault(wanted, heading.label)
            elif heading.appendix:
                wanted = heading.number
                if wanted is None:
                    match = TYPED.fullmatch(plain(heading.kids))
                    wanted = match.group(2) if match else None
                if wanted:
                    self._record_number('appendix', wanted, heading.label)
                    self.unnumbered_targets.add(heading.label)
            for mark in heading.marks:
                self.targets[mark] = ('heading', heading.label, heading.number)

    def heading_number(self, command, counters):
        index = self.commands.index(command)
        depth, shape = self.shapes.get(command, (index + 1, 'arabic'))
        own = counted(counters.get(command, 0), shape)
        if depth <= 1 or index == 0:
            return own
        parts = [own]
        for higher in reversed(self.commands[:index]):
            if len(parts) >= depth:
                break
            _, above = self.shapes.get(higher, (1, 'arabic'))
            parts.append(counted(counters.get(higher, 0), above))
        return '.'.join(reversed(parts))

    def plan_floats(self):
        self.float_shape = {}
        for kind in ('figure', 'table'):
            found = [f for f in self.every(Float) if f.kind == kind]
            numbers = [f.caption.number for f in found if f.caption.number]
            dotted = sum('.' in n for n in numbers) * 2 > len(numbers) and bool(numbers)
            romans = sum(bool(re.fullmatch('[IVXLC]+', n)) for n in numbers) * 2 > len(numbers)
            self.float_shape[kind] = {'dotted': dotted, 'roman': romans, 'count': len(found)}
        differ = 0
        counters = {'figure': 0, 'table': 0}
        chapter = 0
        chapter_text = '0'
        top_numbered = 0
        for block in self.every((Heading, Float)):
            if isinstance(block, Heading):
                if self.command(block.level) == self.commands[0] and block.number and \
                        self.headings_numbered and self.fixes.get(id(block)) != 'literal':
                    chapter = block.number
                    chapter_text = str(chapter)
                    top_numbered += 1
                    for kind, shape in self.float_shape.items():
                        if shape['dotted']:
                            counters[kind] = 0
                continue
            kind = block.kind
            shape = self.float_shape[kind]
            counters[kind] += 1
            made = str(counters[kind])
            if shape['roman']:
                made = roman(counters[kind])
            elif shape['dotted']:
                made = f'{chapter_text}.{made}'
            caption = block.caption
            block.label = self.make_label('fig' if kind == 'figure' else 'tab',
                                          plain(caption.kids) or caption.number or kind)
            if caption.number:
                known = self.numbers.setdefault(kind, {})
                if caption.number in known:
                    known[caption.number] = None
                else:
                    known[caption.number] = block.label
                if made != caption.number:
                    differ += 1
            for mark in caption.marks:
                self.targets[mark] = (kind, block.label, caption.number)
        self.top_numbered = top_numbered
        if differ:
            self.report.add('numbers-differ', count=differ)
        for kind in ('figure', 'table'):
            if self.float_shape[kind]['count']:
                self.report.count(kind + ' captions', self.float_shape[kind]['count'])

    def plan_equations(self):
        numbered = [d for d in self.every(Display) if d.number]
        dotted = sum('.' in d.number for d in numbered) * 2 > len(numbered)
        self.equations_dotted = dotted and bool(numbered)
        chapter = '0'
        count = 0
        used = set()
        for block in self.every((Heading, Display)):
            if isinstance(block, Heading):
                if self.command(block.level) == self.commands[0] and block.number and \
                        self.headings_numbered and self.fixes.get(id(block)) != 'literal':
                    chapter = block.number
                    if self.equations_dotted:
                        count = 0
                continue
            if not block.number:
                continue
            made = f'{chapter}.{count + 1}' if self.equations_dotted else str(count + 1)
            block.tag = made != block.number or block.number in used
            if not block.tag:
                count += 1
            used.add(block.number)
            block.label = self.make_label('eq', block.number)
            self._record_number('equation', block.number, block.label)
            for mark in block.marks or ():
                self.targets[mark] = ('equation', block.label, block.number)

    def _record_number(self, kind, number, label):
        known = self.numbers.setdefault(kind, {})
        known[number] = None if number in known else label

    def plan_items(self):
        for block in self.every(ListBlock):
            for item in block.items:
                for mark in item.marks:
                    self.targets.setdefault(mark, ('item', item, item.label))
        for block in self.every(Para):
            for node in walk(block.kids):
                if isinstance(node, Mark):
                    self.targets.setdefault(node.name, ('place', node.name, None))
        self.wanted = set()
        for tree in self.all_kids(self.blocks):
            for node in walk(tree):
                if isinstance(node, Ref):
                    self.wanted.add(node.target)
                elif isinstance(node, Link) and node.anchor:
                    self.wanted.add(node.anchor)

    def all_kids(self, blocks):
        for block in blocks:
            if isinstance(block, Para):
                yield block.kids
            elif isinstance(block, Heading):
                yield block.kids
            elif isinstance(block, Float):
                yield block.caption.kids
                yield from self.all_kids(block.content)
            elif isinstance(block, ListBlock):
                for item in block.items:
                    yield from self.all_kids(item.blocks)
            elif isinstance(block, Table):
                for row in block.rows:
                    for cell in row.cells:
                        yield from self.all_kids(cell.blocks)
            elif isinstance(block, References):
                for _, kids, _ in block.entries:
                    yield kids

    def make_label(self, kind, text):
        words = slug(text) or 'item'
        label = f'{kind}:{words}'
        number = 1
        while label in self.labels:
            number += 1
            label = f'{kind}:{words}-{number}'
        self.labels.add(label)
        return label

    # ==================================================== inline text

    def look(self, fmt, base):
        """How a run differs from the text around it."""
        found = {}
        if bool(fmt.get('b')) != bool(base.get('b')):
            found['b'] = 'textbf' if fmt.get('b') else 'textmd'
        if bool(fmt.get('i')) != bool(base.get('i')):
            found['i'] = 'textit' if fmt.get('i') else 'textup'
        if fmt.get('u') and not base.get('u'):
            found['u'] = True
        if fmt.get('strike'):
            found['strike'] = True
        if fmt.get('sc') and not base.get('sc'):
            found['sc'] = True
        if fmt.get('vert'):
            found['vert'] = fmt['vert']
        elif fmt.get('raise') and abs(fmt['raise']) >= 4 and \
                (fmt.get('size') or 10) < (base.get('size') or 10):
            found['vert'] = 'super' if fmt['raise'] > 0 else 'sub'
        color = fmt.get('color') or ''
        if color and color != (base.get('color') or '') and not dark(color):
            found['color'] = color
        shade = fmt.get('hl') or fmt.get('shd') or ''
        if shade and shade not in ('000000',):
            found['hl'] = shade
        size = fmt.get('size')
        if size and not found.get('vert'):
            command = self.size_command(size, base.get('size'))
            if command:
                found['size'] = command
        if MONO.search(fmt.get('font') or '') and not MONO.search(base.get('font') or ''):
            found['mono'] = True
        return found

    def size_command(self, size, around=None):
        """\\large and so on, or '' when the size is that of the text."""
        around = around or self.size
        if abs(size - around) < .6:
            return ''
        scale = self.class_size / self.size
        points = SIZE_POINTS[self.class_size]
        wanted = size * scale
        if wanted > 28:
            return f'fontsize{{{wanted:g}}}{{{wanted * 1.2:.3g}}}\\selectfont'
        names = [min(range(len(points)), key=lambda i: abs(points[i] - s * scale))
                 for s in (size, around)]
        if names[0] == names[1]:
            return ''
        return SIZE_NAMES[names[0]]

    def inline(self, kids, ctx):
        items = []
        for node in self.linked_text(kids, ctx):
            if isinstance(node, Text):
                self.split_spaces(node, ctx, items)
            else:
                if items and isinstance(node, PICTURES + (Box,)) and \
                        isinstance(items[-1][1], PICTURES + (Box,)) and not ctx.moving:
                    # A place where the line may end, or the picture runs off the page
                    self.need('picbreak')
                    items.append((None, Raw('\\picbreak\n')))
                items.append((None, node))
        return self.wrap(items, ORDER, ctx)

    def split_spaces(self, node, ctx, items):
        """Spaces at the ends stand outside \\textbf{...}."""
        text = node.text
        if node.fmt.get('caps') and not ctx.base.get('caps'):
            text = text.upper()
        look = self.look(node.fmt, ctx.base)
        if ctx.linked:
            look.pop('u', None)
            look.pop('color', None)
        if ctx.moving:
            look.pop('size', None)
        core = text.strip(' \n\t')
        if not core:
            if look.get('u') and len(text) > 2:
                items.append((None, Raw(blank(len(text) * .28))))
            else:
                items.append((None, Text(text=text, fmt={})))
            return
        if text[:1].isspace():
            items.append((None, Text(text=text[:len(text) - len(text.lstrip(' \n\t'))], fmt={})))
        items.append((look, Text(text=core, fmt=node.fmt)))
        if text[-1:].isspace():
            items.append((None, Text(text=text[len(text.rstrip(' \n\t')):], fmt={})))

    def wrap(self, items, keys, ctx):
        if not items:
            return ''
        if not keys:
            return ''.join(self.node(node, ctx) for _, node in items)
        key, rest = keys[0], keys[1:]
        if not any(look and look.get(key) for look, _ in items):
            return self.wrap(items, rest, ctx)
        out = []
        index = 0
        stop = NOT_ACROSS[key]
        while index < len(items):
            look, node = items[index]
            value = look.get(key) if look else None
            end = index + 1
            if value:
                last = end
                while end < len(items):
                    other, thing = items[end]
                    if other is None:
                        if isinstance(thing, stop):
                            break
                    elif other.get(key) == value:
                        last = end + 1
                    else:
                        break
                    end += 1
                end = last
                inner = self.wrap(items[index:end], rest, ctx)
                out.append(self.command_for(key, value, inner, ctx))
            else:
                while end < len(items) and not (items[end][0] and items[end][0].get(key)):
                    end += 1
                out.append(self.wrap(items[index:end], rest, ctx))
            index = end
        return ''.join(out)

    def command_for(self, key, value, inner, ctx):
        if not inner.strip():
            return inner
        if key in ('b', 'i'):
            return f'\\{value}{{{inner}}}'
        if key == 'size':
            return f'{{\\{value} {inner}}}'
        if key == 'sc':
            return f'\\textsc{{{inner}}}'
        if key == 'mono':
            return f'\\texttt{{{inner}}}'
        if key == 'vert':
            return ('\\textsuperscript{' if value == 'super' else '\\textsubscript{') + inner + '}'
        if key == 'color':
            self.need('xcolor')
            return f'\\textcolor[HTML]{{{value}}}{{{inner}}}'
        if key == 'u':
            if ctx.moving:
                return f'\\underline{{{inner}}}'
            self.need('underline')
            inner = SCRIPTS.sub(r'\\mbox{\g<0>}', inner)
            return f'\\uline{{{inner}}}'
        if key == 'strike':
            if ctx.moving:
                return inner
            self.need('underline')
            inner = SCRIPTS.sub(r'\\mbox{\g<0>}', inner)
            return f'\\sout{{{inner}}}'
        if key == 'hl':
            if ctx.moving:
                return inner
            self.need('xcolor')
            name = 'mark' + value
            if self.escape.unicode:
                self.need('highlight-lua')
                self.colors[name] = value
                return f'\\highLight[{name}]{{{inner}}}'
            if re.fullmatch(r"[A-Za-z0-9 .,;:()'\-]+", inner):
                self.need('highlight')
                self.colors[name] = value
                return f'{{\\sethlcolor{{{name}}}\\hl{{{inner}}}}}'
            if len(inner) < 60:
                return f'\\colorbox[HTML]{{{value}}}{{{inner}}}'
            return inner
        return inner

    def linked_text(self, kids, ctx):
        """Typed references such as "Figure 2" and "[3]" become real ones."""
        if ctx.moving or ctx.linked or not self.numbers:
            return kids
        out = []
        for node in kids:
            if not isinstance(node, Text) or not (
                    re.search(r'\d', node.text)
                    or ('appendix' in self.numbers
                        and re.search(r'\b(?:appendi|annex)', node.text, re.I))):
                out.append(node)
                continue
            at = 0
            text = node.text
            pieces = []
            for match in re.finditer(f'(?:{CROSS.pattern})|(?:{APP_CROSS.pattern})|(?:{CITED.pattern})', text, re.I):
                end = match.end()
                prefix = '' if match.group('word') is not None else 'a'
                word = match.group(prefix + 'word')
                if word is not None and match.group(prefix + 'tail') and \
                        not word.lower().rstrip('.').endswith('s'):
                    end = match.end(prefix + 'close')
                made = self.typed_reference(match, ctx.skip_label)
                if made is None:
                    continue
                if match.start() > at:
                    pieces.append(Text(text=text[at:match.start()], fmt=node.fmt))
                pieces.append(Styled(made, node.fmt))
                at = end
                self.linked += 1
            if not pieces:
                out.append(node)
                continue
            if at < len(text):
                pieces.append(Text(text=text[at:], fmt=node.fmt))
            out += pieces
        return out

    def typed_reference(self, match, skip=None):
        prefix = '' if match.group('word') is not None else 'a'
        word = match.group(prefix + 'word')
        if word is None:
            known = self.numbers.get('cite')
            cited = match.groups()[-1]
            if not known or not cited:
                return None
            keys = []
            for part in re.split(r'\s*[,;]\s*', cited.strip()):
                ends = [int(p) for p in re.split(r'\s*[–-]\s*', part) if p.isdigit()]
                if len(ends) == 2 and ends[0] <= ends[1] and ends[1] - ends[0] < 60:
                    keys += range(ends[0], ends[1] + 1)
                else:
                    keys += ends
            if not keys or any(str(k) not in known for k in keys):
                return None
            self.need('cite')
            return '\\cite{' + ','.join(known[str(k)] for k in keys) + '}'
        low = word.lower()
        kind = ('table' if low.startswith(('tab', 'तालिका')) else
                'equation' if low.startswith(('eq', 'समीकरण')) else
                'appendix' if low.startswith(('appendi', 'annex')) else
                'heading' if low.startswith(('sec', 'chap')) else 'figure')
        known = self.numbers.get(kind) or {}
        front = self.escape(word) + '~'
        opened, closed = match.group(prefix + 'open'), match.group(prefix + 'close')
        number = match.group(prefix + 'number')
        tail = match.group(prefix + 'tail')
        plural = low.rstrip('.').endswith('s')
        # "Sections 1-2", "Eqs. (3)-(5)", "Figs. 2 and 3" are lists or ranges; "Figure 1-2" is one figure
        if plural and (tail or re.search(r'[-–]', number)):
            items = [('', opened, number, closed)]
            if tail:
                items.extend(m.groups() for m in TAIL_ITEM.finditer(tail))
            parens = [(o, c) for _, o, _, c in items]
            shared = (len(items) > 1 and parens[0] == ('(', '') and parens[-1] == ('', ')')
                      and all(p == ('', '') for p in parens[1:-1]))
            if not shared and not all(p in (('', ''), ('(', ')')) for p in parens):
                return None
            resolved = []
            labels_used = []
            prev_dash = False
            for idx, (sep, o, num, c) in enumerate(items):
                is_dash = bool(idx and re.fullmatch(r'[ \u00a0]*[-–][ \u00a0]*', sep))
                is_to = bool(idx and sep.strip().lower() == 'to')
                ends = re.split(r'[-–]', num)
                if is_dash and (prev_dash or '-' in items[idx - 1][2] or '–' in items[idx - 1][2]
                                or len(ends) != 1 or parens[idx] != parens[idx - 1]
                                or not self.in_order(items[idx - 1][2], num)):
                    return None
                if is_to and (len(ends) != 1 or '-' in items[idx - 1][2] or '–' in items[idx - 1][2]
                              or not self.in_order(items[idx - 1][2], num)):
                    return None
                if len(ends) > 2:
                    return None
                if len(ends) == 2:
                    if not self.in_order(*ends):
                        return None
                    pair = [known.get(end) for end in ends]
                    if not all(pair):
                        return None
                    labels_used.extend(pair)
                    resolved.append((sep, is_dash, o, c, list(zip(ends, pair))))
                else:
                    lbl = known.get(num)
                    if not lbl:
                        return None
                    labels_used.append(lbl)
                    resolved.append((sep, is_dash, o, c, [(num, lbl)]))
                prev_dash = is_dash
            if skip and skip in labels_used:
                return None
            out = []
            for idx, (sep, is_dash, o, c, pairs) in enumerate(resolved):
                if idx:
                    out.append('--' if is_dash else self.escape(sep))
                if shared:
                    out.append('--'.join(self._ref_atom(kind, lbl, n, '', '') for n, lbl in pairs))
                elif len(pairs) == 2:
                    if kind == 'equation' and o and c:
                        out.append(f'\\eqref{{{pairs[0][1]}}}--\\eqref{{{pairs[1][1]}}}')
                    else:
                        out.append(f'{o}' + '--'.join(
                            self._ref_atom(kind, lbl, n, '', '') for n, lbl in pairs) + f'{c}')
                else:
                    n, lbl = pairs[0]
                    out.append(self._ref_atom(kind, lbl, n, o, c))
            body = ''.join(out)
            return f'{front}({body})' if shared else f'{front}{body}'
        label = known.get(re.sub(r'[-–]', '.', number))
        if not label or label == skip or (opened and not closed and kind != 'equation'):
            return None
        if label in self.unnumbered_targets:
            return f'\\hyperref[{label}]{{{front}{opened}{self.escape(number)}{closed}}}'
        if kind == 'equation' and opened and closed:
            return front + f'\\eqref{{{label}}}'
        return front + opened + f'\\ref{{{label}}}' + closed

    def _ref_atom(self, kind, label, number, opened, closed):
        if label in self.unnumbered_targets:
            return f'{opened}\\hyperref[{label}]{{{self.escape(number)}}}{closed}'
        if kind == 'equation' and opened and closed:
            return f'\\eqref{{{label}}}'
        return f'{opened}\\ref{{{label}}}{closed}'

    def is_numbered(self, label):
        return (label in (self.numbers.get('heading') or {}).values()
                or (label in (self.numbers.get('appendix') or {}).values()
                    and label not in self.unnumbered_targets))

    @staticmethod
    def in_order(first, last):
        """Whether two numbers can be the ends of a range: 1 and 3, 2.1 and 2.4, A and C."""
        first, last = first.split('.'), last.split('.')
        if len(first) != len(last) or first[:-1] != last[:-1]:
            return False
        if first[-1].isdigit() and last[-1].isdigit():
            return int(first[-1]) < int(last[-1])
        return (len(first[-1]) == 1 and len(last[-1]) == 1
                and first[-1].isascii() and last[-1].isascii()
                and first[-1].isupper() and last[-1].isupper()
                and first[-1] < last[-1])

    # -- nodes -------------------------------------------------------------------

    def node(self, node, ctx):
        if isinstance(node, Text):
            return self.text(node, ctx)
        if isinstance(node, (Raw, Styled)):
            return node.latex
        if isinstance(node, Eq):
            if node.display and not ctx.moving and not ctx.plain_cells:
                return f'\\[{node.latex}\\]'
            return f'${node.latex}$'
        if isinstance(node, Tab):
            return r'\quad '
        if isinstance(node, Break):
            if node.kind == 'line':
                return ' ' if ctx.moving else '\\newline\n' if ctx.table else '\\\\\n'
            return ''
        if isinstance(node, Link):
            return self.link(node, ctx)
        if isinstance(node, Ref):
            return self.reference(node, ctx)
        if isinstance(node, Seq):
            return self.inline(node.kids, ctx)
        if isinstance(node, Cite):
            return self.citation(node, ctx)
        if isinstance(node, Note):
            return self.note(node, ctx)
        if isinstance(node, Mark):
            return self.mark(node)
        if isinstance(node, Auto):
            return self.auto(node)
        if isinstance(node, PICTURES):
            return self.picture(node, ctx)
        if isinstance(node, Box):
            return self.box(node, ctx)
        if isinstance(node, Rule):
            width = min((node.width or ctx.width) / ctx.width, 1)
            return f'\\rule{{{width:.2g}\\linewidth}}{{0.5pt}}'
        return ''

    def text(self, node, ctx):
        text = node.text
        if ctx.linked or ctx.moving:
            return self.escape(text)
        out = []
        at = 0
        for match in URL.finditer(text):
            url = match.group(0).rstrip('.,;:!?)\'"]')
            if len(url) < 12:
                continue
            out.append(self.filled(text[at:match.start()]))
            out.append(f'\\url{{{url_argument(url)}}}')
            at = match.start() + len(url)
        out.append(self.filled(text[at:]))
        return ''.join(out)

    FILL = re.compile(r'_{4,}|\.{8,}|…{3,}| {4,}')

    def filled(self, text):
        """Blanks to write on, dotted lines and rows of spaces."""
        out = []
        at = 0
        for match in self.FILL.finditer(text):
            run = match.group(0)
            out.append(self.escape(text[at:match.start()]))
            at = match.end()
            if run[0] == '_':
                out.append(blank(len(run) * .5))
            elif run[0] == ' ':
                out.append(r'\hfill{}' if len(run) > 24 else
                           f'\\hspace{{{len(run) * .25:g}em}}')
            else:
                size = len(run) * (.25 if run[0] == '.' else .9)
                out.append(f'\\makebox[{min(size, 30):g}em]{{\\dotfill}}')
        out.append(self.escape(text[at:]))
        return ''.join(out)

    def link(self, node, ctx):
        inner = self.inline(node.kids, ctx.but(linked=True))
        if not inner.strip():
            return inner
        if node.anchor:
            target = self.targets.get(node.anchor)
            label = self.label_of(target)
            if label is None or ctx.moving:
                return inner
            if BREAKS.search(inner) or has_block(node.kids):
                return inner
            return f'\\hyperref[{label}]{{{inner}}}'
        url = node.url or ''
        if not safe_url(url) or ctx.moving or has_block(node.kids):
            return inner
        words = plain(node.kids).strip()
        if words.rstrip('/') == url.rstrip('/') and not node_formats(node.kids):
            return f'\\url{{{url_argument(words)}}}'
        lead = inner[:len(inner) - len(inner.lstrip())]
        tail = inner[len(inner.rstrip()):]
        return f'{lead}\\href{{{url_argument(url)}}}{{{inner.strip()}}}{tail}'

    def label_of(self, target):
        """The label of a target; one is made for places that lack it."""
        if target is None:
            return None
        kind, thing, _ = target
        if kind == 'item':
            if thing.target is None:
                thing.target = self.make_label('item', thing.label or 'item')
            return thing.target
        if kind == 'place':
            label = self.places.get(thing)
            if label is None:
                label = self.places[thing] = self.make_label('text', thing.strip('_'))
            return label
        if kind == 'cite':
            return None
        return thing

    def mark(self, node):
        """A place in the text that something points to."""
        if node.name in self.wanted and self.targets.get(node.name, ('',))[0] == 'place':
            label = self.label_of(self.targets[node.name])
            return f'\\phantomsection\\label{{{label}}}'
        return ''

    def reference(self, node, ctx):
        words = plain(node.kids).strip()
        target = self.targets.get(node.target)
        shown = self.inline(node.kids, ctx.but(linked=True))
        if target is None:
            if 'error!' in words.lower():
                self.report.add('reference-lost')
            return shown
        if ctx.moving or not words:
            return shown
        kind, _, number = target
        if kind == 'cite':
            self.need('cite')
            return f'\\cite{{{target[1]}}}'
        label = self.label_of(target)
        if node.kind == 'PAGEREF':
            return f'\\pageref{{{label}}}'
        if kind in ('figure', 'table'):
            match = split_ref(words)
            if match and number and re.sub(r'[-–]', '.', match[2]) == number:
                word = self.escape(match[0])
                return (word + '~' if word else '') + f'\\ref{{{label}}}'
        if kind == 'equation':
            match = split_ref(words, allow_paren=True)
            if match and re.sub(r'[-–]', '.', match[2]) == number:
                word = self.escape(match[0])
                command = '\\eqref' if match[1] else '\\ref'
                return (word + '~' if word else '') + f'{command}{{{label}}}'
        if kind == 'heading' and number and self.is_numbered(label) and \
                words.rstrip('.') == number:
            return f'\\ref{{{label}}}'
        if BREAKS.search(shown) or '\\footnote' in shown:
            return shown
        return f'\\hyperref[{label}]{{{shown}}}'

    def citation(self, node, ctx):
        self.need('natbib')
        words = plain(node.kids).strip()
        self.cite_styles.append(
            'super' if re.fullmatch(r'[\d,;–\- ]+', words) else
            'numbers' if re.fullmatch(r'[\[(][\d,;–\- .a-z]+[\])]', words) else 'authoryear')
        keys = [item[0] for item in node.items]
        single = node.items[0] if len(node.items) == 1 else None
        if single:
            key, prefix, suffix, place, year_only = single
            after = ', '.join(filter(None, (self.escape(place), self.escape(suffix.lstrip(', ')))))
            options = ''
            if prefix:
                options = f'[{self.escape(prefix)}][{after}]'
            elif after:
                options = f'[{after}]'
            command = '\\citeyearpar' if year_only else '\\citep'
            return f'{command}{options}{{{key}}}'
        if any(item[1] or item[2] or item[3] for item in node.items):
            parts = []
            for key, prefix, suffix, place, _ in node.items:
                after = ', '.join(filter(None, (self.escape(place), self.escape(suffix.lstrip(', ')))))
                parts.append((self.escape(prefix) + ' ' if prefix else '')
                             + f'\\citealp{{{key}}}' + (', ' + after if after else ''))
            return '(' + '; '.join(parts) + ')'
        return '\\citep{' + ','.join(keys) + '}'

    def note(self, node, ctx):
        kids = [b for b in node.blocks if isinstance(b, Para) and visible(b)]
        inner_ctx = ctx.but(notes=None, table=0, moving=False, plain_cells=False,
                            base=dict(self.base, size=(kids[0].base or {}).get('size') or 10)
                            if kids else self.base)
        parts = []
        remarks = []
        for block in node.blocks:
            if isinstance(block, Para):
                remarks.extend(n for n in walk(block.kids) if isinstance(n, Remark))
                text = self.inline(block.kids, inner_ctx).strip()
                if text:
                    parts.append(text)
            elif isinstance(block, Table):
                parts.append(self.tables.tabular(block, inner_ctx.but(table=1)))
        text = '\n\n'.join(parts)
        if not text:
            return ''
        lead = self.comment_lines(remarks)
        if lead:
            text = '%\n' + lead + text
        if node.kind == 'endnote':
            self.endnotes = True
            self.need('endnotes')
            return f'\\endnote{{{text}}}'
        if ctx.notes is not None:
            ctx.notes.append(text)
            return r'\footnotemark{}'
        return f'\\footnote{{{text}}}'

    @staticmethod
    def flush_notes(notes):
        if not notes:
            return ''
        if len(notes) == 1:
            out = f'\\footnotetext{{{notes[0]}}}'
        else:
            out = f'\\addtocounter{{footnote}}{{-{len(notes)}}}'
            out += ''.join(f'%\n\\stepcounter{{footnote}}\\footnotetext{{{n}}}' for n in notes)
        notes.clear()
        return out

    def auto(self, node):
        if node.kind == 'page':
            return r'\thepage{}'
        if node.kind == 'pages':
            self.need('lastpage')
            return r'\pageref{LastPage}'
        return r'\leftmark{}'

    # -- pictures and boxes -----------------------------------------------------------

    def picture(self, node, ctx):
        width = node.width or 0
        height = node.height or 0
        if isinstance(node, Missing):
            self.need('missing')
            width = min(max(width, 60), ctx.width)
            height = min(max(height, 30), ctx.height * .6)
            words = {'picture-format': 'Picture', 'picture-damaged': 'Damaged picture',
                     'picture-linked': 'Linked picture', 'chart': 'Chart'}[node.why]
            alt = f': {node.alt}' if node.alt else ''
            return f'\\missingpicture{{{width:.0f}pt}}{{{height:.0f}pt}}{{{self.escape((words + alt)[:120])}}}'
        if isinstance(node, Chart):
            self.need('pgfplots')
            self.need('xcolor')
            return self.fitted(node.latex, width, ctx)
        if isinstance(node, Drawing):
            return self.fitted(tikz(self, node, ctx), width, ctx)
        self.need('graphicx')
        options = []
        if node.crop:
            self.need('adjustbox')
            l, t, r, b = (max(c, 0) for c in node.crop)
            options.append(f'trim={{{l:.4g}\\width}} {{{b:.4g}\\height}} '
                           f'{{{r:.4g}\\width}} {{{t:.4g}\\height}}, clip')
        angle = node.angle or 0
        if angle and round(angle) % 180 == 90:
            limit = min(height, ctx.width) if height else ctx.width
            options.append(f'angle={360 - angle:g}, origin=c')
            options.append(f'width={limit:.0f}pt')
        else:
            if angle:
                options.append(f'angle={360 - angle:g}')
            if width and height and height > ctx.height * .92:
                options.append(f'width={fraction(width, ctx)}, height=0.9\\textheight, keepaspectratio')
            elif width:
                options.append(f'width={fraction(width, ctx)}')
            else:
                self.need('adjustbox')
                options.append('max width=\\linewidth')
        if ctx.table and height > 20 and not ctx.bare:
            self.need('adjustbox')
            options.append('valign=t')
        if node.alt and node.alt.strip() and not re.fullmatch(
                r'(?:picture|image|graphic|a |shape)?\s*[\w. ]{0,4}', node.alt.strip(), re.I):
            alt = ' '.join(node.alt.split())[:250]
            alt = ''.join(c if unicodedata.category(c)[0] in ('L', 'M', 'N')
                          or c in " _.;:()'/+-" else ' ' for c in alt.replace(',', ';'))
            alt = self.escape(' '.join(alt.split()))
            if '\\' not in alt and '$' not in alt:
                options.append(f'alt={{{alt}}}')
        # Only this command knows the \width and \height of the picture itself
        command = 'adjincludegraphics' if node.crop else 'includegraphics'
        out = f'\\{command}[{", ".join(options)}]{{{node.file}}}'
        return f'\\reflectbox{{{out}}}' if node.flip else out

    def fitted(self, latex, width, ctx):
        self.need('adjustbox')
        return f'\\begin{{adjustbox}}{{max width=\\linewidth, max totalheight=0.9\\textheight}}\n{latex}\n\\end{{adjustbox}}'

    def box(self, node, ctx):
        width = min(node.width or ctx.width * .5, ctx.width)
        if not ctx.table and self.tables.block_height(
                node.blocks, self.size, width) > ctx.height * .6:
            # A frame that can go on on the next page
            self.need('framed')
            text = self.flow(self.structure.inside(node.blocks), ctx)
            return f'\\begin{{framed}}\n{text}\n\\end{{framed}}' if node.line else text
        inner = ctx.but(width=max(width - 8, 20), notes=[], table=ctx.table + 1, lists=0,
                        plain_cells=False)
        text = self.flow(self.structure.inside(node.blocks), inner)
        if not text.strip():
            return ''
        share = fraction(width, ctx)
        if node.line or node.fill:
            body = f'\\begin{{minipage}}{{\\dimexpr {share}-2\\fboxsep-2\\fboxrule\\relax}}\n{text}\n\\end{{minipage}}'
            if node.fill and node.fill != 'FFFFFF':
                self.need('xcolor')
                line = node.line or node.fill
                out = f'\\fcolorbox[HTML]{{{line}}}{{{node.fill}}}{{%\n{body}}}'
            else:
                out = f'\\fbox{{%\n{body}}}'
        else:
            out = f'\\begin{{minipage}}{{{share}}}\n{text}\n\\end{{minipage}}'
        if inner.notes:
            if ctx.notes is None:
                out += self.flush_notes(inner.notes)
            else:
                ctx.notes.extend(inner.notes)
        return out

    # ==================================================== paragraphs

    def comment_lines(self, remarks):
        lead = ''
        for remark in remarks:
            self.commented.add(id(remark))
            self.report.add('comments')
            who = f' ({remark.author})' if remark.author else ''
            text = re.sub(r'[\r\n\x0b\x0c\u0085\u2028\u2029]+', ' ', f'% Comment{who}: {remark.text}')
            lead += text + '\n'
        return lead

    def paragraph(self, para, ctx):
        """[(group, latex)]: one paragraph can hold page breaks."""
        out = []
        props = para.props or {}
        remarks = [n for n in walk(para.kids) if isinstance(n, Remark)]
        lead = self.comment_lines(remarks)
        if props.get('pagebreak') and not ctx.table:
            out.append(('raw', r'\clearpage'))
        kids = [n for n in para.kids if not isinstance(n, Remark)]
        part = []
        parts = []
        for node in kids:
            if isinstance(node, Break) and node.kind != 'line':
                parts.append((part, node.kind))
                part = []
            else:
                part.append(node)
        parts.append((part, None))
        for part, end in parts:
            piece = self.paragraph_part(part, para, props, ctx)
            if piece:
                group, text = piece
                out.append((group, lead + text))
                lead = ''
            if end and not ctx.table:
                if end == 'column' and ctx.columns > 1:
                    out.append(('raw', r'\columnbreak'))
                elif end == 'page':
                    out.append(('raw', r'\newpage'))
        if lead:
            out.append(('raw', lead.rstrip('\n')))
        return out

    def paragraph_part(self, kids, para, props, ctx):
        kids = trim_breaks(kids)
        if not kids:
            return None
        align = props.get('align') or 'left'
        floating = [k for k in kids if isinstance(k, PICTURES + (Box,)) and (
            getattr(k, 'anchored', None) or isinstance(k, Box)) ]
        words = plain([k for k in kids if k not in floating]).strip()
        extra = []
        if floating and words:
            # Something anchored to a paragraph stands before it
            extra = [self.node(k, ctx) for k in floating]
            kids = trim_breaks([k for k in kids if k not in floating])
        # One size for the whole paragraph
        base = ctx.base
        sizes = {self.size_command(n.fmt.get('size') or base.get('size') or self.size,
                                   base.get('size'))
                 for n in walk(kids) if isinstance(n, Text) and n.text.strip()
                 and not n.fmt.get('vert')}
        command = ''
        if len(sizes) == 1 and next(iter(sizes)):
            command = next(iter(sizes))
            size = next(n.fmt['size'] for n in walk(kids) if isinstance(n, Text)
                        and n.text.strip() and n.fmt.get('size') and not n.fmt.get('vert'))
            ctx = ctx.but(base=dict(base, size=size))
        text = self.with_tabs(kids, props, ctx)
        if not text.strip():
            return None
        text = re.sub(r'((?:\\\\|\\newline)\n)(?=\\\\|\\newline)', r'\1\\strut', text)
        if command:
            text = f'{{\\{command} {text}\\par}}'
        if extra:
            text = '\n\n'.join(e for e in extra if e) + '\n\n' + text
        borders = props.get('borders') or frozenset()
        if {'top', 'bottom', 'left', 'right'} <= borders and not ctx.table:
            self.need('framed')
            return 'framed', text
        if 'bottom' in borders and not ctx.table:
            text += '\\par\\nobreak\\vspace{-0.6\\baselineskip}\\noindent\\rule{\\linewidth}{0.5pt}'
        if 'top' in borders and not ctx.table:
            text = '\\noindent\\rule{\\linewidth}{0.5pt}\\par\\nobreak ' + text
        if align in ('center', 'right'):
            return align, text
        if only_pictures(para) and not ctx.table:
            return 'raw', '\\noindent ' + text
        left, right = props.get('left') or 0, props.get('right') or 0
        hanging = props.get('hanging') or 0
        if ctx.table or ctx.lists:
            return 'text', text
        if hanging >= 150 and left - hanging >= -50:
            return 'text', self.hang(text, max(left - hanging, 0), hanging)
        if left >= 500 or right >= 500 and left >= 100:
            return ('indent', max(left, 0), max(right, 0)), text
        first = props.get('first') or 0
        if self.structure.first and not first and words:
            text = '\\noindent ' + text
        return 'text', text

    def hang(self, text, left, hanging):
        """A hanging paragraph; a short label in front gets a box."""
        match = re.match(r'(\S{1,12}(?: \S{1,4})?)\\quad ', text)
        if match and match.group(1).count('{') == match.group(1).count('}') and \
                not match.group(1).startswith('{'):
            self.need('hanglabel')
            return (f'\\hanglabel{{{points(left)}}}{{{points(hanging)}}}{{{match.group(1)}}}'
                    + text[match.end():])
        margin = f'\\hspace*{{{points(left)}}}' if left else ''
        return (f'\\noindent{margin}\\hangindent={points(left + hanging)}\\hangafter=1 ' + text)

    def with_tabs(self, kids, props, ctx):
        """Tabs: a gap, or a fill where they push text to the right."""
        if not any(isinstance(k, Tab) for k in kids):
            return self.inline(kids, ctx).strip()
        stops = props.get('tabs') or []
        right = [s for s in stops if s[1] in ('right', 'end')]
        leader = any(s[2] in ('dot', 'hyphen', 'underscore') for s in stops)
        out = []
        index = 0
        seen = False
        while index < len(kids):
            node = kids[index]
            if not isinstance(node, Tab):
                out.append(node)
                if not isinstance(node, Mark) and not (
                        isinstance(node, Text) and not node.text.strip()):
                    seen = not (isinstance(node, Break))
                index += 1
                continue
            count = 0
            while index < len(kids) and (isinstance(kids[index], Tab) or isinstance(
                    kids[index], Text) and not kids[index].text.strip() and
                    any(isinstance(k, Tab) for k in kids[index:index + 2])):
                count += isinstance(kids[index], Tab)
                index += 1
            rest = any(visible(Para(kids=[k])) for k in kids[index:])
            if not rest:
                if leader:
                    out.append(Raw(r'\dotfill'))
                continue
            if not seen:
                if props.get('align') not in ('center', 'right'):
                    out.append(Raw(f'\\hspace*{{{count * 1.27:g}cm}}'))
            elif (props.get('hanging') or 0) >= 150 and not any(
                    isinstance(k, Raw) for k in out) and len(plain(out).strip()) <= 12:
                # The tab after the number of a hanging paragraph
                out.append(Raw(r'\quad '))
            elif node.kind == 'right' or right and count <= 2 or count >= 3:
                out.append(Raw(r'\dotfill{}' if leader and right else r'\hfill{}'))
            else:
                out.append(Raw(r'\quad ' * count))
        return self.inline(out, ctx).strip()

    # ==================================================== flow

    def flow(self, blocks, ctx):
        pieces = []
        empty = 0

        def gap():
            nonlocal empty
            if empty >= 2 and pieces and not ctx.table:
                pieces.append(('raw', r'\bigskip' if empty == 2 else
                               f'\\vspace{{{min(empty, 14)}\\baselineskip}}'))
            empty = 0

        for block in blocks:
            if isinstance(block, Para):
                if not visible(block) and not has(block, (Break, Remark)):
                    marks = ''.join(self.mark(n) for n in block.kids if isinstance(n, Mark))
                    if marks:
                        pieces.append(('text', marks))
                    if (block.props or {}).get('borders') and not ctx.table:
                        empty = 0
                        pieces.append(('raw', r'\noindent\rule{\linewidth}{0.5pt}'))
                        continue
                    empty += 1
                    continue
                if any(isinstance(k, Break) and k.kind == 'page' for k in walk(block.kids)):
                    empty = 0
                gap()
                pieces += self.paragraph(block, ctx)
                continue
            gap()
            pieces += self.block(block, ctx)
        return self.assemble(pieces, ctx)

    def assemble(self, pieces, ctx):
        """Joins paragraphs; neighbours of one kind share an environment."""
        out = []
        index = 0
        while index < len(pieces):
            group = pieces[index][0]
            texts = [pieces[index][1]]
            index += 1
            if group not in ('text', 'raw'):
                while index < len(pieces) and pieces[index][0] == group:
                    texts.append(pieces[index][1])
                    index += 1
            text = '\n\n'.join(texts)
            if ctx.table and group in ('center', 'right'):
                # Inside a cell an environment would add space
                command = r'\centering' if group == 'center' else r'\raggedleft'
                text = f'{{{command} {text}\\par}}'
            elif group == 'center':
                text = f'\\begin{{center}}\n{text}\n\\end{{center}}'
            elif group == 'right':
                text = f'\\begin{{flushright}}\n{text}\n\\end{{flushright}}'
            elif group == 'framed':
                text = f'\\begin{{framed}}\n{text}\n\\end{{framed}}'
            elif isinstance(group, tuple):
                self.need('changepage')
                text = (f'\\begin{{adjustwidth}}{{{points(group[1])}}}{{{points(group[2])}}}\n'
                        f'{text}\n\\end{{adjustwidth}}')
            out.append(text)
        return '\n\n'.join(out)

    def block(self, block, ctx):
        if isinstance(block, Heading):
            return [('raw', self.heading(block, ctx))]
        if isinstance(block, Display):
            return [('raw', self.comment_lines(block.remarks or ()) + self.display(block, ctx))]
        if isinstance(block, Float):
            return [('raw', self.float(block, ctx))]
        if isinstance(block, Table):
            text = self.tables.tabular(block, ctx.but(bare=False))
            if not text:
                return []
            if isinstance(text, InParts):
                return [('raw', text)]
            if 'begin{longtable}' in text.split('\n')[0] or text.startswith('{') and \
                    'begin{longtable}' in text.split('\n')[1]:
                return [('raw', text)]
            if ctx.table:
                return [('raw', text)]
            if block.align == 'center' or 'tabular' in text and not re.search(
                    r'begin\{tabular\}(?:\[t\])?\{\|?[LCRKMN]\{', text) and block.align != 'left':
                return [('center', text)]
            return [('raw', '\\noindent\n' + text)]
        if isinstance(block, ListBlock):
            return [('raw', self.list(block, ctx))]
        if isinstance(block, Code) and not self.escape.literal(''.join(block.lines)):
            # A listing can only hold letters that the engine sets as they are
            lead = self.comment_lines(block.remarks or ())
            lines = [re.sub(' (?= )', '~', self.escape(line)).replace(' ', '~', line.startswith(' '))
                     for line in block.lines]
            return [('raw', lead + '\\noindent\n' + '\\\\\n'.join(
                f'\\texttt{{{line}}}' if line else '~' for line in lines))]
        if isinstance(block, Code):
            self.need('fvextra')
            lead = self.comment_lines(block.remarks or ())
            lines = '\n'.join(re.sub(r'\\end\{Verbatim\}', r'\\end {Verbatim}', line)
                              for line in block.lines)
            return [('raw', f'{lead}\\begin{{Verbatim}}[breaklines]\n{lines}\n\\end{{Verbatim}}')]
        if isinstance(block, Toc):
            return [('raw', self.contents(block))]
        if isinstance(block, Biblio):
            return [('raw', self.bibliography(block))]
        if isinstance(block, References):
            return [('raw', self.references(block, ctx))]
        if isinstance(block, Title):
            return [('raw', self.title(block, ctx))]
        return []

    # -- headings ------------------------------------------------------------------

    def heading(self, block, ctx):
        command = self.command(block.level)
        base = dict(block.para.base or {})
        fix = self.fixes.get(id(block), '')
        notes = []
        words = [n for n in walk(block.kids) if isinstance(n, Text) and n.text.strip()]
        # When all of a heading looks the same, its style says so already
        same = {(bool(n.fmt.get('b')), bool(n.fmt.get('i')), n.fmt.get('color') or '',
                 bool(n.fmt.get('u')), n.fmt.get('size')) for n in words}
        if len(same) == 1 and words:
            base = dict(words[0].fmt)
        inner = ctx.but(base=dict(base, caps=False), moving=True, notes=notes)
        kids = [n for n in block.kids if not isinstance(n, PICTURES + (Box,))]
        text = one_line(self.inline(kids, inner))
        clean = text.replace(r'\footnotemark{}', '')
        lead = self.comment_lines(
            n for n in walk(block.kids) if isinstance(n, Remark))
        out = lead
        literal = fix == 'literal'
        if literal and id(block) == self.appendix_at:
            out += '\\appendix\n'
        elif fix and not literal:
            out += fix + '\n'
        star = literal or self.headings_numbered and not block.number
        if literal:
            text = self.escape(block.number) + r'\quad ' + text
            clean = self.escape(block.number) + r'\quad ' + clean
        if block.para.props.get('pagebreak') and command != 'chapter':
            out = r'\clearpage' + '\n' + out
        used = self.label_is_used(block)
        if star:
            out += f'\\{command}*{{{text}}}\n'
            if used:
                out += '\\phantomsection\n'
            if command in ('chapter', 'section', 'subsection', 'subsubsection'):
                out += f'\\addcontentsline{{toc}}{{{command}}}{{{clean}}}\n'
        elif notes:
            out += f'\\{command}[{{{clean}}}]{{{text}}}\n'
        else:
            out += f'\\{command}{{{text}}}\n'
        if not star and block.label in self.unnumbered_targets and used:
            out += '\\phantomsection'
        out += f'\\label{{{block.label}}}' if used else ''
        if notes:
            out += self.flush_notes(notes)
        pictures = [n for n in block.kids if isinstance(n, PICTURES + (Box,))]
        for node in pictures:
            out += '\n\n' + self.node(node, ctx)
        return out.rstrip('\n')

    def label_is_used(self, block):
        return (any(m in self.wanted for m in block.marks)
                or self.is_numbered(block.label)
                or block.label in (self.numbers.get('appendix') or {}).values())

    # -- title -----------------------------------------------------------------------

    def title(self, block, ctx):
        def words(kids):
            base = {}
            texts = [n for n in walk(kids) if isinstance(n, Text) and n.text.strip()]
            if texts:
                base = dict(texts[0].fmt)
            return one_line(self.inline(kids, ctx.but(base=base, moving=True)))

        parts = r' \\ '.join(filter(None, map(words, block.title)))
        if block.subtitle:
            parts += r' \\[0.5ex] \large ' + r' \\ '.join(filter(None, map(words, block.subtitle)))
        authors = r' \\ '.join(filter(None, map(words, block.authors)))
        date = ' '.join(filter(None, map(words, block.date)))
        self.need('titling')
        fmt = next((n.fmt for n in walk(block.title[0]) if isinstance(n, Text)), {})
        size = fmt.get('size') or self.size
        look = f'\\fontsize{{{size:g}}}{{{size * 1.2:.3g}}}\\selectfont'
        look += (r'\bfseries' if fmt.get('b') else '') + (r'\itshape' if fmt.get('i') else '')
        color = fmt.get('color') or ''
        if color and not dark(color):
            self.need('xcolor')
            look += f'\\color[HTML]{{{color}}}'
        self.title_look = [f'\\pretitle{{\\begin{{center}}{look}}}',
                           r'\posttitle{\par\end{center}}', r'\setlength{\droptitle}{-1.5cm}']
        if not authors:
            self.title_look.append(r'\preauthor{}\postauthor{}')
        if not date:
            self.title_look.append(r'\predate{}\postdate{}')
        lead = self.comment_lines(
            n for part in (*block.title, *block.subtitle, *block.authors, *block.date)
            for n in walk(part) if isinstance(n, Remark))
        return (f'{lead}\\title{{{parts}}}\n\\author{{{authors}}}\n\\date{{{date}}}\n\\maketitle\n'
                r'\thispagestyle{%TITLESTYLE%}')

    # -- equations ----------------------------------------------------------------------

    def display(self, block, ctx):
        self.report.count('display equations')
        rows = block.rows
        if len(rows) == 1:
            body = rows[0]
            inner = re.fullmatch(r'\\begin\{(aligned|gathered)\}(.*)\\end\{\1\}', body, flags=re.S)
            if inner and r'\begin{aligned}' not in inner.group(2) and \
                    r'\begin{gathered}' not in inner.group(2) and not block.number:
                name = 'align*' if inner.group(1) == 'aligned' else 'gather*'
                lines = split_rows(inner.group(2))
                return f'\\begin{{{name}}}\n  ' + ' \\\\\n  '.join(lines) + f'\n\\end{{{name}}}'
        else:
            body = r'\begin{gathered}' + r' \\ '.join(rows) + r'\end{gathered}'
        if not block.number:
            if len(rows) > 1:
                return '\\begin{gather*}\n  ' + ' \\\\\n  '.join(rows) + '\n\\end{gather*}'
            return f'\\[\n  {body}\n\\]'
        label = f'\\label{{{block.label}}}'
        if block.tag:
            return (f'\\begin{{equation}}\n  {body}\n  \\tag{{{self.escape(block.number)}}}{label}\n'
                    f'\\end{{equation}}')
        return f'\\begin{{equation}}\n  {body}\n  {label}\n\\end{{equation}}'

    # -- floats ---------------------------------------------------------------------------

    def float(self, block, ctx):
        caption = block.caption
        notes = []
        base = dict(caption.para.base or {})
        words = [n for n in walk(caption.kids) if isinstance(n, Text) and n.text.strip()]
        if words and len({(bool(n.fmt.get('b')), bool(n.fmt.get('i')), n.fmt.get('size'),
                           n.fmt.get('color')) for n in words}) == 1:
            base = dict(words[0].fmt)
        base['size'] = max((n.fmt.get('size') or 0 for n in words), default=0) or self.size
        inner = ctx.but(base=base, notes=notes, moving=False, skip_label=block.label)
        kids = [n for n in caption.kids if not isinstance(n, PICTURES + (Break,))]
        text = one_line(self.inline(kids, inner))
        short = ''
        if notes:
            short = '[' + '{' + text.replace(r'\footnotemark{}', '') + '}]'
        label = f'\\label{{{block.label}}}' if block.label else ''
        lead = self.comment_lines(
            n for n in walk(caption.kids) if isinstance(n, Remark))
        if not block.content or ctx.table or ctx.bare:
            self.need('caption')
            line = f'\\captionof{{{block.kind}}}{short}{{{text}}}{label}'
            body = [self.content(c, ctx) for c in block.content]
            body = [b for b in body if b]
            parts = [line, *body] if block.above else [*body, line]
            joined = '\n\n'.join(parts)
            if ctx.table:
                if ctx.notes is not None:
                    ctx.notes.extend(notes)
                return f'{{\\centering {joined}\\par}}'
            out = f'\\begin{{center}}\n{joined}\n\\end{{center}}'
            return lead + out + ('\n' + self.flush_notes(notes) if notes else '')
        line = f'\\caption{short}{{{text}}}{label}'
        table_notes = []
        if block.kind == 'table' and len(block.content) == 1 and isinstance(block.content[0], Table):
            table = self.tables.tabular(block.content[0], ctx.but(notes=table_notes), line, block.above)
            if isinstance(table, InParts) or 'begin{longtable}' in table[:80]:
                all_notes = [*notes, *table_notes] if block.above else [*table_notes, *notes]
                return lead + table + ('\n' + self.flush_notes(all_notes) if all_notes else '')
            table, _, after = split_after(table)
            body = [table]
        else:
            after = ''
            body = [self.content(c, ctx.but(notes=notes)) for c in block.content]
        parts = [line, *body] if block.above else [*body, line]
        joined = '\n\n'.join(indent(p) for p in parts if p)
        self.need('float')
        out = (f'\\begin{{{block.kind}}}[H]\n  \\centering\n{joined}\n\\end{{{block.kind}}}')
        if table_notes:
            notes = [*notes, *table_notes] if block.above else [*table_notes, *notes]
        after += self.flush_notes(notes) if notes else ''
        return lead + out + ('\n' + after if after else '')

    def content(self, block, ctx):
        if isinstance(block, Table):
            return self.tables.tabular(block, ctx.but(bare=True))
        parts = [t for _, t in self.paragraph(
            Para(kids=block.kids, props={'align': 'left'}, base=block.base), ctx.but(table=1, bare=True))]
        return '\n\n'.join(parts)

    # -- lists -------------------------------------------------------------------------------

    def list(self, block, ctx, outer=()):
        self.need('enumitem')
        depth = len(outer) + 1
        enumerates = [b for b in outer if b.kind == 'enumerate']
        if depth > 4:
            self.need('deep-lists')
        options = []
        explicit = False
        counter = None
        if block.kind == 'enumerate':
            level = len(enumerates) + 1
            counter = 'enum' + ROMAN_LEVELS[min(level, 9) - 1]
            label = self.item_label(block, enumerates, level)
            if label is None:
                explicit = True
            elif label != DEFAULT_LABELS.get(level):
                options.append(f'label={{{label}}}')
            if not explicit and block.start != 1:
                options.append(f'start={block.start}')
        else:
            symbol = self.bullet(block)
            if symbol:
                options.append(f'label={{{symbol}}}')
        inner_width = max(ctx.width - 24, 60)
        lines = []
        expected = block.start
        for item in block.items:
            now = (item.counters or [expected])[-1]
            if counter and not explicit and now != expected:
                lines.append(f'  \\setcounter{{{counter}}}{{{now - 1}}}')
            expected = now + 1
            inner = ctx.but(lists=ctx.lists + 1, width=inner_width)
            parts = []
            for child in item.blocks:
                if isinstance(child, ListBlock):
                    parts.append(self.list(child, inner, (*outer, block)))
                else:
                    text = self.flow([child], inner)
                    if text:
                        parts.append(text)
            text = '\n'.join(
                (('\n' + p) if i and not p.startswith('\\begin{enumerate}') and
                 not p.startswith('\\begin{itemize}') else p) for i, p in enumerate(parts))
            # Word sets the number after a break at the start of an item
            moved = re.match(r'\s*(\\(?:newpage|columnbreak))\s+(?=\S)', text)
            if moved:
                lines.append(f'  {moved[1]}')
                text = text[moved.end():]
            if text.lstrip().startswith('\\begin{framed}'):
                text = '\\leavevmode\n' + text.lstrip()  # else the number is lost
            head = '\\item'
            if explicit:
                head += f'[{{{self.escape(item.label.strip())}}}]'
            elif text.lstrip().startswith('['):
                text = '{}' + text.lstrip()
            if item.target or any(m in self.wanted for m in item.marks):
                target = self.label_of(('item', item, item.label))
                head += f'\\label{{{target}}}'
            lines.append(indent(f'{head} {text}'))
        settings = f'[{", ".join(options)}]' if options else ''
        self.report.count('list items', len(block.items))
        return (f'\\begin{{{block.kind}}}{settings}\n' + '\n'.join(lines)
                + f'\n\\end{{{block.kind}}}')

    def item_label(self, block, enumerates, level):
        """enumitem's label for a Word list level, or None."""
        kinds = {'decimal': 'arabic', 'lowerLetter': 'alph', 'upperLetter': 'Alph',
                 'lowerRoman': 'roman', 'upperRoman': 'Roman'}
        if block.shape not in kinds or f'%{block.level + 1}' not in (block.text or ''):
            return None
        if kinds[block.shape] in ('alph', 'Alph') and any(
                (i.counters or [1])[-1] > 26 for i in block.items):
            return None
        out = ''
        for piece in re.split(r'(%\d)', block.text):
            if not re.fullmatch(r'%\d', piece):
                out += self.escape(piece)
                continue
            which = int(piece[1]) - 1
            if which == block.level:
                out += f'\\{kinds[block.shape]}*'
                continue
            above = [i for i, b in enumerate(enumerates)
                     if b.level == which and b.abstract == block.abstract]
            if above and enumerates[above[-1]].shape in kinds:
                shape = kinds[enumerates[above[-1]].shape]
                out += f'\\{shape}{{enum{ROMAN_LEVELS[above[-1]]}}}'
            else:
                counters = block.items[0].counters or []
                if any((i.counters or [])[:which + 1] != counters[:which + 1] for i in block.items):
                    return None
                out += str(counters[which]) if which < len(counters) else ''
        return out

    def bullet(self, block):
        from .symbols import from_symbol_font
        text = (block.text or '').strip()
        if not text:
            return '' if block.num['format'] == 'bullet' else r'\ '
        char = from_symbol_font(block.num.get('font'), text[0]) or text[0]
        if char in '•·●\uf0b7o○◦▪■§\ufffd' or '\ue000' <= char <= '\uf8ff':
            return ''
        if char in '-–—−‐‑':
            return '--'
        found = {'➢': r'$\blacktriangleright$', '✓': r'$\checkmark$', '✔': r'$\checkmark$',
                 '□': r'$\square$', '☐': r'$\square$', '❖': r'$\blacklozenge$',
                 '→': r'$\rightarrow$', '*': r'$\ast$'}.get(char)
        return found or self.escape(char)

    # -- contents and references -----------------------------------------------------------------

    def contents(self, block):
        command, name = {'toc': ('tableofcontents', 'contentsname'),
                         'lof': ('listoffigures', 'listfigurename'),
                         'lot': ('listoftables', 'listtablename')}[block.kind]
        out = ''
        if block.title:
            out = f'\\renewcommand{{\\{name}}}{{{self.escape(block.title)}}}\n'
        return out + '\\' + command

    def bibliography(self, block):
        self.need('natbib')
        self.printed_bibliography = True
        name = 'bibname' if self.report_class else 'refname'
        out = ''
        if block.title:
            out = f'\\renewcommand{{\\{name}}}{{{self.escape(block.title)}}}\n'
        return out + '%BIBLIOGRAPHY%'

    def references(self, block, ctx):
        self.need('cite')
        name = 'bibname' if self.report_class else 'refname'
        title = ' '.join(self.inline(block.title, ctx.but(
            moving=True, base=dict(next((n.fmt for n in walk(block.title)
                                         if isinstance(n, Text)), {})))).split())
        lead = self.comment_lines(n for n in walk(block.title) if isinstance(n, Remark))
        out = [f'{lead}\\renewcommand{{\\{name}}}{{{title}}}',
               f'\\begin{{thebibliography}}{{{len(block.entries)}}}']
        for value, kids, _ in block.entries:
            entry_lead = self.comment_lines(n for n in walk(kids) if isinstance(n, Remark))
            if entry_lead:
                out.append(entry_lead.rstrip('\n'))
            text = one_line(self.inline(kids, ctx.but(lists=1)))
            out.append(f'  \\bibitem{{ref{value}}} {text}')
        out.append('\\end{thebibliography}')
        return '\n'.join(out)

    # -- cells --------------------------------------------------------------------------------------

    def cell_text(self, cell, ctx, align, wide):
        """A cell's text. Its own alignment is already the column's."""
        blocks = []
        for block in cell.blocks:
            if isinstance(block, Para):
                own = block.props.get('align') or 'left'
                if {'center': 'c', 'right': 'r'}.get(own, 'l') == align or not wide:
                    block = Para(kids=block.kids, props=dict(block.props, align='left'),
                                 base=block.base, number=block.number)
                elif align != 'l' and own in ('left', 'both', None):
                    block = Para(kids=block.kids, props=dict(block.props, align='left'),
                                 base=block.base, number=block.number)
            blocks.append(block)
        text = self.flow(blocks, ctx).strip()
        if not wide:
            text = one_line(text)
        text = re.sub(r'\n\n+', '\n\n', text)
        if text.startswith('[') or text.startswith('*'):
            text = '{}' + text
        last = text.rsplit('\n', 1)[-1]
        if '%' in last and COMMENT.match(last):
            text += '\n'
        return text


class Raw(Break):
    """Finished LaTeX among inline nodes."""

    __slots__ = ('latex',)

    def __init__(self, latex):
        super().__init__(kind='raw')
        self.latex = latex


class Styled(Raw):
    __slots__ = ('fmt',)

    def __init__(self, latex, fmt):
        super().__init__(latex)
        self.fmt = fmt


ROMAN_LEVELS = ('i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix')
DEFAULT_LABELS = {1: r'\arabic*.', 2: r'(\alph*)', 3: r'\roman*.', 4: r'\Alph*.'}


def counted(value, shape):
    if shape == 'Roman':
        return roman(value) if value else '0'
    if shape == 'Alph':
        return letters(value, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') if value else '0'
    if shape == 'alph':
        return letters(value, 'abcdefghijklmnopqrstuvwxyz') if value else '0'
    return str(value)


def shape_of(part):
    if part.isdigit():
        return 'arabic'
    if re.fullmatch(r'[IVXLC]+', part) and part not in ('C', 'L', 'D'):
        return 'Roman'
    return 'Alph' if part.isupper() else 'alph'


def value_of(part):
    if part.isdigit():
        return int(part) if len(part) < 5 else None
    if re.fullmatch(r'[IVXLC]+', part) and part not in ('C', 'L', 'D'):
        return roman_value(part)
    if len(part) == 1 and part.isascii() and part.isalpha():
        return ord(part.upper()) - 64
    return None


def dark(color):
    red, green, blue = (int(color[i:i + 2], 16) for i in (0, 2, 4))
    most = max(red, green, blue)
    return most < 0x38 or most < 0x68 and most - min(red, green, blue) < 0x14


def blank(size):
    return f'\\underline{{\\hspace*{{{min(size, 30):.3g}em}}}}'


def points(twentieths):
    return f'{twentieths / 567:.3g}cm'


def fraction(width, ctx):
    share = width / ctx.width if ctx.width else 1
    if share >= .97:
        return '\\linewidth'
    if share < .12:
        return f'{width:.0f}pt'
    return f'{share:.2g}\\linewidth'


def indent(text, by='  '):
    if '\\begin{Verbatim}' in text:
        return text
    return '\n'.join(by + line if line else line for line in text.split('\n'))


def split_rows(text):
    """Rows of an array, but not those of arrays inside it."""
    rows, depth, start = [], 0, 0
    for match in re.finditer(r'\\begin\{|\\end\{| \\\\ |[{}]', text):
        found = match.group(0)
        if found in ('\\begin{',):
            depth += 1
        elif found == '\\end{':
            depth -= 1
        elif found == ' \\\\ ' and depth == 0:
            rows.append(text[start:match.start()])
            start = match.end()
    rows.append(text[start:])
    return [r.strip() for r in rows]


def split_after(table):
    """Footnotes that follow a table stay outside its float."""
    last = table.rfind('\\end{tabular}')
    for word in ('\n\\footnotetext', '\n\\addtocounter{footnote}'):
        at = table.find(word, last)
        if at >= 0:
            return table[:at], '', table[at + 1:]
    return table, '', ''


def split_ref(words, allow_paren=False):
    """(label word, open paren, number, close paren) for a REF field, or None."""
    pattern = r'(.*?)(\(?)([\w.\-–]+)(\)?)' if allow_paren else r'(.*?)()([\d.\-–A-Z]+)()'
    match = re.fullmatch(pattern, words)
    if not match:
        return None
    prefix, opened, number, closed = match.groups()
    word = prefix.strip()
    if word:
        core = word[:-1] if word.endswith('.') else word
        if not core or not (core[-1].isalpha() or unicodedata.category(core[-1]) in ('Mn', 'Mc')):
            return None
        if allow_paren and '(' in word:
            return None
    return word, opened, number, closed


SCRIPTS = re.compile(r'\\text(?:super|sub)script\{[^{}]*\}')
BREAKS = re.compile(r'\\\\|\\newline')


def trim_breaks(kids):
    kids = list(kids)
    while kids and (isinstance(kids[-1], Tab) or isinstance(kids[-1], Break) and not isinstance(
            kids[-1], Raw) or isinstance(kids[-1], Text) and not kids[-1].text.strip()):
        if isinstance(kids[-1], Text) and kids[-1].fmt.get('u'):
            break
        if isinstance(kids[-1], Tab):
            break
        kids.pop()
    while kids and isinstance(kids[0], Break) and not isinstance(kids[0], Raw):
        kids.pop(0)
    return kids


def has_block(kids):
    return any(isinstance(n, PICTURES + (Box, Note)) for n in walk(kids))


def node_formats(kids):
    return any(isinstance(n, Text) and (n.fmt.get('b') or n.fmt.get('i')) for n in walk(kids))


__all__ = ['Writer', 'Context', 'Caption', 'Item']
