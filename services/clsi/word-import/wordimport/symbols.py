"""Characters: what LaTeX needs instead of them, in text and in maths."""

import re
import unicodedata

# ---------------------------------------------------------------- maths

GREEK = {
    'α': 'alpha', 'β': 'beta', 'γ': 'gamma', 'δ': 'delta', 'ϵ': 'epsilon',
    'ε': 'varepsilon', 'ζ': 'zeta', 'η': 'eta', 'θ': 'theta', 'ϑ': 'vartheta',
    'ι': 'iota', 'κ': 'kappa', 'ϰ': 'varkappa', 'λ': 'lambda', 'μ': 'mu',
    'µ': 'mu', 'ν': 'nu', 'ξ': 'xi', 'π': 'pi', 'ϖ': 'varpi', 'ρ': 'rho',
    'ϱ': 'varrho', 'σ': 'sigma', 'ς': 'varsigma', 'τ': 'tau', 'υ': 'upsilon',
    'ϕ': 'phi', 'φ': 'varphi', 'χ': 'chi', 'ψ': 'psi', 'ω': 'omega',
    'Γ': 'Gamma', 'Δ': 'Delta', 'Θ': 'Theta', 'Λ': 'Lambda', 'Ξ': 'Xi',
    'Π': 'Pi', 'Σ': 'Sigma', 'Υ': 'Upsilon', 'Φ': 'Phi', 'Ψ': 'Psi',
    'Ω': 'Omega', 'Ω': 'Omega', '∆': 'Delta', 'ϝ': 'digamma',
}
# Capital Greek letters that look like Latin ones have no command
GREEK_LATIN = dict(zip('ΑΒΕΖΗΙΚΜΝΟΡΤΧο', 'ABEZHIKMNOPTXo'))

