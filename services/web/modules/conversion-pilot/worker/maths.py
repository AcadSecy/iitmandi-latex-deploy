"""LaTeX for a formula, from the characters and rules of a PDF.

A born-digital PDF says exactly which character stands where, so a formula can
be read back from its geometry: rules with something above and below are
fractions, a root sign has a rule over its content, smaller characters above
or below the line are scripts, and so on. What does not fit raises NotReadable:
the caller then shows the formula as it is in the original.
"""

import unicodedata

from glyphs import Glyph

COMMANDS = {
    '−': '-', '·': r'\cdot', '⋅': r'\cdot', '×': r'\times', '∗': '*', '÷': r'\div', '⋄': r'\diamond', '±': r'\pm', '∓': r'\mp',
    '⊕': r'\oplus', '⊖': r'\ominus', '⊗': r'\otimes', '⊘': r'\oslash', '⊙': r'\odot', '◯': r'\bigcirc', '∘': r'\circ',
    '•': r'\bullet', '≍': r'\asymp', '≡': r'\equiv', '⊆': r'\subseteq', '⊇': r'\supseteq', '≤': r'\le', '≥': r'\ge',
    '⪯': r'\preceq', '⪰': r'\succeq', '∼': r'\sim', '≈': r'\approx', '⊂': r'\subset', '⊃': r'\supset', '≪': r'\ll',
    '≫': r'\gg', '≺': r'\prec', '≻': r'\succ', '←': r'\leftarrow', '→': r'\to', '↑': r'\uparrow', '↓': r'\downarrow',
    '↔': r'\leftrightarrow', '↗': r'\nearrow', '↘': r'\searrow', '≃': r'\simeq', '⇐': r'\Leftarrow', '⇒': r'\Rightarrow',
    '⇑': r'\Uparrow', '⇓': r'\Downarrow', '⇔': r'\Leftrightarrow', '↖': r'\nwarrow', '↙': r'\swarrow', '∝': r'\propto',
    '∞': r'\infty', '∈': r'\in', '∋': r'\ni', '∉': r'\notin', '△': r'\triangle', '▽': r'\bigtriangledown', '∀': r'\forall',
    '∃': r'\exists', '∄': r'\nexists', '¬': r'\neg', '∅': r'\emptyset', 'ℜ': r'\Re', 'ℑ': r'\Im', '⊤': r'\top', '⊥': r'\perp',
    'ℵ': r'\aleph', '∪': r'\cup', '∩': r'\cap', '⊎': r'\uplus', '∧': r'\wedge', '∨': r'\vee', '⊢': r'\vdash', '⊣': r'\dashv',
    '⌊': r'\lfloor', '⌋': r'\rfloor', '⌈': r'\lceil', '⌉': r'\rceil', '{': r'\{', '}': r'\}', '⟨': r'\langle', '⟩': r'\rangle',
    '‖': r'\|', '↕': r'\updownarrow', '⇕': r'\Updownarrow', '\\': r'\backslash', '≀': r'\wr', '⨿': r'\amalg', '∇': r'\nabla',
    '⊔': r'\sqcup', '⊓': r'\sqcap', '⊑': r'\sqsubseteq', '⊒': r'\sqsupseteq', '§': r'\S', '†': r'\dagger', '‡': r'\ddagger',
    '∑': r'\sum', '∏': r'\prod', '∐': r'\coprod', '∫': r'\int', '∬': r'\iint', '∭': r'\iiint', '∮': r'\oint',
    '⋃': r'\bigcup', '⋂': r'\bigcap', '⨄': r'\biguplus', '⋀': r'\bigwedge', '⋁': r'\bigvee', '⨀': r'\bigodot',
    '⨁': r'\bigoplus', '⨂': r'\bigotimes', '∂': r'\partial', 'ℓ': r'\ell', '℘': r'\wp', 'ı': r'\imath', 'ȷ': r'\jmath',
    '⋆': r'\star', '♭': r'\flat', '♮': r'\natural', '♯': r'\sharp', 'ℏ': r'\hbar', '≠': r'\neq', '≅': r'\cong', '∖': r'\setminus',
    '∣': r'\mid', '∥': r'\parallel', '∠': r'\angle', '⋯': r'\cdots', '…': r'\ldots', '⋮': r'\vdots', '⋱': r'\ddots',
    '∴': r'\therefore', '∵': r'\because', '⩽': r'\leqslant', '⩾': r'\geqslant', '≲': r'\lesssim', '≳': r'\gtrsim',
    '≜': r'\triangleq', '□': r'\square', '■': r'\blacksquare', '◊': r'\lozenge', '⊊': r'\subsetneq', '⊋': r'\supsetneq',
    '∤': r'\nmid', '≰': r'\nleq', '≱': r'\ngeq', '↦': r'\mapsto', '✓': r'\checkmark', '%': r'\%', '&': r'\&', '#': r'\#',
    '$': r'\$', '_': r'\_', '⟶': r'\longrightarrow', '⟵': r'\longleftarrow', '⟹': r'\Longrightarrow', '⟺': r'\iff',
    '°': r'^{\circ}', '′': r'\prime', '″': r'\prime\prime', '‴': r'\prime\prime\prime', '€': r'\text{€}', '↪': r'\hookrightarrow',
    'α': r'\alpha', 'β': r'\beta', 'γ': r'\gamma', 'δ': r'\delta', 'ϵ': r'\epsilon', 'ε': r'\varepsilon', 'ζ': r'\zeta',
    'η': r'\eta', 'θ': r'\theta', 'ϑ': r'\vartheta', 'ι': r'\iota', 'κ': r'\kappa', 'λ': r'\lambda', 'μ': r'\mu', 'µ': r'\mu',
    'ν': r'\nu', 'ξ': r'\xi', 'π': r'\pi', 'ϖ': r'\varpi', 'ρ': r'\rho', 'ϱ': r'\varrho', 'σ': r'\sigma', 'ς': r'\varsigma',
    'τ': r'\tau', 'υ': r'\upsilon', 'ϕ': r'\phi', 'φ': r'\varphi', 'χ': r'\chi', 'ψ': r'\psi', 'ω': r'\omega', 'Γ': r'\Gamma',
    'Δ': r'\Delta', '∆': r'\Delta', 'Θ': r'\Theta', 'Λ': r'\Lambda', 'Ξ': r'\Xi', 'Π': r'\Pi', 'Σ': r'\Sigma', 'Υ': r'\Upsilon',
    'Φ': r'\Phi', 'Ψ': r'\Psi', 'Ω': r'\Omega', 'Ω': r'\Omega', 'ο': 'o', '–': r'\text{--}', '’': "'", '‘': r'\text{`}',
}
PLAIN = set('abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789()[]+-=<>/|,.;:!?*\'')
OPERATORS = set('∑∏∐∫∬∭∮⋃⋂⨄⋀⋁⨀⨁⨂')
INTEGRALS = set('∫∬∭∮')
OPENING, CLOSING = set('([{⟨⌊⌈'), set(')]}⟩⌋⌉')
PIECES = set('⎛⎞⎡⎤⎣⎦⎢⎥⎧⎫⎩⎭⎨⎬⎪⎝⎠⎜⎟')
PIECE_SIDES = {'(': '⎛⎝⎜', ')': '⎞⎠⎟', '[': '⎡⎣⎢', ']': '⎤⎦⎥'}
FUNCTIONS = ('arccos', 'arcsin', 'arctan', 'arg', 'cosh', 'cos', 'coth', 'cot', 'csc', 'deg', 'det', 'dim', 'exp', 'gcd',
             'hom', 'inf', 'ker', 'lg', 'liminf', 'limsup', 'lim', 'ln', 'log', 'max', 'min', 'Pr', 'sec', 'sinh', 'sin',
             'sup', 'tanh', 'tan')
