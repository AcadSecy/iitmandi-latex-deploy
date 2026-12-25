"""Word equations (OMML) to LaTeX."""

import re
import unicodedata

from .package import NS, local_name, q
from .symbols import _brace_end, math_alphabet, math_char, math_text, one_power, raised

M = '{' + NS['m'] + '}'
W = '{' + NS['w'] + '}'

FUNCTIONS = {
    'sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'sinh', 'cosh', 'tanh', 'coth',
    'arcsin', 'arccos', 'arctan', 'log', 'ln', 'lg', 'exp', 'lim', 'min',
    'max', 'sup', 'inf', 'det', 'dim', 'ker', 'arg', 'deg', 'gcd', 'hom', 'Pr',
}
OTHER_FUNCTIONS = {
    'cosec', 'sech', 'csch', 'cosech', 'argmin', 'argmax', 'sgn', 'sign',
    'rank', 'tr', 'Tr', 'trace', 'diag', 'grad', 'div', 'curl', 'rot', 'erf',
    'erfc', 'Var', 'Cov', 'var', 'cov', 'mod', 'lcm', 'sinc', 'span', 'adj',
    'arccot', 'arcsec', 'arccsc', 'arcsinh', 'arccosh', 'arctanh', 'Re', 'Im',
    'softmax', 'supp', 'vec', 'proj', 'rect', 'res', 'Res', 'ind', 'im',
}

ACCENTS = {
    '\u0300': 'grave', '\u0301': 'acute', '\u0302': 'hat', '\u0303': 'tilde',
    '\u0304': 'bar', '\u0305': 'overline', '\u0306': 'breve', '\u0307': 'dot',
    '\u0308': 'ddot', '\u20db': 'dddot', '\u20dc': 'ddddot', '\u030a': 'mathring',
    '\u030c': 'check', '\u20d6': 'overleftarrow', '\u20d7': 'vec',
    '\u20e1': 'overleftrightarrow', '\u20d0': 'overset{\\leftharpoonup}',
    '\u20d1': 'overset{\\rightharpoonup}', '\u0332': 'underline',
    '\u0333': 'underline', '\u033f': 'overline', '^': 'hat', '~': 'tilde',
    '¯': 'bar', '‾': 'overline', '˙': 'dot', '¨': 'ddot', '→': 'vec',
    'ˆ': 'hat', '˜': 'tilde', '´': 'acute', '`': 'grave', '˘': 'breve',
    'ˇ': 'check', '⃛': 'dddot', '_': 'underline', '⏞': 'overbrace',
    '⏟': 'underbrace', '←': 'overleftarrow', '-': 'bar', '―': 'overline',
}
WIDE = {'hat': 'widehat', 'tilde': 'widetilde', 'bar': 'overline',
        'vec': 'overrightarrow'}

DELIMITERS = {
    '(': '(', ')': ')', '[': '[', ']': ']', '{': r'\{', '}': r'\}',
    '|': '|', '‖': r'\|', '∥': r'\|', '⟨': r'\langle', '⟩': r'\rangle',
    '〈': r'\langle', '〉': r'\rangle', '<': r'\langle', '>': r'\rangle',
    '⌈': r'\lceil', '⌉': r'\rceil', '⌊': r'\lfloor', '⌋': r'\rfloor',
    '/': '/', '\\': r'\backslash', '↑': r'\uparrow', '↓': r'\downarrow',
    '': '.', '∣': '|', '⟦': r'\llbracket', '⟧': r'\rrbracket',
    '⎰': r'\lmoustache', '⎱': r'\rmoustache', '❘': '|',
}
NARY = {
    '∑': r'\sum', '∏': r'\prod', '∐': r'\coprod', '∫': r'\int',
    '∬': r'\iint', '∭': r'\iiint', '⨌': r'\iiiint', '∮': r'\oint',
    '∯': r'\oiint', '∰': r'\oiiint', '⋃': r'\bigcup', '⋂': r'\bigcap',
    '⋁': r'\bigvee', '⋀': r'\bigwedge', '⨁': r'\bigoplus',
    '⨂': r'\bigotimes', '⨀': r'\bigodot', '⨄': r'\biguplus',
    '⨆': r'\bigsqcup', '∲': r'\oint', '∳': r'\oint', '∱': r'\int',
}
SCRIPT_COMMANDS = {
    'script': 'mathcal', 'fraktur': 'mathfrak', 'double-struck': 'mathbb',
    'sans-serif': 'mathsf', 'monospace': 'mathtt',
}


