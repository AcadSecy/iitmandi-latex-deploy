"""Builds small Word files for the tests, as the XML that Word writes.

Everything is made up here, so the files can be shared and changed freely.
"""

import json
import struct
import zipfile
import zlib
from xml.sax.saxutils import escape, quoteattr

W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
SPACES = ' '.join(f'xmlns:{k}="{v}"' for k, v in {
    'w': W, 'r': R,
    'm': 'http://schemas.openxmlformats.org/officeDocument/2006/math',
    'a': 'http://schemas.openxmlformats.org/drawingml/2006/main',
    'wp': 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing',
    'pic': 'http://schemas.openxmlformats.org/drawingml/2006/picture',
    'c': 'http://schemas.openxmlformats.org/drawingml/2006/chart',
    'v': 'urn:schemas-microsoft-com:vml', 'o': 'urn:schemas-microsoft-com:office:office',
    'mc': 'http://schemas.openxmlformats.org/markup-compatibility/2006',
    'wps': 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape',
    'wpg': 'http://schemas.microsoft.com/office/word/2010/wordprocessingGroup',
}.items())
EMU = 360000


def png(width=60, height=40, color=(70, 120, 200)):
    def chunk(kind, body):
        return struct.pack('>I', len(body)) + kind + body + struct.pack('>I', zlib.crc32(kind + body))
    row = b'\0' + bytes(color) * width
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(row * height)) + chunk(b'IEND', b''))


# ------------------------------------------------------------------ inline

def r(text, props=''):
    """A run; props is the inside of <w:rPr>, such as '<w:b/>'."""
    parts = []
    for index, line in enumerate(text.split('\n')):
        if index:
            parts.append('<w:br/>')
        for place, piece in enumerate(line.split('\t')):
            if place:
                parts.append('<w:tab/>')
            if piece:
                parts.append(f'<w:t xml:space="preserve">{escape(piece)}</w:t>')
    return f'<w:r><w:rPr>{props}</w:rPr>{"".join(parts)}</w:r>'


def b(text):
    return r(text, '<w:b/>')


def i(text):
    return r(text, '<w:i/>')


def field(code, shown):
    shown = shown if shown.startswith('<') else r(shown)
    return ('<w:r><w:fldChar w:fldCharType="begin"/></w:r>'
            f'<w:r><w:instrText xml:space="preserve"> {escape(code)} </w:instrText></w:r>'
            f'<w:r><w:fldChar w:fldCharType="separate"/></w:r>{shown}'
            '<w:r><w:fldChar w:fldCharType="end"/></w:r>')


_marks = [100]


def mark(name, inside):
    _marks[0] += 1
    return (f'<w:bookmarkStart w:id="{_marks[0]}" w:name={quoteattr(name)}/>{inside}'
            f'<w:bookmarkEnd w:id="{_marks[0]}"/>')


def zotero(shown, *items):
    data = {'citationItems': [{'id': n, 'uris': [f'http://zotero.org/x/{n}'], 'itemData': item}
                              for n, item in enumerate(items, 1)]}
    for number, item in enumerate(items):
        data['citationItems'][number]['uris'] = [item.get('id', str(number))]
    return field('ADDIN ZOTERO_ITEM CSL_CITATION ' + json.dumps(data), shown)


def note(number, kind='footnote'):
    return f'<w:r><w:{kind}Reference w:id="{number}"/></w:r>'


def link(rel, text):
    return f'<w:hyperlink r:id="{rel}">{r(text)}</w:hyperlink>'


def picture(rel, width=6, height=4, alt='', crop=''):
    cx, cy = int(width * EMU), int(height * EMU)
    return (f'<w:r><w:drawing><wp:inline><wp:extent cx="{cx}" cy="{cy}"/>'
            f'<wp:docPr id="1" name="Picture" descr={quoteattr(alt)}/>'
            '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'
            '<pic:pic><pic:nvPicPr><pic:cNvPr id="0" name=""/><pic:cNvPicPr/></pic:nvPicPr>'
            f'<pic:blipFill><a:blip r:embed="{rel}"/>{crop}<a:stretch><a:fillRect/></a:stretch></pic:blipFill>'
            f'<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm>'
            '<a:prstGeom prst="rect"/></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>')


# ------------------------------------------------------------------- maths