MATH = {
    # relations
    '≤': r'\leq', '≥': r'\geq', '≠': r'\neq', '≈': r'\approx', '≡': r'\equiv',
    '≅': r'\cong', '≃': r'\simeq', '∼': r'\sim', '∝': r'\propto',
    '≪': r'\ll', '≫': r'\gg', '⋘': r'\lll', '⋙': r'\ggg', '≺': r'\prec',
    '≻': r'\succ', '≼': r'\preccurlyeq', '≽': r'\succcurlyeq',
    '⪯': r'\preceq', '⪰': r'\succeq', '≐': r'\doteq', '≑': r'\doteqdot',
    '≜': r'\triangleq', '≝': r'\overset{\mathrm{def}}{=}', '≟': r'\overset{?}{=}',
    '≔': ':=', '≕': '=:', '⩽': r'\leqslant', '⩾': r'\geqslant',
    '≦': r'\leqq', '≧': r'\geqq', '≲': r'\lesssim', '≳': r'\gtrsim',
    '≶': r'\lessgtr', '≷': r'\gtrless', '≮': r'\nless', '≯': r'\ngtr',
    '≰': r'\nleq', '≱': r'\ngeq', '≢': r'\not\equiv', '≉': r'\not\approx',
    '≁': r'\nsim', '≇': r'\ncong', '≄': r'\not\simeq', '≊': r'\approxeq',
    '≍': r'\asymp', '≏': r'\bumpeq', '≎': r'\Bumpeq', '≖': r'\eqcirc',
    '≗': r'\circeq', '≙': r'\overset{\wedge}{=}', '≬': r'\between',
    '∣': r'\mid', '∤': r'\nmid', '∥': r'\parallel', '∦': r'\nparallel',
    '⊥': r'\perp', '⟂': r'\perp', '⊢': r'\vdash', '⊣': r'\dashv',
    '⊨': r'\models', '⊩': r'\Vdash', '⊪': r'\Vvdash', '⊬': r'\nvdash',
    '⊭': r'\nvDash', '⋈': r'\bowtie', '⌢': r'\frown', '⌣': r'\smile',
    '⩵': '==', '⋚': r'\lesseqgtr', '⋛': r'\gtreqless',
    # sets and logic
    '∈': r'\in', '∉': r'\notin', '∋': r'\ni', '∌': r'\not\ni', '∊': r'\in',
    '∍': r'\ni', '⊂': r'\subset', '⊃': r'\supset', '⊆': r'\subseteq',
    '⊇': r'\supseteq', '⊄': r'\not\subset', '⊅': r'\not\supset',
    '⊈': r'\nsubseteq', '⊉': r'\nsupseteq', '⊊': r'\subsetneq',
    '⊋': r'\supsetneq', '⊏': r'\sqsubset', '⊐': r'\sqsupset',
    '⊑': r'\sqsubseteq', '⊒': r'\sqsupseteq', '⋐': r'\Subset', '⋑': r'\Supset',
    '∪': r'\cup', '∩': r'\cap', '⊎': r'\uplus', '⊓': r'\sqcap',
    '⊔': r'\sqcup', '⋓': r'\Cup', '⋒': r'\Cap', '∖': r'\setminus',
    '⧵': r'\setminus', '∅': r'\emptyset', '⌀': r'\varnothing',
    '∀': r'\forall', '∃': r'\exists', '∄': r'\nexists', '¬': r'\neg',
    '∧': r'\wedge', '∨': r'\vee', '⊻': r'\veebar', '⊼': r'\barwedge',
    '⋏': r'\curlywedge', '⋎': r'\curlyvee', '∴': r'\therefore',
    '∵': r'\because', '⊤': r'\top', '∎': r'\blacksquare',
    # operators
    '±': r'\pm', '∓': r'\mp', '×': r'\times', '÷': r'\div', '⋅': r'\cdot',
    '·': r'\cdot', '∙': r'\bullet', '•': r'\bullet', '∘': r'\circ',
    '∗': r'\ast', '⋆': r'\star', '★': r'\bigstar', '⊕': r'\oplus',
    '⊖': r'\ominus', '⊗': r'\otimes', '⊘': r'\oslash', '⊙': r'\odot',
    '⊚': r'\circledcirc', '⊛': r'\circledast', '⊝': r'\circleddash',
    '⊞': r'\boxplus', '⊟': r'\boxminus', '⊠': r'\boxtimes', '⊡': r'\boxdot',
    '⋉': r'\ltimes', '⋊': r'\rtimes', '⋋': r'\leftthreetimes',
    '⋌': r'\rightthreetimes', '∔': r'\dotplus', '≀': r'\wr', '†': r'\dagger',
    '‡': r'\ddagger', '⨿': r'\amalg', '⋄': r'\diamond', '⨯': r'\times',
    '⋇': r'\divideontimes', '⋖': r'\lessdot', '⋗': r'\gtrdot', '∸': r'\dot{-}',
    '−': '-', '∕': '/', '⁄': '/', '√': r'\surd', '∛': r'\sqrt[3]{\,}',
    '∜': r'\sqrt[4]{\,}', '‐': '-', '‑': '-', '‒': '-', '–': '-', '—': r'\text{---}',
    # large operators
    '∑': r'\sum', '∏': r'\prod', '∐': r'\coprod', '∫': r'\int',
    '∬': r'\iint', '∭': r'\iiint', '⨌': r'\iiiint', '∮': r'\oint',
    '∯': r'\oiint', '∰': r'\oiiint', '⋃': r'\bigcup', '⋂': r'\bigcap',
    '⋁': r'\bigvee', '⋀': r'\bigwedge', '⨁': r'\bigoplus',
    '⨂': r'\bigotimes', '⨀': r'\bigodot', '⨄': r'\biguplus',
    '⨆': r'\bigsqcup', '∱': r'\int', '∲': r'\oint', '∳': r'\oint',
    # arrows
    '←': r'\leftarrow', '→': r'\rightarrow', '↑': r'\uparrow',
    '↓': r'\downarrow', '↔': r'\leftrightarrow', '↕': r'\updownarrow',
    '⇐': r'\Leftarrow', '⇒': r'\Rightarrow', '⇑': r'\Uparrow',
    '⇓': r'\Downarrow', '⇔': r'\Leftrightarrow', '⇕': r'\Updownarrow',
    '↖': r'\nwarrow', '↗': r'\nearrow', '↘': r'\searrow', '↙': r'\swarrow',
    '↦': r'\mapsto', '↪': r'\hookrightarrow', '↩': r'\hookleftarrow',
    '⇀': r'\rightharpoonup', '⇁': r'\rightharpoondown',
    '↼': r'\leftharpoonup', '↽': r'\leftharpoondown',
    '⇌': r'\rightleftharpoons', '⇋': r'\leftrightharpoons',
    '⇄': r'\rightleftarrows', '⇆': r'\leftrightarrows',
    '⇉': r'\rightrightarrows', '⇇': r'\leftleftarrows', '⇈': r'\upuparrows',
    '⇊': r'\downdownarrows', '↠': r'\twoheadrightarrow',
    '↞': r'\twoheadleftarrow', '↣': r'\rightarrowtail',
    '↢': r'\leftarrowtail', '⇝': r'\rightsquigarrow',
    '↝': r'\rightsquigarrow', '↭': r'\leftrightsquigarrow',
    '⟵': r'\longleftarrow', '⟶': r'\longrightarrow',
    '⟷': r'\longleftrightarrow', '⟸': r'\Longleftarrow',
    '⟹': r'\Longrightarrow', '⟺': r'\Longleftrightarrow',
    '⟼': r'\longmapsto', '↚': r'\nleftarrow', '↛': r'\nrightarrow',
    '↮': r'\nleftrightarrow', '⇍': r'\nLeftarrow', '⇏': r'\nRightarrow',
    '⇎': r'\nLeftrightarrow', '↶': r'\curvearrowleft',
    '↷': r'\curvearrowright', '↺': r'\circlearrowleft',
    '↻': r'\circlearrowright', '↿': r'\upharpoonleft',
    '↾': r'\upharpoonright', '⇃': r'\downharpoonleft',
    '⇂': r'\downharpoonright', '⇚': r'\Lleftarrow', '⇛': r'\Rrightarrow',
    '↰': r'\Lsh', '↱': r'\Rsh', '⊸': r'\multimap', '➔': r'\rightarrow',
    '➜': r'\rightarrow', '➝': r'\rightarrow', '➞': r'\rightarrow',
    '➡': r'\Rightarrow', '⬅': r'\Leftarrow', '⬆': r'\Uparrow',
    '⬇': r'\Downarrow', '⟩': r'\rangle', '⟨': r'\langle', '〈': r'\langle',
    '〉': r'\rangle', '⟪': r'\langle\!\langle', '⟫': r'\rangle\!\rangle',
    '⌈': r'\lceil', '⌉': r'\rceil', '⌊': r'\lfloor', '⌋': r'\rfloor',
    '‖': r'\|', '⟦': r'[\![', '⟧': r']\!]',
    # letters and others
    '∞': r'\infty', '∂': r'\partial', '∇': r'\nabla', 'ℏ': r'\hbar',
    'ħ': r'\hbar', 'ℓ': r'\ell', 'ℜ': r'\Re', 'ℑ': r'\Im', '℘': r'\wp',
    'ℵ': r'\aleph', 'ℶ': r'\beth', 'ℷ': r'\gimel', 'ℸ': r'\daleth',
    'ı': r'\imath', 'ȷ': r'\jmath', '𝚤': r'\imath', '𝚥': r'\jmath',
    'ð': r'\eth', '℧': r'\mho', '∁': r'\complement', 'Ⅎ': r'\Finv',
    '⅁': r'\Game', '∠': r'\angle', '∡': r'\measuredangle',
    '∢': r'\sphericalangle', '△': r'\triangle', '▵': r'\triangle',
    '▽': r'\triangledown', '▲': r'\blacktriangle', '▼': r'\blacktriangledown',
    '▴': r'\blacktriangle', '▾': r'\blacktriangledown',
    '◁': r'\triangleleft', '▷': r'\triangleright', '◀': r'\blacktriangleleft',
    '▶': r'\blacktriangleright', '⊲': r'\vartriangleleft',
    '⊳': r'\vartriangleright', '⊴': r'\trianglelefteq',
    '⊵': r'\trianglerighteq', '□': r'\square', '◻': r'\square',
    '☐': r'\square', '■': r'\blacksquare', '◼': r'\blacksquare',
    '▪': r'\blacksquare', '▫': r'\square', '◊': r'\lozenge', '⧫': r'\blacklozenge',
    '♦': r'\blacklozenge', '◆': r'\blacklozenge', '◇': r'\Diamond',
    '○': r'\bigcirc', '◯': r'\bigcirc', '●': r'\bullet', '♠': r'\spadesuit',
    '♥': r'\heartsuit', '♣': r'\clubsuit', '♢': r'\diamondsuit',
    '♡': r'\heartsuit', '♯': r'\sharp', '♭': r'\flat', '♮': r'\natural',
    '✓': r'\checkmark', '✔': r'\checkmark', '☑': r'\boxed{\checkmark}',
    '☒': r'\boxtimes', '✗': r'\times', '✘': r'\times', '✕': r'\times',
    '✖': r'\times', '…': r'\ldots', '⋯': r'\cdots', '⋮': r'\vdots',
    '⋰': r'\iddots', '⋱': r'\ddots', '′': "'", '″': "''", '‴': "'''",
    '⁗': "''''", '‵': r'\backprime', '°': r'^{\circ}', '℃': r'^{\circ}\mathrm{C}',
    '℉': r'^{\circ}\mathrm{F}', 'Å': r'\text{\AA}', 'Å': r'\text{\AA}',
    '∶': ':', '%': r'\%', '#': r'\#', '&': r'\&', '$': r'\$', '_': r'\_',
    '{': r'\{', '}': r'\}', '\\': r'\backslash', '~': r'\sim', '^': r'\hat{\ }',
    '§': r'\S', '¶': r'\P', '©': r'\text{\textcopyright}', '£': r'\pounds',
    '€': r'\text{\texteuro}', '¥': r'\yen', '∆': r'\Delta', '¢': r'\text{\textcent}',
    '™': r'\text{\texttrademark}', '℠': r'\text{\textsuperscript{SM}}',
    '|': '|', '¦': '|', '＝': '=', '＋': '+', '－': '-', '⁡': '', '⁢': '',
    '⁣': '', '⁤': '', '\u200b': '', '\u200c': '', '\u200d': '', '\ufeff': '',
    '\u2009': r'\,', '\u2006': r'\,', '\u200a': r'\,', '\u202f': r'\,',
    '\u2005': r'\:', '\u205f': r'\:', '\u2004': r'\;', '\u2002': r'\enspace ',
    '\u2003': r'\quad ', '\u00a0': r'\ ', '\u2007': r'\ ', '\u2008': r'\,',
}
MATH.update({char: '\\' + name for char, name in GREEK.items()})
MATH.update(GREEK_LATIN)