def _on(element, default=True):
    if element is None:
        return False
    value = element.get(M + 'val')
    if value is None:
        value = element.get(W + 'val')
    if value is None:
        return default
    return value not in ('0', 'off', 'false')


def _val(parent, name, default=None):
    if parent is None:
        return default
    element = parent.find(M + name)
    if element is None:
        return default
    value = element.get(M + 'val')
    return default if value is None else value


def join(parts):
    """Puts LaTeX pieces together, with a space after a command if needed."""
    out = ''
    for part in parts:
        if not part:
            continue
        if part[0].isalpha() and re.search(r'\\[A-Za-z]+$', out):
            out += ' '
        out += part
    return out


def single(latex):
    """Whether TeX reads this as one thing without braces."""
    return len(latex) == 1 or re.fullmatch(r'\\[A-Za-z]+', latex) is not None


def group(latex):
    return '{' + latex + '}'


class Omml:
    """`text` turns a string into LaTeX text, for words inside equations."""

    def __init__(self, text=None, note=None):
        self.text = text or (lambda value: value)
        self.note = note or (lambda code, detail='': None)

    def convert(self, element):
        return tidy(self.children(element))

    def children(self, element):
        if element is None:
            return ''
        return join(self.items(element))

    def items(self, element):
        return [self.node(child) for child in element]

    def arg(self, element, name):
        return self.children(element.find(M + name))

    def node(self, element):
        name = local_name(element)
        if element.tag.startswith(W):
            if name in ('ins', 'moveTo', 'smartTag', 'hyperlink', 'sdt',
                        'sdtContent', 'customXml'):
                return self.children(element)
            if name == 'r':
                text = ''.join(t.text or '' for t in element.iter(W + 't'))
                return self.words(text)
            return ''
        method = getattr(self, 'do_' + name, None)
        if method:
            return method(element)
        if name.endswith('Pr') or not element.tag.startswith(M):
            return ''
        return self.children(element)

    # -- runs -----------------------------------------------------------

    def words(self, text):
        if not text:
            return ''
        if not text.strip():
            return r'\ '
        return r'\text{' + self.text(text) + '}'

    def do_r(self, element):
        props = element.find(M + 'rPr')
        parts = []
        for child in element:
            if child.tag == M + 't':
                parts.append(child.text or '')
            elif child.tag == W + 't':
                parts.append(child.text or '')
            elif child.tag == W + 'br':
                parts.append('\n')
            elif child.tag == W + 'tab':
                parts.append('\u2003')
            elif child.tag == W + 'sym':
                from .symbols import from_symbol_font
                try:
                    char = chr(int(child.get(W + 'char') or '20', 16))
                except (ValueError, OverflowError):
                    continue
                parts.append(from_symbol_font(child.get(W + 'font'), char) or char)
        text = ''.join(parts)
        if not text:
            return ''
        if props is not None and _on(props.find(M + 'nor')):
            return self.words(text)
        style = _val(props, 'sty', 'i')
        script = _val(props, 'scr', 'roman')
        return self.styled(text, style, script)

    def styled(self, text, style, script='roman'):
        command = SCRIPT_COMMANDS.get(script)
        if command in ('mathcal', 'mathbb'):
            if not all(c.isascii() and c.isupper() or not c.isalpha() or raised(c)
                       for c in text):
                command = 'mathbf' if style in ('b', 'bi') else None
        bold = style in ('b', 'bi')
        if style == 'p' and not command:
            stripped = text.strip()
            if stripped in FUNCTIONS:
                return '\\' + stripped
            if stripped in OTHER_FUNCTIONS:
                return r'\operatorname{' + stripped + '}'
        out = []
        for piece in tokenize(text):
            # Letters of the mathematical alphabets carry their own style
            letters = piece[0].isalpha() and not any(
                math_alphabet(c) for c in piece)
            if letters and _is_words(piece):
                out.append(r'\text{' + self.text(piece) + '}')
                continue
            latex = math_text(piece)
            if latex[:1] in ('^', '_'):
                if bold:
                    latex = _bold_scripts(latex)
            elif command in ('mathcal', 'mathbb') and letters and re.search(r'[\^_]', latex):
                latex = ''.join(
                    part if not part or part[0] in '^_' else f'\\{command}{{{part}}}'
                    for part in re.split(r'([\^_]\{[^{}]*\})', latex))
            elif letters and command:
                latex = f'\\{command}{{{latex}}}'
            elif letters and style == 'b':
                latex = (r'\mathbf{' if piece.isascii() else r'\boldsymbol{') + latex + '}'
            elif letters and style == 'bi':
                latex = r'\boldsymbol{' + latex + '}'
            elif letters and style == 'p' and piece.isascii():
                latex = r'\mathrm{' + latex + '}'
            elif bold and piece[0].isdigit():
                latex = r'\mathbf{' + latex + '}'
            elif bold and latex.strip() and latex not in (r'\ ', '&'):
                latex = r'\boldsymbol{' + latex + '}'
            out.append(latex)
        return join(out)

    # -- structures -----------------------------------------------------

    def do_f(self, element):
        kind = _val(element.find(M + 'fPr'), 'type', 'bar')
        top = self.arg(element, 'num')
        bottom = self.arg(element, 'den')
        if kind == 'noBar':
            return r'\genfrac{}{}{0pt}{}' + group(top) + group(bottom)
        if kind == 'lin':
            return join([_bracket(top), '/', _bracket(bottom)])
        if kind == 'skw':
            return '{}^{' + top + r'}\!/_{' + bottom + '}'
        return r'\frac' + group(top) + group(bottom)

    def do_rad(self, element):
        degree = self.arg(element, 'deg')
        hidden = _on(_find(element, 'radPr', 'degHide'))
        body = group(self.arg(element, 'e'))
        if degree.strip() and not hidden:
            return r'\sqrt[' + group(degree) + ']' + body
        return r'\sqrt' + body

    def base(self, element):
        latex = self.arg(element, 'e')
        if not latex:
            return '{}'
        if single(latex) or re.fullmatch(
                r'\\(?:mathbf|mathrm|boldsymbol|mathcal|mathbb|mathsf|mathfrak|'
                r'operatorname|text|hat|bar|vec|tilde|dot|ddot|overline|widehat|'
                r'widetilde)\{[^{}]*\}', latex):
            return latex
        if re.fullmatch(r'\\left[(\[|].*\\right[)\]|]', latex, flags=re.S) and \
                latex.count(r'\left') == 1:
            return latex
        return group(latex)

    def do_sSup(self, element):
        sup = self.arg(element, 'sup')
        base = self.base(element)
        if sup and set(sup) <= {"'"}:
            return base + sup
        return base + '^' + group(sup) if sup else base

    def do_sSub(self, element):
        sub = self.arg(element, 'sub')
        return self.base(element) + ('_' + group(sub) if sub else '')

    def do_sSubSup(self, element):
        sub = self.arg(element, 'sub')
        sup = self.arg(element, 'sup')
        return (self.base(element) + ('_' + group(sub) if sub else '')
                + ('^' + group(sup) if sup else ''))

    def do_sPre(self, element):
        sub = self.arg(element, 'sub')
        sup = self.arg(element, 'sup')
        return ('{}' + ('_' + group(sub) if sub else '')
                + ('^' + group(sup) if sup else '') + self.base(element))

    def do_nary(self, element):
        props = element.find(M + 'naryPr')
        char = _val(props, 'chr', '∫') or '∫'
        operator = NARY.get(char)
        if operator is None:
            operator = r'\mathop{' + (math_char(char[0]) or char) + '}'
        place = _val(props, 'limLoc')
        integral = 'int' in operator
        limits = ''
        if place == 'undOvr' and integral:
            limits = r'\limits'
        elif place == 'subSup' and not integral:
            limits = r'\nolimits'
        sub = '' if _on(_find(element, 'naryPr', 'subHide')) else self.arg(element, 'sub')
        sup = '' if _on(_find(element, 'naryPr', 'supHide')) else self.arg(element, 'sup')
        head = operator + (limits if sub or sup else '')
        if sub:
            head += '_' + group(sub)
        if sup:
            head += '^' + group(sup)
        return join([head, ' ' if not (sub or sup) else ' ', self.arg(element, 'e')])

    def do_d(self, element):
        props = element.find(M + 'dPr')
        begin = _val(props, 'begChr', '(')
        end = _val(props, 'endChr', ')')
        middle = _val(props, 'sepChr', '|')
        cells = [self.children(e) for e in element.findall(M + 'e')]
        # A brace before an equation array is what amsmath calls cases
        inner = element.findall(M + 'e')
        if begin == '{' and end == '' and len(inner) == 1:
            kids = [k for k in inner[0] if local_name(k) not in ('ctrlPr', 'argPr')]
            if len(kids) == 1 and kids[0].tag == M + 'eqArr':
                rows = self.rows(kids[0])
                if all(row.count('&') <= 1 for row in rows):
                    return (r'\begin{cases}' + r' \\ '.join(rows) + r'\end{cases}')
        content = ''
        for index, cell in enumerate(cells):
            if index:
                sep = DELIMITERS.get(middle, middle)
                content = join([content, r'\middle' + sep + ' ' if middle in
                                ('|', '‖', '∣') else math_text(middle), cell])
            else:
                content = cell
        matrix = re.fullmatch(r'\\begin\{matrix\}(.*)\\end\{matrix\}', content, flags=re.S)
        if matrix and r'\begin{matrix}' not in matrix.group(1):
            kind = {('(', ')'): 'pmatrix', ('[', ']'): 'bmatrix',
                    ('|', '|'): 'vmatrix', ('‖', '‖'): 'Vmatrix',
                    ('{', '}'): 'Bmatrix'}.get((begin, end))
            if kind:
                return (f'\\begin{{{kind}}}' + matrix.group(1) + f'\\end{{{kind}}}')
        left = DELIMITERS.get(begin)
        right = DELIMITERS.get(end)
        if left is None:
            left = '.'
            content = join([math_text(begin), content])
        if right is None:
            right = '.'
            content = join([content, math_text(end)])
        if left == right == '.':
            return content.replace(r'\middle', '') if len(cells) > 1 else content
        plain = not re.search(
            r'\\(?:[dt]?frac|sum|prod|int|begin|sqrt|genfrac|underset|overset|'
            r'under|over|left|middle|big|oint|iint|coprod|limits)|[\^_]\{.{12,}', content)
        if plain and '.' not in (left, right):
            if len(cells) > 1:
                content = re.sub(r'\\middle(?=[|\\])', '', content)
            return join([left, content, right])
        return join([r'\left' + left, ' ' if left[-1:].isalpha() else '', content,
                     r'\right' + right])

    def do_func(self, element):
        name = element.find(M + 'fName')
        head = self.children(name)
        plain = re.fullmatch(r'(?:\\mathrm\{([A-Za-z]+)\}|([A-Za-z]{2,}))', head)
        if plain:
            word = plain.group(1) or plain.group(2)
            head = ('\\' + word if word in FUNCTIONS
                    else r'\operatorname{' + word + '}')
        return join([head, ' ', self.arg(element, 'e')])

    def do_limLow(self, element):
        base = self.arg(element, 'e')
        low = self.arg(element, 'lim')
        if re.fullmatch(r'\\(?:lim|max|min|sup|inf|limsup|liminf|det|gcd|Pr|sum|prod)', base):
            return base + '_' + group(low)
        if base.startswith(r'\operatorname{'):
            return base.replace(r'\operatorname{', r'\operatorname*{', 1) + '_' + group(low)
        if base.startswith(r'\underbrace'):
            return base + '_' + group(low)
        return r'\underset' + group(low) + group(base)

    def do_limUpp(self, element):
        base = self.arg(element, 'e')
        high = self.arg(element, 'lim')
        if base.startswith(r'\overbrace'):
            return base + '^' + group(high)
        return r'\overset' + group(high) + group(base)

    def do_acc(self, element):
        char = _val(element.find(M + 'accPr'), 'chr', '\u0302') or '\u0302'
        body = self.arg(element, 'e')
        command = ACCENTS.get(char) or ACCENTS.get(char.strip())
        if command is None:
            return r'\overset' + group(math_text(char)) + group(body)
        if len(re.sub(r'\\[A-Za-z]+|[{}\s]', 'x', body)) > 1 and not single(body):
            simple = re.fullmatch(r'\\(?:mathbf|mathrm|boldsymbol|mathcal)\{(?:\w|\\\w+)\}', body)
            if not simple:
                command = WIDE.get(command, command)
        return '\\' + command + group(body)

    def do_bar(self, element):
        place = _val(element.find(M + 'barPr'), 'pos', 'bot')
        return ('\\overline' if place == 'top' else '\\underline') + group(
            self.arg(element, 'e'))

    def do_groupChr(self, element):
        props = element.find(M + 'groupChrPr')
        char = _val(props, 'chr', '⏟') or '⏟'
        place = _val(props, 'pos', 'bot')
        body = group(self.arg(element, 'e'))
        known = {'⏟': 'underbrace', '⏞': 'overbrace', '→': 'overrightarrow',
                 '←': 'overleftarrow', '↔': 'overleftrightarrow'}
        arrow = {'→': 'xrightarrow', '←': 'xleftarrow', '⇒': 'xRightarrow',
                 '⇐': 'xLeftarrow', '↔': 'xleftrightarrow',
                 '⇔': 'xLeftrightarrow', '⇌': 'xrightleftharpoons'}
        if char in arrow and _val(props, 'vertJc', 'top') == (
                'bot' if place == 'top' else 'top') and char not in '⏟⏞':
            if place == 'bot' or char not in known:
                # Words over an arrow, as in a reaction
                return '\\' + arrow[char] + body
        if char in known:
            command = known[char]
            if place == 'bot' and command.startswith('over') and char not in '⏞':
                command = command.replace('over', 'under', 1)
            return '\\' + command + body
        mark = group(math_text(char))
        return (r'\overset' if place == 'top' else r'\underset') + mark + body

    def do_borderBox(self, element):
        props = element.find(M + 'borderBoxPr')
        body = group(self.arg(element, 'e'))
        if props is not None and any(
                _on(props.find(M + name)) for name in
                ('strikeH', 'strikeV', 'strikeBLTR', 'strikeTLBR')):
            return r'\cancel' + body
        return r'\boxed' + body

    def do_box(self, element):
        return self.arg(element, 'e')

    def do_phant(self, element):
        props = element.find(M + 'phantPr')
        shown = props is not None and _on(props.find(M + 'show')) or (
            props is not None and props.find(M + 'show') is None)
        body = self.arg(element, 'e')
        return body if shown else r'\phantom' + group(body)

    def do_m(self, element):
        rows = []
        for row in element.findall(M + 'mr'):
            rows.append(' & '.join(self.children(e) for e in row.findall(M + 'e')))
        width = max((row.count('&') + 1 for row in rows), default=1)
        if width > 10:
            return (r'\begin{array}{' + 'c' * width + '}' + r' \\ '.join(rows)
                    + r'\end{array}')
        return r'\begin{matrix}' + r' \\ '.join(rows) + r'\end{matrix}'

    def rows(self, element):
        rows = []
        for cell in element.findall(M + 'e'):
            rows.append(self.aligned(cell))
        return rows

    def aligned(self, cell):
        """A row of an equation array: '&' in a run is an alignment mark."""
        latex = self.children(cell)
        return latex.replace(r'\&', '&')

    def do_eqArr(self, element):
        rows = self.rows(element)
        if not any('&' in row for row in rows):
            return r'\begin{gathered}' + r' \\ '.join(rows) + r'\end{gathered}'
        return r'\begin{aligned}' + r' \\ '.join(rows) + r'\end{aligned}'


