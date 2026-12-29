"""Reads the XML of a Word document into the model."""

import re

from . import fields
from .drawing import DrawingReader
from .krutidev import to_unicode
from .loose import gather
from .errors import ImportRefused
from .model import (Auto, Box, Break, Cell, Eq, Link, Mark, Note, Para, Remark,
                    Row, Section, Seq, Tab, Table, Text, plain, walk)
from .omml import Omml, plain as eq_plain
from .package import NS, local_name, q
from .structure import visible
from .styles import (KRUTI_DEV, LEGACY_HINDI, VAL, W, Numbering, Styles, integer, measure,
                     on, paragraph_props, run_props)
from .symbols import SYMBOL_FONTS, from_symbol_font

M = '{' + NS['m'] + '}'
MC = '{' + NS['mc'] + '}'
R_ID = q('r:id')

UNDERSTOOD = {'wps', 'wpg', 'wpc', 'w14', 'w15', 'wp14', 'a14', 'c14'}
MAX_TABLE_DEPTH = 6


class Reader:
    def __init__(self, package, report, images, escape):
        self.package = package
        self.report = report
        self.images = images
        self.part = package.main
        main = package.xml(package.main, required=True)
        self.body = main.find(W + 'body')
        if self.body is None:
            raise ImportRefused('damaged', 'no body')
        self.styles = Styles(
            package.xml(package.related(self.part, 'styles')),
            package.xml(package.related(self.part, 'theme')))
        self.numbering = Numbering(
            package.xml(package.related(self.part, 'numbering')))
        self.settings = package.xml(package.related(self.part, 'settings'))
        self.notes = {
            'footnote': self._notes('footnotes', 'footnote'),
            'endnote': self._notes('endnotes', 'endnote'),
        }
        self.comments = self._comments()
        self.omml = Omml(text=escape)
        self.drawings = DrawingReader(self)
        self.fields = []
        self.bibliography = fields.Bibliography(package, report)
        self.depth = 0
        self.in_note = False
        self.tracked = 0
        self.emitted_comments = set()
        self.parts = [self.part]

    # -- other parts ------------------------------------------------------

    def _notes(self, kind, tag):
        name = self.package.related(self.part, kind)
        tree = self.package.xml(name)
        found = {}
        for element in tree if tree is not None else ():
            if element.tag == W + tag and element.get(W + 'type') in (None, 'normal'):
                found[element.get(W + 'id')] = (name, element)
        return found

    def _comments(self):
        tree = self.package.xml(self.package.related(self.part, 'comments'))
        found = {}
        for element in tree if tree is not None else ():
            if element.tag == W + 'comment':
                paragraphs = []
                for p in element.iter(W + 'p'):
                    parts = []
                    for node in p.iter():
                        if node.tag == W + 't':
                            parts.append(node.text or '')
                        elif node.tag in (W + 'br', W + 'cr', W + 'tab'):
                            parts.append(' ')
                    paragraphs.append(''.join(parts))
                text = ' '.join(paragraphs)
                found[element.get(W + 'id')] = Remark(
                    text=' '.join(text.split()), author=element.get(W + 'author') or '')
        return found

    def relationship(self, identifier):
        return self.package.relationships(self.part).get(identifier)

    def setting(self, name):
        if self.settings is None:
            return None
        return self.settings.find(W + name)

    # -- blocks -----------------------------------------------------------

    def document(self):
        blocks = self.blocks(self.body)
        last = self.body.find(W + 'sectPr')
        blocks.append(Section(props=last))
        if self.tracked:
            self.report.add('tracked', count=self.tracked)
        return blocks

    def story(self, part_name, element):
        """The blocks of a header, footer or note, which is its own part."""
        saved = self.part, self.fields
        self.part, self.fields = part_name, []
        self.depth += 1
        try:
            return self.blocks(element) if self.depth < 12 else []
        finally:
            self.part, self.fields = saved
            self.depth -= 1

    def blocks(self, parent):
        out = []
        for element in parent:
            self.block(element, out)
        gather(out, self.report)
        return out

    def block(self, element, out):
        tag = element.tag
        if tag == W + 'p':
            self.add_paragraph(element, out)
        elif tag == W + 'tbl':
            self.end_open_paragraph(out)
            table = self.table(element)
            if table is not None:
                out.append(table)
        elif tag == W + 'sdt':
            content = element.find(W + 'sdtContent')
            if content is not None:
                gallery = element.find(f'{W}sdtPr/{W}docPartObj/{W}docPartGallery')
                kind = gallery.get(VAL) if gallery is not None else ''
                tag_element = element.find(f'{W}sdtPr/{W}tag')
                before = len(out)
                for child in content:
                    self.block(child, out)
                if tag_element is not None and (
                        tag_element.get(VAL) or '').startswith('MENDELEY_BIBLIOGRAPHY'):
                    for block in out[before:]:
                        if isinstance(block, Para):
                            block.field = 'BIB'
                if kind == 'Table of Contents':
                    inside = [b for b in out[before:] if isinstance(b, Para)]
                    first = next((i for i, b in enumerate(inside) if b.field == 'TOC'), None)
                    # Some files keep other text in there too
                    for block in inside[:first] if first else ():
                        if not block.field and len(plain(block.kids)) < 80:
                            block.field = 'TOC-title'
        elif tag in (W + 'ins', W + 'moveTo'):
            self.tracked += 1
            for child in element:
                self.block(child, out)
        elif tag in (W + 'del', W + 'moveFrom'):
            self.tracked += 1
        elif tag in (W + 'customXml', W + 'smartTag'):
            for child in element:
                self.block(child, out)
        elif tag in (M + 'oMathPara', M + 'oMath'):
            kids = self.equation(element)
            out.append(Para(kids=kids, props=self.styles.paragraph({}), base={}))
        elif tag == MC + 'AlternateContent':
            chosen = self.alternative(element)
            for child in chosen if chosen is not None else ():
                self.block(child, out)
        elif tag == W + 'altChunk':
            self.report.add('object')
        elif tag == W + 'commentRangeStart':
            kids = []
            self._emit_comment(element.get(W + 'id'), kids)
            if kids:
                if out and isinstance(out[-1], Para) and out[-1].joins:
                    out[-1].kids.extend(kids)
                else:
                    out.append(Para(kids=kids, props={}, base={}))

    @staticmethod
    def end_open_paragraph(out):
        if out and isinstance(out[-1], Para):
            out[-1].joins = False

    def add_paragraph(self, element, out):
        own = paragraph_props(element.find(W + 'pPr'))
        props = self.styles.paragraph(own)
        style = props['pstyle']
        base = self.styles.run({}, style)
        paragraph = Para(kids=[], props=props, base=base)
        self.number(paragraph, own)
        kids = []
        started = self.open_kind()
        for child in element:
            self.inline(child, kids, paragraph)
        ended = self.open_kind()
        self.flush_fields(kids)
        paragraph.kids = self.old_hindi(merge(kids))
        if started or ended:
            paragraph.field = started or ended
        elif paragraph.field:
            # A whole list in one paragraph. With other text beside it, the
            # list stays as text too, or that text would be lost.
            result = [id(kid) for kid in paragraph.extra['result']]
            if visible(Para(kids=[kid for kid in kids if id(kid) not in result])):
                paragraph.field = None
        ppr = element.find(W + 'pPr')
        previous = out[-1] if out and isinstance(out[-1], Para) else None
        if previous is not None and previous.joins:
            # Its paragraph mark was deleted: one paragraph since then
            previous.kids = merge(previous.kids + paragraph.kids)
            previous.joins = False
            paragraph = previous
        else:
            out.append(paragraph)
        if ppr is not None:
            mark = ppr.find(W + 'rPr')
            if mark is not None:
                if mark.find(W + 'del') is not None or \
                        mark.find(W + 'moveFrom') is not None:
                    self.tracked += 1
                    paragraph.joins = True
                elif mark.find(W + 'ins') is not None or \
                        mark.find(W + 'moveTo') is not None:
                    self.tracked += 1
            section = ppr.find(W + 'sectPr')
            if section is not None:
                paragraph.joins = False
                out.append(Section(props=section))

    def old_hindi(self, kids):
        """Text in fonts that draw Hindi in the places of Latin letters."""
        for node in kids:
            if getattr(node, 'kids', None):
                self.old_hindi(node.kids)
            if not isinstance(node, Text):
                continue
            font = node.fmt.get('font') or ''
            if not LEGACY_HINDI.search(font) or not re.search(r'[A-Za-z]', node.text):
                continue
            if KRUTI_DEV.search(font):
                node.text = to_unicode(node.text)
                node.fmt = dict(node.fmt, font='')
                self.report.add('legacy-hindi')
            else:
                self.report.add('legacy-font', font)
        return kids

    def number(self, paragraph, own):
        props = paragraph.props
        number = props.get('num')
        if not number or number == '0':
            return
        level = props.get('ilvl')
        if 'num' not in own and level is None:
            # The style names a list; the list says which level the style is
            entry = self.numbering.numbers.get(number)
            for index, item in (entry[1] if entry else {}).items():
                if item.style == props['pstyle']:
                    level = index
        level = min(max(level or 0, 0), 8)
        found = self.numbering.level(number, level)
        if found is None:
            return
        counters = self.numbering.advance(number, level)
        paragraph.number = {
            'num': number, 'level': level, 'counters': counters,
            'format': found.format, 'text': found.text, 'font': found.font,
            'label': self.numbering.label(number, level, counters),
            'left': found.left, 'hanging': found.hanging, 'suffix': found.suffix,
            'abstract': self.numbering.numbers[number][0],
        }
        style_indent = self.styles.paragraph(
            {'pstyle': props['pstyle']}).get('left')
        if 'left' not in own and found.left is not None and (
                style_indent is None or 'num' in own):
            props['left'] = found.left
        if 'hanging' not in own and 'first' not in own and found.hanging is not None:
            props['hanging'] = found.hanging
            props['first'] = 0

    # -- fields -----------------------------------------------------------

    def open_kind(self):
        for field in self.fields:
            if field['state'] == 'result' and field['kind'] in fields.SPANNING:
                return field['kind']
        return None

    def flush_fields(self, kids):
        """A field that goes on in the next paragraph keeps this one's text."""
        for field in self.fields:
            if field['state'] == 'result' and field['kids']:
                kids.extend(field['kids'])
                field['kids'] = []
                field['split'] = True

    def target(self, kids):
        """Where new inline nodes go: into the innermost open field."""
        if self.fields:
            field = self.fields[-1]
            return field['kids'] if field['state'] == 'result' else field['code']
        return kids

    def field_char(self, element, kids, paragraph):
        kind = element.get(W + 'fldCharType')
        if kind == 'begin':
            data = element.find(W + 'fldData')
            self.fields.append({
                'state': 'code', 'code': [], 'instr': '', 'kids': [],
                'kind': '', 'data': data.text if data is not None else '',
                'form': element.find(W + 'ffData'),
            })
        elif kind == 'separate' and self.fields:
            field = self.fields[-1]
            if field['state'] == 'code':
                field['instr'] = field['instr'] or ''
                field['kind'] = fields.kind_of(field['instr'])
                field['state'] = 'result'
        elif kind == 'end' and self.fields:
            field = self.fields.pop()
            if field['state'] == 'code':
                field['kind'] = fields.kind_of(field['instr'])
            made = self.make_field(field, paragraph)
            outer = self.target(kids)
            outer.extend(made)
            if self.fields and self.fields[-1]['state'] == 'code':
                self.fields[-1]['instr'] += plain(made)

    def make_field(self, field, paragraph):
        return fields.make(self, field, paragraph)

    # -- inline -----------------------------------------------------------

    def inline(self, element, kids, paragraph):
        tag = element.tag
        if tag == W + 'r':
            self.run(element, kids, paragraph)
        elif tag in (W + 'ins', W + 'moveTo'):
            self.tracked += 1
            for child in element:
                self.inline(child, kids, paragraph)
        elif tag in (W + 'del', W + 'moveFrom'):
            self.tracked += 1
            self.deleted_fields(element, kids, paragraph)
        elif tag == W + 'hyperlink':
            self.hyperlink(element, kids, paragraph)
        elif tag == W + 'fldSimple':
            inner = []
            saved, self.fields = self.fields, []
            for child in element:
                self.inline(child, inner, paragraph)
            self.fields = saved
            code = element.get(W + 'instr') or ''
            self.target(kids).extend(self.make_field({
                'instr': code, 'kind': fields.kind_of(code), 'kids': inner,
                'data': '', 'form': None}, paragraph))
        elif tag == W + 'sdt':
            content = element.find(W + 'sdtContent')
            tag_element = element.find(f'{W}sdtPr/{W}tag')
            tag_text = tag_element.get(VAL) or '' if tag_element is not None else ''
            if tag_text.startswith('MENDELEY_CITATION'):
                inner = []
                for child in content if content is not None else ():
                    self.inline(child, inner, paragraph)
                self.target(kids).extend(fields.mendeley_citation(self, tag_text, inner))
                return
            for child in content if content is not None else ():
                self.inline(child, kids, paragraph)
        elif tag in (W + 'smartTag', W + 'customXml', W + 'bdo', W + 'dir'):
            for child in element:
                self.inline(child, kids, paragraph)
        elif tag == W + 'bookmarkStart':
            name = element.get(W + 'name')
            if name and name != '_GoBack':
                kids.append(Mark(name=name))
        elif tag in (M + 'oMath', M + 'oMathPara'):
            self.target(kids).extend(self.equation(element))
        elif tag == MC + 'AlternateContent':
            chosen = self.alternative(element)
            for child in chosen if chosen is not None else ():
                self.inline(child, kids, paragraph)
        elif tag == W + 'commentRangeStart':
            self._emit_comment(element.get(W + 'id'), kids)

    def _emit_comment(self, identifier, target):
        if identifier is None or identifier in self.emitted_comments:
            return
        remark = self.comments.get(identifier)
        if remark is not None and remark.text:
            self.emitted_comments.add(identifier)
            target.append(remark)

    def deleted_fields(self, element, kids, paragraph):
        """Deleted text is gone, but a field that ends in it still ends."""
        for child in element.iter(W + 'fldChar'):
            self.field_char(child, kids, paragraph)

    def alternative(self, element):
        for choice in element.findall(MC + 'Choice'):
            wanted = (choice.get('Requires') or '').split()
            if wanted and all(name in UNDERSTOOD for name in wanted):
                return choice
        fallback = element.find(MC + 'Fallback')
        if fallback is not None and len(fallback):
            return fallback
        return element.find(MC + 'Choice')

    def hyperlink(self, element, kids, paragraph):
        inner = []
        if self.fields:
            # Fields may start before the link and end in it
            for child in element:
                self.inline(child, kids, paragraph)
            return
        for child in element:
            self.inline(child, inner, paragraph)
        self.flush_fields(inner)
        url = None
        relation = self.relationship(element.get(R_ID))
        anchor = element.get(W + 'anchor')
        if relation is not None and relation.external:
            url = relation.target
            if anchor and '#' not in url:
                url += '#' + anchor
            anchor = None
        self.target(kids).append(Link(url=url, anchor=anchor, kids=merge(inner)))

    def run(self, element, kids, paragraph):
        style = paragraph.props['pstyle']
        own = run_props(element.find(W + 'rPr'))
        fmt = self.styles.run(own, style)
        rpr = element.find(W + 'rPr')
        hidden = fmt.get('hidden')
        if rpr is not None and rpr.find(W + 'webHidden') is not None:
            hidden = False
        for child in element:
            self.run_child(child, kids, paragraph, fmt, hidden)

    def run_child(self, child, kids, paragraph, fmt, hidden):
        tag = child.tag
        name = local_name(child)
        if tag == W + 'fldChar':
            self.field_char(child, kids, paragraph)
            return
        if tag == W + 'instrText':
            if self.fields and self.fields[-1]['state'] == 'code':
                self.fields[-1]['instr'] += child.text or ''
            return
        if hidden:
            if tag == W + 't' and (child.text or '').strip():
                self.report.add('hidden')
            return
        where = self.target(kids)
        if self.fields and self.fields[-1]['state'] == 'code' and tag != W + 't':
            if tag not in (W + 'drawing', W + 'pict', W + 'object'):
                return
        if tag == W + 't':
            text = child.text or ''
            if self.fields and self.fields[-1]['state'] == 'code':
                self.fields[-1]['instr'] += text
                return
            if text:
                where.append(Text(text=self.decode(text, fmt), fmt=fmt))
        elif tag == W + 'tab':
            where.append(Tab(kind='tab'))
        elif tag == W + 'ptab':
            where.append(Tab(kind=child.get(W + 'alignment') or 'tab'))
        elif tag in (W + 'br', W + 'cr'):
            kind = child.get(W + 'type') or 'line'
            where.append(Break(kind=kind if kind in ('page', 'column') else 'line'))
        elif tag == W + 'noBreakHyphen':
            where.append(Text(text='\u2011', fmt=fmt))
        elif tag == W + 'softHyphen':
            where.append(Text(text='\u00ad', fmt=fmt))
        elif tag == W + 'sym':
            try:
                char = chr(int(child.get(W + 'char') or '20', 16))
            except (ValueError, OverflowError):
                return
            found = from_symbol_font(child.get(W + 'font'), char) or char
            if found == '\ufffd':
                self.report.add('unknown-char')
                return
            where.append(Text(text=found, fmt=fmt))
        elif tag in (W + 'footnoteReference', W + 'endnoteReference'):
            kind = name[:-len('Reference')]
            entry = self.notes[kind].get(child.get(W + 'id'))
            if entry is None or self.in_note:
                return
            self.in_note = True
            blocks = self.story(*entry)
            self.in_note = False
            where.append(Note(blocks=blocks, kind=kind))
            self.report.count(kind + 's')
        elif tag == W + 'commentReference':
            self._emit_comment(child.get(W + 'id'), where)
        elif tag in (W + 'drawing', W + 'pict', W + 'object'):
            where.extend(self.drawings.read(child, paragraph))
        elif tag == MC + 'AlternateContent':
            chosen = self.alternative(child)
            for item in chosen if chosen is not None else ():
                self.run_child(item, kids, paragraph, fmt, hidden)
        elif tag == W + 'ruby':
            base = child.find(W + 'rubyBase')
            for item in base if base is not None else ():
                self.inline(item, kids, paragraph)
            # How a word is read, small above it in Word, follows in brackets
            reading = child.find(W + 'rt')
            if reading is not None and ''.join(t.text or '' for t in reading.iter(W + 't')).strip():
                where.append(Text(text=' (', fmt={}))
                for item in reading:
                    self.inline(item, kids, paragraph)
                where.append(Text(text=')', fmt={}))
        elif tag == W + 'pgNum':
            where.append(Auto(kind='page'))
        elif tag in (M + 'oMath', M + 'oMathPara'):
            where.extend(self.equation(child))
        elif tag == W + 'contentPart':
            self.report.add('shape')

    def decode(self, text, fmt):
        """Symbol fonts keep their characters at other places."""
        font = fmt.get('font') or ''
        if LEGACY_HINDI.search(font):
            # Their letters are in the places of Latin ones, for old_hindi
            return re.sub('[\uf020-\uf0ff]', lambda m: bytes(
                [ord(m.group()) - 0xF000]).decode('cp1252', 'ignore'), text)
        known = font.lower() in SYMBOL_FONTS
        if not known and not any('\uf000' <= c <= '\uf0ff' for c in text):
            return text
        out = []
        for char in text:
            found = from_symbol_font(font, char)
            if found == '\ufffd':
                self.report.add('unknown-char')
                continue
            out.append(found if found is not None else char)
        return ''.join(out)

    # -- equations --------------------------------------------------------

    def equation(self, element):
        """One node per equation; a paragraph of its own is displayed."""
        if element.tag == M + 'oMathPara':
            found = []
            for item in element.iter(M + 'oMath'):
                found.extend(self.equation(item))
            for node in found:
                node.display = True
            return found
        marks = [Mark(name=b.get(W + 'name'))
                 for b in element.iter(W + 'bookmarkStart') if b.get(W + 'name')]
        latex = self.omml.convert(element)
        if not latex:
            return marks
        self.report.count('equations')
        return marks + [Eq(latex=latex, display=False, plain=eq_plain(element))]

    # -- tables -----------------------------------------------------------

    def table(self, element):
        self.depth += 1
        try:
            if self.depth > MAX_TABLE_DEPTH + 6:
                return None
            return self._table(element)
        finally:
            self.depth -= 1

    def _table(self, element):
        props = element.find(W + 'tblPr')
        style = None
        align = None
        width = None
        indent = 0
        look = {}
        floating = False
        borders = {}
        if props is not None:
            for child in props:
                name = local_name(child)
                if name == 'tblStyle':
                    style = child.get(VAL)
                elif name == 'jc':
                    align = {'start': 'left', 'end': 'right'}.get(
                        child.get(VAL), child.get(VAL))
                elif name == 'tblW':
                    width = (child.get(W + 'type') or 'dxa', child.get(W + 'w'))
                elif name == 'tblInd':
                    indent = measure(child.get(W + 'w'), 0)
                elif name == 'tblLook':
                    look = table_look(child)
                elif name == 'tblpPr':
                    floating = True
                elif name == 'tblBorders':
                    borders = read_borders(child)
        shape = TableStyle(self.styles, style or self.styles.default_table)
        borders = {**shape.borders, **borders}
        grid = [measure(col.get(W + 'w'), 0)
                for col in element.findall(f'{W}tblGrid/{W}gridCol')]
        rows = []
        for item in self.unwrap(element, W + 'tr'):
            row = self.row(item, borders)
            if row is not None:
                rows.append(row)
        if not rows:
            return None
        self.report.count('tables')
        table = Table(rows=rows, grid=grid, align=align, width=width,
                      style=shape, indent=indent, look=look, floating=floating)
        shape.apply(table)
        return table

    def unwrap(self, parent, tag):
        for child in parent:
            if child.tag == tag:
                yield child
            elif child.tag in (W + 'sdt', W + 'sdtContent', W + 'customXml',
                               W + 'ins', W + 'moveTo'):
                yield from self.unwrap(child, tag)

    def row(self, element, table_borders):
        props = element.find(W + 'trPr')
        header = False
        before = after = 0
        height = None
        if props is not None:
            if props.find(W + 'del') is not None or \
                    props.find(W + 'moveFrom') is not None:
                self.tracked += 1
                return None
            if props.find(W + 'ins') is not None or \
                    props.find(W + 'moveTo') is not None:
                self.tracked += 1
            header = bool(on(props.find(W + 'tblHeader')))
            for name in ('gridBefore', 'gridAfter'):
                child = props.find(W + name)
                if child is not None:
                    value = min(max(integer(child.get(VAL), 0), 0), 60)
                    if name == 'gridBefore':
                        before = value
                    else:
                        after = value
            size = props.find(W + 'trHeight')
            if size is not None:
                height = measure(size.get(VAL))
        special = element.find(f'{W}tblPrEx/{W}tblBorders')
        if special is not None:
            table_borders = {**table_borders, **read_borders(special)}
        cells = []
        for item in self.unwrap(element, W + 'tc'):
            cells.append(self.cell(item, table_borders))
        return Row(cells=cells, header=header, before=before, after=after,
                   height=height)

    def cell(self, element, table_borders):
        props = element.find(W + 'tcPr')
        cell = Cell(blocks=[], span=1, merge=None, borders={}, fill=None,
                    valign='top', width=None, vertical=False)
        cell.borders = {'table': table_borders}
        if props is not None:
            for child in props:
                name = local_name(child)
                value = child.get(VAL)
                if name == 'gridSpan':
                    cell.span = min(max(integer(value, 1), 1), 200)
                elif name == 'vMerge':
                    cell.merge = 'start' if value == 'restart' else 'more'
                elif name == 'hMerge':
                    cell.borders['hmerge'] = 'start' if value == 'restart' else 'more'
                elif name == 'tcBorders':
                    cell.borders.update(read_borders(child))
                elif name == 'shd':
                    fill = (child.get(W + 'fill') or '').upper()
                    if re.fullmatch(r'[0-9A-F]{6}', fill):
                        cell.fill = fill if fill != 'FFFFFF' else ''
                elif name == 'vAlign':
                    cell.valign = value or 'top'
                elif name == 'tcW':
                    if (child.get(W + 'type') or 'dxa') == 'dxa':
                        cell.width = measure(child.get(W + 'w'))
                elif name == 'textDirection':
                    cell.vertical = (value or '').startswith(('btLr', 'tbRl'))
        cell.blocks = self.blocks(element)
        return cell


