"""Plain text to LaTeX, for pdfLaTeX or for LuaLaTeX."""

import re
import unicodedata

from .symbols import (ESCAPES, GREEK, MATH, T1, TEXT, is_emoji, math_alphabet,
                      math_char, raised, script_of)

ACCENTS = {
    '\u0300': '`', '\u0301': "'", '\u0302': '^', '\u0303': '~',
    '\u0304': '=', '\u0306': 'u', '\u0307': '.', '\u0308': '"',
    '\u030a': 'r', '\u030b': 'H', '\u030c': 'v', '\u0323': 'd',
    '\u0327': 'c', '\u0328': 'k', '\u0331': 'b', '\u0325': 'textsubring',
}
MATH_ACCENTS = {
    '\u0300': 'grave', '\u0301': 'acute', '\u0302': 'hat', '\u0303': 'tilde',
    '\u0304': 'bar', '\u0306': 'breve', '\u0307': 'dot', '\u0308': 'ddot',
    '\u030a': 'mathring', '\u030c': 'check', '\u20d6': 'overleftarrow',
    '\u20d7': 'vec', '\u20e1': 'overleftrightarrow',
}
# Scripts that need LuaLaTeX and a font of their own
OWN_FONT = {
    'Devanagari', 'Bengali', 'Gurmukhi', 'Gujarati', 'Oriya', 'Tamil',
    'Telugu', 'Kannada', 'Malayalam', 'Sinhala', 'Thai', 'Tibetan', 'Arabic',
    'Hebrew', 'Cyrillic', 'Greek', 'CJK', 'Japanese', 'Korean',
}
JOINERS = '\u200c\u200d'


def one_line(latex):
    """LaTeX on one line; what a % at the end of a line did still holds."""
    out = ''
    for line in latex.split('\n'):
        line = line.strip()
        comment = COMMENT.match(line)
        if comment:
            if comment.group(2).strip('% '):
                out += line + '\n'
            else:
                out += comment.group(1)
        else:
            out += ' '.join(line.split()) + ' '
    return out.lstrip() if out.endswith('\n') else out.strip()


COMMENT = re.compile(r'((?:[^%\\]|\\.)*)(%.*)$')