SUPERS = dict(zip('⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱᵅˠ', '0123456789+-=()niαγ'))
SUBS = dict(zip('₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₒₓₕₖₗₘₙₚₛₜᵢⱼᵣᵤᵥ', '0123456789+-=()aeoxhklmnpstijruv'))

# Alphabets of U+1D400 on and of the letterlike symbols: (command, letter)
LETTERLIKE = {
    'ℂ': ('mathbb', 'C'), 'ℍ': ('mathbb', 'H'), 'ℕ': ('mathbb', 'N'),
    'ℙ': ('mathbb', 'P'), 'ℚ': ('mathbb', 'Q'), 'ℝ': ('mathbb', 'R'),
    'ℤ': ('mathbb', 'Z'), 'ℬ': ('mathcal', 'B'), 'ℰ': ('mathcal', 'E'),
    'ℱ': ('mathcal', 'F'), 'ℋ': ('mathcal', 'H'), 'ℐ': ('mathcal', 'I'),
    'ℒ': ('mathcal', 'L'), 'ℳ': ('mathcal', 'M'), 'ℛ': ('mathcal', 'R'),
    'ℌ': ('mathfrak', 'H'), 'ℭ': ('mathfrak', 'C'), 'ℨ': ('mathfrak', 'Z'),
    'ℯ': ('', 'e'), 'ℊ': ('', 'g'), 'ℴ': ('', 'o'), 'ℎ': ('', 'h'),
    'ⅆ': ('mathrm', 'd'), 'ⅇ': ('mathrm', 'e'), 'ⅈ': ('mathrm', 'i'),
    'ⅉ': ('mathrm', 'j'), 'ⅅ': ('mathrm', 'D'), 'ℽ': ('mathbb', 'γ'),
}
STYLES = [
    # The order of the words in the Unicode names matters
    ('BOLD ITALIC', 'boldsymbol'), ('SANS-SERIF BOLD ITALIC', 'mathsf'),
    ('SANS-SERIF BOLD', 'mathsf'), ('SANS-SERIF ITALIC', 'mathsf'),
    ('SANS-SERIF', 'mathsf'), ('BOLD SCRIPT', 'mathcal'), ('SCRIPT', 'mathcal'),
    ('BOLD FRAKTUR', 'mathfrak'), ('FRAKTUR', 'mathfrak'),
    ('DOUBLE-STRUCK', 'mathbb'), ('MONOSPACE', 'mathtt'), ('BOLD', 'mathbf'),
    ('ITALIC', ''),
]