def table_look(element):
    names = ('firstRow', 'lastRow', 'firstColumn', 'lastColumn', 'noHBand', 'noVBand')
    look = {}
    for name in names:
        value = element.get(W + name)
        if value is not None:
            look[name] = value in ('1', 'true', 'on')
    if not look:
        try:
            bits = int(element.get(VAL) or '04A0', 16)
        except ValueError:
            bits = 0x04A0
        look = {'firstRow': bool(bits & 0x20), 'lastRow': bool(bits & 0x40),
                'firstColumn': bool(bits & 0x80), 'lastColumn': bool(bits & 0x100),
                'noHBand': bool(bits & 0x200), 'noVBand': bool(bits & 0x400)}
    return look


def read_borders(element):
    """{'top': 0 none, 1 line, 2 double or thick}"""
    found = {}
    for side in element if element is not None else ():
        name = {'start': 'left', 'end': 'right'}.get(local_name(side), local_name(side))
        kind = side.get(VAL) or 'none'
        size = integer(side.get(W + 'sz'), 4)
        if (side.get(W + 'color') or '').upper() == 'FFFFFF':
            kind = 'none'
        if kind in ('none', 'nil'):
            found[name] = 0
        else:
            found[name] = 2 if kind == 'double' or size >= 18 else 1
    return found


