"""Word's fields: references, numbers, citations and what they showed."""

import base64
import binascii
import json
import re
import unicodedata
import xml.etree.ElementTree as ET

from .model import Auto, Cite, Eq, Link, Note, Pic, Ref, Seq, Text, plain
from .package import NS, ImportRefused, parse_xml
from .styles import VAL, W
from .symbols import from_symbol_font, one_power

B = '{' + NS['b'] + '}'

# Fields that cover whole paragraphs, whose place LaTeX's own list takes
SPANNING = ('TOC', 'BIB')

TEXT_ONLY = {
    'DATE', 'TIME', 'CREATEDATE', 'SAVEDATE', 'PRINTDATE', 'AUTHOR', 'TITLE',
    'SUBJECT', 'FILENAME', 'DOCPROPERTY', 'DOCVARIABLE', 'QUOTE', 'IF',
    'MERGEFIELD', 'USERNAME', 'USERINITIALS', 'KEYWORDS', 'COMMENTS', 'INFO',
    'NUMWORDS', 'NUMCHARS', 'LASTSAVEDBY', 'REVNUM', 'EDITTIME', 'FILESIZE',
    'TEMPLATE', '=', 'FILLIN', 'ASK', 'SET', 'NEXT', 'SECTION', 'AUTONUM',
    'AUTONUMLGL', 'AUTONUMOUT', 'LISTNUM', 'GREETINGLINE', 'ADDRESSBLOCK',
}


def split_code(code):
    """'REF _Ref1 \\h' -> ['REF', '_Ref1', '\\h'], quotes respected."""
    return [match.group(1) if match.group(1) is not None else match.group(0)
            for match in re.finditer(r'"((?:[^"\\]|\\.)*)"?|\S+', code or '')]


def kind_of(code):
    code = (code or '').strip()
    upper = code.upper()
    if upper.startswith('ADDIN'):
        rest = upper[5:].strip()
        if rest.startswith(('ZOTERO_ITEM', 'CSL_CITATION')):
            return 'CITE-CSL'
        if rest.startswith('ZOTERO_BIBL') or 'MENDELEY BIBLIOGRAPHY' in rest or \
                rest.startswith('EN.REFLIST'):
            return 'BIB'
        if rest.startswith('EN.CITE.DATA'):
            return 'CITE-DATA'
        if rest.startswith('EN.CITE'):
            return 'CITE-ENDNOTE'
        return 'ADDIN'
    word = re.match(r'[A-Z]+|=', upper)
    word = word.group(0) if word else ''
    if word == 'BIBLIOGRAPHY':
        return 'BIB'
    if word == 'CITATION':
        return 'CITE-WORD'
    return word