def math_alphabet(char):
    """('mathbb', 'R') for a letter of a mathematical alphabet, else None."""
    if char in LETTERLIKE:
        return LETTERLIKE[char]
    if not 0x1D400 <= ord(char) <= 0x1D7FF:
        return None
    plain = unicodedata.normalize('NFKC', char)
    name = unicodedata.name(char, '')
    if not name.startswith('MATHEMATICAL ') or plain == char:
        return None
    rest = name[len('MATHEMATICAL '):]
    for words, command in STYLES:
        if rest.startswith(words + ' '):
            if command == 'mathbf' and (plain in GREEK or plain in GREEK_LATIN):
                command = 'boldsymbol'
            return command, plain
    return '', plain


def raised(char):
    """('^' or '_', the plain letters) of a small raised or lowered character."""
    if char in SUPERS:
        return '^', SUPERS[char]
    if char in SUBS:
        return '_', SUBS[char]
    kind, *codes = unicodedata.decomposition(char).split() or ['']
    if kind in ('<super>', '<sub>'):
        return '^' if kind == '<super>' else '_', ''.join(chr(int(c, 16)) for c in codes)
    return None


def _join_math(parts):
    """Join TeX pieces, adding a space where a command would run into a letter."""
    out = ''
    for part in parts:
        if out and part[:1].isalpha():
            match = re.search(r'\\[A-Za-z]+$', out)
            if match and not _escaped(out, match.start()):
                out += ' '
        out += part
    return out


def math_char(char):
    """LaTeX for one character in maths. A command ends without a space."""
    if char.isascii() and char.isalnum():
        return char
    if char in MATH:
        return MATH[char]
    alphabet = math_alphabet(char)
    if alphabet:
        command, letter = alphabet
        inner = math_char(letter)
        if command in ('mathcal', 'mathbb') and not (
                letter.isascii() and letter.isupper()):
            # These fonts only have capitals
            command = ''
        return f'\\{command}{{{inner}}}' if command else inner
    small = raised(char)
    if small:
        inner = [math_char(c) for c in small[1]]
        return None if None in inner else small[0] + '{' + _join_math(inner) + '}'
    if char.isascii():
        return char
    if unicodedata.combining(char):
        return ''
    if char.isspace():
        return r'\ '
    decomposed = unicodedata.normalize('NFKC', char)
    if decomposed != char and all(c.isascii() or c in MATH for c in decomposed):
        return _join_math([math_char(c) for c in decomposed])
    return None


def _brace_end(text, start):
    """Index right after the '}' matching text[start] == '{', or None."""
    depth = 0
    index = start
    while index < len(text):
        char = text[index]
        if char == '\\':
            index += 2
            continue
        if char == '{':
            depth += 1
        elif char == '}':
            depth -= 1
            if depth == 0:
                return index + 1
        index += 1
    return None


def _escaped(text, index):
    backslashes = 0
    at = index - 1
    while at >= 0 and text[at] == '\\':
        backslashes += 1
        at -= 1
    return backslashes % 2 == 1


def _group_start(text, close_idx):
    """Index of the unescaped '{' matching text[close_idx] == '}', or None."""
    depth = 0
    at = close_idx
    while at >= 0:
        char = text[at]
        if char == '}' and not _escaped(text, at):
            depth += 1
        elif char == '{' and not _escaped(text, at):
            depth -= 1
            if depth == 0:
                return at
        at -= 1
    return None


def _escaped_brace_start(text, close_idx):
    """Index of the '\\{' matching '\\}' ending at close_idx, else close_idx - 1."""
    esc_depth = 1
    raw_depth = 0
    at = close_idx - 2
    while at >= 0:
        char = text[at]
        if char == '}':
            if _escaped(text, at):
                esc_depth += 1
                at -= 2
                continue
            raw_depth += 1
        elif char == '{':
            if _escaped(text, at):
                esc_depth -= 1
                if esc_depth == 0:
                    return at - 1 if raw_depth == 0 else close_idx - 1
                at -= 2
                continue
            if raw_depth == 0:
                return close_idx - 1
            raw_depth -= 1
        at -= 1
    return close_idx - 1


def _cmd_start(text, end):
    """Start index of an unescaped \\cmd ending at end, or None."""
    at = end
    while at > 0 and text[at - 1].isascii() and text[at - 1].isalpha():
        at -= 1
    if at < end and at > 0 and text[at - 1] == '\\' and not _escaped(text, at - 1):
        return at - 1
    return None


