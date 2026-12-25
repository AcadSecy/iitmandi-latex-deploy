"""From a .docx to the files of a LaTeX project."""

import re
import sys

from .errors import ImportRefused
from .images import Images
from .model import Para, Table, plain
from .package import NS, Package
from .reader import Reader
from .report import Report
from .structure import Heading, Structure, visible
from .styles import KRUTI_DEV
from .text import OWN_FONT, Escaper, scripts_of, slug
from .writer import Writer

W = '{' + NS['w'] + '}'
M = '{' + NS['m'] + '}'
A = '{' + NS['a'] + '}'


class Project:
    def __init__(self):
        self.files = {}
        self.engine = 'pdflatex'
        self.report = None


def texts(package):
    """All the text that may be printed, to choose the engine and fonts."""
    for name in list(package.infos):
        low = name.lower()
        if re.fullmatch(r'word/(?:document\d*|footnotes|endnotes|header\d*|footer\d*|'
                        r'charts/chart\d+|diagrams/drawing\d+)\.xml', low) or name == package.main:
            tree = package.xml(name)
            if tree is None:
                continue
            for tag in (W + 't', M + 't', A + 't'):
                for element in tree.iter(tag):
                    if element.text:
                        yield element.text
        elif low == 'word/numbering.xml':
            tree = package.xml(name)
            for element in tree.iter(W + 'lvlText') if tree is not None else ():
                yield element.get(W + 'val') or ''
            if tree is not None and any(
                    (e.get(W + 'val') or '').startswith('hindi') for e in tree.iter(W + 'numFmt')):
                yield 'क'


def old_hindi_fonts(package):
    for name in (package.main, package.related(package.main, 'styles')):
        tree = package.xml(name)
        for element in tree.iter(W + 'rFonts') if tree is not None else ():
            for value in element.attrib.values():
                if KRUTI_DEV.search(value):
                    return True
    return False


def convert(path, name='document.docx'):
    sys.setrecursionlimit(6000)
    try:
        return _convert(path, name)
    except RecursionError:
        raise ImportRefused('too-complex', 'recursion') from None
    except MemoryError:
        raise ImportRefused('too-large', 'memory') from None


def _convert(path, name, more=frozenset()):
    package = Package(path)
    report = Report()
    if any(n.lower().endswith('vbaproject.bin') for n in package.infos):
        report.add('macros')
    scripts = scripts_of(texts(package)) | more
    if old_hindi_fonts(package):
        scripts.add('Devanagari')
    escape = Escaper(scripts, report)
    if scripts & {'Arabic', 'Hebrew'}:
        report.add('right-to-left')
    images = Images(package, report)
    reader = Reader(package, report, images, escape)
    blocks = reader.document()
    if not any(isinstance(b, Table) or isinstance(b, Para) and visible(b) for b in blocks):
        raise ImportRefused('no-content')
    structure = Structure(blocks, reader.styles, report, bool(len(reader.bibliography)))
    blocks = structure.build()
    writer = Writer(reader, structure, blocks, escape, report, images, name)
    writer.plan()
    body = writer.page.document(blocks)
    writer.body_text = body
    if writer.linked:
        report.add('references-linked', count=writer.linked)
    others = sum(count for font, count in structure.fonts.items()
                 if font != structure.font)
    if others > .1 * max(sum(structure.fonts.values()), 1):
        report.add('fonts')
    head, body, ending, engine = writer.page.project(body, name, reader.bibliography)
    project = Project()
    project.engine = engine
    project.report = report
    body = tidy(body)
    parts, body = split(writer, blocks, body)
    project.files.update(parts)
    # Comments on what LaTeX makes itself, such as the contents, had no place
    ending += '\n\n' + writer.comment_lines(
        remark for key, remark in reader.comments.items()
        if key in reader.emitted_comments and id(remark) not in writer.commented)
    project.files['main.tex'] = (
        f'{head}\n\n\\begin{{document}}\n\n{body}{ending.rstrip()}\n\n\\end{{document}}\n')
    if len(reader.bibliography):
        project.files['references.bib'] = reader.bibliography.bibtex(escape)
    used = '\n'.join(v for v in project.files.values()) + '\n'.join(writer.page.preamble)
    for file, data in images.files.items():
        if file in used:
            project.files[file] = data
    if not more:
        # Old equations and drawings can hold letters that were not seen before
        shown = re.sub(r'(?<!\\)%.*', '', '\n'.join(
            v for v in project.files.values() if isinstance(v, str)))
        new = {s for s in scripts_of([shown]) if s in OWN_FONT} - scripts
        if new:
            return _convert(path, name, frozenset(new))
    report.counts['characters'] = structure.characters
    project.files['import-notes.txt'] = notes(report, name)
    return project


def tidy(body):
    body = re.sub(r'\n{3,}', '\n\n', body)
    body = re.sub(r'(\\clearpage\n+)(?:\\(?:newpage|clearpage)\n+)+', r'\1', body)
    body = re.sub(r'\\newpage\n+(?=\\clearpage|\\chapter)', '', body)
    # "\\" before a blank line has no line to end
    body = re.sub(r'\\\\\n+(?=\n|\\end\{(?:center|flushright)\})', '\n', body)
    # "\\" would take a bracket or a star on the next line for its own
    body = re.sub(r'(\\\\|\\newline)([ \t]*\n\s*)(?=[\[*])', r'\1\2{}', body)
    return re.sub(r'[ \t]+\n', '\n', body).strip()


SPLIT = re.compile(r'^(?:\\(?:clearpage|appendix|setcounter\{\w+\}\{-?\d+\})\n)*'
                   r'\\(chapter|section)\*?(?:\[|\{)', re.M)


def split(writer, blocks, body):
    """Long documents get one file for each chapter."""
    top = writer.commands[0]
    places = [m.start() for m in SPLIT.finditer(body) if m.group(1) == top]
    if len(places) < 3 or len(body) < 60_000:
        return {}, body
    headings = [b for b in blocks if isinstance(b, Heading) and
                writer.command(b.level) == top]
    if len(headings) != len(places):
        return {}, body
    folder = 'chapters' if top == 'chapter' else 'sections'
    files = {}
    out = [body[:places[0]].rstrip()]
    for index, (start, heading) in enumerate(zip(places, headings)):
        end = places[index + 1] if index + 1 < len(places) else len(body)
        text = body[start:end].strip()
        opened = re.findall(r'\\(begin|end)\{(multicols|landscape)\}', text)
        level = 0
        for kind, _ in opened:
            level += 1 if kind == 'begin' else -1
            if level < 0:
                break
        if level or re.search(r'\\restoregeometry', text) and '\\newgeometry' not in text:
            out.append(text)
            continue
        name = f'{folder}/{index + 1:02d}-{slug(plain(heading.kids)) or top}.tex'
        files[name] = text + '\n'
        out.append(f'\\input{{{name[:-4]}}}')
    return files, '\n\n'.join(out)


def notes(report, name):
    kinds = {'left-out': 'Left out', 'check': 'Please check', 'changed': 'Changed'}
    lines = [f'Import of {name}', '']
    found = report.lines()
    if not found:
        lines.append('Nothing was left out.')
    last = None
    for kind, text, details in found:
        if kind != last:
            lines += ([''] if last else []) + [kinds.get(kind, kind)]
            last = kind
        lines.append(f'- {text}')
        for detail in details:
            lines.append(f'    {detail}')
    return '\n'.join(lines) + '\n'