def make(reader, field, paragraph):
    kind = field['kind']
    kids = field['kids']
    code = field['instr'] or ''
    words = split_code(code)
    report = reader.report
    if kind == 'HYPERLINK':
        if field.get('split') and not kids:
            return []
        url = anchor = None
        index = 1
        while index < len(words):
            word = words[index]
            if word.lower() == '\\l' and index + 1 < len(words):
                anchor = words[index + 1]
                index += 1
            elif word.lower() in ('\\o', '\\t') and index + 1 < len(words):
                index += 1
            elif not word.startswith('\\') and url is None:
                url = word.replace('\\\\', '\\')
            index += 1
        if url and anchor:
            url, anchor = url + '#' + anchor, None
        return [Link(url=url or None, anchor=anchor, kids=kids)]
    if kind in ('REF', 'PAGEREF', 'NOTEREF', 'GOTOBUTTON'):
        if len(words) < 2:
            return kids
        switches = {w.lower() for w in words[2:] if w.startswith('\\')}
        return [Ref(kind=kind, target=words[1], switches=switches, kids=kids)]
    if kind == '' and len(words) == 1 and re.fullmatch(r'_Ref\w+', words[0]):
        return [Ref(kind='REF', target=words[0], switches=set(), kids=kids)]
    if kind == 'SEQ':
        label = words[1] if len(words) > 1 else ''
        return [Seq(label=label.replace('_', ' ').strip(), kids=kids)]
    if kind == 'PAGE':
        return [Auto(kind='page')]
    if kind in ('NUMPAGES', 'SECTIONPAGES'):
        return [Auto(kind='pages')]
    if kind == 'TOC':
        paragraph.extra = {'toc': toc_kind(code), 'result': kids}
        paragraph.field = paragraph.field or 'TOC'
        return kids
    if kind == 'BIB':
        paragraph.extra = {'result': kids}
        paragraph.field = paragraph.field or 'BIB'
        return kids
    if kind in ('CITE-CSL', 'CITE-ENDNOTE', 'CITE-WORD'):
        if kind == 'CITE-CSL':
            citation = csl_citation(reader, code, kids)
        elif kind == 'CITE-ENDNOTE':
            citation = endnote_citation(reader, field, code, kids)
        else:
            citation = word_citation(reader, words, kids)
        if citation is kids:
            report.add('citation-unread')
        return citation
    if kind == 'CITE-DATA':
        reader.endnote_data = field.get('data')
        return []
    if kind == 'SYMBOL' and len(words) > 1:
        return symbol(words) or kids
    if kind in ('FORMTEXT', 'FORMDROPDOWN'):
        report.add('form')
        return kids
    if kind == 'FORMCHECKBOX':
        report.add('form')
        form = field.get('form')
        checked = False
        if form is not None:
            for name in ('default', 'checked'):
                box = form.find(f'{W}checkBox/{W}{name}')
                if box is not None:
                    checked = (box.get(VAL) or '1') not in ('0', 'false')
        return [Text(text='☒' if checked else '☐', fmt={})]
    if kind == 'EQ':
        latex = eq_field(code, reader.omml.text)
        if latex:
            report.count('equations')
            return [Eq(latex=latex, display=False, plain=plain(kids))]
        return kids
    if kind == 'STYLEREF':
        return [Auto(kind='heading')] if paragraph.props is None else kids
    if kind in ('XE', 'TC', 'RD', 'TA', 'PRIVATE', 'ADVANCE'):
        return []
    if kind in TEXT_ONLY and kids and not any(
            isinstance(k, (Pic, Note)) for k in kids):
        report.add('field')
    return kids


def toc_kind(code):
    match = re.search(r'\\[ch]\s+"?([^"\\]+)"?', code or '')
    if re.search(r'\\c\s', code or '') and match:
        return match.group(1).strip().lower()
    if re.search(r'\\h\s+\\z\s+\\t', code or ''):
        return 'toc'
    return 'toc'


def symbol(words):
    font = None
    for index, word in enumerate(words):
        if word.lower() == '\\f' and index + 1 < len(words):
            font = words[index + 1]
    try:
        code = int(words[1], 0)
        char = chr(code)
    except (ValueError, OverflowError):
        return None
    if font:
        char = from_symbol_font(font, char) or char
    return [Text(text=char, fmt={})] if char != '\ufffd' else None


# ------------------------------------------------------------ EQ fields