LIMIT_FUNCTIONS = {'lim', 'max', 'min', 'sup', 'inf', 'liminf', 'limsup', 'det', 'gcd', 'Pr', 'argmax', 'argmin'}
ACCENTS = {'ˆ': r'\hat', '^': r'\hat', '\u0302': r'\widehat', '˜': r'\tilde', '~': r'\tilde', '\u0303': r'\widetilde',
           '¯': r'\bar', 'ˉ': r'\bar', '˙': r'\dot', '¨': r'\ddot', '\u20d7': r'\vec', 'ˇ': r'\check', '˘': r'\breve',
           '´': r'\acute', '`': r'\grave', '˚': r'\mathring'}
COMBINING = {'\u0300': r'\grave', '\u0301': r'\acute', '\u0302': r'\hat', '\u0303': r'\tilde', '\u0304': r'\bar', '\u0306': r'\breve', '\u0307': r'\dot',
             '\u0308': r'\ddot', '\u030c': r'\check'}
RELATIONS = set('=<>≤≥≡∼≈≃≅≠∈∋∉⊂⊃⊆⊇≪≫≺≻⪯⪰∝→←⇒⇐⇔↔↦≍⊥∥⊢⊣≜⩽⩾≲≳')
BINARY = set('+−-×÷±∓·∗⋅⊕⊖⊗⊘⊙∪∩∧∨∘⋆⊎⊔⊓')
MAX_DEPTH = 12


class NotReadable(Exception):
    pass


def is_math_char(char):
    """Whether the character alone says that it is maths."""
    if char in COMMANDS and char not in '%&#$_{}\\†‡§•–’‘…°€′·':
        return True
    return 0x1d400 <= ord(char[0]) <= 0x1d7ff or 0x2200 <= ord(char[0]) <= 0x22ff


def styled(glyph, char, style):
    """One letter or digit in the alphabet that its font or its character shows."""
    kind = glyph.font.kind
    if kind == 'symbol' and char.isupper():
        return rf'\mathcal{{{char}}}'
    if kind == 'double' and char.isupper():
        return rf'\mathbb{{{char}}}'
    if kind == 'fraktur':
        return rf'\mathfrak{{{char}}}'
    if kind == 'script':
        return rf'\mathscr{{{char}}}'
    return char


