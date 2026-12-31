"""Finds what the paragraphs of a document are: headings, captions, lists."""

import re
from collections import Counter

from .model import (Break, Chart, Drawing, Eq, Mark, Missing, Node, Note, Para,
                    Pic, Remark, Section, Seq, Tab, Table, Text, plain, walk)
from .styles import MONO

PICTURES = (Pic, Missing, Drawing, Chart)


class Toc(Node):
    __slots__ = ('kind', 'title', 'block')


class Biblio(Node):
    __slots__ = ('title',)


class Heading(Node):
    __slots__ = ('para', 'level', 'kids', 'number', 'typed', 'appendix',
                 'marks', 'label', 'chapter', 'after')


class Caption(Node):
    __slots__ = ('kind', 'word', 'number', 'kids', 'para', 'marks', 'after')


class Float(Node):
    __slots__ = ('kind', 'content', 'caption', 'above', 'label')


class ListBlock(Node):
    __slots__ = ('items', 'kind', 'shape', 'text', 'level', 'start', 'left',
                 'abstract', 'num')


class Item(Node):
    __slots__ = ('blocks', 'label', 'counters', 'marks', 'target')


class Code(Node):
    __slots__ = ('lines', 'remarks')


class References(Node):
    """A typed list of references: [(number, kids, marks)]"""
    __slots__ = ('entries', 'title')


class Display(Node):
    """Equations on lines of their own; `number` as printed in Word."""
    __slots__ = ('rows', 'number', 'marks', 'label', 'tag', 'props', 'remarks')


class Title(Node):
    __slots__ = ('title', 'subtitle', 'authors', 'date')


# -------------------------------------------------------------- questions

def visible(para):
    """Whether a paragraph shows anything."""
    for node in walk(para.kids):
        if isinstance(node, Text):
            if node.text.strip('\u200b\u00a0 \t\ufeff'):
                return True
        elif not isinstance(node, (Mark, Tab, Break, Remark)):
            if getattr(node, 'kids', None) is None:
                return True
    return False


def has(para, kinds):
    return any(isinstance(node, kinds) for node in walk(para.kids))


def only_pictures(para):
    """Pictures with at most a stray character beside them."""
    return has(para, PICTURES) and len(plain(para.kids).strip()) <= 2 and \
        not has(para, (Eq, Note))


def names_of(styles, para):
    return styles.names((para.props or {}).get('pstyle'))


def heading_level(styles, para):
    for name in names_of(styles, para):
        match = re.fullmatch(r'heading ([1-9])(?: char)?', name)
        if match:
            return int(match.group(1))
        if name in ('normal', 'body text', 'list paragraph'):
            break
    outline = (para.props or {}).get('outline')
    if outline is not None and 0 <= outline <= 8:
        text = plain(para.kids).strip()
        if len(text) < 250:
            return outline + 1
    return None


NUMBER = r'(?:\d+(?:[.\-–]\d+)*|[IVXLC]+|[A-Z](?:[.\-–]?\d+)*)'
TYPED = re.compile(
    r'\s*(?:(chapter|unit|appendix|annexure|अध्याय)\s*[-–:]?\s*)?'
    r'((?:\d+(?:\.\d+)*)|[IVXLC]+|[A-Z](?:\.\d+)*)\s*([.):\-–—]*)\s*', re.I)
CHAPTER = re.compile(r'\s*(chapter|अध्याय)\s*[-–:]?\s*(\d+|[IVXLC]+|[a-z]+)\s*[-–:.]*\s*$', re.I)
CAPTION_WORD = re.compile(
    r'\s*(figures?|figs?\.?|tables?|tab\.?|charts?|graphs?|schemes?|plates?|'
    r'images?|photos?|photographs?|pictures?|maps?|diagrams?|illustrations?|exhibits?|'
    r'चित्र|आकृति|तालिका|सारणी)\s*(?:(?:no|संख्या|क्रमांक)\.?\s*)?[-–]?\s*'
    r'(' + NUMBER + r')?\s*(?=[^\w]|$)\s*([:.)\-–—]*)\s*', re.I)
TABLE_WORDS = ('tab', 'तालिका', 'सारणी')
VERBS = re.compile(
    r'(?:shows?|illustrates?|presents?|depicts?|gives?|is|are|was|were|has|have|lists?|'
    r'compares?|describes?|contains?|summari[sz]es?|below|above|and|in|represents?|'
    r'provides?|demonstrates?|indicates?|displays?|can|will|plots?|reports?)\b')