def _atom_start(text):
    """Start index of the last TeX atom at the end of text, or None."""
    end = len(text)
    if end == 0:
        return None
    if text[end - 1] == '}' and not _escaped(text, end - 1):
        start = _group_start(text, end - 1)
        if start is None:
            return None
        # Include optional preceding groups/brackets and leading command iteratively
        group = start
        while True:
            if group > 0 and text[group - 1] == ']' and not _escaped(text, group - 1):
                bracket = text.rfind('[', 0, group - 1)
                if bracket >= 0:
                    cmd = _cmd_start(text, bracket)
                    if cmd is not None:
                        return cmd
            cmd = _cmd_start(text, group)
            if cmd is not None:
                return cmd
            if group > 0 and text[group - 1] == '}' and not _escaped(text, group - 1):
                prev = _group_start(text, group - 1)
                if prev is None:
                    break
                group = prev
                continue
            break
        return start
    right = re.search(r'\\right(?:\.|\\[A-Za-z]+|\\.|[^A-Za-z\s])$', text)
    if right and not _escaped(text, right.start()):
        depth = 1
        at = right.start()
        while at > 0 and depth:
            pos = text.rfind('\\', 0, at)
            if pos < 0:
                return None
            run_start = pos
            while run_start > 0 and text[run_start - 1] == '\\':
                run_start -= 1
            at = run_start
            if (pos - run_start) % 2 == 1:
                continue
            if text.startswith(r'\right', pos):
                after = pos + 6
                if after == end or not (text[after].isascii() and text[after].isalpha()):
                    depth += 1
            elif text.startswith(r'\left', pos):
                after = pos + 5
                if after == end or not (text[after].isascii() and text[after].isalpha()):
                    depth -= 1
                    if depth == 0:
                        return pos
        return None
    if text[end - 1] == '}' and _escaped(text, end - 1):
        return _escaped_brace_start(text, end - 1)
    if text[end - 1] == '\\' or text[end - 1] in '+-=<>([{,;:*/| \t\n':
        return None
    cmd = _cmd_start(text, end)
    if cmd is not None:
        return cmd
    if _escaped(text, end - 1):
        return end - 2
    return end - 1


_MAX_SCRIPT_DEPTH = 200
_SKIP_TEXT = re.compile(r'\\(?:text|operatorname|mbox)\{')
_CMD_OR_ESC = re.compile(r'\\[A-Za-z]+|\\.')


def _brace_script(prefix, text):
    """Wrap script text in braces, shielding a trailing unescaped backslash."""
    if text.endswith('\\') and not _escaped(text, len(text) - 1):
        text += ' '
    return prefix + '{' + text + '}'


def _merge_script(prefix, parts, depth):
    """Join script parts, resolve any clash created by joining, and brace them."""
    joined = _join_math(parts)
    if '^' in joined or '_' in joined:
        joined = _one_power(joined, depth + 1)
    return _brace_script(prefix, joined)


def _read_script(text, index):
    """(kind, content, next_index) for ^, _ or ' at index."""
    char = text[index]
    if char == "'":
        end = index
        while end < len(text) and text[end] == "'":
            end += 1
        return "'", text[index:end], end
    index += 1
    if index >= len(text):
        return char, '', index
    if text[index] == '{':
        end = _brace_end(text, index)
        if end is None:
            return None
        return char, text[index + 1:end - 1], end
    if text[index] == '\\':
        skip = _SKIP_TEXT.match(text, index)
        if skip:
            end = _brace_end(text, skip.end() - 1)
            if end is not None:
                return char, text[index:end], end
        match = _CMD_OR_ESC.match(text, index)
        if match:
            return char, match.group(), match.end()
    return char, text[index], index + 1


def _one_power(latex, depth):
    if depth >= _MAX_SCRIPT_DEPTH:
        return latex
    out = ''
    index = 0
    length = len(latex)
    while index < length:
        if latex[index] == '\\':
            skip = _SKIP_TEXT.match(latex, index)
            if skip:
                end = _brace_end(latex, skip.end() - 1)
                if end is not None:
                    out += latex[index:end]
                    index = end
                    continue
            match = _CMD_OR_ESC.match(latex, index)
            piece = match.group() if match else latex[index]
            out += piece
            index += len(piece)
            continue
        if latex[index] == '{':
            end = _brace_end(latex, index)
            if end is not None:
                inner = latex[index + 1:end - 1]
                if '^' in inner or '_' in inner:
                    inner = _one_power(inner, depth + 1)
                out += '{' + inner + '}'
                index = end
                continue
        if latex[index] not in "^_'":
            out += latex[index]
            index += 1
            continue
        start = index
        scripts = []
        changed = False
        scan = index
        while scan < length:
            gap = scan
            while gap < length and latex[gap] == ' ':
                gap += 1
            if gap >= length or latex[gap] not in "^_'":
                break
            item = _read_script(latex, gap)
            if item is None:
                break
            kind, content, next_index = item
            raw = latex[scan:next_index]
            if (kind in ('^', '_') and gap + 1 < length and latex[gap + 1] == '{'
                    and ('^' in content or '_' in content)):
                fixed = _one_power(content, depth + 1)
                if fixed != content:
                    content = fixed
                    raw = latex[scan:gap] + _brace_script(kind, fixed)
                    changed = True
            scripts.append((kind, content, raw))
            scan = next_index
        if not scripts:
            out += latex[start]
            index = start + 1
            continue
        sups = [c for k, c, _ in scripts if k == '^']
        subs = [c for k, c, _ in scripts if k == '_']
        primes = [c for k, c, _ in scripts if k == "'"]
        if len(sups) <= 1 and len(subs) <= 1 and not (sups and primes):
            out += ''.join(r for _, _, r in scripts) if changed else latex[start:scan]
            index = scan
            continue
        # Group scripts so each phase has at most one _ and either one ^ or primes
        phases = []
        for kind, content, _ in scripts:
            if kind == '_':
                continue
            if not phases or phases[-1][0] != kind:
                phases.append([kind, [content]])
            else:
                phases[-1][1].append(content)
        first_kind = scripts[0][0]
        if not phases:
            out += _merge_script('_', subs, depth)
        else:
            head_kind, head_parts = phases[0]
            head = (''.join(head_parts) if head_kind == "'"
                    else _merge_script('^', head_parts, depth))
            sub_piece = _merge_script('_', subs, depth) if subs else ''
            if len(phases) == 1:
                out += (sub_piece + head) if first_kind == '_' else (head + sub_piece)
            else:
                atom = _atom_start(out)
                base = '{}' if atom is None else out[atom:]
                combined = base + ((sub_piece + head) if first_kind == '_' else (head + sub_piece))
                for kind, parts in phases[1:]:
                    tail = (''.join(parts) if kind == "'"
                            else _merge_script('^', parts, depth))
                    combined = '{' + combined + '}' + tail
                out = (out + combined) if atom is None else (out[:atom] + combined)
        index = scan
    return out


