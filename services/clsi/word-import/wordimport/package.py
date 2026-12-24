"""Opens a .docx without trusting anything in it.

A .docx is a ZIP of XML parts. Every size is checked while reading, not only
in the ZIP's own directory, which can lie. XML with a document type is
refused, so no entity can be declared, and nothing outside the ZIP is ever
opened: links in the document are kept as text.
"""

import posixpath
import re
import struct
import urllib.parse
import xml.etree.ElementTree as ET
import zipfile
import zlib

from .errors import ImportRefused

MAX_ENTRIES = 20_000
MAX_XML_BYTES = 32 * 1024 * 1024
MAX_XML_TOTAL = 48 * 1024 * 1024
MAX_XML_ELEMENTS = 1_500_000
MAX_MEDIA_BYTES = 60 * 1024 * 1024
MAX_MEDIA_TOTAL = 250 * 1024 * 1024
MAX_DEPTH = 400

NS = {
    'w': 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
    'r': 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
    'm': 'http://schemas.openxmlformats.org/officeDocument/2006/math',
    'a': 'http://schemas.openxmlformats.org/drawingml/2006/main',
    'wp': 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing',
    'pic': 'http://schemas.openxmlformats.org/drawingml/2006/picture',
    'c': 'http://schemas.openxmlformats.org/drawingml/2006/chart',
    'dgm': 'http://schemas.openxmlformats.org/drawingml/2006/diagram',
    'mc': 'http://schemas.openxmlformats.org/markup-compatibility/2006',
    'v': 'urn:schemas-microsoft-com:vml',
    'o': 'urn:schemas-microsoft-com:office:office',
    'w10': 'urn:schemas-microsoft-com:office:word',
    'w14': 'http://schemas.microsoft.com/office/word/2010/wordml',
    'w15': 'http://schemas.microsoft.com/office/word/2012/wordml',
    'wps': 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape',
    'wpg': 'http://schemas.microsoft.com/office/word/2010/wordprocessingGroup',
    'wpc': 'http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas',
    'dsp': 'http://schemas.microsoft.com/office/drawing/2008/diagram',
    'b': 'http://schemas.openxmlformats.org/officeDocument/2006/bibliography',
    'cp': 'http://schemas.openxmlformats.org/package/2006/metadata/core-properties',
    'dc': 'http://purl.org/dc/elements/1.1/',
    'rel': 'http://schemas.openxmlformats.org/package/2006/relationships',
    'ct': 'http://schemas.openxmlformats.org/package/2006/content-types',
}

# "Strict" documents use other names for the same elements
STRICT = [
    (b'http://purl.oclc.org/ooxml/wordprocessingml/main', NS['w'].encode()),
    (b'http://purl.oclc.org/ooxml/officeDocument/relationships', NS['r'].encode()),
    (b'http://purl.oclc.org/ooxml/officeDocument/math', NS['m'].encode()),
    (b'http://purl.oclc.org/ooxml/officeDocument/bibliography', NS['b'].encode()),
    (b'http://purl.oclc.org/ooxml/drawingml/main', NS['a'].encode()),
    (b'http://purl.oclc.org/ooxml/drawingml/wordprocessingDrawing', NS['wp'].encode()),
    (b'http://purl.oclc.org/ooxml/drawingml/picture', NS['pic'].encode()),
    (b'http://purl.oclc.org/ooxml/drawingml/chart', NS['c'].encode()),
    (b'http://purl.oclc.org/ooxml/drawingml/diagram', NS['dgm'].encode()),
]

OLE_MAGIC = b'\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1'


def q(name):
    """'w:p' -> '{http://...}p'"""
    prefix, local = name.split(':', 1)
    return f'{{{NS[prefix]}}}{local}'


def local_name(element):
    tag = element.tag
    return tag.rsplit('}', 1)[-1] if isinstance(tag, str) else ''