def strip_front(kids, count):
    """Removes the first `count` characters; bookmarks stay."""
    out = []
    left = count
    for node in kids:
        if left <= 0:
            out.append(node)
            continue
        if isinstance(node, Mark):
            out.append(node)
        elif isinstance(node, Text):
            if len(node.text) <= left:
                left -= len(node.text)
            else:
                out.append(Text(text=node.text[left:], fmt=node.fmt))
                left = 0
        elif isinstance(node, (Tab, Break)):
            left -= 1
        elif getattr(node, 'kids', None) is not None:
            size = len(plain([node]))
            if size <= left:
                left -= size
                out += [n for n in walk(node.kids) if isinstance(n, Mark)]
            else:
                node.kids = strip_front(node.kids, left)
                left = 0
                out.append(node)
        else:
            out.append(node)
    return out


def letters(text):
    """A text without spaces, marks and capitals, to compare two of them."""
    return re.sub(r'[\W_]+', '', text).lower()


def trim(kids):
    """Without empty text and breaks at both ends."""
    kids = list(kids)
    while kids and (isinstance(kids[0], (Tab,)) or
                    isinstance(kids[0], Break) and kids[0].kind == 'line' or
                    isinstance(kids[0], Text) and not kids[0].text.strip()):
        kids.pop(0)
    while kids and (isinstance(kids[-1], (Tab,)) or
                    isinstance(kids[-1], Break) and kids[-1].kind == 'line' or
                    isinstance(kids[-1], Text) and not kids[-1].text.strip()):
        kids.pop()
    return kids


def caption_of(styles, para, near_object):
    """A Caption when the paragraph is one, else None."""
    if not isinstance(para, Para) or para.number and para.number['format'] != 'none' \
            and not para.number['label']:
        return None
    text = plain(para.kids)
    if not text.strip() or len(text) > 1500:
        return None
    styled = 'caption' in names_of(styles, para)[:3]
    counted = [n for n in walk(para.kids) if isinstance(n, Seq)]
    match = CAPTION_WORD.match(text)
    if match is None:
        return None
    word, number, mark = match.groups()
    rest = text[match.end():]
    if not styled and not counted:
        if not near_object or number is None or len(text) > 600:
            return None
        if VERBS.match(rest) or not mark and rest[:1].islower():
            return None
    if number is None and not counted and not styled:
        return None
    kind = 'table' if word.lower().startswith(TABLE_WORDS) else 'figure'
    marks = [n.name for n in walk(para.kids) if isinstance(n, Mark)]
    kids = trim(strip_front(para.kids, match.end()))
    return Caption(kind=kind, word=word, number=normal_number(number), kids=kids,
                   para=para, marks=marks, after=mark[:1])


def normal_number(number):
    return re.sub(r'[-–]', '.', number).strip('.') if number else None


ROMAN = {'I': 1, 'V': 5, 'X': 10, 'L': 50, 'C': 100}


def roman_value(text):
    total = 0
    for index, char in enumerate(text):
        value = ROMAN.get(char, 0)
        after = ROMAN.get(text[index + 1:index + 2], 0)
        total += -value if value < after else value
    return total


# --------------------------------------------------------------- building

