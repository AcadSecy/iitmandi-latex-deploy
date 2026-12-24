"""Check formulas by typesetting them again.

maths.py writes LaTeX from where the characters of a formula stand. Here that
LaTeX is typeset, and the characters of the new PDF are read in the same way.
Only when the same characters stand in the same places at the same sizes is a
formula taken as read correctly. This does not depend on the fonts.

TeX comes from the image that the container is made from. Without it, or when
it takes too long, nothing is confirmed and the formulas stay pictures.
"""

import re
import subprocess
import unicodedata

import glyphs

MAX_FORMULAS = 3000
SAME = {'-': '−', '–': '−', '∗': '*', '⋅': '·', '∣': '|', '‖': '∥', 'φ': 'ϕ', 'ε': 'ϵ', '\u02c6': '^', '\u0302': '^', '\u0301': '´', '\u0300': '`', '\u0307': '˙', '\u0308': '¨', '\u030c': 'ˇ', '\u0306': '˘', '\u02dc': '~',
        '\u0303': '~', '∼': '~', '\u02c9': '¯', '\u0304': '¯', '′': "'", '’': "'", 'µ': 'μ', '∆': 'Δ', 'Ω': 'Ω', '⏐': '|', '◦': '∘',
        '⩽': '≤', '⩾': '≥', '\u20d7': '⃗', '⟶': '→', '∅': 'ø', 'ı': 'i', 'ȷ': 'j', '⟨': '<', '⟩': '>', '△': 'Δ', '∥': '∥'}

PREAMBLE = r'''\documentclass[10pt]{article}
\usepackage{amsmath,amssymb}\IfFileExists{mathrsfs.sty}{\usepackage{mathrsfs}}{}
\nonstopmode
\pdfhorigin=10pt \pdfvorigin=10pt \pdfcompresslevel=0
\newcommand\one[1]{\setbox0\hbox{$#1$}\pdfpagewidth=\dimexpr\wd0+20pt\pdfpageheight=\dimexpr\ht0+\dp0+20pt\shipout\vbox{\box0}}
\begin{document}
'''


def balanced(tex):
    depth, index = 0, 0
    while index < len(tex):
        if tex[index] == '\\':
            index += 2
            continue
        depth += (tex[index] == '{') - (tex[index] == '}')
        if depth < 0:
            return False
        index += 1
    return depth == 0


def typeset(formulas, work, timeout):
    """The characters and rules of each formula as TeX sets it at 10 pt, or None for each when that fails."""
    source = work / 'formulas.tex'
    lines = [rf'\one{{{style} {tex}}}' if balanced(tex) else r'\one{}' for tex, style in formulas]
    source.write_text(PREAMBLE + '\n'.join(lines) + '\n\\end{document}\n', 'utf-8')
    try:
        subprocess.run(['pdflatex', '-no-shell-escape', '-interaction=nonstopmode', '-output-directory', str(work), source.name],
                       cwd=work, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=timeout,
                       check=False)
        reader = glyphs.Reader(work / 'formulas.pdf')
    except Exception:  # no TeX, too slow, no PDF or one that cannot be read
        return [None] * len(formulas)
    pages = []
    try:
        while len(pages) < len(formulas):
            page = reader.next()
            if page is None:
                break
            pages.append(page)
    except Exception:
        pages = []
    finally:
        reader.close()
    # A page too few means that the pages after it belong to other formulas
    return pages if len(pages) == len(formulas) else [None] * len(formulas)