def one_power(latex):
    """Keep at most one power and one index per atom, and avoid prime clashes."""
    return _one_power(latex, 0)


def math_text(text):
    """LaTeX for characters in maths, with spaces only where TeX needs them."""
    out = []
    after_command = False
    for char in text:
        piece = r'\ ' if char in ' \t\n' else math_char(char)
        if piece is None:
            piece = r'\text{' + char + '}'
        if after_command and piece[:1].isalpha():
            out.append(' ')
        out.append(piece)
        if piece:
            after_command = (
                piece[0] == '\\' and piece[1:].isalpha()
            ) or (piece[-1:].isalpha() and '\\' in piece
                  and piece[piece.rindex('\\') + 1:].isalpha())
    return one_power(''.join(out))


# ------------------------------------------------------------------ text

ESCAPES = {
    '\\': r'\textbackslash{}', '{': r'\{', '}': r'\}', '$': r'\$',
    '&': r'\&', '#': r'\#', '%': r'\%', '_': r'\_',
    '^': r'\textasciicircum{}', '~': r'\textasciitilde{}',
    '"': r'\textquotedbl{}', '<': r'\textless{}', '>': r'\textgreater{}',
    '|': r'\textbar{}', '`': r'\textasciigrave{}',
    '\u00a0': '~', '\u00ad': r'\-', '\u2011': r'\mbox{-}', '\u2010': '-',
    '\u2012': '--', '\u2013': '--', '\u2014': '---', '\u2015': '---',
    '\u2018': '`', '\u2019': "'", '\u201c': '``', '\u201d': "''",
    '\u2026': r'\ldots{}', '\u200b': r'\allowbreak{}', '\u2060': '',
    '\ufeff': '', '\u2002': r'\enspace{}', '\u2003': r'\quad{}',
    '\u2009': r'\,', '\u200a': r'\,', '\u202f': r'\,', '\u2007': '~',
    '\u2008': r'\,', '\u2004': r'\enspace{}', '\u2005': r'\enspace{}',
    '\u2006': r'\,', '\u200e': '', '\u200f': '', '\u202a': '', '\u202b': '',
    '\u202c': '', '\u202d': '', '\u202e': '', '\u2028': ' ', '\u2029': ' ',
    '\u201b': '`', '\u201f': '``', '\u2032': r'$^{\prime}$',
    '\u2033': r'$^{\prime\prime}$', '\ufffc': '',
}

# Text commands of the LaTeX kernel, which work with every engine
TEXT = {
    '•': r'\textbullet{}', '™': r'\texttrademark{}', '®': r'\textregistered{}',
    '©': r'\textcopyright{}', '€': r'\texteuro{}', '°': r'\textdegree{}',
    '±': r'\textpm{}', '×': r'\texttimes{}', '÷': r'\textdiv{}',
    '·': r'\textperiodcentered{}', 'µ': r'\textmu{}', '¢': r'\textcent{}',
    '¥': r'\textyen{}', '¦': r'\textbrokenbar{}', '¬': r'\textlnot{}',
    '¹': r'\textsuperscript{1}', '²': r'\textsuperscript{2}',
    '³': r'\textsuperscript{3}', 'ª': r'\textordfeminine{}',
    'º': r'\textordmasculine{}', '¼': r'\textonequarter{}',
    '½': r'\textonehalf{}', '¾': r'\textthreequarters{}',
    '¤': r'\textcurrency{}', '₹': r'\rupee{}', '¨': r'\textasciidieresis{}',
    '´': r'\textasciiacute{}', '¯': r'\textasciimacron{}',
    '†': r'\textdagger{}', '‡': r'\textdaggerdbl{}', '‰': r'\textperthousand{}',
    '‱': r'\textpertenthousand{}',
    '№': r'\textnumero{}', 'Ω': r'\textohm{}', '℮': r'\textestimated{}',
    '℃': r'\textcelsius{}', '⁄': r'\textfractionsolidus{}', '⅓': r'$\frac{1}{3}$',
    '⅔': r'$\frac{2}{3}$', '⅕': r'$\frac{1}{5}$', '⅛': r'$\frac{1}{8}$',
    '⅜': r'$\frac{3}{8}$', '⅝': r'$\frac{5}{8}$', '⅞': r'$\frac{7}{8}$',
    'Å': r'\AA{}', 'ﬁ': 'fi', 'ﬂ': 'fl', 'ﬀ': 'ff', 'ﬃ': 'ffi', 'ﬄ': 'ffl',
    '☎': r'Tel.', '✉': r'Email', '❖': r'$\blacklozenge$', '➢': r'$\blacktriangleright$',
    '➤': r'$\blacktriangleright$', '►': r'$\blacktriangleright$',
    '◄': r'$\blacktriangleleft$', '\u2043': '-', '⁃': '-',
    '⁎': '*', '‣': r'$\blacktriangleright$', '◦': r'$\circ$',
    '⦁': r'\textbullet{}', '⚫': r'\textbullet{}', '⚪': r'$\circ$',
    '⬤': r'\textbullet{}', '█': r'\rule{1ex}{1.5ex}',
}