def eq_field(code, escape):
    """The old EQ field: fractions, roots, scripts and lists of parts."""
    text = re.sub(r'^\s*EQ\b', '', code, flags=re.I).strip()
    position = 0

    def arguments():
        nonlocal position
        found = ['']
        position += 1
        while position < len(text):
            char = text[position]
            if char == ')':
                position += 1
                return found
            if char in ',;':
                found.append('')
                position += 1
            else:
                found[-1] += piece()
        raise ValueError('unclosed')

    def piece():
        nonlocal position
        char = text[position]
        if char != '\\':
            position += 1
            if char == '(':
                inner = '('
                while position < len(text) and text[position] != ')':
                    inner += piece()
                position += 1
                return inner + ')'
            from .symbols import math_text
            return math_text(char)
        match = re.compile(
            r'\\([a-zA-Z]+)((?:\s*\\[a-zA-Z]{2}\s*-?\d*(?![a-zA-Z])|\s*\\[a-z]c\\?.)*)\s*(?=\()'
        ).match(text, position)
        if not match:
            position += 2
            return ''
        position = match.end()
        name = match.group(1).lower()
        options = match.group(2)
        parts = arguments()
        if name == 'f' and len(parts) == 2:
            return r'\frac{' + parts[0] + '}{' + parts[1] + '}'
        if name == 'r':
            if len(parts) == 2 and parts[0]:
                return r'\sqrt[' + parts[0] + ']{' + parts[-1] + '}'
            return r'\sqrt{' + parts[-1] + '}'
        if name in ('s', 'up', 'do'):
            low = 'do' in options.lower() or name == 'do'
            return ('_{' if low else '^{') + ''.join(parts) + '}'
        if name == 'a':
            return r'\begin{matrix}' + r' \\ '.join(parts) + r'\end{matrix}'
        if name == 'b':
            return r'\left(' + ''.join(parts) + r'\right)'
        if name == 'i' and len(parts) == 3:
            return r'\int_{' + parts[0] + '}^{' + parts[1] + '} ' + parts[2]
        if name == 'x':
            return r'\boxed{' + ''.join(parts) + '}'
        return ''.join(parts)

    out = ''
    try:
        while position < len(text):
            out += piece()
    except (ValueError, IndexError, RecursionError):
        return None
    out = one_power(out.strip())
    return out if re.search(r'\\(frac|sqrt|int|begin|left|boxed)|[\^_]\{', out) else None


# ------------------------------------------------------------- citations

def load_json(code):
    start = code.find('{')
    if start < 0:
        return None
    try:
        found, _ = json.JSONDecoder(strict=False).raw_decode(code[start:])
    except (ValueError, RecursionError):
        return None
    return found if isinstance(found, dict) else None


def csl_citation(reader, code, kids):
    return csl_items(reader, load_json(code), kids)


def mendeley_citation(reader, tag, kids):
    """Mendeley Cite keeps its data, in base 64, in a content control."""
    try:
        raw = base64.b64decode(
            re.sub(r'^MENDELEY_CITATION_v\d+_', '', tag) + '===', validate=False)
        return csl_items(reader, load_json(raw.decode('utf-8', 'ignore')), kids)
    except (binascii.Error, ValueError):
        return kids


def csl_items(reader, data, kids):
    items = []
    listed = data.get('citationItems') if data else None
    for item in listed if isinstance(listed, list) else ():
        if not isinstance(item, dict):
            continue
        source = item.get('itemData')
        if not isinstance(source, dict):
            return kids
        key = reader.bibliography.add_csl(source, item)
        items.append((
            key, string(item.get('prefix')), string(item.get('suffix')),
            locator(item), bool(item.get('suppress-author'))))
    if not items:
        return kids
    reader.report.count('citations')
    return [Cite(items=items, kids=kids)]


def string(value):
    return value.strip() if isinstance(value, str) else ''


def locator(item):
    value = item.get('locator')
    if not isinstance(value, (str, int)) or value == '':
        return ''
    label = string(item.get('label')) or 'page'
    short = {'page': 'p. ', 'chapter': 'chap. ', 'section': 'sec. ',
             'volume': 'vol. ', 'figure': 'fig. ', 'paragraph': 'para. '}
    value = str(value)
    if label == 'page' and re.search(r'\d\s*[-–,]\s*\d', value):
        return 'pp. ' + value
    return short.get(label, label + ' ') + value