def compiles(formulas, work, timeout):
    """For each LaTeX formula, whether it can be typeset without an error. False for all when that cannot be tried."""
    good = [bool(tex.strip()) and '\n' not in tex and balanced(tex) for tex in formulas]
    preamble = PREAMBLE + '\\errorcontextlines=0\n'
    first = preamble.count('\n') + 1
    source = work / 'readings.tex'
    source.write_text(preamble + '\n'.join(rf'\one{{\displaystyle {tex}}}' if fine else r'\relax' for tex, fine in zip(formulas, good)) +
                      '\n\\end{document}\n', 'utf-8')
    try:
        done = subprocess.run(['pdflatex', '-no-shell-escape', '-draftmode', '-file-line-error', '-interaction=nonstopmode',
                               '-output-directory', str(work), source.name],
                              cwd=work, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=timeout, check=False)
    except (OSError, subprocess.SubprocessError):
        return [False] * len(formulas)
    log = done.stdout.decode('utf-8', 'replace')
    lines = [int(number) - first for number in re.findall(r'readings\.tex:(\d+):', log)]
    # A fatal error ends the run: nothing after it was tried
    reached = len(formulas) if 'Fatal error' not in log and 'Emergency stop' not in log else (max(lines) if lines else 0)
    return [fine and index not in lines and index < max(reached, 0) for index, fine in enumerate(good)]


def can_show(path, kind, pages, work, timeout):
    """The pages of the original that TeX can put into a document."""
    name = 'shown.' + {'pdf': 'pdf', 'jpeg': 'jpg'}.get(kind, 'png')
    path.rename(work / name)

    def tried(numbers):
        which = [f'[page={number}]' if kind == 'pdf' else '' for number in numbers]
        source = work / 'show.tex'
        source.write_text('\\documentclass{article}\\usepackage{graphicx}\\begin{document}\n' +
                          ''.join(f'\\setbox0\\hbox{{\\includegraphics{part}{{{name}}}}}\\shipout\\box0\n' for part in which) + '\\end{document}\n', 'utf-8')
        try:
            return subprocess.run(['pdflatex', '-no-shell-escape', '-interaction=batchmode', '-halt-on-error', '-output-directory', str(work), source.name],
                                  cwd=work, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=timeout,
                                  check=False).returncode == 0
        except (OSError, subprocess.SubprocessError):
            return False

    try:
        if tried(pages):
            return set(pages)
        return {number for number in pages[:12] if len(pages) > 1 and tried([number])}
    finally:
        (work / name).rename(path)


# Characters that TeX makes from others
MADE_OF = {'…': '...', '⋯': '···', '≅': '~=', '≇': '~=\u0338', '≠': '=\u0338', '∉': '∈\u0338', '″': "''", '‴': "'''", '∬': '∫∫', '∭': '∫∫∫'}


def simplify(char):
    char = SAME.get(char, char)
    if len(char) == 1 and (0x1d400 <= ord(char) <= 0x1d7ff or 0x2100 <= ord(char) <= 0x214f):
        char = unicodedata.normalize('NFKC', char)
        char = SAME.get(char, char)
    return char


def characters(things):
    """(character, middle x, baseline, size, tall) of everything visible, with brackets in pieces joined."""
    import maths
    big = [g for g in things if g.font.kind == 'big']
    if big:
        try:
            things = [*(g for g in things if g.font.kind != 'big'), *maths.join_pieces(big, max(g.size for g in big))]
        except maths.NotReadable:
            return None
    result = []
    for g in things:
        if g.c == ' ':
            continue
        tall = g.font.kind == 'big' or g.c in '√∑∏∫∬∭∮⋃⋂'
        base = (g.y0 + g.y1) / 2 if tall else g.base
        parts = unicodedata.normalize('NFD', g.c)
        if len(parts) == 2 and g.c.isalpha() and parts[1] in maths.COMBINING:
            # A letter with its accent in one character
            result += [(simplify(char), (g.x0 + g.x1) / 2, base, g.size, tall) for char in parts]
            continue
        text = ''.join(MADE_OF.get(char, char) for char in g.c)
        for index, char in enumerate(text):
            step = (g.x1 - g.x0) / len(text)
            # The parts of ≅ stand on different levels
            result.append((simplify(char), g.x0 + (index + 0.5) * step, base, g.size, tall or g.c == '≅'))
    return result


