"""Styles, numbering and the properties of runs and paragraphs."""

import re

from .package import NS, q

W = '{' + NS['w'] + '}'
VAL = W + 'val'

MONO = re.compile(
    r'courier|consol|mono|lucida console|menlo|monaco|source code|fixedsys|'
    r'typewriter|inconsolata', re.I)
LEGACY_HINDI = re.compile(
    r'kruti|devlys|dev lys|chanakya|shusha|aps-?dv|shree-?dev|walkman|'
    r'agra|susha|akruti|marathi-|dv-?tt|amar ujala', re.I)


# The two whose letters krutidev.py knows
KRUTI_DEV = re.compile(r'kruti\s*-?dev|dev\s?lys', re.I)


def on(element):
    """Whether a switch such as <w:b/> is on; None when it is absent."""
    if element is None:
        return None
    return (element.get(VAL) or 'true') not in ('0', 'false', 'off', 'none')


def integer(value, default=None):
    try:
        return int(round(float(value)))
    except (TypeError, ValueError, OverflowError):
        return default


def measure(value, default=None):
    """Twentieths of a point; Word also writes '12pt' or '2.5cm'."""
    if value is None:
        return default
    match = re.fullmatch(r'\s*(-?[\d.]+)\s*(pt|cm|mm|in|pc|pi)?\s*', value)
    if not match:
        return default
    try:
        number = float(match.group(1))
    except ValueError:
        return default
    unit = {'pt': 20, 'cm': 566.93, 'mm': 56.693, 'in': 1440, 'pc': 240,
            'pi': 240}.get(match.group(2), 1)
    return int(round(number * unit))


SWITCHES = {'b': 'b', 'i': 'i', 'strike': 'strike', 'dstrike': 'strike',
            'smallCaps': 'sc', 'caps': 'caps', 'vanish': 'hidden',
            'rtl': 'rtl'}


def run_props(element):
    """A dictionary with only what this <w:rPr> says."""
    props = {}
    if element is None:
        return props
    for child in element:
        name = child.tag[len(W):] if child.tag.startswith(W) else ''
        if name in SWITCHES:
            props[SWITCHES[name]] = on(child)
        elif name == 'u':
            props['u'] = (child.get(VAL) or 'single') != 'none'
        elif name == 'vertAlign':
            props['vert'] = {'superscript': 'super', 'subscript': 'sub'}.get(
                child.get(VAL), '')
        elif name == 'position':
            props['raise'] = integer(child.get(VAL), 0)
        elif name == 'sz':
            size = integer(child.get(VAL))
            if size and 2 <= size <= 1000:
                props['size'] = size / 2
        elif name == 'color':
            value = (child.get(VAL) or '').upper()
            props['color'] = value if re.fullmatch(r'[0-9A-F]{6}', value) else ''
        elif name == 'highlight':
            props['hl'] = HIGHLIGHTS.get(child.get(VAL), '')
        elif name == 'shd':
            fill = (child.get(W + 'fill') or '').upper()
            props['shd'] = fill if re.fullmatch(r'[0-9A-F]{6}', fill) and \
                fill != 'FFFFFF' else ''
        elif name == 'rFonts':
            for key, attribute in (('font', 'ascii'), ('font', 'hAnsi'),
                                   ('csfont', 'cs'), ('eafont', 'eastAsia')):
                value = child.get(W + attribute)
                if value and key not in props:
                    props[key] = value
            theme = child.get(W + 'asciiTheme') or child.get(W + 'hAnsiTheme')
            if theme:
                props['font'] = '+major' if theme.startswith('major') else '+minor'
        elif name == 'rStyle':
            props['rstyle'] = child.get(VAL)
        elif name == 'lang':
            props['lang'] = child.get(VAL) or ''
    return props


HIGHLIGHTS = {
    'yellow': 'FFFF00', 'green': '00FF00', 'cyan': '00FFFF',
    'magenta': 'FF00FF', 'blue': '0000FF', 'red': 'FF0000',
    'darkBlue': '000080', 'darkCyan': '008080', 'darkGreen': '008000',
    'darkMagenta': '800080', 'darkRed': '800000', 'darkYellow': '808000',
    'darkGray': '808080', 'lightGray': 'C0C0C0', 'black': '000000',
}