class TableStyle:
    """Borders, fills and bold rows that come from the table's style."""

    def __init__(self, styles, style_id):
        self.borders = {}
        self.parts = {}
        self.whole = {}
        for style in styles.chain(style_id):
            if style.table is None:
                continue
            found = style.table.find(f'{W}tblPr/{W}tblBorders')
            self.borders.update(read_borders(found))
            self.read_part('whole', style.table)
            for part in style.table.findall(W + 'tblStylePr'):
                self.read_part(part.get(W + 'type'), part)

    def read_part(self, name, element):
        part = self.parts.setdefault(name, {'run': {}, 'borders': {}})
        part['run'].update(run_props(element.find(W + 'rPr')))
        cell = element.find(W + 'tcPr')
        if cell is not None:
            shade = cell.find(W + 'shd')
            if shade is not None:
                fill = (shade.get(W + 'fill') or '').upper()
                if re.fullmatch(r'[0-9A-F]{6}', fill):
                    part['fill'] = '' if fill == 'FFFFFF' else fill
            part['borders'].update(read_borders(cell.find(W + 'tcBorders')))

    def apply(self, table):
        look = table.look or {}
        last = len(table.rows) - 1
        for index, row in enumerate(table.rows):
            for place, cell in enumerate(row.cells):
                names = ['whole']
                first = index == 0 and look.get('firstRow')
                body = index - (1 if look.get('firstRow') else 0)
                if not look.get('noHBand', True) and not first and body >= 0:
                    names.append('band1Horz' if body % 2 == 0 else 'band2Horz')
                if place == 0 and look.get('firstColumn'):
                    names.append('firstCol')
                if place == len(row.cells) - 1 and look.get('lastColumn'):
                    names.append('lastCol')
                if index == last and look.get('lastRow') and last:
                    names.append('lastRow')
                if first:
                    names.append('firstRow')
                self.apply_cell(cell, [self.parts[n] for n in names if n in self.parts])

    @staticmethod
    def apply_cell(cell, parts):
        run = {}
        borders = {}
        fill = None
        for part in parts:
            run.update(part['run'])
            borders.update(part['borders'])
            fill = part.get('fill', fill)
        if cell.fill is None and fill:
            cell.fill = fill
        for side, value in borders.items():
            cell.borders.setdefault('style', {})[side] = value
        bold = run.get('b')
        color = run.get('color')
        if not bold and not color:
            return
        for block in cell.blocks:
            if not isinstance(block, Para):
                continue
            for node in walk(block.kids):
                if isinstance(node, Text):
                    fmt = node.fmt
                    changed = dict(fmt)
                    if bold and 'b' not in fmt:
                        changed['b'] = True
                    if color and not fmt.get('color'):
                        changed['color'] = color
                    node.fmt = changed


SAME = ('b', 'i', 'u', 'strike', 'sc', 'caps', 'vert', 'color', 'hl', 'shd',
        'size', 'font', 'raise')


def same_format(one, two):
    return one is two or all(
        (one.get(key) or None) == (two.get(key) or None) for key in SAME)


def merge(kids):
    """Joins neighbouring runs that look the same: Word splits them freely."""
    out = []
    for node in kids:
        if isinstance(node, Text):
            if not node.text:
                continue
            previous = out[-1] if out else None
            if isinstance(previous, Text) and same_format(previous.fmt, node.fmt):
                out[-1] = Text(text=previous.text + node.text, fmt=previous.fmt)
                continue
        out.append(node)
    return out


__all__ = ['Reader', 'merge', 'Box', 'Seq', 'LEGACY_HINDI']