def letter(glyph):
    """(TeX, style) of a glyph; style is it, rm, bf, tt or '' for what has none."""
    text = glyph.c
    if text in ACCENTS and text not in '^~`':
        return text, ''  # take_accents puts it over its letter
    if len(text) > 1:
        if all(char in PLAIN for char in text):
            return text, 'rm'
        raise NotReadable(f'unexpected {text!r}')
    if text in COMMANDS:
        if text in 'αβγδϵεζηθϑικλμµνξπϖρϱσςτυϕφχψω' and glyph.font.bold:
            return rf'\boldsymbol{{{COMMANDS[text]}}}', ''
        return COMMANDS[text], ''
    code = ord(text)
    if 0x1d400 <= code <= 0x1d7ff or 0x2100 <= code <= 0x214f:
        name = unicodedata.name(text, '')
        plain = unicodedata.normalize('NFKC', text)
        if plain in COMMANDS:
            return COMMANDS[plain] if 'BOLD' not in name else rf'\boldsymbol{{{COMMANDS[plain]}}}', ''
        if len(plain) == 1 and plain in PLAIN:
            for word, command in (('DOUBLE-STRUCK', 'mathbb'), ('FRAKTUR', 'mathfrak'), ('BLACK-LETTER', 'mathfrak'),
                                  ('SCRIPT', 'mathcal'), ('SANS-SERIF', 'mathsf'), ('MONOSPACE', 'mathtt')):
                if word in name:
                    return rf'\{command}{{{plain}}}', ''
            if 'BOLD ITALIC' in name:
                return rf'\boldsymbol{{{plain}}}', ''
            return plain, 'bf' if 'BOLD' in name else 'it' if 'ITALIC' in name else 'rm'
        raise NotReadable(f'unknown character U+{code:04X}')
    parts = unicodedata.normalize('NFD', text)
    if len(parts) == 2 and parts[0] in PLAIN and parts[1] in COMBINING:
        tex, _ = letter(Glyph(parts[0], glyph.x0, glyph.y0, glyph.x1, glyph.y1, glyph.base, glyph.size, glyph.font))
        return rf'{COMBINING[parts[1]]}{{{tex}}}', ''
    if text not in PLAIN:
        raise NotReadable(f'unknown character U+{code:04X}')
    if not text.isalnum():
        return text, ''
    special = styled(glyph, text, None)
    if special != text:
        return special, ''
    font = glyph.font
    if font.mono:
        return text, 'tt'
    if text.isdigit():
        return text, 'bf' if font.bold else ''
    if font.bold:
        return (rf'\boldsymbol{{{text}}}', '') if font.kind == 'math' else (text, 'bf')
    return text, 'it' if font.kind == 'math' or font.italic else 'rm'


class Item:
    """A finished part of a formula: its TeX and where it stood."""

    __slots__ = ('tex', 'style', 'x0', 'y0', 'x1', 'y1', 'base', 'size', 'glyph', 'limits', 'sup', 'sub', 'char')

    def __init__(self, tex, box, base, size, style='', glyph=None, char=''):
        self.tex, self.style, self.glyph, self.char = tex, style, glyph, char
        self.x0, self.y0, self.x1, self.y1 = box
        self.base, self.size = base, size
        self.limits, self.sup, self.sub = False, None, None


def box_of(things):
    return (min(t.x0 for t in things), min(t.y0 for t in things), max(t.x1 for t in things), max(t.y1 for t in things))


def middle(thing):
    return (thing.y0 + thing.y1) / 2


def to_tex(glyphs, rules, depth=0):
    """The TeX of the glyphs, with the rules (x0, y0, x1, y1) that belong to them."""
    if depth > MAX_DEPTH or not glyphs:
        raise NotReadable('too deep' if glyphs else 'empty')
    glyphs = [glyph for glyph in glyphs if glyph.c != ' ']
    if any(glyph.c == '\ufffd' for glyph in glyphs):
        raise NotReadable('a character without a meaning')
    main = max([glyph.size for glyph in glyphs if glyph.font.kind != 'big' and glyph.c != '√'] or [glyphs[0].size])
    glyphs = join_pieces(glyphs, main)
    items, glyphs, rules = take_roots_and_fractions(glyphs, list(rules), main, depth)
    grid, glyphs, items = take_grids(glyphs, items, rules, main, depth)
    items += grid
    items += take_operators(glyphs, items, main, depth)
    line = items + [single(glyph) for glyph in glyphs]
    return write(attach_scripts(take_accents(line, rules, main), main, depth), main)


def single(glyph):
    tex, style = letter(glyph)
    if glyph.font.kind == 'big':  # hangs from its top: it is centred on the maths axis
        return Item(tex, (glyph.x0, glyph.y0, glyph.x1, glyph.y1), middle(glyph) + 0.25 * glyph.size, glyph.size, style, glyph, glyph.c)
    return Item(tex, (glyph.x0, glyph.y0, glyph.x1, glyph.y1), glyph.base, glyph.size, style, glyph, glyph.c)