def paragraph_props(element):
    props = {}
    if element is None:
        return props
    for child in element:
        name = child.tag[len(W):] if child.tag.startswith(W) else ''
        if name == 'jc':
            props['align'] = {'start': 'left', 'end': 'right',
                              'distribute': 'both'}.get(
                                  child.get(VAL), child.get(VAL) or 'left')
        elif name == 'ind':
            for key, names in (('left', ('left', 'start')),
                               ('right', ('right', 'end')),
                               ('first', ('firstLine',)),
                               ('hanging', ('hanging',))):
                for attribute in names:
                    value = measure(child.get(W + attribute))
                    if value is not None:
                        props[key] = value
            if 'hanging' in props and 'first' not in props:
                props['first'] = 0
            elif 'first' in props and 'hanging' not in props:
                props['hanging'] = 0
        elif name == 'spacing':
            for key in ('before', 'after'):
                value = measure(child.get(W + key))
                if value is not None:
                    props[key] = value
            line = measure(child.get(W + 'line'))
            if line:
                props['line'] = line
                props['lineRule'] = child.get(W + 'lineRule') or 'auto'
        elif name == 'numPr':
            level = child.find(W + 'ilvl')
            number = child.find(W + 'numId')
            if number is not None:
                props['num'] = number.get(VAL)
            if level is not None:
                props['ilvl'] = integer(level.get(VAL), 0)
        elif name == 'outlineLvl':
            props['outline'] = integer(child.get(VAL), 9)
        elif name == 'pageBreakBefore':
            props['pagebreak'] = on(child)
        elif name == 'keepNext':
            props['keepnext'] = on(child)
        elif name == 'pStyle':
            props['pstyle'] = child.get(VAL)
        elif name == 'bidi':
            props['bidi'] = on(child)
        elif name == 'contextualSpacing':
            props['contextual'] = on(child)
        elif name == 'tabs':
            props['tabs'] = [
                (measure(tab.get(W + 'pos'), 0), tab.get(VAL) or 'left',
                 tab.get(W + 'leader') or 'none')
                for tab in child if tab.tag == W + 'tab'
            ]
        elif name == 'pBdr':
            borders = {}
            for side in child:
                kind = side.get(VAL) or 'none'
                borders[side.tag[len(W):]] = kind not in ('none', 'nil')
            props['borders'] = frozenset(k for k, v in borders.items() if v)
        elif name == 'shd':
            fill = (child.get(W + 'fill') or '').upper()
            if re.fullmatch(r'[0-9A-F]{6}', fill) and fill != 'FFFFFF':
                props['fill'] = fill
        elif name == 'framePr':
            props['frame'] = True
            if child.get(W + 'dropCap') in ('drop', 'margin'):
                props['dropcap'] = True
        elif name == 'textDirection':
            pass
    return props


class Style:
    __slots__ = ('id', 'name', 'kind', 'based', 'run', 'para', 'table',
                 'default')

    def __init__(self, element):
        self.id = element.get(W + 'styleId') or ''
        name = element.find(W + 'name')
        self.name = ((name.get(VAL) if name is not None else '') or self.id).strip()
        self.kind = element.get(W + 'type') or 'paragraph'
        based = element.find(W + 'basedOn')
        self.based = based.get(VAL) if based is not None else None
        self.run = run_props(element.find(W + 'rPr'))
        self.para = paragraph_props(element.find(W + 'pPr'))
        self.table = element if self.kind == 'table' else None
        self.default = (element.get(W + 'default') or '') in ('1', 'true', 'on')