def shape(kind, x, y, w, h, text='', fill='', line='000000', flip='', arrow=False, inline=False):
    """A loose shape; its place is in points from the text's left and the paragraph's top."""
    x, y, w, h = (round(v * 12700) for v in (x, y, w, h))
    inside = f'<wps:txbx><w:txbxContent>{p(text, props="<w:jc w:val=%scenter%s/>" % (chr(34), chr(34)))}</w:txbxContent></wps:txbx>' if text else ''
    color = f'<a:solidFill><a:srgbClr val="{fill}"/></a:solidFill>' if fill else '<a:noFill/>'
    border = (f'<a:ln w="9525"><a:solidFill><a:srgbClr val="{line}"/></a:solidFill>'
              f'{"<a:tailEnd type=%striangle%s/>" % (chr(34), chr(34)) if arrow else ""}</a:ln>') if line else '<a:ln><a:noFill/></a:ln>'
    anchor = ('<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="1" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">'
              f'<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>{x}</wp:posOffset></wp:positionH>'
              f'<wp:positionV relativeFrom="paragraph"><wp:posOffset>{y}</wp:posOffset></wp:positionV>')
    frame = '<wp:inline>' if inline else anchor
    wrap = '' if inline else '<wp:wrapNone/>'
    end = '</wp:inline>' if inline else '</wp:anchor>'
    return (f'<w:r><w:drawing>{frame}<wp:extent cx="{w}" cy="{h}"/>{wrap}'
            f'<wp:docPr id="{x + y + 1}" name="s"/><wp:cNvGraphicFramePr/>'
            f'<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr/><wps:spPr>'
            f'<a:xfrm{flip}><a:off x="0" y="0"/><a:ext cx="{w}" cy="{h}"/></a:xfrm><a:prstGeom prst="{kind}"><a:avLst/></a:prstGeom>{color}{border}</wps:spPr>{inside}<wps:bodyPr/></wps:wsp></a:graphicData></a:graphic>{end}</w:drawing></w:r>')


def mr(text, props=''):
    return f'<m:r><m:rPr>{props}</m:rPr><m:t xml:space="preserve">{escape(text)}</m:t></m:r>'


def math(*parts):
    return '<m:oMath>' + ''.join(p if p.startswith('<') else mr(p) for p in parts) + '</m:oMath>'


def math_para(*parts):
    return '<m:oMathPara>' + math(*parts) + '</m:oMathPara>'


def e(content, name='e'):
    return f'<m:{name}>{content if content.startswith("<") or not content else mr(content)}</m:{name}>'


def frac(top, bottom):
    return '<m:f>' + e(top, 'num') + e(bottom, 'den') + '</m:f>'


def sup(base, power):
    return '<m:sSup>' + e(base) + e(power, 'sup') + '</m:sSup>'


def sub(base, index):
    return '<m:sSub>' + e(base) + e(index, 'sub') + '</m:sSub>'


def root(body, degree=''):
    hide = '' if degree else '<m:radPr><m:degHide m:val="1"/></m:radPr>'
    return f'<m:rad>{hide}' + e(degree, 'deg') + e(body) + '</m:rad>'


def nary(char, low, high, body, place='undOvr'):
    return (f'<m:nary><m:naryPr><m:chr m:val="{char}"/><m:limLoc m:val="{place}"/></m:naryPr>'
            + e(low, 'sub') + e(high, 'sup') + e(body) + '</m:nary>')


def fence(body, left='(', right=')'):
    return (f'<m:d><m:dPr><m:begChr m:val="{left}"/><m:endChr m:val="{right}"/></m:dPr>'
            + e(body) + '</m:d>')


def matrix(rows):
    return '<m:m>' + ''.join('<m:mr>' + ''.join(e(c) for c in row) + '</m:mr>' for row in rows) + '</m:m>'


# ------------------------------------------------------------------ blocks

def p(*parts, style='', props=''):
    """A paragraph of runs or plain words; props is the inside of <w:pPr>."""
    name = f'<w:pStyle w:val="{style}"/>' if style else ''
    return (f'<w:p><w:pPr>{name}{props}</w:pPr>'
            + ''.join(x if x.startswith(('<w:', '<m:', '<mc:')) else r(x) for x in parts if x) + '</w:p>')


def item(text, number=1, level=0):
    return p(text, props=f'<w:numPr><w:ilvl w:val="{level}"/><w:numId w:val="{number}"/></w:numPr>')


def caption(word, shown, text, name='', chapter=''):
    number = field(f'SEQ {word} \\* ARABIC', shown)
    inside = r(word + ' ' + chapter) + number
    return p(mark(name, inside) if name else inside, r(': ' + text), style='Caption')


def cell(content, span=1, merge='', width=2000, props=''):
    content = content if content.startswith('<w:p') or content.startswith('<w:tbl') else p(content)
    if content.startswith('<w:tbl'):
        content += p()
    inside = f'<w:tcW w:w="{width}" w:type="dxa"/>'
    if span > 1:
        inside += f'<w:gridSpan w:val="{span}"/>'
    if merge:
        inside += '<w:vMerge w:val="restart"/>' if merge == 'start' else '<w:vMerge/>'
    return f'<w:tc><w:tcPr>{inside}{props}</w:tcPr>{content}</w:tc>'