def join_pieces(glyphs, main):
    """Large brackets and bars are drawn from pieces stacked on each other."""
    rest, stacks = [], []
    for glyph in sorted(glyphs, key=lambda g: g.y0):
        bar = glyph.c in '|‖⏐' and glyph.font.kind == 'big'
        if glyph.c not in PIECES and not bar:
            rest.append(glyph)
            continue
        for stack in stacks:
            if abs(stack[0].x0 - glyph.x0) < 0.15 * main and glyph.y0 - max(g.y1 for g in stack) < 0.5 * main and bar == (stack[0].c in '|‖⏐'):
                stack.append(glyph)
                break
        else:
            stacks.append([glyph])
    for stack in stacks:
        if len(stack) == 1 and stack[0].c in '|‖':
            rest.append(stack[0])
            continue
        seen = {piece.c for piece in stack}
        char = next((char for char, parts in PIECE_SIDES.items() if seen & set(parts)), None)
        if char is None:
            char = '{' if '⎨' in seen else '}' if '⎬' in seen else '|' if seen <= set('|⏐') else '‖' if '‖' in seen else None
        if char is None:
            raise NotReadable('a bracket in pieces')
        x0, y0, x1, y1 = box_of(stack)
        rest.append(Glyph(char, x0, y0, x1, y1, y0, stack[0].size, stack[0].font))
    return sorted(rest, key=lambda g: (g.x0, g.x1))


def within(thing, x0, x1, slack):
    centre = (thing.x0 + thing.x1) / 2
    return x0 - slack <= centre <= x1 + slack


def take_roots_and_fractions(glyphs, rules, main, depth):
    items = []
    # The widest rules first: they are the outermost
    for rule in sorted(rules, key=lambda r: r[0] - r[2]):
        x0, y0, x1, y1 = rule
        if x1 - x0 < 1.5 or y1 - y0 > 2.5 or x1 - x0 < 3 * (y1 - y0):
            continue
        y = (y0 + y1) / 2
        root = next((g for g in glyphs if g.c == '√' and abs(g.x1 - x0) < 0.25 * main and g.y0 - 0.35 * main < y < g.y1), None)
        if root is not None:
            bottom = max(root.y1, root.y0 + 1.1 * root.size)
            inside = [g for g in glyphs if g is not root and within(g, x0, x1, 0.1) and y - 0.1 * main < middle(g) < bottom + 0.2 * main]
            if not inside:
                raise NotReadable('an empty root')
            inner_rules = [r for r in rules if r is not rule and r[0] >= x0 - 1 and r[2] <= x1 + 1 and y < r[1] < bottom]
            index = [g for g in glyphs if g is not root and g not in inside and g.size < 0.75 * main and
                     root.x0 - 0.5 * main < (g.x0 + g.x1) / 2 < root.x0 + 0.6 * (root.x1 - root.x0) and g.base < root.y0 + 0.75 * (root.y1 - root.y0)
                     and g.base > root.y0 - 0.3 * main]
            content = to_tex(inside, inner_rules, depth + 1)
            degree = f'[{to_tex(index, [], depth + 1)}]' if index else ''
            used = {id(g) for g in (*inside, *index, root)}
            glyphs = [g for g in glyphs if id(g) not in used]
            rules = [r for r in rules if r is not rule and r not in inner_rules]
            base = max(g.base for g in inside if abs(g.size - max(h.size for h in inside)) < 0.1)
            items.append(Item(rf'\sqrt{degree}{{{content}}}', (min(root.x0, *(g.x0 for g in index)) if index else root.x0,
                                                              y0, x1, bottom), inside_base(inside, base), main))
            continue
        # Only what is next to the bar, not the next line of the page
        across = [g for g in glyphs if within(g, x0, x1, 0.15)]
        above = grow([g for g in across if middle(g) < y], y, -1, main)
        below = grow([g for g in across if middle(g) > y], y, 1, main)
        above_items = [i for i in items if within(i, x0, x1, 0.15) and middle(i) < y]
        below_items = [i for i in items if within(i, x0, x1, 0.15) and middle(i) > y]
        if not (above and below):
            continue
        if above_items or below_items:
            raise NotReadable('rules out of order')
        upper = [r for r in rules if r is not rule and r[0] >= x0 - 1 and r[2] <= x1 + 1 and r[1] < y and r[1] > min(g.y0 for g in above) - 0.5 * main]
        lower = [r for r in rules if r is not rule and r[0] >= x0 - 1 and r[2] <= x1 + 1 and r[1] > y and r[1] < max(g.y1 for g in below)]
        numerator, denominator = to_tex(above, upper, depth + 1), to_tex(below, lower, depth + 1)
        used = {id(g) for g in (*above, *below)}
        glyphs = [g for g in glyphs if id(g) not in used]
        rules = [r for r in rules if r is not rule and r not in upper and r not in lower]
        # The bar stands on the maths axis, a quarter of a font size above the baseline
        size = main
        if max(g.size for g in (*above, *below)) < 0.85 * main:
            line = min((g for g in glyphs if g.size > 0.95 * main and g.font.kind != 'big' and g.x1 < x0 + 0.1 * main),
                       key=lambda g: x0 - g.x1, default=None)
            if line is not None and abs(line.base - (y + 0.25 * main)) > 0.25 * main:
                size = 0.7 * main  # a fraction in an exponent or an index
        items.append(Item(rf'\frac{{{numerator}}}{{{denominator}}}',
                          (x0, min(g.y0 for g in above), x1, max(g.y1 for g in below)), y + 0.25 * size, size, char='frac'))
    return items, glyphs, rules