def endnote_citation(reader, field, code, kids):
    data = field.get('data') or getattr(reader, 'endnote_data', None)
    reader.endnote_data = None
    text = code[code.find('<EndNote'):] if '<EndNote' in code else ''
    if not text and data:
        try:
            raw = base64.b64decode(re.sub(r'\s+', '', data), validate=False)
            text = raw.decode('utf-8', 'ignore').replace('\x00', '')
        except (binascii.Error, ValueError):
            text = ''
    if not text:
        return kids
    end = text.rfind('</EndNote>')
    try:
        tree = parse_xml(text[:end + 10].encode() if end > 0 else text.encode())
    except (ImportRefused, ET.ParseError):
        return kids
    items = []
    for cite in tree.iter('Cite'):
        record = cite.find('record')
        if record is None:
            return kids
        key = reader.bibliography.add_endnote(record)
        pages = cite.findtext('Pages') or ''
        items.append((key, cite.findtext('Prefix') or '', cite.findtext('Suffix') or '',
                      'p. ' + pages if pages else '',
                      cite.get('ExcludeAuth') == '1'))
    if not items:
        return kids
    reader.report.count('citations')
    return [Cite(items=items, kids=kids)]


def word_citation(reader, words, kids):
    items = []
    index = 1
    tag = None
    page = ''

    def finish():
        if tag:
            key = reader.bibliography.add_word(tag)
            if key is None:
                return False
            items.append((key, '', '', 'p. ' + page if page else '', False))
        return True

    while index < len(words):
        word = words[index]
        low = word.lower()
        if low == '\\m' and index + 1 < len(words):
            if not finish():
                return kids
            tag, page = words[index + 1], ''
            index += 1
        elif low == '\\p' and index + 1 < len(words):
            page = words[index + 1]
            index += 1
        elif low in ('\\l', '\\f', '\\s', '\\v') and index + 1 < len(words):
            index += 1
        elif not word.startswith('\\') and tag is None:
            tag = word
        index += 1
    if not finish() or not items:
        return kids
    reader.report.count('citations')
    return [Cite(items=items, kids=kids)]


CSL_TYPES = {
    'article-journal': 'article', 'article-magazine': 'article',
    'article-newspaper': 'article', 'article': 'article', 'book': 'book',
    'chapter': 'incollection', 'paper-conference': 'inproceedings',
    'thesis': 'phdthesis', 'report': 'techreport', 'webpage': 'misc',
    'post-weblog': 'misc', 'patent': 'misc', 'manuscript': 'unpublished',
}
WORD_TYPES = {
    'JournalArticle': 'article', 'ArticleInAPeriodical': 'article',
    'Book': 'book', 'BookSection': 'incollection',
    'ConferenceProceedings': 'inproceedings', 'Report': 'techreport',
}