LINES = ''.join(f'<w:{side} w:val="single" w:sz="4" w:color="auto"/>'
                for side in ('top', 'left', 'bottom', 'right', 'insideH', 'insideV'))


def table(rows, widths, lines=True, header=False, props=''):
    borders = f'<w:tblBorders>{LINES}</w:tblBorders>' if lines else ''
    grid = ''.join(f'<w:gridCol w:w="{w}"/>' for w in widths)
    out = []
    for index, cells in enumerate(rows):
        head = '<w:trPr><w:tblHeader/></w:trPr>' if header and not index else ''
        out.append('<w:tr>' + head + ''.join(
            c if c.startswith('<w:tc>') else cell(c, width=widths[min(n, len(widths) - 1)])
            for n, c in enumerate(cells)) + '</w:tr>')
    return f'<w:tbl><w:tblPr>{props}{borders}</w:tblPr><w:tblGrid>{grid}</w:tblGrid>{"".join(out)}</w:tbl>'


def section(kind='nextPage', columns=1, landscape=False, extra='', margins=1440):
    size = 'w:w="16838" w:h="11906" w:orient="landscape"' if landscape else 'w:w="11906" w:h="16838"'
    return (f'<w:sectPr>{extra}<w:type w:val="{kind}"/><w:pgSz {size}/>'
            f'<w:pgMar w:top="{margins}" w:right="{margins}" w:bottom="{margins}" w:left="{margins}" '
            f'w:header="708" w:footer="708" w:gutter="0"/><w:cols w:num="{columns}" w:space="708"/></w:sectPr>')


# ---------------------------------------------------------------- the file

def heading_style(level, size, extra=''):
    return (f'<w:style w:type="paragraph" w:styleId="Heading{level}"><w:name w:val="heading {level}"/>'
            f'<w:basedOn w:val="Normal"/><w:pPr><w:keepNext/>{extra}<w:outlineLvl w:val="{level - 1}"/></w:pPr>'
            f'<w:rPr><w:b/><w:sz w:val="{size}"/></w:rPr></w:style>')


def styles(font='Times New Roman', size=24, heading='', normal='<w:jc w:val="both"/>', more=''):
    return (f'<w:styles {SPACES}><w:docDefaults><w:rPrDefault><w:rPr>'
            f'<w:rFonts w:ascii="{font}" w:hAnsi="{font}" w:cs="Mangal"/><w:sz w:val="{size}"/></w:rPr></w:rPrDefault>'
            '<w:pPrDefault><w:pPr><w:spacing w:after="120"/></w:pPr></w:pPrDefault></w:docDefaults>'
            f'<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr>{normal}</w:pPr></w:style>'
            + ''.join(heading_style(n, s, heading) for n, s in ((1, 32), (2, 28), (3, 26)))
            + '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/>'
              '<w:pPr><w:jc w:val="center"/></w:pPr><w:rPr><w:b/><w:sz w:val="40"/></w:rPr></w:style>'
              '<w:style w:type="paragraph" w:styleId="Caption"><w:name w:val="caption"/><w:basedOn w:val="Normal"/>'
              '<w:pPr><w:jc w:val="center"/></w:pPr><w:rPr><w:b/><w:sz w:val="20"/></w:rPr></w:style>'
              '<w:style w:type="paragraph" w:styleId="TOC1"><w:name w:val="toc 1"/><w:basedOn w:val="Normal"/></w:style>'
            + more + '</w:styles>')


def level(index, shape, text, left=None, style='', font=''):
    left = 720 * (index + 1) if left is None else left
    named = f'<w:pStyle w:val="{style}"/>' if style else ''
    fonts = f'<w:rPr><w:rFonts w:ascii="{font}" w:hAnsi="{font}"/></w:rPr>' if font else ''
    return (f'<w:lvl w:ilvl="{index}"><w:start w:val="1"/><w:numFmt w:val="{shape}"/>{named}'
            f'<w:lvlText w:val={quoteattr(text)}/><w:pPr><w:ind w:left="{left}" w:hanging="360"/></w:pPr>{fonts}</w:lvl>')


BULLETS = [level(n, 'bullet', '\uf0b7', font='Symbol') for n in range(9)]
NUMBERS = [level(0, 'decimal', '%1.'), level(1, 'lowerLetter', '(%2)'), level(2, 'lowerRoman', '%3.')]
CHAPTERS = [level(0, 'decimal', 'Chapter %1', 0, 'Heading1'),
            level(1, 'decimal', '%1.%2', 0, 'Heading2'), level(2, 'decimal', '%1.%2.%3', 0, 'Heading3')]