def inside_base(inside, fallback):
    sizes = max(g.size for g in inside)
    bases = [g.base for g in inside if g.size > 0.95 * sizes and g.font.kind != 'big']
    return max(set(bases), key=bases.count) if bases else fallback


def grow(candidates, y, direction, main):
    """Characters above or below a bar, as far as they follow each other without a wide gap."""
    chosen, edge = [], y
    for glyph in sorted(candidates, key=lambda g: direction * (g.y0 if direction > 0 else g.y1)):
        near = glyph.y0 if direction > 0 else glyph.y1
        if direction * (near - edge) > 0.65 * main:
            break
        chosen.append(glyph)
        far = glyph.y1 if direction > 0 else glyph.y0
        edge = max(edge, far) if direction > 0 else min(edge, far)
    return chosen


def baselines(things, main):
    """Separate main lines: baselines of full-size characters that are apart by most of a font size."""
    lines = []
    for thing in sorted((t for t in things if t.size > 0.85 * main), key=lambda t: t.base):
        if lines and thing.base - lines[-1][-1].base < 0.5 * main:
            lines[-1].append(thing)
        else:
            lines.append([thing])
    return lines


def take_grids(glyphs, items, rules, main, depth):
    """Matrices and cases: rows between tall brackets."""
    result = []
    tall = sorted((g for g in glyphs if g.c in '([{|‖⌊⌈⟨' and g.y1 - g.y0 > 1.9 * main), key=lambda g: g.x0)
    for left in tall:
        if left not in glyphs:
            continue
        closing = {'(': ')', '[': ']', '{': '}', '|': '|', '‖': '‖', '⌊': '⌋', '⌈': '⌉', '⟨': '⟩'}[left.c]
        right = min((g for g in glyphs if g is not left and g.c == closing and g.x0 > left.x1 and
                     abs(middle(g) - middle(left)) < 0.3 * main and abs((g.y1 - g.y0) - (left.y1 - left.y0)) < 0.5 * main),
                    key=lambda g: g.x0, default=None)
        if right is None and left.c != '{':
            continue
        x1 = right.x0 if right else float('inf')
        inside = [t for t in (*glyphs, *items) if t is not left and t is not right and left.x1 - 0.2 * main <= (t.x0 + t.x1) / 2 <= x1 and
                  left.y0 - 0.3 * main <= middle(t) <= left.y1 + 0.3 * main]
        lines = baselines([t for t in inside if t.size and not (isinstance(t, Glyph) and t.font.kind == 'big')], main)
        if len(lines) < 2:
            continue
        # A tall fraction beside smaller things is one row
        bases = [sum(t.base for t in line) / len(line) for line in lines]
        rows = [[] for _ in lines]
        for thing in inside:
            rows[min(range(len(bases)), key=lambda i: abs(bases[i] - thing.base + (0.0 if thing.size > 0.85 * main else 0)))].append(thing)
        cells = split_columns(rows, main)
        text = [[cell_tex(cell, main, depth) for cell in row] for row in cells]
        width = len(cells[0])
        if left.c == '{' and right is None:
            if width > 2:
                raise NotReadable('cases with more than two columns')
            body = r' \\ '.join(' & '.join(row) for row in text)
            tex = rf'\begin{{cases}} {body} \end{{cases}}'
        else:
            name = {'(': 'pmatrix', '[': 'bmatrix', '{': 'Bmatrix', '|': 'vmatrix', '‖': 'Vmatrix'}.get(left.c)
            if name is None:
                raise NotReadable('a grid in unusual brackets')
            if width == 1 and len(rows) > 6:
                raise NotReadable('a long column')
            tex = rf'\begin{{{name}}} ' + r' \\ '.join(' & '.join(row) for row in text) + rf' \end{{{name}}}'
        used = {id(t) for t in inside} | {id(left), id(right)}
        glyphs = [g for g in glyphs if id(g) not in used]
        items = [i for i in items if id(i) not in used]
        box = (left.x0, left.y0, right.x1 if right else max(t.x1 for t in inside), left.y1)
        result.append(Item(tex, box, middle(left) + 0.25 * main, main, char='grid'))
    return result, glyphs, items


def split_columns(rows, main):
    """Cells of each row, split where every row has a gap or nothing."""
    spans = sorted((t.x0, t.x1) for row in rows for t in row)
    columns = []
    for x0, x1 in spans:
        if columns and x0 - columns[-1][1] < 0.75 * main:
            columns[-1][1] = max(columns[-1][1], x1)
        else:
            columns.append([x0, x1])
    if len(columns) > 12:
        raise NotReadable('too many columns')
    return [[[t for t in row if a - 0.1 <= (t.x0 + t.x1) / 2 <= b + 0.1] for a, b in columns] for row in rows]


def cell_tex(cell, main, depth):
    if not cell:
        return ''
    glyphs = [t for t in cell if isinstance(t, Glyph)]
    items = [t for t in cell if isinstance(t, Item)]
    items += take_operators(glyphs, items, main, depth)
    line = items + [single(glyph) for glyph in glyphs]
    return write(attach_scripts(take_accents(line, [], main), main, depth), main)