class Escaper:
    """`scripts` are the scripts of the whole document."""

    def __init__(self, scripts=(), report=None):
        self.scripts = {s for s in scripts if s in OWN_FONT}
        self.known = self.scripts | {'Vietnamese'} & set(scripts)
        if 'Japanese' in self.scripts:
            # One font for kana and kanji
            self.scripts.discard('CJK')
            self.known.add('CJK')
        self.unicode = bool(self.scripts) or 'Vietnamese' in scripts
        self.report = report
        self.cache = {}
        self.math = False

    def __call__(self, text):
        return self.escape(text)

    def escape(self, text):
        if not text:
            return ''
        if not text.isascii():
            text = unicodedata.normalize('NFC', text)
        text = text.replace('\t', ' ').replace('\n', ' ').replace('\r', ' ')
        out = []
        previous = ''
        index = 0
        length = len(text)
        while index < length:
            char = text[index]
            if char == '-' and previous == '-':
                # Two typed hyphens are not a dash
                out.append('{}-')
                index += 1
                continue
            if char in "'," and previous == char:
                out.append('{}' + char)
                previous = ''
                index += 1
                continue
            if char in JOINERS:
                if previous and script_of(previous):
                    out.append(char)
                index += 1
                continue
            if index + 1 < length and unicodedata.combining(text[index + 1]):
                script = script_of(char)
                if not (script and self.unicode and script in self.known):
                    end = index + 1
                    while end < length and unicodedata.combining(text[end]):
                        end += 1
                    marks = text[index + 1:end]
                    marked = self.combine(char, marks)
                    if marked is not None:
                        out.append(marked)
                        previous = char
                        index = end
                        continue
            piece = self.cache.get(char)
            if piece is None:
                piece = self.cache[char] = self.char(char)
            if piece.endswith('{}') and piece != '{}':
                # The braces are only needed before a letter or a space
                following = text[index + 1:index + 2]
                if following and not (following.isalnum() or following in ' \u00a0'):
                    if piece[-3:-2].isalpha() and following not in '\\':
                        piece = piece[:-2]
            out.append(piece)
            previous = char
            index += 1
        return ''.join(out)

    @staticmethod
    def combine(base, marks):
        """LaTeX for a base letter followed by combining marks such as x̄ or θ̂."""
        if base.isascii() and base.isalpha() and all(m in ACCENTS for m in marks):
            out = base
            for mark in marks:
                command = ACCENTS[mark]
                if out in 'ij' and command not in 'dbck':
                    out = '\\' + out
                out = f'\\{command}{{{out}}}'
            return out
        if (base in GREEK or base.isascii() and base.isalpha()) and \
                all(m in MATH_ACCENTS for m in marks):
            out = MATH[base] if base in GREEK else base
            for mark in marks:
                out = f'\\{MATH_ACCENTS[mark]}{{{out}}}'
            return f'${out}$'
        return None

    def literal(self, text):
        """Whether every letter can stand in a listing, where no command can."""
        return all(c.isascii() or c in T1 or script_of(c) in self.known for c in set(text))

    def char(self, char):
        if char.isascii():
            if char in ESCAPES:
                return ESCAPES[char]
            return char if char >= ' ' and char != '\x7f' else ''
        if char in ESCAPES:
            return ESCAPES[char]
        if char in T1:
            return char
        if char in TEXT:
            return TEXT[char]
        script = script_of(char)
        if script and self.unicode and script in self.known:
            return char
        small = raised(char)
        if small:
            command = r'\textsuperscript{' if small[0] == '^' else r'\textsubscript{'
            return command + ''.join(self.char(c) for c in small[1]) + '}'
        if char in GREEK or char in MATH:
            latex = MATH[char]
            if not latex:
                return ''
            if latex.startswith(r'\text{'):
                return latex[6:-1]
            if latex[0] != '\\' and latex.isascii() and len(latex) == 1:
                return self.char(latex)
            return f'${latex}$'
        if math_alphabet(char):
            return f'${math_char(char)}$'
        accented = self.accents(char)
        if accented:
            return accented
        if char.isspace():
            return ' '
        plain = unicodedata.normalize('NFKC', char)
        if plain != char and not any(unicodedata.combining(c) for c in plain):
            inner = ''.join(self.char(c) for c in plain)
            if inner:
                return inner
        if unicodedata.combining(char) or unicodedata.category(char) in ('Cf', 'Cc', 'Co', 'Cs'):
            return ''
        return self.unknown(char)

    def accents(self, char):
        parts = unicodedata.normalize('NFD', char)
        if len(parts) < 2 or not (parts[0].isascii() and parts[0].isalpha()):
            return None
        out = parts[0]
        for mark in parts[1:]:
            command = ACCENTS.get(mark)
            if command is None:
                return None
            if out in 'ij' and command not in 'dbck':
                out = '\\' + out
            out = f'\\{command}{{{out}}}'
        return out

    def unknown(self, char):
        name = unicodedata.name(char, '').lower()
        if self.report is not None:
            self.report.add('emoji' if is_emoji(char) else 'unknown-char', name)
        if not name or 'variation selector' in name or 'modifier' in name:
            return ''
        return f'[{name}]'


def scripts_of(texts):
    """The scripts in some texts, from the characters they use."""
    chars = set()
    for text in texts:
        if text and not text.isascii():
            chars.update(unicodedata.normalize('NFC', text))
    found = set()
    for char in chars:
        script = script_of(char)
        if script and not (script == 'Greek' and (char in GREEK or char in MATH)) \
                and char not in TEXT and char not in ESCAPES and char not in MATH:
            found.add(script)
    return found


URL = re.compile(r'(?:https?://|www\.)[^\s<>"\u201c\u201d{}|\\^`]+', re.I)


def url_argument(url):
    """An address inside \\href or \\url, wherever it stands."""
    out = []
    for char in url:
        if char in '%#&_$~':
            out.append('\\' + char if char in '%#' else char)
        elif char in '{}\\^ `"<>|':
            out.append(r'\%' + f'{ord(char):02X}')
        elif not char.isascii():
            out.append(''.join(r'\%' + f'{b:02X}' for b in char.encode()))
        elif char < ' ' or char == '\x7f':
            continue
        else:
            out.append(char)
    return ''.join(out)


def safe_url(url):
    """Whether a link may stay a link."""
    return bool(re.match(r'(?:https?|ftp|mailto|tel|doi):[^\s]', url or '', re.I))


def slug(text, most=32):
    text = unicodedata.normalize('NFKD', text or '')
    text = ''.join(c for c in text if c.isascii())
    text = re.sub(r'[^A-Za-z0-9]+', '-', text).strip('-').lower()
    if len(text) > most:
        text = text[:most].rsplit('-', 1)[0] or text[:most]
    return text