def numbering(*lists):
    """Each list is a list of levels; list n has the number n."""
    out = [f'<w:abstractNum w:abstractNumId="{n}">{"".join(levels)}</w:abstractNum>'
           for n, levels in enumerate(lists, 1)]
    out += [f'<w:num w:numId="{n}"><w:abstractNumId w:val="{n}"/></w:num>'
            for n in range(1, len(lists) + 1)]
    return f'<w:numbering {SPACES}>{"".join(out)}</w:numbering>'


KINDS = {'styles': 'styles', 'numbering': 'numbering', 'footnotes': 'footnotes',
         'endnotes': 'endnotes', 'comments': 'comments', 'settings': 'settings'}


def build(path, body, parts=None, media=None, links=None, notes=None, endnotes=None,
          headers=None, comments=None, extra=None, last=None, raw_rels=''):
    """Writes the file. media: {rel: (name, bytes)}, links: {rel: address},
    headers: {rel: (kind, content)}, extra: {name in the ZIP: bytes}."""
    parts = {'styles': styles(), 'numbering': numbering(BULLETS, NUMBERS), **(parts or {})}
    files = {}
    rels = []
    typed = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/'

    def notes_part(kind, entries):
        inside = ''.join(f'<w:{kind} w:id="{n}">{c if c.startswith("<w:p") else p(c)}</w:{kind}>'
                         for n, c in entries.items())
        return f'<w:{kind}s {SPACES}>{inside}</w:{kind}s>'

    if notes:
        parts['footnotes'] = notes_part('footnote', notes)
    if endnotes:
        parts['endnotes'] = notes_part('endnote', endnotes)
    if comments:
        parts['comments'] = f'<w:comments {SPACES}>' + ''.join(
            f'<w:comment w:id="{n}" w:author={quoteattr(who)}>{p(text)}</w:comment>'
            for n, (who, text) in comments.items()) + '</w:comments>'
    for name, content in parts.items():
        if content:
            files[f'word/{name}.xml'] = content
            rels.append(f'<Relationship Id="r{name}" Type="{typed}{KINDS[name]}" Target="{name}.xml"/>')
    for rel, (name, data) in (media or {}).items():
        files[f'word/{name}'] = data
        rels.append(f'<Relationship Id="{rel}" Type="{typed}image" Target="{name}"/>')
    for rel, address in (links or {}).items():
        rels.append(f'<Relationship Id="{rel}" Type="{typed}hyperlink" Target={quoteattr(address)} TargetMode="External"/>')
    for rel, (kind, content) in (headers or {}).items():
        short = 'hdr' if kind == 'header' else 'ftr'
        files[f'word/{kind}{rel}.xml'] = f'<w:{short} {SPACES}>{content}</w:{short}>'
        rels.append(f'<Relationship Id="{rel}" Type="{typed}{kind}" Target="{kind}{rel}.xml"/>')
    files['word/document.xml'] = (f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document {SPACES}>'
                                  f'<w:body>{body}{last or section()}</w:body></w:document>')
    package = 'http://schemas.openxmlformats.org/package/2006/'
    files['word/_rels/document.xml.rels'] = (f'<Relationships xmlns="{package}relationships">'
                                             + ''.join(rels) + raw_rels + '</Relationships>')
    files['_rels/.rels'] = (f'<Relationships xmlns="{package}relationships"><Relationship Id="rId1" '
                            f'Type="{typed}officeDocument" Target="word/document.xml"/></Relationships>')
    main = 'application/vnd.openxmlformats-officedocument.wordprocessingml.'
    kinds = ''.join(f'<Override PartName="/{n}" ContentType="{main}{k}+xml"/>' for n, k in (
        ('word/document.xml', 'document.main'), ('word/styles.xml', 'styles'),
        ('word/numbering.xml', 'numbering'), ('word/footnotes.xml', 'footnotes'),
        ('word/endnotes.xml', 'endnotes'), ('word/comments.xml', 'comments')) if n in files)
    kinds += ''.join(f'<Override PartName="/{n}" ContentType="{main}{"header" if "header" in n else "footer"}+xml"/>'
                     for n in files if n.startswith(('word/header', 'word/footer')))
    files['[Content_Types].xml'] = (
        f'<Types xmlns="{package}content-types"><Default Extension="rels" '
        'ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>'
        '<Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="emf" ContentType="image/x-emf"/>'
        '<Default Extension="wmf" ContentType="image/x-wmf"/><Default Extension="bin" ContentType="application/octet-stream"/>'
        f'{kinds}</Types>')
    files.update(extra or {})
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as archive:
        for name, data in files.items():
            # a fixed time, so that a file has the same bytes each time
            entry = zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0))
            entry.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(entry, data)
    _marks[0] = 100  # the next file counts its bookmarks from the start
    return path