def take_operators(glyphs, items, main, depth):
    """Sums and the like, with what stands over and under them. Takes its characters out of glyphs."""
    result = []
    for operator in [g for g in glyphs if g.c in OPERATORS]:
        height = operator.y1 - operator.y0
        centre = (operator.x0 + operator.x1) / 2
        axis_base = middle(operator) + 0.25 * main
        item = Item(COMMANDS[operator.c], (operator.x0, operator.y0, operator.x1, operator.y1), axis_base, main,
                    glyph=operator, char=operator.c)
        if operator.c not in INTEGRALS and height > 0.9 * main:
            small = [g for g in glyphs if g is not operator and g.size < 0.85 * main]
            over = cluster_at(small, centre, operator.y0, -1, main)
            under = cluster_at(small, centre, operator.y1, 1, main)
            if over or under:
                item.limits = True
                if over:
                    item.sup = to_tex(over, [], depth + 1)
                if under:
                    item.sub = to_tex(under, [], depth + 1)
                taken = {id(g) for g in (*over, *under)}
                glyphs[:] = [g for g in glyphs if id(g) not in taken]
                item.x0 = min(item.x0, *(g.x0 for g in (*over, *under)))
                item.x1 = max(item.x1, *(g.x1 for g in (*over, *under)))
        glyphs[:] = [g for g in glyphs if g is not operator]
        result.append(item)
    return result + take_named_limits(glyphs, main, depth)


def take_named_limits(glyphs, main, depth):
    """lim, max and the like with what stands under them."""
    result = []
    letters = sorted((g for g in glyphs if g.size > 0.85 * main and len(g.c) == 1 and 'a' <= g.c.lower() <= 'z' and letter(g)[1] == 'rm'),
                     key=lambda g: (round(g.base, 1), g.x0))
    words = []
    for glyph in letters:
        if words and abs(words[-1][-1].base - glyph.base) < 0.05 * main and -0.1 * main < glyph.x0 - words[-1][-1].x1 < 0.1 * main:
            words[-1].append(glyph)
        else:
            words.append([glyph])
    for word in words:
        name = ''.join(g.c for g in word)
        if name not in LIMIT_FUNCTIONS:
            continue
        x0, y0, x1, y1 = box_of(word)
        under = cluster_at([g for g in glyphs if g.size < 0.85 * main and g.base > word[0].base + 0.5 * main], (x0 + x1) / 2, y1, 1, main)
        if not under:
            continue
        item = Item(rf'\operatorname*{{{name}}}' if name.startswith('arg') else '\\' + name, (x0, y0, x1, y1), word[0].base, main, char='word')
        item.limits, item.sub = True, to_tex(under, [], depth + 1)
        item.x0, item.x1 = min(x0, *(g.x0 for g in under)), max(x1, *(g.x1 for g in under))
        used = {id(g) for g in (*word, *under)}
        glyphs[:] = [g for g in glyphs if id(g) not in used]
        result.append(item)
    return result


def cluster_at(small, centre, edge, direction, main):
    """Small characters centred over (or under) a sum, joined sideways while they touch."""
    row = [g for g in small if (0 <= direction * ((g.base if direction < 0 else g.y0) - edge) + 0.35 * main < 0.95 * main)]
    chosen = [g for g in row if g.x0 - 0.1 * main <= centre <= g.x1 + 0.1 * main]
    if not chosen:
        chosen = sorted(row, key=lambda g: abs((g.x0 + g.x1) / 2 - centre))[:1]
        if not chosen or abs((chosen[0].x0 + chosen[0].x1) / 2 - centre) > 0.7 * main:
            return []
    changed = True
    while changed:
        changed = False
        x0, x1 = min(g.x0 for g in chosen), max(g.x1 for g in chosen)
        for glyph in row:
            if glyph not in chosen and glyph.x0 - x1 < 0.3 * main and x0 - glyph.x1 < 0.3 * main:
                chosen.append(glyph)
                changed = True
    x0, x1 = min(g.x0 for g in chosen), max(g.x1 for g in chosen)
    if abs((x0 + x1) / 2 - centre) > 0.45 * main + 0.1 * (x1 - x0):
        return []
    return chosen