class Structure:
    def __init__(self, blocks, styles, report, has_sources=False):
        self.styles = styles
        # Whether the citation manager's entries are known
        self.has_sources = has_sources
        self.report = report
        self.blocks = blocks
        self.look()

    # -- the look of the running text ----------------------------------------

    def look(self):
        """The most common size, font, alignment and spacing of the text."""
        sizes, fonts, aligns, firsts, gaps, lines = (Counter() for _ in range(6))
        self.characters = 0
        for para in self.paragraphs(self.blocks):
            count = 0
            for node in walk(para.kids):
                if isinstance(node, Text):
                    size = len(node.text)
                    count += size
                    sizes[node.fmt.get('size') or 10] += size
                    font = node.fmt.get('font') or ''
                    if font:
                        fonts[font] += size
            self.characters += count
            if count < 60 or para.number:
                continue
            props = para.props
            aligns[props.get('align') or 'left'] += count
            firsts[min(max(props.get('first') or 0, 0), 1200) // 20 * 20] += count
            gaps[(props.get('after') or 0) + (props.get('before') or 0)] += count
            if props.get('lineRule', 'auto') == 'auto':
                lines[round((props.get('line') or 240) / 240, 2)] += count
        self.size = sizes.most_common(1)[0][0] if sizes else 11
        self.font = fonts.most_common(1)[0][0] if fonts else ''
        self.fonts = fonts
        self.align = aligns.most_common(1)[0][0] if aligns else 'left'
        self.first = firsts.most_common(1)[0][0] if firsts else 0
        self.gap = gaps.most_common(1)[0][0] if gaps else 0
        self.line = lines.most_common(1)[0][0] if lines else 1

    def paragraphs(self, blocks, depth=0):
        for block in blocks:
            if isinstance(block, Para):
                yield block
            elif isinstance(block, Table) and depth < 6:
                for row in block.rows:
                    for cell in row.cells:
                        yield from self.paragraphs(cell.blocks, depth + 1)

    # -- steps -----------------------------------------------------------------

    def build(self):
        blocks = self.blocks
        blocks = self.lists_of_contents(blocks)
        blocks = self.bibliography(blocks)
        blocks = self.split_pictures(blocks)
        blocks = self.equations(blocks)
        blocks = self.headings(blocks)
        blocks = self.title(blocks)
        blocks = self.captions(blocks)
        blocks = self.typed_references(blocks)
        blocks = self.code(blocks)
        blocks = self.lists(blocks)
        return blocks

    def is_stale(self, blocks):
        """Whether the contents list lines that the document doesn't have.

        LaTeX makes the list from the headings. When most lines of the list
        are no headings, as in a form that is only a list, the lines stay."""
        lines, others = [], set()
        for block in blocks:
            if not isinstance(block, Para):
                continue
            names = names_of(self.styles, block)
            text = plain(block.kids).strip()
            if block.field == 'TOC' or any(re.fullmatch(r'toc \d', n) for n in names[:2]):
                extra = (block.extra or {}).get('toc')
                if text and extra in (None, 'toc') and 'table of figures' not in names[:2]:
                    lines.append(letters(re.sub(r'[\s.…\t]*\d*$', '', text)))
            elif text and len(text) < 400:
                others.add(letters(text))
        lines = [line for line in lines if len(line) > 2]
        found = sum(line in others or any(line.endswith(o) for o in others if len(o) > 3)
                    for line in lines)
        return bool(lines) and found < len(lines) * .4

    def lists_of_contents(self, blocks):
        if self.is_stale(blocks):
            self.report.add('toc-stale')
            return [b for b in blocks if not (isinstance(b, Para) and not visible(b)
                                              and b.field == 'TOC')]
        out = []
        kind = None
        for block in blocks:
            if not isinstance(block, Para):
                kind = None if not isinstance(block, Section) else kind
                out.append(block)
                continue
            names = names_of(self.styles, block)
            line = any(re.fullmatch(r'toc \d', n) for n in names[:2])
            figures = 'table of figures' in names[:2]
            if block.field == 'TOC-title' or 'toc heading' in names[:2]:
                text = plain(block.kids).strip()
                if text:
                    out.append(Toc(kind='title', title=text, block=block))
                continue
            if block.field == 'TOC' or line or figures:
                extra = (block.extra or {}).get('toc')
                wanted = 'toc' if line else None
                if figures or extra and extra != 'toc':
                    text = plain(block.kids).lower().strip()
                    named = extra if extra and extra != 'toc' else text
                    wanted = 'lot' if named.startswith(TABLE_WORDS) else 'lof'
                elif block.field == 'TOC' and not line:
                    wanted = kind or 'toc'
                if wanted != kind:
                    out.append(Toc(kind=wanted))
                    kind = wanted
                    self.report.add('toc')
                continue
            if kind and not visible(block):
                continue
            kind = None
            out.append(block)
        return self.contents_titles(out)

    def contents_titles(self, blocks):
        """A heading right before a list of contents names that list."""
        out = []
        for block in blocks:
            if isinstance(block, Toc) and block.kind != 'title':
                place = len(out) - 1
                while place >= 0 and isinstance(out[place], Para) and \
                        not visible(out[place]) and not has(out[place], Break):
                    place -= 1
                before = out[place] if place >= 0 else None
                title = None
                if isinstance(before, Toc) and before.kind == 'title':
                    title = before.title
                elif isinstance(before, Para):
                    text = plain(before.kids).strip()
                    if re.fullmatch(r'(?:table of )?contents?|index|list of [\w ]{4,30}|'
                                    r'विषय[- ]?सूची|अनुक्रमणिका', text, re.I):
                        title = text
                if title is not None:
                    breaks = [k for k in getattr(before, 'kids', None) or ()
                              if isinstance(k, Break) and k.kind == 'page']
                    del out[place:]
                    if breaks or (getattr(before, 'props', None) or {}).get('pagebreak'):
                        out.append(Para(kids=[Break(kind='page')], props={}, base={}))
                    block.title = title
            out.append(block)
        # The style is also used for headings that no list follows
        return [b.block if isinstance(b, Toc) and b.kind == 'title' else b for b in out]

    def bibliography(self, blocks):
        out = []
        inside = False
        for block in blocks:
            if isinstance(block, Para) and block.field == 'BIB' and self.has_sources:
                if not inside:
                    title = None
                    place = len(out) - 1
                    while place >= 0 and isinstance(out[place], Para) and not visible(out[place]):
                        place -= 1
                    if place >= 0 and isinstance(out[place], Para):
                        text = plain(out[place].kids).strip()
                        bare = re.sub(r'^[\divxIVX.\s]+', '', text)
                        if REFERENCES.fullmatch(bare):
                            title = bare
                            del out[place:]
                    out.append(Biblio(title=title))
                    inside = True
                continue
            if inside and isinstance(block, Para) and not visible(block):
                continue
            inside = False
            out.append(block)
        return out

    def split_pictures(self, blocks):
        """A picture and its caption may share one paragraph."""
        out = []
        for block in blocks:
            if isinstance(block, Para) and has(block, PICTURES) and \
                    not only_pictures(block) and heading_level(self.styles, block) is None:
                kids = block.kids
                last = max((i for i, k in enumerate(kids) if isinstance(k, PICTURES)), default=None)
                if last is not None:
                    before, after = kids[:last + 1], kids[last + 1:]
                    text = plain(after)
                    if not plain(before).strip() and CAPTION_WORD.match(text) and \
                            CAPTION_WORD.match(text).group(2):
                        out.append(Para(kids=before, props=block.props, base=block.base))
                        out.append(Para(kids=trim(after), props=block.props,
                                        base=block.base, number=block.number))
                        continue
            out.append(block)
        return out

    # -- equations ---------------------------------------------------------------

    def equations(self, blocks):
        out = []
        for block in blocks:
            if isinstance(block, Para) and has(block, Eq):
                block = display_of(block) or block
            elif isinstance(block, Table):
                block = equation_table(block) or block
            if isinstance(block, list):
                out += block
            else:
                out.append(block)
        return out

    def inside(self, blocks):
        """The same steps for the text of a table's cell."""
        blocks = self.split_pictures(blocks)
        blocks = self.equations(blocks)
        if any(isinstance(b, Para) and has(b, PICTURES) for b in blocks):
            blocks = self.captions(blocks)
        return self.lists(blocks)

    # -- headings ----------------------------------------------------------------

    def headings(self, blocks):
        found = []
        out = []
        for block in blocks:
            level = None
            if isinstance(block, Para) and visible(block) and not only_pictures(block):
                level = heading_level(self.styles, block)
                if level and len(plain(block.kids)) > 400:
                    level = None
            if not level:
                out.append(block)
                continue
            heading = self.heading(block, level)
            previous = out[-1] if out else None
            index = len(out) - 1
            while index >= 0 and isinstance(out[index], Para) and not visible(out[index]):
                index -= 1
            previous = out[index] if index >= 0 else None
            if isinstance(previous, Heading) and (previous.chapter or previous.appendix) \
                    and not previous.kids and not heading.chapter and not heading.appendix \
                    and not heading.number:
                # "Chapter 1" or "Appendix A" and its title on the next line
                previous.kids = heading.kids
                previous.marks += heading.marks
                del out[index + 1:]
                continue
            out.append(heading)
            found.append(heading)
        for heading in found:
            if not heading.kids:
                heading.kids = trim(heading.para.kids)
                heading.number = None
        self.report.count('headings', len(found))
        self.found_headings = found
        return out

    def heading(self, para, level):
        kids = trim(para.kids)
        marks = [n.name for n in walk(kids) if isinstance(n, Mark)]
        number = typed = None
        chapter = appendix = False
        after = ''
        label = (para.number or {}).get('label') or ''
        if label.strip():
            match = TYPED.fullmatch(label)
            if match:
                word, number, mark = match.groups()
                after = mark[:1] if mark[:1] in ('.', ')') else ''
                chapter = bool(word) and word.lower() in ('chapter', 'अध्याय')
                appendix = bool(word) and word.lower() in ('appendix', 'annexure')
        else:
            text = plain(kids)
            alone = CHAPTER.match(text)
            match = TYPED.match(text)
            if alone:
                chapter, typed = True, True
                number = alone.group(2)
                if number.lower() in WORD_NUMBERS:
                    number = str(WORD_NUMBERS.index(number.lower()))
                kids = [k for k in kids if isinstance(k, Mark)]
                kids = []
            elif match and match.end() < len(text):
                word, value, mark = match.groups()
                roman = bool(re.fullmatch(r'[IVXLC]+|[A-Z]', value))
                gap = text[match.end() - 1:match.end()].isspace() or mark
                if word or (not roman and gap) or (roman and mark and mark[0] in '.)'):
                    number, typed = value, True
                    after = mark[:1] if mark[:1] in ('.', ')') else ''
                    chapter = bool(word) and word.lower() in ('chapter', 'अध्याय')
                    appendix = bool(word) and word.lower() in ('appendix', 'annexure')
                    kids = trim(strip_front(kids, match.end()))
            elif match and match.group(1) and match.group(1).lower() in ('appendix', 'annexure'):
                word, value, mark = match.groups()
                number, typed = value, True
                after = mark[:1] if mark[:1] in ('.', ')') else ''
                appendix = True
                kids = []
        if number and number.isdigit() and len(number) == 4:
            # A year, not a number
            number, kids = None, trim(para.kids)
        return Heading(para=para, level=level, kids=kids, number=number,
                       typed=typed, appendix=appendix, marks=marks, chapter=chapter,
                       after=after)

    # -- title ---------------------------------------------------------------------

    def title(self, blocks):
        """The Title style at the very start becomes LaTeX's own title."""
        place = 0
        while place < len(blocks) and isinstance(blocks[place], Para) and \
                not visible(blocks[place]):
            place += 1
        if place >= len(blocks) or not isinstance(blocks[place], Para):
            return blocks
        found = Title(title=[], subtitle=[], authors=[], date=[])
        index = place
        while index < len(blocks) and isinstance(blocks[index], Para):
            block = blocks[index]
            names = names_of(self.styles, block)[:3]
            if not visible(block):
                if has(block, Break):
                    break
            elif has(block, PICTURES + (Eq,)):
                break
            elif 'title' in names:
                found.title.append(trim(block.kids))
            elif not found.title:
                return blocks
            elif 'subtitle' in names:
                found.subtitle.append(trim(block.kids))
            elif any(n in ('author', 'authors', 'author name', 'affiliation', 'affiliations')
                     for n in names):
                found.authors.append(trim(block.kids))
            elif 'date' in names:
                found.date.append(trim(block.kids))
            else:
                break
            index += 1
        if not found.title:
            return blocks
        return blocks[:0] + [found] + blocks[index:]

    # -- captions --------------------------------------------------------------------

    def captions(self, blocks):
        def neighbour(index, step):
            """The nearest thing that isn't an empty paragraph."""
            skipped = 0
            index += step
            while 0 <= index < len(blocks):
                block = blocks[index]
                if isinstance(block, Para) and not visible(block) and not any(
                        isinstance(k, Break) and k.kind == 'page' for k in block.kids):
                    skipped += 1
                    if skipped > 2:
                        return None
                    index += step
                    continue
                return index
            return None

        def is_object(index, kind=None):
            if index is None:
                return False
            block = blocks[index]
            if isinstance(block, Table):
                return kind != 'figure' or table_of_pictures(block)
            return kind != 'table' and isinstance(block, Para) and only_pictures(block) or \
                kind == 'table' and isinstance(block, Para) and only_pictures(block)

        found = {}
        for index, block in enumerate(blocks):
            if isinstance(block, Para) and not only_pictures(block) and visible(block):
                near = is_object(neighbour(index, -1)) or is_object(neighbour(index, 1))
                caption = caption_of(self.styles, block, near)
                if caption is not None:
                    found[index] = caption
        # Do this document's table captions stand above or below?
        votes = Counter()
        for index, caption in found.items():
            before, after = neighbour(index, -1), neighbour(index, 1)
            a = is_object(before, caption.kind) and before not in found
            b = is_object(after, caption.kind) and after not in found
            if a != b:
                votes[caption.kind, b] += 1
        above = {
            'table': votes['table', True] >= votes['table', False],
            'figure': votes['figure', True] > votes['figure', False],
        }
        used = {}
        floats = {}
        for index, caption in found.items():
            sides = [(1, True), (-1, False)] if above[caption.kind] else [(-1, False), (1, True)]
            for step, on_top in sides:
                other = neighbour(index, step)
                if other is None or other in used or other in found or \
                        not is_object(other, caption.kind):
                    continue
                content = [other]
                if caption.kind == 'figure' and isinstance(blocks[other], Para):
                    # Several pictures may share one caption
                    while len(content) < 12:
                        more = neighbour(content[-1], step)
                        if more is None or more in found or more in used:
                            break
                        block = blocks[more]
                        if isinstance(block, Para) and only_pictures(block):
                            content.append(more)
                        elif isinstance(block, Para) and re.match(
                                r'\s*\(?[a-h]\s*[).]', plain(block.kids)) and \
                                len(plain(block.kids)) < 160 and not block.number:
                            content.append(more)
                        else:
                            break
                    while len(content) > 1 and not only_pictures(blocks[content[-1]]):
                        content.pop()
                content.sort()
                for item in range(min(content), max(content) + 1):
                    used[item] = index
                floats[index] = (content, on_top)
                break
        out = []
        for index, block in enumerate(blocks):
            if index in floats:
                content, on_top = floats[index]
                out.append(Float(kind=found[index].kind,
                                 content=[blocks[i] for i in content],
                                 caption=found[index], above=on_top))
            elif index in found:
                out.append(Float(kind=found[index].kind, content=[],
                                 caption=found[index], above=True))
            elif index not in used:
                out.append(block)
        return self.keep_place(out)

    @staticmethod
    def keep_place(blocks):
        """Without the empty paragraphs around figures and tables."""
        out = []
        for block in blocks:
            if isinstance(block, Float):
                while out and isinstance(out[-1], Para) and not visible(out[-1]) \
                        and not has(out[-1], (Break, Remark)):
                    out.pop()
            out.append(block)
        return out

    # -- a typed list of references ------------------------------------------------------

    def typed_references(self, blocks):
        """'[1] Author ...' under a heading that says References."""
        start = None
        for index, block in enumerate(blocks):
            text = None
            if isinstance(block, Heading):
                text = plain(block.kids)
            elif isinstance(block, Para) and len(plain(block.kids)) < 60:
                text = re.sub(r'^[\divxIVX.\s]+', '', plain(block.kids))
            if text and REFERENCES.fullmatch(text.strip()):
                start = index
        if start is None:
            return blocks
        entries = []
        index = start + 1
        while index < len(blocks):
            block = blocks[index]
            if isinstance(block, Para) and not visible(block):
                index += 1
                continue
            if not isinstance(block, Para) or has(block, PICTURES):
                break
            text = plain(block.kids)
            typed = re.match(r'\s*[\[(]?(\d{1,3})\s*[\]).]\s*', text)
            marks = [n.name for n in walk(block.kids) if isinstance(n, Mark)]
            if block.number and block.number['format'] == 'decimal':
                value = block.number['counters'][-1]
                kids = trim(block.kids)
            elif typed:
                value = int(typed.group(1))
                kids = trim(strip_front(block.kids, typed.end()))
            elif entries and not block.number and (
                    block.props.get('left') or 0) > 0 and len(text) < 200 and \
                    not re.match(r'\s*[A-Z][\w-]+,', text):
                entries[-1][1].extend([Text(text=' ', fmt={}), *block.kids])
                index += 1
                continue
            else:
                break
            if value != len(entries) + 1:
                break
            entries.append([value, kids, marks])
            index += 1
        if len(entries) < 2:
            return blocks
        heading = blocks[start]
        title = heading.kids if isinstance(heading, Heading) else trim(heading.kids)
        if isinstance(heading, Heading) and heading in self.found_headings:
            self.found_headings.remove(heading)
        return [*blocks[:start], References(entries=entries, title=title), *blocks[index:]]

    # -- program code ----------------------------------------------------------------------

    def code(self, blocks):
        def is_code(block):
            if not isinstance(block, Para) or block.number or has(
                    block, PICTURES + (Eq, Note)):
                return False
            words = [n for n in walk(block.kids) if isinstance(n, Text) and n.text.strip()]
            return bool(words) and all(MONO.search(n.fmt.get('font') or '') for n in words)

        out = []
        index = 0
        while index < len(blocks):
            if not is_code(blocks[index]):
                out.append(blocks[index])
                index += 1
                continue
            end = index
            last = index
            while end < len(blocks) and (is_code(blocks[end]) or isinstance(
                    blocks[end], Para) and not visible(blocks[end])
                    and not has(blocks[end], Break)):
                if is_code(blocks[end]):
                    last = end
                end += 1
            lines = []
            remarks = []
            for block in blocks[index:last + 1]:
                left = max((block.props.get('left') or 0) + (block.props.get('first') or 0), 0)
                text = plain(block.kids).replace('\t', '    ')
                lines += [' ' * min(left // 180, 24) + line for line in text.split('\n')]
                remarks.extend(n for n in walk(block.kids) if isinstance(n, Remark))
            # Long lines are prose that is set in such a font
            if len([line for line in lines if line.strip()]) < 2 or max(map(len, lines)) > 160:
                out += blocks[index:last + 1]
            else:
                out.append(Code(lines=lines, remarks=remarks))
            index = last + 1
        return out

    # -- lists --------------------------------------------------------------------------------

    def lists(self, blocks):
        out = []
        index = 0
        while index < len(blocks):
            block = blocks[index]
            if not is_item(block):
                out.append(block)
                index += 1
                continue
            end = self.list_end(blocks, index)
            made = self.make_lists(blocks[index:end])
            self.report.count('lists', sum(isinstance(b, ListBlock) for b in made))
            out += made
            index = end
        return out

    def list_end(self, blocks, start):
        """Where the list that starts here ends, what belongs to items included."""
        last = start + 1
        index = start + 1
        current = blocks[start]
        abstracts = {current.number['abstract']}
        while index < len(blocks) and index - last < 12:
            block = blocks[index]
            if is_item(block):
                between = blocks[last:index]
                # What stands between two items belongs to the first one only
                # when the second one goes on counting
                if any(not self.belongs(b, current) for b in between) and (
                        block.number['abstract'] not in abstracts or
                        block.number['format'] == 'bullet' or
                        len(between) > 6 or not self.goes_on(current, block)):
                    break
                current = block
                abstracts.add(block.number['abstract'])
                last = index + 1
            elif isinstance(block, (Heading, Section, Toc, Biblio, Title, References)):
                break
            elif isinstance(block, Para) and has(block, Break) and any(
                    isinstance(k, Break) and k.kind == 'page' for k in walk(block.kids)):
                break
            elif isinstance(block, Para) and visible(block) and \
                    not self.belongs(block, current) and not has(block, PICTURES + (Eq,)):
                break
            elif self.belongs(block, current) and (
                    not isinstance(block, Para) or visible(block)):
                last = index + 1
            index += 1
        return last

    @staticmethod
    def goes_on(one, two):
        return one.number['abstract'] == two.number['abstract'] and \
            two.number['level'] <= one.number['level'] and \
            (two.number['counters'] or [1])[-1] > 1

    @staticmethod
    def belongs(block, item):
        """An indented paragraph after an item is part of it."""
        if isinstance(block, Para):
            if not visible(block):
                return True
            left = block.props.get('left') or 0
            wanted = item.props.get('left') or 0
            return left > 0 and left >= wanted - 80 and block.props.get('align') not in (
                'center', 'right')
        return False

    def make_lists(self, blocks):
        root = []
        stack = []
        for block in blocks:
            if not is_item(block):
                if stack and stack[-1].items:
                    left = (block.props.get('left') or 0) if isinstance(block, Para) else None
                    while left is not None and visible(block) and len(stack) > 1 and \
                            left < (stack[-1].left or 0) - 80:
                        stack.pop()
                    stack[-1].items[-1].blocks.append(block)
                else:
                    root.append(block)
                continue
            number = block.number
            key = (number['abstract'], number['level'])
            left = block.props.get('left') or 0
            kind = 'itemize' if number['format'] == 'bullet' or not number['label'].strip() \
                else 'enumerate'
            places = [(s.abstract, s.level) for s in stack]
            if key in places:
                del stack[places.index(key) + 1:]
                if stack[-1].kind != kind:
                    stack.pop()
            else:
                while stack:
                    top = stack[-1]
                    if top.abstract == number['abstract']:
                        if number['level'] > top.level:
                            break
                    elif left > (top.left or 0) + 150:
                        break
                    stack.pop()
            if not stack or (stack[-1].abstract, stack[-1].level) != key:
                made = ListBlock(
                    items=[], kind=kind, shape=number['format'], text=number['text'],
                    level=number['level'], start=(number['counters'] or [1])[-1],
                    left=left, abstract=number['abstract'], num=number)
                if stack:
                    stack[-1].items[-1].blocks.append(made)
                else:
                    root.append(made)
                stack.append(made)
            first = Para(kids=block.kids, props=dict(block.props, left=0, first=0, hanging=0),
                         base=block.base)
            stack[-1].items.append(Item(
                blocks=[first], label=number['label'], counters=number['counters'],
                marks=[n.name for n in walk(block.kids) if isinstance(n, Mark)]))
        return root


REFERENCES = re.compile(
    r'(?:list of )?(?:references?|bibliography|works cited|literature cited|'
    r'references? cited|संदर्भ|सन्दर्भ|संदर्भ सूची)(?: and bibliography)?\s*:?', re.I)
WORD_NUMBERS = ('zero one two three four five six seven eight nine ten eleven '
                'twelve thirteen fourteen fifteen').split()


def is_item(block):
    return isinstance(block, Para) and block.number is not None and \
        block.number['format'] != 'none' and visible(block)


EQ_NUMBER = re.compile(
    r'[\s.…]*[(\[]?\s*((?:[A-Z]?\d+[a-z]?|[A-Z])(?:[.\-–]\d+)*[a-z]?)\s*[)\]]\s*$|'
    r'[\s.…]*[(\[]\s*((?:[A-Z]?\d+[a-z]?|[A-Z])(?:[.\-–]\d+)*[a-z]?)\s*[)\]]?\s*$')


def own_number(eq):
    """Word's '#(1)' at the end of an equation is its number."""
    latex = eq.latex
    inner = re.fullmatch(r'\\begin\{(gathered|aligned)\}(.*)\\end\{\1\}', latex, flags=re.S)
    if inner and '\\#' in latex and r'\\' not in inner.group(2):
        latex = inner.group(2)
    match = re.search(r'\s*\\#\s*(?:\\left)?\(?\s*(?:\\(?:text|mathrm)\{)?\(?([\w.\-–]+)\)?\}?'
                      r'\s*(?:\\right)?\)?\s*$', latex)
    if match:
        eq.latex = latex[:match.start()].strip().strip('&').strip()
        return match.group(1)
    return None


def display_of(para):
    """A Display when a paragraph holds only equations and maybe a number."""
    kids = [k for k in para.kids if not isinstance(k, (Mark, Remark))]
    marks = [k.name for k in walk(para.kids) if isinstance(k, Mark)]
    remarks = [k for k in walk(para.kids) if isinstance(k, Remark)]
    places = [i for i, k in enumerate(kids) if isinstance(k, Eq)]
    if not places or para.number and para.number.get('label', '').strip() and \
            para.number['format'] != 'none':
        return None
    before = plain(kids[:places[0]])
    after = plain(kids[places[-1] + 1:])
    between = [k for i, k in enumerate(kids) if places[0] < i < places[-1]
               and not isinstance(k, Eq)]
    if any(not isinstance(k, (Text, Tab, Break, Seq)) for k in
           kids[:places[0]] + kids[places[-1] + 1:]):
        return None
    if before.strip() or plain(between).strip(' \t\n,;\u00a0'):
        return None
    number = None
    tail = after.strip(' \t\n\u00a0')
    end = ''
    if tail:
        match = EQ_NUMBER.fullmatch(after)
        if match:
            number = match.group(1) or match.group(2)
        elif tail in ('.', ',', ';', ':'):
            end = tail
        else:
            return None
    rows = [[]]
    for index in range(places[0], places[-1] + 1):
        node = kids[index]
        if isinstance(node, Eq):
            if rows[-1] and (node.display or rows[-1][-1].display):
                rows.append([])
            rows[-1].append(node)
        elif isinstance(node, Break):
            rows.append([])
    rows = [row for row in rows if row]
    for row in rows:
        found = own_number(row[-1])
        number = number or found
    lines = [r' \quad '.join(eq.latex for eq in row) for row in rows]
    lines[-1] += end
    text_like = len(lines) == 1 and not any(eq.display for eq in rows[0]) and \
        number is None and len(lines[0]) < 12 and para.props.get('align') not in ('center',)
    if text_like:
        return None
    return Display(rows=lines, number=normal_number(number), marks=marks, props=para.props,
                   remarks=remarks)


def equation_table(table):
    """Many people put an equation and its number in a table without lines."""
    if len(table.rows) > 12:
        return None
    found = []
    for row in table.rows:
        equation = None
        number = None
        marks = []
        remarks = []
        for cell in row.cells:
            for block in cell.blocks:
                if not isinstance(block, Para):
                    return None
                if not visible(block):
                    continue
                marks += [k.name for k in walk(block.kids) if isinstance(k, Mark)]
                remarks += [k for k in walk(block.kids) if isinstance(k, Remark)]
                if has(block, Eq):
                    made = display_of(block)
                    if made is None and not plain(
                            [k for k in block.kids if not isinstance(k, Eq)]).strip():
                        made = Display(rows=[k.latex for k in block.kids if isinstance(k, Eq)],
                                       marks=[], props=block.props)
                    if made is None or equation is not None:
                        return None
                    equation = made
                else:
                    match = EQ_NUMBER.fullmatch(plain(block.kids))
                    if not match or number or has(block, PICTURES):
                        return None
                    number = match.group(1) or match.group(2)
        if equation is None:
            return None
        equation.number = equation.number or normal_number(number)
        equation.marks = marks
        equation.remarks = remarks
        found.append(equation)
    if not found or not any(e.number for e in found) and len(table.rows[0].cells) < 2:
        return None
    if not any(e.number for e in found):
        return None
    return found


def table_of_pictures(table):
    """A table that only holds pictures side by side."""
    cells = [cell for row in table.rows for cell in row.cells]
    pictures = words = 0
    for cell in cells:
        for block in cell.blocks:
            if isinstance(block, Para):
                pictures += has(block, PICTURES)
                words += len(plain(block.kids).strip())
            else:
                return False
    return pictures > 0 and words < 60 * max(pictures, 1)