def same(original, rules, size, page):
    """Whether page (at 10 pt) shows the original characters (at size) in the same arrangement."""
    if page is None or not size:
        return False
    a, b = characters(original), characters(page.glyphs)
    if not a or not b or len(a) != len(b):
        return False
    a = [(c, x / size, y / size, s / size, tall) for c, x, y, s, tall in a]
    b = [(c, x / 10, y / 10, s / 10, tall) for c, x, y, s, tall in b]
    if sorted(entry[0] for entry in a) != sorted(entry[0] for entry in b):
        return False
    # The horizontal place is compared in order only, as fonts differ in width
    pairs = pair_up(a, b)
    shifts = sorted(second[2] - first[2] for first, second in pairs if not first[4])
    shift = shifts[len(shifts) // 2] if shifts else pairs[0][1][2] - pairs[0][0][2]
    for first, second in pairs:
        # Scripts beside something tall are placed by its height, which differs between fonts
        slack = 0.6 if first[4] or second[4] else 0.42 if first[3] < 0.85 else 0.28
        if abs(second[2] - first[2] - shift) > slack:
            return False
        if not first[4] and not second[4] and abs(second[3] - first[3]) > 0.19:
            return False
    pairs.sort(key=lambda pair: pair[0][1])
    furthest = None
    for first, second in pairs:
        if furthest is not None and first[1] - furthest[0] > 0.45 and second[1] < furthest[1] - 0.1:
            return False
        if furthest is None or second[1] > furthest[1]:
            furthest = (first[1], second[1])
    long_rules = sorted((r for r in rules if r[2] - r[0] > 0.3 * size), key=lambda r: (round((r[0] + r[2]) / 2 / size, 1), r[1]))
    new_rules = sorted((r for r in page.rules if r[2] - r[0] > 3), key=lambda r: (round((r[0] + r[2]) / 2 / 10, 1), r[1]))
    if len(long_rules) != len(new_rules):
        return False
    # Each bar has to stand over or under the same characters
    return spans(long_rules, size, [pair[0] for pair in pairs]) == spans(new_rules, 10, [pair[1] for pair in pairs])


def spans(rules, unit, entries):
    """For each bar, which characters are over or under it with no other bar between."""
    rules = [(r[0] / unit - 0.05, (r[1] + r[3]) / 2 / unit, r[2] / unit + 0.05) for r in rules]
    result = []
    for rule in rules:
        inside = []
        for index, (_, x, base, size, tall) in enumerate(entries):
            y = base if tall else base - 0.3 * size
            if rule[0] < x < rule[2] and not any(other is not rule and other[0] < x < other[2] and min(y, rule[1]) < other[1] < max(y, rule[1])
                                                 for other in rules):
                inside.append(index)
        result.append(inside)
    return sorted(result)


def pair_up(a, b):
    """Match equal characters, those on the same level first, from left to right."""
    groups = {}
    for entry in b:
        groups.setdefault(entry[0], []).append(entry)
    left = min(entry[1] for entry in a) - min(entry[1] for entry in b)
    width = max(0.5, max(e[1] for e in a) - min(e[1] for e in a)) / max(0.5, max(e[1] for e in b) - min(e[1] for e in b))
    # Characters that occur once say how much lower one of the two stands
    lone = sorted(groups[entry[0]][0][2] - entry[2] for entry in a if len(groups[entry[0]]) == 1 and not entry[4])
    shift = lone[len(lone) // 2] if lone else None
    pairs = []
    for first in sorted(a, key=lambda entry: entry[1]):
        options = groups[first[0]]
        x0 = min(entry[1] for entry in b)
        best = min(options, key=lambda second: abs((second[1] - x0) * width + x0 + left - first[1]) + 0.5 * abs(second[3] - first[3]) +
                   (abs(second[2] - first[2] - shift) if shift is not None else 0))
        options.remove(best)
        pairs.append((first, best))
    return pairs


def confirm(formulas, work, timeout):
    """For each (TeX, style, characters, rules, size): whether typesetting it gives the original back."""
    formulas = formulas[:MAX_FORMULAS]
    pages = typeset([(tex, style) for tex, style, *_ in formulas], work, timeout)
    results = []
    for (_, _, original, rules, size), page in zip(formulas, pages):
        try:
            results.append(same(original, rules, size, page))
        except (ValueError, IndexError, KeyError, ZeroDivisionError):
            results.append(False)
    return results