# What pdfLaTeX prints by itself in the T1 encoding
T1 = set(
    'ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝÞßàáâãäåæçèéêëìíîïðñòóôõöøùúûüýþÿ'
    'ĂăĄąĆćČčĎďĐđĘęĚěĞğĹĺĽľŁłŃńŇňŐőŒœŔŕŘřŚśŞşŠšŢţŤťŮůŰűŸŹźŻżŽžİ'
    'ĀāĒēĪīŌōŪūĊċĖėĠġĨĩŨũĴĵŜŝĈĉĜĝĤĥŴŵŶŷĶķĻļŅņŖŗĢģ¡¿«»‹›‚„£§¶ıŋŊȚțȘș'
)

SCRIPTS = [
    ('Devanagari', 0x0900, 0x097F), ('Devanagari', 0xA8E0, 0xA8FF),
    ('Devanagari', 0x1CD0, 0x1CFF), ('Bengali', 0x0980, 0x09FF),
    ('Gurmukhi', 0x0A00, 0x0A7F), ('Gujarati', 0x0A80, 0x0AFF),
    ('Oriya', 0x0B00, 0x0B7F), ('Tamil', 0x0B80, 0x0BFF),
    ('Telugu', 0x0C00, 0x0C7F), ('Kannada', 0x0C80, 0x0CFF),
    ('Malayalam', 0x0D00, 0x0D7F), ('Sinhala', 0x0D80, 0x0DFF),
    ('Thai', 0x0E00, 0x0E7F), ('Tibetan', 0x0F00, 0x0FFF),
    ('Arabic', 0x0600, 0x06FF), ('Arabic', 0x0750, 0x077F),
    ('Arabic', 0x08A0, 0x08FF), ('Arabic', 0xFB50, 0xFDFF),
    ('Arabic', 0xFE70, 0xFEFE), ('Hebrew', 0x0590, 0x05FF),
    ('Cyrillic', 0x0400, 0x052F), ('Greek', 0x0370, 0x03FF),
    ('Greek', 0x1F00, 0x1FFF), ('Japanese', 0x3041, 0x30FF),
    ('Japanese', 0x31F0, 0x31FF), ('Japanese', 0xFF66, 0xFF9F),
    ('CJK', 0x3000, 0x3040),
    ('CJK', 0x3400, 0x4DBF), ('CJK', 0x4E00, 0x9FFF),
    ('CJK', 0xF900, 0xFAFF), ('CJK', 0xFF00, 0xFFEF), ('Korean', 0xAC00, 0xD7AF),
    ('Korean', 0x1100, 0x11FF), ('Korean', 0x3130, 0x318F), ('CJK', 0x20000, 0x2FA1F),
    ('Vietnamese', 0x1EA0, 0x1EFF),
]


def script_of(char):
    code = ord(char)
    if code < 0x370:
        return 'Vietnamese' if char in '\u01a0\u01a1\u01af\u01b0' else None
    for name, first, last in SCRIPTS:
        if first <= code <= last:
            return name
    return None


def is_emoji(char):
    code = ord(char)
    return (0x1F000 <= code <= 0x1FAFF or 0x2600 <= code <= 0x27BF
            or code in (0xFE0F, 0x20E3, 0x2B50, 0x2B55, 0x231A, 0x231B)
            or 0xE0000 <= code <= 0xE007F)


# ------------------------------------------------------------- symbol fonts