def take_accents(line, rules, main):
    accents = [item for item in line if item.char in ACCENTS and item.glyph is not None]
    for accent in accents:
        under = [item for item in line if item is not accent and item.char not in ACCENTS and
                 min(item.x1, accent.x1) - max(item.x0, accent.x0) > 0.3 * min(item.x1 - item.x0, accent.x1 - accent.x0) and
                 abs(item.base - accent.base) < 0.45 * main]
        if not under:
            if accent.char in '^~`´':
                raise NotReadable('a loose accent')
            raise NotReadable('an accent over nothing')
        target = min(under, key=lambda item: abs((item.x0 + item.x1) - (accent.x0 + accent.x1)))
        body = wrap_style(target)
        if len(under) > 1 and accent.char in '\u0302\u0303':
            under.sort(key=lambda item: item.x0)
            body = write(under, main)
            for item in under:
                if item is not target:
                    line.remove(item)
            target.x0, target.x1 = under[0].x0, under[-1].x1
        target.tex, target.style = f'{ACCENTS[accent.char]}{{{body}}}', ''
        target.char = 'accented'
        line.remove(accent)
    # A rule right over characters is a bar; under them, an underline
    for x0, y0, x1, y1 in rules:
        covered = [item for item in line if within(item, x0, x1, 0.05 * main) and item.x0 > x0 - 0.3 * main and item.x1 < x1 + 0.3 * main]
        covered = [item for item in covered if -0.35 * main < (item.base - 0.7 * item.size) - y1 < 0.3 * main or
                   0 < item.base - y0 < 1.3 * main]
        if not covered:
            if x1 - x0 > 1.5 * main:
                raise NotReadable('a rule that belongs to nothing')
            continue
        covered.sort(key=lambda item: item.x0)
        if y0 > max(item.base for item in covered):
            raise NotReadable('an underline')
        first = covered[0]
        tex = write(covered, main)
        first.tex, first.style = rf'\{"bar" if len(covered) == 1 else "overline"}{{{tex}}}', ''
        first.x1, first.char = covered[-1].x1, 'accented'
        for item in covered[1:]:
            line.remove(item)
    return line


def wrap_style(item):
    if item.style == 'rm':
        return rf'\mathrm{{{item.tex}}}'
    if item.style == 'bf':
        return rf'\mathbf{{{item.tex}}}'
    if item.style == 'tt':
        return rf'\mathtt{{{item.tex}}}'
    return item.tex


def attach_scripts(line, main, depth):
    """Hang smaller characters on the full-size one before them."""
    line = sorted(line, key=lambda item: (item.x0, item.x1))
    if not line:
        raise NotReadable('empty')
    full = [item for item in line if item.size > 0.85 * main and item.glyph is not None and item.glyph.font.kind != 'big'
            and item.char not in OPERATORS]
    others = [item for item in line if item.size > 0.85 * main]
    reference = full or others
    bases = [round(item.base, 1) for item in reference]
    base = max(dict.fromkeys(bases), key=bases.count)
    result = []
    index = 0

    def is_small(item):
        # TeX has no smaller size for the scripts of a script's script
        return item.size <= 0.85 * main or depth > 0 and item.glyph is not None and item.glyph.font.kind != 'big' and \
            item.char not in OPERATORS and item.char != '√' and 0.15 * main < abs(base - item.base) < 0.6 * main

    while index < len(line):
        item = line[index]
        small = is_small(item)
        shift = base - item.base  # up is positive
        if not small or (abs(shift) < 0.06 * main):
            big = item.glyph is None or item.glyph.font.kind == 'big' or item.char in OPERATORS or item.char in ('frac', 'grid')
            tolerance = 0.6 * main if big else 0.12 * main
            if not small and abs(shift) > tolerance and not (item.glyph is not None and item.char == '√'):
                raise NotReadable('more than one line')
            result.append(item)
            index += 1
            continue
        # A run of small characters: superscripts and subscripts of what came before
        run = []
        while index < len(line) and is_small(line[index]) and (abs(base - line[index].base) >= 0.06 * main or
                                                                 run and line[index].size < 0.85 * run[-1].size):
            if run and line[index].x0 - max(i.x1 for i in run) > 0.5 * main:
                break
            run.append(line[index])
            index += 1
        edge = main * 0.1
        big_owner = bool(result) and (result[-1].char in OPERATORS or result[-1].char in ('frac', 'grid') or
                                      (result[-1].glyph is not None and result[-1].glyph.font.kind == 'big'))
        if big_owner:
            centre = middle(result[-1])
            ups = [i for i in run if i.base - 0.3 * i.size < centre]
        else:
            ups = [i for i in run if base - i.base > edge]
        downs = [i for i in run if i not in ups]
        # Scripts of scripts sit nearer to the line; keep them with their owner
        ups, downs = regroup(ups, downs, base, main)
        sup = scripts_tex(ups, depth) if ups else None
        sub = scripts_tex(downs, depth) if downs else None
        if not result:
            owner = Item('{}', (run[0].x0, run[0].y0, run[0].x0, run[0].y1), base, main)
            result.append(owner)
        owner = result[-1]
        if (sup and owner.sup) or (sub and owner.sub):
            raise NotReadable('two scripts in one place')
        owner.sup, owner.sub = sup or owner.sup, sub or owner.sub
        owner.x1 = max(owner.x1, *(i.x1 for i in run))
    return result


def regroup(ups, downs, base, main):
    """The subscript of a superscript can reach below the dividing line, and the other way round."""
    if not ups or not downs:
        return ups, downs
    largest = max(i.size for i in (*ups, *downs))
    for source, target in ((downs, ups), (ups, downs)):
        for item in list(source):
            if item.size < 0.85 * largest and not any(other.size > 0.85 * largest and abs(other.x1 - item.x0) < 0.35 * main for other in source if other is not item):
                near = [other for other in target if other.size > 0.85 * largest and abs(other.x1 - item.x0) < 0.35 * main]
                if near:
                    source.remove(item)
                    target.append(item)
    return ups, downs