class Styles:
    def __init__(self, tree, theme=None):
        self.styles = {}
        self.default_run = {}
        self.default_para = {}
        self.default_paragraph = None
        self.default_table = None
        self.fonts = theme_fonts(theme)
        self._run_cache = {}
        self._para_cache = {}
        if tree is None:
            return
        defaults = tree.find(W + 'docDefaults')
        if defaults is not None:
            self.default_run = run_props(
                defaults.find(f'{W}rPrDefault/{W}rPr'))
            self.default_para = paragraph_props(
                defaults.find(f'{W}pPrDefault/{W}pPr'))
        for element in tree.findall(W + 'style'):
            style = Style(element)
            self.styles[style.id] = style
            if style.default and style.kind == 'paragraph':
                self.default_paragraph = style.id
            if style.default and style.kind == 'table':
                self.default_table = style.id

    def chain(self, style_id):
        """The style and those it is based on, the most basic one first."""
        found = []
        while style_id in self.styles and len(found) < 30:
            style = self.styles[style_id]
            if style in found:
                break
            found.append(style)
            style_id = style.based
        return found[::-1]

    def style_run(self, style_id):
        if style_id not in self._run_cache:
            props = {}
            for style in self.chain(style_id):
                props.update(style.run)
            self._run_cache[style_id] = props
        return self._run_cache[style_id]

    def paragraph(self, element_props):
        """All properties of a paragraph, its styles' included."""
        style_id = element_props.get('pstyle')
        if style_id not in self.styles:
            style_id = self.default_paragraph
        if style_id not in self._para_cache:
            props = dict(self.default_para)
            for style in self.chain(style_id):
                changed = dict(style.para)
                changed.pop('pstyle', None)
                merge_tabs(props, changed)
            self._para_cache[style_id] = props
        props = dict(self._para_cache[style_id])
        merge_tabs(props, element_props)
        props['pstyle'] = style_id
        return props

    def run(self, element_props, paragraph_style):
        """All properties of a run: defaults, both styles and its own."""
        props = dict(self.default_run)
        base = self.style_run(paragraph_style)
        props.update(base)
        character = element_props.get('rstyle')
        if character:
            extra = self.style_run(character)
            for key, value in extra.items():
                if key in ('b', 'i', 'caps', 'sc', 'strike') and value and \
                        base.get(key):
                    # Two styles that are both bold cancel each other
                    props[key] = False
                else:
                    props[key] = value
        props.update(element_props)
        font = props.get('font')
        if font in self.fonts:
            props['font'] = self.fonts[font]
        return props

    def name(self, style_id):
        style = self.styles.get(style_id)
        return style.name if style else ''

    def names(self, style_id):
        """Names of the style and of what it is based on, nearest first."""
        return [style.name.lower() for style in self.chain(style_id)[::-1]]


def merge_tabs(props, changed):
    old = props.get('tabs')
    props.update(changed)
    if old and changed.get('tabs'):
        gone = {pos for pos, kind, _ in changed['tabs'] if kind == 'clear'}
        props['tabs'] = sorted(
            {tab for tab in old if tab[0] not in gone}
            | {tab for tab in changed['tabs'] if tab[1] != 'clear'})


def theme_fonts(theme):
    fonts = {'+major': '', '+minor': ''}
    if theme is not None:
        for key, name in (('+major', 'majorFont'), ('+minor', 'minorFont')):
            latin = theme.find(f'.//{q("a:" + name)}/{q("a:latin")}')
            if latin is not None:
                fonts[key] = latin.get('typeface') or ''
    return fonts


# ------------------------------------------------------------- numbering

class Level:
    __slots__ = ('format', 'text', 'start', 'restart', 'left', 'hanging',
                 'style', 'legal', 'font', 'suffix')

    def __init__(self, element):
        def value(name, default=None):
            child = element.find(W + name)
            return default if child is None else child.get(VAL)

        self.format = value('numFmt', 'decimal')
        if self.format is None:
            self.format = 'decimal'
        alternate = element.find('.//' + W + 'numFmt[@' + W + 'format]')
        if alternate is not None and alternate.get(VAL) == 'custom':
            self.format = 'decimalZero'
        self.text = value('lvlText', '') or ''
        self.start = integer(value('start'), 1)
        self.restart = integer(value('lvlRestart'))
        self.style = value('pStyle')
        self.legal = on(element.find(W + 'isLgl')) or False
        self.suffix = value('suff', 'tab')
        props = paragraph_props(element.find(W + 'pPr'))
        self.left = props.get('left')
        self.hanging = props.get('hanging')
        self.font = run_props(element.find(W + 'rPr')).get('font')