class Bibliography:
    def __init__(self, package, report):
        self.package = package
        self.report = report
        self.entries = {}
        self.known = {}
        self._sources = None

    def __len__(self):
        return len(self.entries)

    def sources(self):
        """The list that Word's own References tab keeps."""
        if self._sources is None:
            self._sources = {}
            for name in self.package.infos:
                if not re.fullmatch(r'customxml/item\d+\.xml', name.lower()):
                    continue
                if self.package.infos[name].file_size > 20 * 1024 * 1024:
                    continue
                tree = self.package.xml(name)
                if tree is None or tree.tag != B + 'Sources':
                    continue
                for source in tree.findall(B + 'Source'):
                    tag = source.findtext(B + 'Tag')
                    if tag:
                        self._sources[tag] = source
        return self._sources

    def _store(self, identity, kind, values, author, year, title):
        if identity in self.known:
            return self.known[identity]
        signature = (kind, tuple(sorted(values.items())))
        for key, (other, stored) in self.entries.items():
            if (other, tuple(sorted(stored.items()))) == signature:
                self.known[identity] = key
                return key
        base = slug(author) or slug(title) or 'ref'
        base += re.sub(r'\D', '', str(year or ''))[:4]
        key = base
        number = 0
        while key in self.entries:
            number += 1
            key = base + 'abcdefghijklmnopqrstuvwxyz'[(number - 1) % 26] * (
                (number - 1) // 26 + 1)
        self.entries[key] = (kind, values)
        self.known[identity] = key
        self.report.add('citations')
        return key

    def add_csl(self, source, item):
        uris = item.get('uris') or item.get('uri') or ()
        first = uris[0] if isinstance(uris, list) and uris else ''
        identity = ('csl', str(first or source.get('id') or
                               json.dumps(source, sort_keys=True)[:500]))
        kind = CSL_TYPES.get(source.get('type'), 'misc')

        def names(field):
            found = []
            listed = source.get(field)
            for name in listed if isinstance(listed, list) else ():
                if not isinstance(name, dict):
                    continue
                if name.get('literal'):
                    found.append('{' + str(name['literal']) + '}')
                elif name.get('family'):
                    family = ' '.join(str(p) for p in (
                        name.get('non-dropping-particle'), name['family']) if p)
                    given = ' '.join(str(p) for p in (
                        name.get('given'), name.get('dropping-particle')) if p)
                    found.append(family + (', ' + given if given else ''))
            return ' and '.join(found)

        year = month = ''
        issued = source.get('issued')
        if isinstance(issued, dict):
            parts = issued.get('date-parts')
            if isinstance(parts, list) and parts and isinstance(parts[0], list):
                year = str(parts[0][0]) if parts[0] else ''
            else:
                match = re.search(r'\d{4}', str(issued.get('raw') or issued.get('literal') or ''))
                year = match.group(0) if match else ''
        container = {'article': 'journal', 'inproceedings': 'booktitle',
                     'incollection': 'booktitle'}.get(kind, 'howpublished')
        values = {
            'author': names('author'), 'editor': names('editor'),
            'title': source.get('title'), container: source.get('container-title'),
            'year': year, 'month': month, 'volume': source.get('volume'),
            'number': source.get('issue') or source.get('number'),
            'pages': source.get('page'), 'publisher': source.get('publisher'),
            'address': source.get('publisher-place'), 'doi': source.get('DOI'),
            'url': source.get('URL') if not source.get('DOI') else None,
            'isbn': source.get('ISBN'), 'edition': source.get('edition'),
            'note': None,
        }
        if kind == 'phdthesis':
            values['school'] = values.pop('publisher')
            if 'master' in str(source.get('genre') or '').lower():
                kind = 'mastersthesis'
        if kind == 'techreport':
            values['institution'] = values.pop('publisher')
        return self._store(identity, kind, clean(values),
                           values['author'] or values['editor'], year,
                           str(source.get('title') or ''))

    def add_word(self, tag):
        source = self.sources().get(tag)
        if source is None:
            return None

        def value(name):
            return (source.findtext(B + name) or '').strip()

        def names(role):
            found = []
            parent = source.find(f'{B}Author/{B}{role}')
            if parent is None:
                return ''
            company = parent.findtext(B + 'Corporate')
            if company:
                return '{' + company.strip() + '}'
            for person in parent.iter(B + 'Person'):
                last = (person.findtext(B + 'Last') or '').strip()
                rest = ' '.join(filter(None, (
                    (person.findtext(B + 'First') or '').strip(),
                    (person.findtext(B + 'Middle') or '').strip())))
                found.append(last + (', ' + rest if rest else '') if last else rest)
            return ' and '.join(found)

        kind = WORD_TYPES.get(value('SourceType'), 'misc')
        author = names('Author')
        values = {
            'author': author, 'editor': names('Editor'),
            'title': value('Title'), 'year': value('Year'),
            'month': value('Month'), 'volume': value('Volume'),
            'number': value('Issue'), 'pages': value('Pages'),
            'publisher': value('Publisher'), 'address': value('City'),
            'edition': value('Edition'), 'doi': value('DOI'),
            'url': value('URL'), 'isbn': value('StandardNumber'),
        }
        if kind == 'article':
            values['journal'] = value('JournalName') or value('PeriodicalTitle')
        elif kind == 'inproceedings':
            values['booktitle'] = value('ConferenceName') or value('BookTitle')
        elif kind == 'incollection':
            values['booktitle'] = value('BookTitle')
        elif kind == 'techreport':
            values['institution'] = value('Institution') or values.pop('publisher')
        else:
            values['howpublished'] = value('InternetSiteTitle')
        return self._store(('word', tag), kind, clean(values), author,
                           value('Year'), value('Title'))

    def add_endnote(self, record):
        def value(*path):
            element = record.find('/'.join(path))
            return ' '.join(''.join(element.itertext()).split()) if element is not None else ''

        reference = record.find('ref-type')
        name = (reference.get('name') if reference is not None else '') or ''
        kind = {'Journal Article': 'article', 'Book': 'book',
                'Book Section': 'incollection', 'Thesis': 'phdthesis',
                'Conference Proceedings': 'inproceedings',
                'Conference Paper': 'inproceedings',
                'Report': 'techreport'}.get(name, 'misc')

        def names(role):
            return ' and '.join(
                ' '.join(''.join(a.itertext()).split())
                for a in record.findall(f'contributors/{role}/author'))

        author = names('authors')
        container = {'article': 'journal', 'inproceedings': 'booktitle',
                     'incollection': 'booktitle'}.get(kind, 'howpublished')
        year = value('dates', 'year')
        values = {
            'author': author, 'editor': names('secondary-authors') if kind != 'article' else '',
            'title': value('titles', 'title'), container: value('titles', 'secondary-title'),
            'year': year, 'volume': value('volume'), 'number': value('number'),
            'pages': value('pages'), 'publisher': value('publisher'),
            'address': value('pub-location'), 'edition': value('edition'),
            'doi': value('electronic-resource-num'),
            'url': value('urls', 'related-urls', 'url'), 'isbn': value('isbn'),
        }
        if kind == 'phdthesis':
            values['school'] = values.pop('publisher')
        number = value('rec-number') + '|' + values['title']
        return self._store(('endnote', number), kind, clean(values), author,
                           year, values['title'])

    def bibtex(self, escape):
        out = []
        for key, (kind, values) in self.entries.items():
            lines = [f'@{kind}{{{key},']
            for name, value in values.items():
                if name in ('doi', 'url'):
                    value = re.sub(r'[{}\\\s]', '', value)
                elif name in ('author', 'editor'):
                    # "and" inside the braces of an organisation is part of its name
                    value = ' and '.join(
                        '{' + escape(p[1:-1]) + '}'
                        if p.startswith('{') and p.endswith('}') else escape(p)
                        for p in re.split(r' and (?![^{}]*\})', value))
                elif name == 'pages':
                    value = '--'.join(
                        escape(p) for p in re.split(r'\s*[-–—]+\s*', value))
                elif name == 'title':
                    # A second pair of braces keeps the capitals as they are
                    value = '{' + escape(value) + '}'
                else:
                    value = escape(value)
                lines.append(f'  {name} = {{{value}}},')
            out.append('\n'.join(lines) + '\n}\n')
        return '\n'.join(out)


def clean(values):
    found = {}
    for name, value in values.items():
        if value is None or isinstance(value, (dict, list)):
            continue
        text = re.sub(r'<[^<>]{1,40}>', '', str(value))
        text = ' '.join(text.split())
        if text:
            found[name] = text
    return found


def slug(text):
    text = str(text or '').strip('{} ')
    text = text.split(' and ')[0].split(',')[0]
    text = ''.join(c for c in unicodedata.normalize('NFKD', text)
                   if not unicodedata.combining(c))
    words = re.findall(r'[A-Za-z]+', text)
    return words[-1].lower()[:20] if words else ''