def _find(element, props, name):
    parent = element.find(M + props)
    return None if parent is None else parent.find(M + name)


def _bold_scripts(latex):
    """Apply bold inside ^{...} / _{...} so TeX keeps each script attached."""
    out = ''
    index = 0
    while index < len(latex):
        if latex[index] in ('^', '_') and index + 1 < len(latex) and latex[index + 1] == '{':
            end = _brace_end(latex, index + 1)
            if end is not None:
                inner = latex[index + 2:end - 1]
                font = 'mathbf' if inner.isdigit() else 'boldsymbol'
                out += f'{latex[index]}{{\\{font}{{{inner}}}}}'
                index = end
                continue
        out += latex[index]
        index += 1
    return out


def _bracket(latex):
    if single(latex) or latex.isalnum():
        return latex
    if latex.startswith('(') and latex.endswith(')'):
        return latex
    return latex


def is_script_mark(char):
    """Combining marks of Indic and other non-Latin scripts (matras, halant, etc.)."""
    return ord(char) >= 0x0590 and unicodedata.category(char) in ('Mn', 'Mc')


def tokenize(text):
    """Splits a math run into words, numbers, spaces and single symbols while
    keeping script combining marks attached to their base letters."""
    out = []
    index = 0
    length = len(text)
    while index < length:
        char = text[index]
        if char.isalpha():
            end = index + 1
            while end < length and (
                text[end].isalpha() or is_script_mark(text[end])
            ):
                end += 1
            out.append(text[index:end])
            index = end
        elif char.isdigit():
            end = index + 1
            while end < length and (
                text[end].isdigit()
                or text[end] in '.,' and end + 1 < length and text[end + 1].isdigit()
            ):
                end += 1
            out.append(text[index:end])
            index = end
        elif char.isspace():
            end = index + 1
            while end < length and text[end].isspace():
                end += 1
            out.append(text[index:end])
            index = end
        else:
            out.append(char)
            index += 1
    return out