def sniff(path):
    """Refuses everything that is not a ZIP, saying what it is instead."""
    with open(path, 'rb') as file:
        head = file.read(4096)
        if not head:
            raise ImportRefused('empty')
        if head.startswith(OLE_MAGIC):
            data = head + file.read(64 * 1024 * 1024)

            def named(name):
                return name.encode('utf-16-le') in data

            if named('EncryptedPackage'):
                if named('DRMEncryptedDataSpace'):
                    raise ImportRefused('rights-managed')
                raise ImportRefused('protected')
            if named('WordDocument'):
                raise ImportRefused('old-doc')
            if named('Workbook') or named('Book'):
                raise ImportRefused('excel')
            if named('PowerPoint Document'):
                raise ImportRefused('powerpoint')
            raise ImportRefused('old-doc')
    if head.startswith(b'PK'):
        return
    text = head.lstrip(b'\xef\xbb\xbf \t\r\n')
    if text.startswith(b'{\\rtf'):
        raise ImportRefused('rtf')
    if text.startswith(b'%PDF'):
        raise ImportRefused('pdf')
    raise ImportRefused('not-word')


class Package:
    def __init__(self, path):
        sniff(path)
        try:
            self.zip = zipfile.ZipFile(path)
            infos = self.zip.infolist()
        except (zipfile.BadZipFile, ValueError, OSError, EOFError,
                struct.error, UnicodeError, NotImplementedError) as error:
            raise ImportRefused('damaged', str(error)) from None
        if len(infos) > MAX_ENTRIES:
            raise ImportRefused('too-complex', 'entries')
        self.infos = {}
        self.lower = {}
        for info in infos:
            name = info.filename.replace('\\', '/').lstrip('/')
            if name.endswith('/') or name in self.infos:
                continue
            self.infos[name] = info
            self.lower.setdefault(name.lower(), name)
        self.xml_total = 0
        self.xml_elements = 0
        self.media_total = 0
        self.trees = {}
        self.rels = {}
        self.main = self._find_main()

    # -- parts ----------------------------------------------------------

    def _find_main(self):
        mimetype = self.lower.get('mimetype')
        if mimetype and b'opendocument' in self.read(mimetype, 200, exact=False):
            raise ImportRefused('odt')
        for info in self.infos.values():
            if info.flag_bits & 1:
                raise ImportRefused('protected')
        kinds = b''
        types = self.lower.get('[content_types].xml')
        if types:
            kinds = self.read(types, 4 * 1024 * 1024)
        main = None
        for rel in self.relationships('').values():
            if rel.kind == 'officeDocument' and not rel.external:
                main = rel.target
        if main is None or self.name(main) is None:
            main = 'word/document.xml'
        main = self.name(main)
        if main is None or not self._is_word(main, kinds):
            if any(name.startswith('xl/') for name in self.lower):
                raise ImportRefused('excel')
            if any(name.startswith('ppt/') for name in self.lower):
                raise ImportRefused('powerpoint')
            if types or any(name.startswith('word/') for name in self.lower):
                raise ImportRefused('damaged', 'no main part')
            raise ImportRefused('not-word')
        return main

    def _is_word(self, main, kinds):
        return main.lower().startswith('word') or b'wordprocessingml' in kinds

    def name(self, target):
        """The real name of a part, whatever its letter case, or None."""
        if not target:
            return None
        target = target.lstrip('/')
        if target in self.infos:
            return target
        found = self.lower.get(target.lower())
        if found is None and '%' in target:
            found = self.lower.get(urllib.parse.unquote(target).lower())
        return found

    def read(self, name, limit, exact=True):
        info = self.infos[name]
        chunks = []
        size = 0
        try:
            with self.zip.open(info) as file:
                while True:
                    chunk = file.read(min(1 << 20, limit + 1))
                    if not chunk:
                        break
                    chunks.append(chunk)
                    size += len(chunk)
                    if size > limit:
                        if not exact:
                            return b''.join(chunks)[:limit]
                        raise ImportRefused('too-large', name)
        except (zipfile.BadZipFile, zlib.error, EOFError, OSError, ValueError,
                NotImplementedError, struct.error) as error:
            raise ImportRefused('damaged', f'{name}: {error}') from None
        except RuntimeError:
            raise ImportRefused('protected', name) from None
        return b''.join(chunks)

    def media(self, name):
        """The bytes of a picture or another binary part, or None."""
        name = self.name(name)
        if name is None:
            return None
        try:
            data = self.read(name, MAX_MEDIA_BYTES)
        except ImportRefused as refused:
            if refused.code == 'damaged':
                return None
            raise
        self.media_total += len(data)
        if self.media_total > MAX_MEDIA_TOTAL:
            raise ImportRefused('too-large', 'media')
        return data

    def xml(self, name, required=False):
        """The parsed XML of a part, or None when it is missing or broken."""
        name = self.name(name)
        if name is None:
            if required:
                raise ImportRefused('damaged', 'missing part')
            return None
        if name in self.trees:
            if required and self.trees[name] is None:
                raise ImportRefused('damaged', name)
            return self.trees[name]
        try:
            data = self.read(name, MAX_XML_BYTES)
            self.xml_total += len(data)
            if self.xml_total > MAX_XML_TOTAL:
                raise ImportRefused('too-large', 'xml')
            tree, count = _parse_xml(data, MAX_XML_ELEMENTS - self.xml_elements)
            self.xml_elements += count
        except ImportRefused as refused:
            if required or refused.code != 'damaged':
                raise
            tree = None
        self.trees[name] = tree
        return tree

    # -- relationships --------------------------------------------------

    def relationships(self, part):
        if part in self.rels:
            return self.rels[part]
        folder, base = posixpath.split(part)
        tree = self.xml(posixpath.join(folder, '_rels', base + '.rels'))
        found = {}
        for item in tree if tree is not None else ():
            if local_name(item) != 'Relationship':
                continue
            target = item.get('Target') or ''
            external = item.get('TargetMode') == 'External'
            if not external:
                target = target.split('#')[0]
                target = posixpath.normpath(
                    target if target.startswith('/')
                    else posixpath.join('/', folder, target)
                ).lstrip('/')
            kind = (item.get('Type') or '').rsplit('/', 1)[-1]
            found[item.get('Id')] = Relationship(kind, target, external)
        self.rels[part] = found
        return found

    def related(self, part, kind):
        """The parsed XML of the first related part of this kind."""
        for rel in self.relationships(part).values():
            if rel.kind == kind and not rel.external:
                return self.name(rel.target)
        return None