class Numbering:
    """Counts as Word does, so that a list goes on with the right number."""

    def __init__(self, tree):
        self.abstract = {}
        self.numbers = {}
        self.counters = {}
        self.started = set()
        if tree is None:
            return
        links = {}
        for element in tree.findall(W + 'abstractNum'):
            key = element.get(W + 'abstractNumId')
            levels = {}
            for level in element.findall(W + 'lvl'):
                levels[integer(level.get(W + 'ilvl'), 0)] = Level(level)
            self.abstract[key] = levels
            style = element.find(W + 'numStyleLink')
            if style is not None:
                links[key] = style.get(VAL)
            named = element.find(W + 'styleLink')
            if named is not None:
                links.setdefault('=' + (named.get(VAL) or ''), key)
        for key, style in list(links.items()):
            if not key.startswith('=') and '=' + (style or '') in links:
                self.abstract[key] = self.abstract[links['=' + style]]
        for element in tree.findall(W + 'num'):
            key = element.get(W + 'numId')
            target = element.find(W + 'abstractNumId')
            if target is None or target.get(VAL) not in self.abstract:
                continue
            levels = dict(self.abstract[target.get(VAL)])
            starts = {}
            for override in element.findall(W + 'lvlOverride'):
                index = integer(override.get(W + 'ilvl'), 0)
                level = override.find(W + 'lvl')
                if level is not None:
                    levels[index] = Level(level)
                start = override.find(W + 'startOverride')
                if start is not None:
                    starts[index] = integer(start.get(VAL), 1)
            self.numbers[key] = (target.get(VAL), levels, starts)

    def level(self, number, index):
        entry = self.numbers.get(number)
        if entry is None:
            return None
        return entry[1].get(index)

    def advance(self, number, index):
        """Counts one paragraph; returns the counters up to its level."""
        entry = self.numbers.get(number)
        if entry is None or index not in entry[1]:
            return None
        abstract, levels, starts = entry
        counters = self.counters.setdefault(abstract, {})
        for key, start in starts.items():
            if (number, key) not in self.started and key == index:
                self.started.add((number, key))
                counters[key] = start - 1
        if index in counters:
            counters[index] += 1
        else:
            counters[index] = starts.get(index, levels[index].start)
        for deeper in [k for k in counters if k > index]:
            restart = levels[deeper].restart if deeper in levels else None
            # 0 is never; another number is the level, from 1, that starts it again
            if restart is not None and (restart == 0 or index >= restart):
                continue
            del counters[deeper]
        for higher in range(index):
            if higher not in counters and higher in levels:
                counters[higher] = starts.get(higher, levels[higher].start)
        return [counters.get(k, 1) for k in range(index + 1)]

    def label(self, number, index, counters):
        """The number as Word prints it, such as '2.1' or '(iv)'."""
        level = self.level(number, index)
        if level is None or counters is None:
            return ''
        levels = self.numbers[number][1]

        def replace(match):
            which = int(match.group(1)) - 1
            if which >= len(counters) or which < 0:
                return ''
            shape = levels[which].format if which in levels else 'decimal'
            if level.legal:
                shape = 'decimal'
            return number_text(counters[which], shape)

        return re.sub(r'%(\d)', replace, level.text)


def roman(value):
    if not 0 < value < 4000:
        return str(value)
    out = ''
    for number, letters in (
            (1000, 'M'), (900, 'CM'), (500, 'D'), (400, 'CD'), (100, 'C'),
            (90, 'XC'), (50, 'L'), (40, 'XL'), (10, 'X'), (9, 'IX'),
            (5, 'V'), (4, 'IV'), (1, 'I')):
        while value >= number:
            out += letters
            value -= number
    return out


def letters(value, alphabet):
    if value < 1:
        return str(value)
    size = len(alphabet)
    return alphabet[(value - 1) % size] * ((value - 1) // size + 1)


HINDI_VOWELS = ('अ', 'आ', 'इ', 'ई', 'उ', 'ऊ', 'ऋ', 'ए', 'ऐ', 'ओ', 'औ', 'अं', 'अः')
HINDI_CONSONANTS = 'कखगघङचछजझञटठडढणतथदधनपफबभमयरलवशषसह'
WORDS = ('zero one two three four five six seven eight nine ten eleven twelve '
         'thirteen fourteen fifteen sixteen seventeen eighteen nineteen '
         'twenty').split()


def number_text(value, shape):
    if shape == 'upperRoman':
        return roman(value)
    if shape == 'lowerRoman':
        return roman(value).lower()
    if shape == 'upperLetter':
        return letters(value, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ')
    if shape == 'lowerLetter':
        return letters(value, 'abcdefghijklmnopqrstuvwxyz')
    if shape in ('none', 'bullet'):
        return ''
    if shape == 'decimalZero':
        return f'{value:02d}'
    if shape == 'ordinal':
        suffix = 'th' if 10 <= value % 100 <= 20 else {
            1: 'st', 2: 'nd', 3: 'rd'}.get(value % 10, 'th')
        return f'{value}{suffix}'
    if shape == 'cardinalText' and 0 <= value <= 20:
        return WORDS[value].capitalize()
    if shape == 'hindiNumbers':
        return ''.join(chr(0x966 + int(d)) if d.isdigit() else d for d in str(value))
    if shape == 'hindiVowels':
        # The names of these two are the wrong way round in Word itself
        return letters(value, HINDI_CONSONANTS)
    if shape == 'hindiConsonants':
        return letters(value, HINDI_VOWELS)
    return str(value)