def _is_words(piece):
    """Letters of scripts that maths fonts don't have, such as Hindi."""
    for char in piece:
        if ord(char) > 0x24F and math_char(char) is None:
            return True
        if 0x80 <= ord(char) <= 0x24F and math_char(char) is None:
            return True
    return False


def tidy(latex):
    latex = re.sub(r'(?:\\ )+$', '', one_power(latex.strip()))
    latex = re.sub(r'^(?:\\ )+', '', latex)
    # x\ =\ y is how a typed space looks; TeX spaces relations by itself
    latex = re.sub(r'(?:\\ )*(\\(?:leq|geq|neq|approx|equiv|rightarrow|Rightarrow|'
                   r'leftrightarrow|Leftrightarrow|times|pm|cdot|in|sim|propto)'
                   r'(?![A-Za-z])|[=+<>])(?:\\ )*',
                   lambda m: m.group(1) + (' ' if m.group(1)[0] == '\\' else ''), latex)
    latex = re.sub(r'(\\text\{[^{}\\]*)\}(?:\\text\{([^{}\\]*)\})+', merge_texts, latex)
    latex = re.sub(r' {2,}', ' ', latex.replace('\n', ' ')).strip()
    return latex + ' ' if re.search(r'(?<!\\)(?:\\\\)*\\$', latex) else latex


def merge_texts(match):
    """Word often keeps every letter of a word apart."""
    return r'\text{' + ''.join(re.findall(r'\\text\{([^{}\\]*)\}', match.group(0))) + '}'


def plain(element):
    """The characters of an equation, for comparing and for fallbacks."""
    return unicodedata.normalize(
        'NFKC', ''.join(t.text or '' for t in element.iter(M + 't')))