class Relationship:
    __slots__ = ('kind', 'target', 'external')

    def __init__(self, kind, target, external):
        self.kind = kind
        self.target = target
        self.external = external


def parse_xml(data):
    return _parse_xml(data, MAX_XML_ELEMENTS)[0]


def _parse_xml(data, max_elements):
    head = data[:4]
    if head[:2] in (b'\xff\xfe', b'\xfe\xff') or b'\x00' in head:
        # Re-encode UTF-16, so that the check below sees every byte
        try:
            encoding = 'utf-16' if head[:2] in (b'\xff\xfe', b'\xfe\xff') else (
                'utf-16-be' if head[:1] == b'\x00' else 'utf-16-le')
            text = data.decode(encoding)
        except UnicodeError as error:
            raise ImportRefused('damaged', str(error)) from None
        data = re.sub(r'^\s*<\?xml.*?\?>', '', text, count=1, flags=re.S).encode()
    if b'<!DOCTYPE' in data or b'<!ENTITY' in data:
        raise ImportRefused('damaged', 'document type')
    if b'purl.oclc.org/ooxml' in data:
        for strict, usual in STRICT:
            data = data.replace(strict, usual)
    parser = ET.XMLPullParser(('start', 'end'))
    depth = 0
    elements = 0
    root = None
    try:
        for start in range(0, len(data), 1 << 18):
            parser.feed(data[start:start + (1 << 18)])
            for event, element in parser.read_events():
                if event == 'start':
                    if root is None:
                        root = element
                    elements += 1
                    if elements > max_elements:
                        raise ImportRefused('too-large', 'xml')
                    depth += 1
                    if depth > MAX_DEPTH:
                        raise ImportRefused('too-complex', 'nesting')
                else:
                    depth -= 1
        parser.close()
    except ET.ParseError as error:
        repaired = repair(data)
        if repaired is None:
            raise ImportRefused('damaged', str(error)) from None
        return _parse_xml(repaired, max_elements)
    except (ValueError, LookupError) as error:
        raise ImportRefused('damaged', str(error)) from None
    if root is None:
        raise ImportRefused('damaged', 'no XML')
    return root, elements


CONTROL = re.compile(
    rb'[\x00-\x08\x0b\x0c\x0e-\x1f]|&#(?:x0*(?:[0-8bcBC]|0?[eEfF]|1[0-9a-fA-F])|0*(?:[0-8]|1[124-9]|2[0-9]|3[01]));'
)


def repair(data):
    """Drops characters that XML does not allow, which some programs write."""
    cleaned = CONTROL.sub(b'', data)
    return cleaned if cleaned != data else None