# The font "Symbol": positions 0x20 to 0xFE
SYMBOL_FONT = {
    0x22: '∀', 0x24: '∃', 0x27: '∋', 0x2A: '∗', 0x2D: '−', 0x40: '≅',
    0x41: 'Α', 0x42: 'Β', 0x43: 'Χ', 0x44: 'Δ', 0x45: 'Ε', 0x46: 'Φ',
    0x47: 'Γ', 0x48: 'Η', 0x49: 'Ι', 0x4A: 'ϑ', 0x4B: 'Κ', 0x4C: 'Λ',
    0x4D: 'Μ', 0x4E: 'Ν', 0x4F: 'Ο', 0x50: 'Π', 0x51: 'Θ', 0x52: 'Ρ',
    0x53: 'Σ', 0x54: 'Τ', 0x55: 'Υ', 0x56: 'ς', 0x57: 'Ω', 0x58: 'Ξ',
    0x59: 'Ψ', 0x5A: 'Ζ', 0x5C: '∴', 0x5E: '⊥', 0x61: 'α', 0x62: 'β',
    0x63: 'χ', 0x64: 'δ', 0x65: 'ε', 0x66: 'φ', 0x67: 'γ', 0x68: 'η',
    0x69: 'ι', 0x6A: 'ϕ', 0x6B: 'κ', 0x6C: 'λ', 0x6D: 'μ', 0x6E: 'ν',
    0x6F: 'ο', 0x70: 'π', 0x71: 'θ', 0x72: 'ρ', 0x73: 'σ', 0x74: 'τ',
    0x75: 'υ', 0x76: 'ϖ', 0x77: 'ω', 0x78: 'ξ', 0x79: 'ψ', 0x7A: 'ζ',
    0x7E: '∼', 0xA0: '€', 0xA1: 'ϒ', 0xA2: '′', 0xA3: '≤', 0xA4: '⁄',
    0xA5: '∞', 0xA6: 'ƒ', 0xA7: '♣', 0xA8: '♦', 0xA9: '♥', 0xAA: '♠',
    0xAB: '↔', 0xAC: '←', 0xAD: '↑', 0xAE: '→', 0xAF: '↓', 0xB0: '°',
    0xB1: '±', 0xB2: '″', 0xB3: '≥', 0xB4: '×', 0xB5: '∝', 0xB6: '∂',
    0xB7: '•', 0xB8: '÷', 0xB9: '≠', 0xBA: '≡', 0xBB: '≈', 0xBC: '…',
    0xBD: '|', 0xBE: '—', 0xBF: '↵', 0xC0: 'ℵ', 0xC1: 'ℑ', 0xC2: 'ℜ',
    0xC3: '℘', 0xC4: '⊗', 0xC5: '⊕', 0xC6: '∅', 0xC7: '∩', 0xC8: '∪',
    0xC9: '⊃', 0xCA: '⊇', 0xCB: '⊄', 0xCC: '⊂', 0xCD: '⊆', 0xCE: '∈',
    0xCF: '∉', 0xD0: '∠', 0xD1: '∇', 0xD2: '®', 0xD3: '©', 0xD4: '™',
    0xD5: '∏', 0xD6: '√', 0xD7: '⋅', 0xD8: '¬', 0xD9: '∧', 0xDA: '∨',
    0xDB: '⇔', 0xDC: '⇐', 0xDD: '⇑', 0xDE: '⇒', 0xDF: '⇓', 0xE0: '◊',
    0xE1: '⟨', 0xE2: '®', 0xE3: '©', 0xE4: '™', 0xE5: '∑', 0xF1: '⟩',
    0xF2: '∫',
}
WINGDINGS = {
    0x28: '☎', 0x2A: '✉', 0x4A: '☺', 0x4C: '☹', 0x6C: '●', 0x6D: '○',
    0x6E: '■', 0x6F: '□', 0x70: '□', 0x71: '□', 0x72: '□', 0x73: '◆',
    0x74: '◆', 0x75: '◆', 0x76: '❖', 0x77: '◆', 0x9E: '·', 0x9F: '•',
    0xA1: '○', 0xA2: '○', 0xA7: '▪', 0xA8: '□', 0xAB: '★', 0xD8: '➢',
    0xDC: '➢', 0xDF: '←', 0xE0: '→', 0xE1: '↑', 0xE2: '↓', 0xE8: '➔',
    0xEF: '⇐', 0xF0: '⇒', 0xF1: '⇑', 0xF2: '⇓', 0xF3: '⇔', 0xFB: '✗',
    0xFC: '✓', 0xFD: '☒', 0xFE: '☑',
}
WINGDINGS2 = {
    0x50: '✓', 0x4F: '✗', 0x51: '☒', 0x52: '☑', 0x54: '☒', 0xA3: '□',
    0x97: '●', 0x98: '●',
}
WINGDINGS3 = {
    0x66: '←', 0x67: '→', 0x68: '↑', 0x69: '↓', 0x7D: '▶', 0x84: '◀',
    0x22: '⇄', 0x70: '▲', 0x71: '▼',
}
WEBDINGS = {0x34: '▶', 0x61: '✓', 0x63: '□', 0x67: '■', 0x6E: '●', 0x72: '✗'}
SYMBOL_FONTS = {
    'symbol': SYMBOL_FONT, 'wingdings': WINGDINGS, 'wingdings 2': WINGDINGS2,
    'wingdings 3': WINGDINGS3, 'webdings': WEBDINGS,
    'monotype sorts': WINGDINGS, 'mt extra': {
        0x68: 'ℏ', 0x4B: '…', 0x4C: '⋯', 0x4D: '⋮', 0x4E: '⋰', 0x4F: '⋱',
        0x6C: 'ℓ', 0x6D: '∓', 0x6F: '∘', 0x70: '≺', 0x49: '⋂', 0x55: '⋃',
        0x43: '∐', 0x51: '∵', 0x64: '÷', 0x61: '≀',
    },
}


def from_symbol_font(font, char):
    """The Unicode character for a character of a symbol font, or None."""
    table = SYMBOL_FONTS.get((font or '').lower())
    code = ord(char)
    private = 0xF000 <= code <= 0xF0FF
    if private:
        code -= 0xF000
    if table is None:
        if not private:
            return None
        table = SYMBOL_FONT
    if code in table:
        return table[code]
    if table is SYMBOL_FONT and 0x20 <= code < 0x7F:
        return chr(code)
    if private or table is not SYMBOL_FONT:
        return '\ufffd' if code > 0x20 else ' '
    return None