def scripts_tex(run, depth):
    if depth > MAX_DEPTH:
        raise NotReadable('too deep')
    if all(item.char == '′' for item in run):
        return r'\prime' * len(run) if len(run) > 1 else r'\prime'
    for item in run:
        if item.char == '°':
            item.tex = r'\circ'
    size = max(item.size for item in run)
    lines = baselines(run, size)
    if len(lines) > 1:
        raise NotReadable('scripts on two lines')
    return write(attach_scripts(run, size, depth + 1), size, tight=True)


def write(line, main, tight=False):
    """Join the items of one line."""
    line = sorted(line, key=lambda item: item.x0)
    out = []
    depth_stack = []
    index = 0
    while index < len(line):
        item = line[index]
        style = item.style
        if style in ('rm', 'bf', 'tt') and item.tex.isalpha() or (style in ('bf', 'tt') and item.tex.isalnum()):
            word = [item]
            while (index + 1 < len(line) and line[index + 1].style == style and line[index + 1].tex.isalnum() and
                   not word[-1].sup and not word[-1].sub and line[index + 1].x0 - word[-1].x1 < 0.12 * main):
                index += 1
                word.append(line[index])
            tex = word_tex(''.join(i.tex for i in word), style)
            item = Item(tex, box_of(word), item.base, item.size)
            item.sup, item.sub = word[-1].sup, word[-1].sub
            item.char = 'word'
        elif item.glyph is not None and item.glyph.font.kind == 'big' and item.char in '()[]{}⌊⌋⌈⌉⟨⟩|‖/' and item.y1 - item.y0 > 1.05 * main:
            tex = COMMANDS.get(item.char, item.char)
            ratio = (item.y1 - item.y0) / main
            size = r'\big' if ratio < 1.5 else r'\Big' if ratio < 2.1 else r'\bigg' if ratio < 2.7 else r'\Bigg'
            side = 'l' if item.char in OPENING else 'r' if item.char in CLOSING else None
            if side is None:
                side = 'r' if any(entry == item.char for entry in depth_stack) else 'l'
                if side == 'l':
                    depth_stack.append(item.char)
                else:
                    depth_stack.remove(item.char)
            item.tex = f'{size}{side}{tex}'
        text = item.tex
        previous = line_space(out, item, main)
        if previous:
            out.append(previous)
        if item.limits:
            text += (f'_{{{item.sub}}}' if item.sub else '') + (f'^{{{item.sup}}}' if item.sup else '')
        else:
            if item.sub:
                text += f'_{{{item.sub}}}'
            if item.sup:
                text += f'{{}}^{{{item.sup}}}' if item.tex.endswith('^{\\circ}') else f'^{{{item.sup}}}'
        out.append((text, item))
        index += 1
    tex, before = '', None
    for entry in out:
        piece = entry if isinstance(entry, str) else entry[0]
        char = None if isinstance(entry, str) else entry[1].char
        sign = bool(char) and char in '+-−±∓' and (before is None or before in RELATIONS or before in BINARY or before in '([{,|⟨')
        spaced = bool(char) and not tight and not sign and (char in RELATIONS or char in BINARY)
        if tex and piece[:1].isalpha() and ends_with_command(tex):
            tex += ' '
        elif tex and spaced:
            tex = tex.rstrip() + ' '
        tex += piece
        if spaced or char == ',' and not tight:
            tex += ' '
        if not isinstance(entry, str):
            before = char or 'x'
    return tex.strip().replace('^{\\prime\\prime\\prime}', "'''").replace('^{\\prime\\prime}', "''").replace('^{\\prime}', "'")


def ends_with_command(tex):
    index = len(tex)
    while index and tex[index - 1].isalpha():
        index -= 1
    return index < len(tex) and index > 0 and tex[index - 1] == '\\'


def word_tex(word, style):
    if style == 'rm':
        if word in FUNCTIONS:
            return '\\' + word
        if len(word) > 1:
            return rf'\operatorname{{{word}}}' if word in ('argmax', 'argmin', 'sgn', 'tr', 'rank', 'diag', 'Var', 'Cov', 'div', 'curl', 'grad') else rf'\mathrm{{{word}}}'
        return rf'\mathrm{{{word}}}'
    return rf'\math{style}{{{word}}}'


def line_space(out, item, main):
    """Wide spaces that TeX would not make by itself."""
    if not out:
        return None
    last = out[-1][1] if not isinstance(out[-1], str) else None
    if last is None:
        return None
    gap = item.x0 - last.x1
    if gap > 1.6 * main:
        return r'\qquad '
    if gap > 0.8 * main:
        return r'\quad '
    if gap > 0.42 * main and item.char == 'word' and last.char == 'word':
        return r'\ '
    if last.char == 'word' and item.char == 'word' and gap > 0.2 * main:
        return r'\ '
    if gap > 0.24 * main and (last.tex.startswith(r'\mathrm{') and len(last.tex) > 10 and item.style in ('it', '') and item.char.isalnum() or
                              item.tex.startswith(r'\mathrm{') and len(item.tex) > 10 and last.char.isalnum()):
        return r'\ '  # words in a formula, such as "if"
    return None
