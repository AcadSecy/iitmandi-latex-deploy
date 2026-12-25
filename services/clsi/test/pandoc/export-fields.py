"""Compares Word, HTML and Markdown exports with the LaTeX source, field by field.

Run inside the compile image, which has pandoc and TeX Live:

    python3 export-fields.py
"""

from html.parser import HTMLParser
import os, re, shutil, subprocess, sys, tempfile, zipfile
import xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import export_cases  # noqa: E402

READER_DIR = os.path.dirname(export_cases.READER)
READER_FILES = ('export.lua', 'numeric.csl', 'numeric-sorted.csl')


def verdict(kept, present=False, note=''):
    if kept:
        return 'kept'
    if present:
        clean = re.sub(r'\s+', ' ', note.replace('|', '/')).strip()
        return f'changed: {clean}' if clean else 'changed'
    return 'lost'


def has(pattern, text):
    return bool(re.search(pattern, text, re.S | re.M))


def unescape_md(text):
    return re.sub(r'\\([\\`*_{}\[\]()#+\-.!$&%])', r'\1', text)


def md_in_code(raw, needle, lang=''):
    fence = None
    for line in raw.splitlines():
        fm = re.match(r'^(`{3,}|~{3,})[ \t]*(\S*)', line)
        if fm:
            if fence is None:
                fence = fm.group(2).lower()
            elif fm.group(2) == '':
                fence = None
        elif fence is not None and needle in line and (not lang or lang in fence):
            return True
        elif fence is None and not lang and re.match(r'^(?: {4}|\t)', line) and needle in line:
            return True
    return False


class TextReader(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.skip, self.parts = 0, []

    def handle_starttag(self, tag, attrs):
        if tag in ('style', 'script'):
            self.skip += 1

    def handle_endtag(self, tag):
        if tag in ('style', 'script') and self.skip:
            self.skip -= 1

    def handle_data(self, data):
        if not self.skip:
            self.parts.append(data)


def count_pngs(folder):
    return sum(1 for n in os.listdir(folder) if n.endswith('.png') and os.path.getsize(os.path.join(folder, n)) > 0)


def md_math_blocks(raw):
    blocks, in_math, cur = [], False, []
    for line in raw.splitlines():
        if not in_math and re.match(r'^`{3,}[ \t]*math\s*$', line):
            in_math, cur = True, []
        elif in_math and re.match(r'^`{3,}\s*$', line):
            blocks.append('\n'.join(cur))
            in_math = False
        elif in_math:
            cur.append(line)
    return blocks + re.findall(r'\$\$(.*?)\$\$', raw, re.S)


def md_math_ok(raw, needle, need, note):
    for blk in md_math_blocks(raw):
        if needle in blk:
            return verdict(all(x in blk for x in need), True, note)
    return verdict(False, needle in raw, note)


def docx_text(raw):
    root = ET.fromstring(raw)
    paras = [
        ''.join(' ' if e.tag.endswith('}tab') else (e.text or '') for e in p.iter() if e.tag.endswith(('}t', '}tab')))
        for p in root.iter()
        if p.tag.endswith('}p')
    ]
    return re.sub(r'\s+', ' ', ' '.join(paras))


def read_docx(path):
    with zipfile.ZipFile(path) as zf:
        names = set(zf.namelist())
        doc_xml = zf.read('word/document.xml').decode('utf-8', 'replace')
        fn_xml = zf.read('word/footnotes.xml').decode('utf-8', 'replace') if 'word/footnotes.xml' in names else ''
        rels_xml = zf.read('word/_rels/document.xml.rels').decode('utf-8', 'replace') if 'word/_rels/document.xml.rels' in names else ''
        styles_xml = zf.read('word/styles.xml').decode('utf-8', 'replace') if 'word/styles.xml' in names else ''
        media = sum(1 for n in names if n.startswith('word/media/') and not n.endswith('/') and zf.getinfo(n).file_size > 0)
    return {'xml': f'{doc_xml}\n{fn_xml}\n{rels_xml}', 'styles': styles_xml, 'text': ' '.join(docx_text(r) for r in (doc_xml, fn_xml) if r), 'media': media}


def read_html(path, base_dir):
    raw = open(path, encoding='utf-8').read()
    parser = TextReader()
    parser.feed(raw)
    return {'raw': raw, 'text': ''.join(parser.parts), 'files': count_pngs(base_dir)}


def read_md(path, base_dir):
    raw = open(path, encoding='utf-8').read()
    return {'raw': raw, 'flat': re.sub(r'\s+', ' ', unescape_md(raw)), 'files': count_pngs(base_dir)}


def ref_docx(d, prefix, num, anchor):
    if not has(rf'{prefix}.{{0,40}}?{re.escape(num)}', d['text']):
        return verdict(False, prefix in d['text'], 'number missing')
    if f'w:anchor="{anchor}"' not in d['xml']:
        return verdict(False, True, 'link dropped')
    return verdict(f'w:name="{anchor}"' in d['xml'], True, 'target bookmark missing')


def ref_html(h, prefix, num, anchor):
    if not has(rf'{prefix}.{{0,40}}?{re.escape(num)}', h['text']):
        return verdict(False, prefix in h['text'], 'number missing')
    if f'href="#{anchor}"' not in h['raw']:
        return verdict(False, True, 'link dropped')
    return verdict(f'id="{anchor}"' in h['raw'], True, 'target id missing')


def ref_md(m, prefix, num, anchor):
    if not has(rf'{prefix}.{{0,40}}?{re.escape(num)}', m['flat']):
        return verdict(False, prefix in m['flat'], 'number missing')
    if f'(#{anchor})' not in m['raw']:
        return verdict(False, True, 'link dropped')
    return verdict(has(rf'(?:id="{re.escape(anchor)}"|\{{#{re.escape(anchor)}\b)', m['raw']), True, 'target id missing')


def math_ok(raw, tag_re, needle, need_xml=(), need_txt=(), forbid_xml=(), present=False, note='math changed'):
    for m in re.finditer(tag_re, raw, re.S):
        blk = m.group(0)
        txt = re.sub(r'<[^>]+>', '', re.sub(r'<annotation\b.*?</annotation>', '', blk, flags=re.S))
        if needle in txt:
            ok = all(x in blk for x in need_xml) and all(x in txt for x in need_txt) and not any(x in blk for x in forbid_xml)
            return verdict(ok, True, note)
    return verdict(False, present, note)


def booktabs_docx(d):
    if has(r'<w:(?:tbl|tc)Borders>(?:(?!</w:(?:tbl|tc)Borders>).)*?(?:w:top|w:bottom) w:val="(?!none|nil)', d['xml']):
        return 'kept'
    if has(r'w:styleId="Table"(?:(?!</w:style>).)*?w:type="firstRow"(?:(?!</w:tblStylePr>).)*?w:bottom w:val="(?!none|nil)', d['styles']):
        return verdict(False, True, 'header rule only via Table style; top and bottom rules dropped')
    return verdict(False, 'RowAlpha' in d['text'], 'booktabs rules dropped')


def special_ok(text):
    miss = [c for c in ('&', '%', '$', '#', '_', '{', '}', '\\', '°', 'é', 'ñ', 'ç') if c not in text]
    return verdict(not miss, 'SpecChars:' in text, 'missing ' + ' '.join(miss))


PREAMBLE = '\n'.join([
    r'\documentclass{article}',
    r'\usepackage{amsmath,amssymb,amsthm,graphicx,booktabs,tikz,hyperref,listings,enumitem,multirow,xcolor,subcaption,url,fontspec}',
    r'\newfontfamily\x{Noto Sans Devanagari}',
    r'\newtheorem{theorem}{Theorem}',
    r'\title{Field Comparison Sample Title}',
    r'\author{First Author Name \and Second Author Name}',
    r'\date{1 May 2026}',
    r'\begin{document}',
    r'\maketitle',
])

OMATH, OMATH_P = r'<m:oMath>.*?</m:oMath>', r'<m:oMathPara>.*?</m:oMathPara>'
HMATH_I = r'<math[^>]*display="inline"[^>]*>.*?</math>'
HMATH_B = r'<math[^>]*display="block"[^>]*>.*?</math>'
WP_STYLE = r'<w:pStyle w:val="{}"(?:(?!</w:p>).)*?{}'
WR_FLAG = r'<w:{}(?:\s*/>|\s+w:val="(?!0|false))(?:(?!</w:r>).)*?{}'

# Each entry: (field, latex, docx_check, html_check, md_check)
FIELDS = [
    ('Title', '',
     lambda d: verdict(has(WP_STYLE.format('Title', 'Field Comparison Sample Title'), d['xml']), 'Field Comparison Sample Title' in d['text'], 'no Title style'),
     lambda h: verdict(has(r'class="title"[^>]*>(?:(?!</h1>).)*?Field Comparison Sample Title', h['raw']), 'Field Comparison Sample Title' in h['text'], 'no title class'),
     lambda m: verdict(has(r'^# [^\n]*Field Comparison Sample Title', m['raw']), 'Field Comparison Sample Title' in m['raw'], 'in YAML front matter only')),
    ('Author', '',
     lambda d: verdict(has(WP_STYLE.format('Author', 'First Author Name'), d['xml']) and 'Second Author Name' in d['text'], 'First Author Name' in d['text'], 'incomplete or unstyled'),
     lambda h: verdict(has(r'class="author"[^>]*>(?:(?!</p>).)*?First Author Name', h['raw']) and 'Second Author Name' in h['text'], 'First Author Name' in h['text'], 'incomplete or unstyled'),
     lambda m: verdict(False, 'First Author Name' in m['raw'] and 'Second Author Name' in m['raw'], 'in YAML front matter only')),
    ('Abstract', r'\begin{abstract}ABSTRACTMARKER summary.\end{abstract}',
     lambda d: verdict(has(WP_STYLE.format('Abstract', 'ABSTRACTMARKER'), d['xml']), 'ABSTRACTMARKER' in d['text'], 'no Abstract style'),
     lambda h: verdict(has(r'class="abstract"[^>]*>(?:(?!</header>|<h1\b).)*?ABSTRACTMARKER', h['raw']), 'ABSTRACTMARKER' in h['text'], 'no abstract class'),
     lambda m: verdict(False, 'ABSTRACTMARKER' in m['raw'], 'in YAML front matter only')),
    ('Sections (numbers and labels)', r'\section{Intro Section Heading}\label{sec:intro}' '\n' r'\subsection{Sub Section Heading}\label{sec:sub}',
     lambda d: verdict('1 Intro Section Heading' in d['text'] and '1.1 Sub Section Heading' in d['text'] and 'w:name="sec:intro"' in d['xml'] and 'w:name="sec:sub"' in d['xml'], 'Intro Section Heading' in d['text'], 'number or label missing'),
     lambda h: verdict('data-number="1"' in h['raw'] and 'data-number="1.1"' in h['raw'] and 'id="sec:intro"' in h['raw'] and 'id="sec:sub"' in h['raw'], 'Intro Section Heading' in h['text'], 'number or label missing'),
     lambda m: verdict(has(r'^# 1 Intro Section Heading[^\n]*sec:intro', m['raw']), has(r'^# 1 Intro Section Heading', m['raw']) and has(r'^## 1\.1 Sub Section Heading', m['raw']), 'explicit labels dropped')),
    ('Cross-reference to section', r'RefSec: \ref{sec:intro} and \ref{sec:sub}.', lambda d: ref_docx(d, 'RefSec:', '1.1', 'sec:sub'), lambda h: ref_html(h, 'RefSec:', '1.1', 'sec:sub'), lambda m: ref_md(m, 'RefSec:', '1.1', 'sec:sub')),
    ('Cross-reference to figure', r'RefFig: Figure~\ref{fig:pic}.', lambda d: ref_docx(d, 'RefFig:', '1', 'fig:pic'), lambda h: ref_html(h, 'RefFig:', '1', 'fig:pic'), lambda m: ref_md(m, 'RefFig:', '1', 'fig:pic')),
    ('Cross-reference to table', r'RefTab: Table~\ref{tab:sample}.', lambda d: ref_docx(d, 'RefTab:', '1', 'tab:sample'), lambda h: ref_html(h, 'RefTab:', '1', 'tab:sample'), lambda m: ref_md(m, 'RefTab:', '1', 'tab:sample')),
    ('Cross-reference to equation', r'RefEq: \eqref{eq:num}.', lambda d: ref_docx(d, 'RefEq:', '(1)', 'eq:num'), lambda h: ref_html(h, 'RefEq:', '(1)', 'eq:num'), lambda m: ref_md(m, 'RefEq:', '(1)', 'eq:num')),
    ('Inline formula', r'InlineMath: $E = mc^2 + \frac{\alpha}{\beta}$.',
     lambda d: math_ok(d['xml'], OMATH, 'mc', ('<m:f>',), (), (), 'InlineMath:' in d['text']),
     lambda h: math_ok(h['raw'], HMATH_I, 'mc', ('<mfrac>',), (), (), 'InlineMath:' in h['text']),
     lambda m: verdict(has(r'(?<!\$)\$[^$]*\\frac[^$]*\$(?!\$)', m['raw']), 'InlineMath:' in m['flat'], 'formula changed')),
    ('Display formula', r'\[ \int_0^1 x^2 \, dx = \frac{1}{3} \]',
     lambda d: math_ok(d['xml'], OMATH_P, '3', ('<m:f>', '∫'), (), (), '3' in d['text']),
     lambda h: math_ok(h['raw'], HMATH_B, '3', ('<mfrac>',), ('∫',), (), '∫' in h['text']),
     lambda m: md_math_ok(m['raw'], r'\int', (r'\frac',), 'display math changed')),
    ('Numbered equation', r'\begin{equation} a_{\mathrm{num}} = b^2 + c^2 \label{eq:num} \end{equation}',
     lambda d: math_ok(d['xml'], OMATH_P, 'num', (), ('(1)',), (), 'num' in d['text'], 'equation number (1) missing'),
     lambda h: math_ok(h['raw'], HMATH_B, 'num', (), ('(1)',), (), 'num' in h['text'], 'equation number (1) missing'),
     lambda m: md_math_ok(m['raw'], 'num', ('(1)',), 'equation number (1) missing')),
    ('Aligned equations', r'\begin{align} u_{\mathrm{al}} &= v + 1 \label{eq:al1} \\ w_{\mathrm{al}} &= v + 2 \label{eq:al2} \end{align}',
     lambda d: math_ok(d['xml'], OMATH_P, 'al', ('<m:eqArr>',), ('(2)', '(3)'), ('&amp;',), 'al' in d['text'], 'literal & alignment marker in math text'),
     lambda h: math_ok(h['raw'], HMATH_B, 'al', ('<mtable>',), ('(2)', '(3)'), (), 'al' in h['text'], 'alignment or row numbers missing'),
     lambda m: md_math_ok(m['raw'], 'al', ('align', '(2)', '(3)'), 'alignment or row numbers missing')),
    ('Matrix', r'\begin{equation} M_{\mathrm{mat}} = \begin{pmatrix} 11 & 12 \\ 21 & 22 \end{pmatrix} \end{equation}',
     lambda d: math_ok(d['xml'], OMATH_P, 'Mmat', ('<m:m>',), ('11', '22'), (), '11' in d['text'], 'matrix structure lost'),
     lambda h: math_ok(h['raw'], HMATH_B, 'Mmat', ('<mtable>',), ('11', '22'), (), '11' in h['text'], 'matrix table lost'),
     lambda m: md_math_ok(m['raw'], 'M_', ('matrix', '11', '22'), 'matrix environment lost')),
    ('Theorem and proof', r'\begin{theorem}\label{thm:main} THMMARKER All n >= 1.\end{theorem}' '\n' r'\begin{proof} PROOFMARKER Done.\end{proof}',
     lambda d: verdict('Theorem 1' in d['text'] and 'THMMARKER' in d['text'] and 'Proof' in d['text'] and 'PROOFMARKER' in d['text'], 'THMMARKER' in d['text'], 'heading dropped'),
     lambda h: verdict('class="theorem"' in h['raw'] and 'THMMARKER' in h['text'] and 'PROOFMARKER' in h['text'], 'THMMARKER' in h['text'], 'wrapper or heading dropped'),
     lambda m: verdict(':::' in m['raw'] and 'THMMARKER' in m['raw'], 'THMMARKER' in m['raw'] and 'PROOFMARKER' in m['raw'], 'raw HTML <div> wrapper' if 'class="theorem"' in m['raw'] and 'Theorem 1' in m['raw'] and 'Proof' in m['raw'] else 'heading dropped')),
    ('Footnote', r'FootAnchor\footnote{FOOTNOTEMARKER note text.}',
     lambda d: verdict('w:footnoteReference' in d['xml'] and 'FOOTNOTEMARKER' in d['text'], 'FOOTNOTEMARKER' in d['text'], 'moved inline'),
     lambda h: verdict('footnote-ref' in h['raw'] and 'FOOTNOTEMARKER' in h['text'], 'FOOTNOTEMARKER' in h['text'], 'no footnote markup'),
     lambda m: verdict(has(r'\[\^[^\]]+\]:.*FOOTNOTEMARKER', m['raw']), 'FOOTNOTEMARKER' in m['raw'], 'no footnote syntax')),
    ('Nested list', r'\begin{itemize}\item OuterItemAlpha\begin{itemize}\item InnerItemBeta\end{itemize}\item OuterItemGamma\end{itemize}',
     lambda d: verdict(has(r'w:ilvl w:val="1"(?:(?!</w:p>).)*?InnerItemBeta', d['xml']) and 'OuterItemAlpha' in d['text'], 'InnerItemBeta' in d['text'], 'nesting flattened'),
     lambda h: verdict(has(r'<ul>.*?<li>.*?<ul>.*?InnerItemBeta.*?</ul>', h['raw']), 'InnerItemBeta' in h['text'], 'nesting flattened'),
     lambda m: verdict(has(r'^[-*+] OuterItemAlpha\n+\s+[-*+] InnerItemBeta', m['raw']), 'InnerItemBeta' in m['raw'], 'nesting flattened')),
    ('Description list', r'\begin{description}\item[DescTermOne] DescDefOne.\item[DescTermTwo] DescDefTwo.\end{description}',
     lambda d: verdict(has(WP_STYLE.format('DefinitionTerm', 'DescTermOne'), d['xml']), 'DescTermOne' in d['text'], 'plain or bold paragraphs'),
     lambda h: verdict('<dl>' in h['raw'] and '<dt>' in h['raw'] and 'DescDefOne' in h['text'], 'DescTermOne' in h['text'], 'no <dl> markup'),
     lambda m: verdict(has(r'^DescTermOne\n:\s+DescDefOne', m['raw']), 'DescTermOne' in m['raw'], 'plain lines, list structure dropped')),
    ('Table caption',
     r'\section{Second Section Heading}\label{sec:second}' '\n' r'\begin{table}[ht]\caption{TABCAPMARKER sample}\label{tab:sample}'
     r'\begin{tabular}{lrr}\toprule \multicolumn{2}{c}{MERGEDHEADER} & Score \\ \midrule RowAlpha & 10 & 20 \\ \multirow{2}{*}{MULTIROWVAL} & 30 & 40 \\ & 50 & 60 \\ \bottomrule\end{tabular}\end{table}',
     lambda d: verdict('Table 1:' in d['text'] and 'TABCAPMARKER' in d['text'] and 'Caption' in d['xml'], 'TABCAPMARKER' in d['text'], 'caption style or number missing'),
     lambda h: verdict(has(r'<caption>(?:(?!</caption>).)*?Table 1:.*?TABCAPMARKER.*?</caption>', h['raw']), 'TABCAPMARKER' in h['text'], 'no <caption> or number'),
     lambda m: verdict(False, 'Table 1:' in m['flat'] and 'TABCAPMARKER' in m['flat'], 'raw HTML <caption>' if '<caption>Table 1:' in m['raw'] else 'plain caption')),
    ('Table merged cells', '',
     lambda d: verdict('w:gridSpan w:val="2"' in d['xml'] and 'w:vMerge w:val="restart"' in d['xml'], 'MERGEDHEADER' in d['text'] and 'MULTIROWVAL' in d['text'], 'spans lost'),
     lambda h: verdict('colspan="2"' in h['raw'] and 'rowspan="2"' in h['raw'], 'MERGEDHEADER' in h['text'], 'spans lost'),
     lambda m: verdict(False, 'MERGEDHEADER' in m['flat'] and 'MULTIROWVAL' in m['flat'], 'raw HTML table keeps spans' if 'colspan="2"' in m['raw'] and 'rowspan="2"' in m['raw'] else 'spans lost')),
    ('Table booktabs lines', '',
     booktabs_docx,
     lambda h: verdict(False, '<thead>' in h['raw'] and 'border-top' in h['raw'], 'CSS rules, not booktabs weights'),
     lambda m: verdict(False, 'RowAlpha' in m['flat'], 'raw HTML table, booktabs rules dropped' if '<table' in m['raw'] else 'booktabs rules dropped')),
    ('Figure caption and picture', r'\begin{figure}[ht]\includegraphics[width=0.5\textwidth]{logo}\caption{FIGCAPMARKER picture}\label{fig:pic}\end{figure}',
     lambda d: verdict('Figure 1:' in d['text'] and 'FIGCAPMARKER' in d['text'] and d['media'] >= 1, 'FIGCAPMARKER' in d['text'], 'image or number missing'),
     lambda h: verdict(has(r'<figure[^>]*>(?:(?!</figure>).)*?<img[^>]*>.*?Figure 1:.*?FIGCAPMARKER.*?</figure>', h['raw']) and h['files'] >= 1, 'FIGCAPMARKER' in h['text'], 'image or number missing'),
     lambda m: verdict(False, 'Figure 1:' in m['flat'] and 'FIGCAPMARKER' in m['flat'] and m['files'] >= 1, 'raw HTML <figure>' if '<figure' in m['raw'] else 'caption in alt text')),
    ('Subfigures',
     r'\begin{figure}[ht]\begin{subfigure}{0.4\textwidth}\includegraphics[width=\textwidth]{logo}\caption{SUBFIGLEFT}\end{subfigure}'
     r'\begin{subfigure}{0.4\textwidth}\includegraphics[width=\textwidth]{logo}\caption{SUBFIGRIGHT}\end{subfigure}\caption{SUBFIGPARENT}\end{figure}',
     lambda d: verdict('(a)' in d['text'] and '(b)' in d['text'] and 'Figure 2:' in d['text'] and 'SUBFIGPARENT' in d['text'], 'SUBFIGPARENT' in d['text'], '(a)/(b) labels dropped'),
     lambda h: verdict('(a)' in h['text'] and '(b)' in h['text'] and 'Figure 2:' in h['text'] and 'SUBFIGPARENT' in h['text'], 'SUBFIGPARENT' in h['text'], '(a)/(b) labels dropped'),
     lambda m: verdict(False, 'SUBFIGPARENT' in m['flat'], 'raw HTML <figure>' if '(a)' in m['flat'] and '(b)' in m['flat'] and 'Figure 2:' in m['flat'] and '<figure' in m['raw'] else '(a)/(b) labels dropped')),
    ('TikZ drawing', r'\begin{figure}[ht]\begin{tikzpicture}\draw (0,0) rectangle (2,1);\node at (1,0.5) {TIKZNODE};\end{tikzpicture}\caption{TIKZCAPMARKER diagram}\end{figure}',
     lambda d: verdict(False, 'TIKZCAPMARKER' in d['text'] and d['media'] >= 2, 'rasterised to PNG'),
     lambda h: verdict(False, 'TIKZCAPMARKER' in h['text'] and 'drawing-' in h['raw'] and h['files'] >= 2, 'rasterised to PNG'),
     lambda m: verdict(False, 'TIKZCAPMARKER' in m['flat'] and 'drawing-' in m['raw'] and m['files'] >= 2, 'rasterised to PNG')),
    ('Code listing', r'\begin{lstlisting}[language=Python]' '\ndef code_listing_fn(x):\n    return x * 2  # LISTINGCOMMENT\n' r'\end{lstlisting}',
     lambda d: verdict('SourceCode' in d['xml'] and has(r'w:rStyle w:val="[A-Za-z]+Tok"', d['xml']) and 'LISTINGCOMMENT' in d['text'], 'LISTINGCOMMENT' in d['text'], 'highlighting missing'),
     lambda h: verdict(has(r'class="[^"]*python[^"]*"(?:(?!</pre>).)*?LISTINGCOMMENT', h['raw']), 'LISTINGCOMMENT' in h['text'], 'language lost'),
     lambda m: verdict(md_in_code(m['raw'], 'LISTINGCOMMENT', 'python'), 'LISTINGCOMMENT' in m['raw'], 'fence or language lost')),
    ('Verbatim', r'\begin{verbatim}' '\n' r'VERBATIMLINE % not a comment \unknowncmd' '\n' r'\end{verbatim}',
     lambda d: verdict(r'VERBATIMLINE % not a comment \unknowncmd' in d['text'] and 'SourceCode' in d['xml'], 'VERBATIMLINE' in d['text'], 'text or style altered'),
     lambda h: verdict(has(r'<pre>(?:(?!</pre>).)*?VERBATIMLINE % not a comment \\unknowncmd.*?</pre>', h['raw']), 'VERBATIMLINE' in h['text'], 'text or <pre> altered'),
     lambda m: verdict(md_in_code(m['raw'], 'VERBATIMLINE'), 'VERBATIMLINE' in m['raw'], 'no code block')),
    ('Quotation', r'\begin{quotation}QUOTEMARKER quoted.\end{quotation}',
     lambda d: verdict(has(WP_STYLE.format('(?:BlockText|Quote)', 'QUOTEMARKER'), d['xml']), 'QUOTEMARKER' in d['text'], 'quote style dropped'),
     lambda h: verdict(has(r'<blockquote>(?:(?!</blockquote>).)*?QUOTEMARKER.*?</blockquote>', h['raw']), 'QUOTEMARKER' in h['text'], 'no <blockquote>'),
     lambda m: verdict(has(r'^>[ \t]*QUOTEMARKER', m['raw']), 'QUOTEMARKER' in m['raw'], 'no > prefix')),
    ('Bold', r'\textbf{BOLDMARKER}',
     lambda d: verdict(has(WR_FLAG.format('b', 'BOLDMARKER'), d['xml']), 'BOLDMARKER' in d['text'], 'bold dropped'),
     lambda h: verdict(has(r'<(?:strong|b)>BOLDMARKER</(?:strong|b)>', h['raw']), 'BOLDMARKER' in h['text'], 'bold dropped'),
     lambda m: verdict('**BOLDMARKER**' in m['raw'], 'BOLDMARKER' in m['raw'], 'bold dropped')),
    ('Italic', r'\emph{ITALICMARKER}',
     lambda d: verdict(has(WR_FLAG.format('i', 'ITALICMARKER'), d['xml']), 'ITALICMARKER' in d['text'], 'italic dropped'),
     lambda h: verdict(has(r'<(?:em|i)>ITALICMARKER</(?:em|i)>', h['raw']), 'ITALICMARKER' in h['text'], 'italic dropped'),
     lambda m: verdict('*ITALICMARKER*' in m['raw'], 'ITALICMARKER' in m['raw'], 'italic dropped')),
    ('Small caps', r'\textsc{SmallCapsMarker}',
     lambda d: verdict(has(WR_FLAG.format('smallCaps', 'SmallCapsMarker'), d['xml']), 'SmallCapsMarker' in d['text'], 'small caps dropped'),
     lambda h: verdict(has(r'class="smallcaps"[^>]*>SmallCapsMarker', h['raw']), 'SmallCapsMarker' in h['text'], 'small caps dropped'),
     lambda m: verdict(False, 'SmallCapsMarker' in m['raw'], 'raw HTML <span>' if 'class="smallcaps"' in m['raw'] else 'formatting dropped')),
    ('Colours', r'\textcolor{red}{COLORMARKER}',
     lambda d: verdict(has(r'w:color w:val="(?!000000|auto)[^"]+"(?:/>|>)(?:(?!</w:r>).)*?COLORMARKER', d['xml']), 'COLORMARKER' in d['text'], 'colour dropped'),
     lambda h: verdict(has(r'style="[^"]*color[^"]*"(?:(?!</p>).)*?COLORMARKER', h['raw']), 'COLORMARKER' in h['text'], 'colour dropped'),
     lambda m: verdict(False, 'COLORMARKER' in m['raw'], 'raw HTML <span>' if has(r'style="[^"]*color[^"]*"[^>]*>COLORMARKER', m['raw']) else 'colour dropped')),
    (r'Link (\href)', r'\href{https://example.org/docs}{LINKMARKER}',
     lambda d: verdict('Target="https://example.org/docs"' in d['xml'] and 'LINKMARKER' in d['text'], 'LINKMARKER' in d['text'], 'target dropped'),
     lambda h: verdict(has(r'href="https://example\.org/docs"[^>]*>LINKMARKER</a>', h['raw']), 'LINKMARKER' in h['text'], 'target dropped'),
     lambda m: verdict('[LINKMARKER](https://example.org/docs)' in m['raw'], 'LINKMARKER' in m['raw'], 'target dropped')),
    (r'URL (\url)', r'\url{https://example.org/page_one}',
     lambda d: verdict('Target="https://example.org/page_one"' in d['xml'] and 'https://example.org/page_one' in d['text'], 'https://example.org/page_one' in d['text'], 'not linked'),
     lambda h: verdict('href="https://example.org/page_one"' in h['raw'], 'https://example.org/page_one' in h['text'], 'not linked'),
     lambda m: verdict('<https://example.org/page_one>' in m['raw'] or '(https://example.org/page_one)' in m['raw'], 'https://example.org/page_one' in m['flat'], 'plain text URL')),
    ('Citations (.bib)', r'CiteTest: \cite{knuth} and \cite{lamport}.',
     lambda d: verdict(has(r'CiteTest:.{0,40}?\[1\].{0,20}?\[2\]', d['text']), 'CiteTest:' in d['text'], 'citation format changed'),
     lambda h: verdict(has(r'CiteTest:.{0,40}?\[1\].{0,20}?\[2\]', h['text']), 'CiteTest:' in h['text'], 'citation format changed'),
     lambda m: verdict(has(r'CiteTest:.{0,40}?\[1\].{0,20}?\[2\]', m['flat']), 'CiteTest:' in m['flat'], 'citation format changed')),
    ('List of references', r'\bibliographystyle{unsrt}' '\n' r'\bibliography{refs}',
     lambda d: verdict('References' in d['text'] and 'TeXbook' in d['text'] and 'Lamport' in d['text'], 'TeXbook' in d['text'], 'heading or entry missing'),
     lambda h: verdict('References' in h['text'] and 'TeXbook' in h['text'] and 'Lamport' in h['text'], 'TeXbook' in h['text'], 'heading or entry missing'),
     lambda m: verdict('References' in m['raw'] and 'TeXbook' in m['raw'] and 'Lamport' in m['raw'], 'TeXbook' in m['raw'], 'heading or entry missing')),
    ('Appendix', r'\appendix' '\n' r'\section{Appendix Section Heading}\label{sec:app}' '\n' r'AppRef: \ref{sec:app}.',
     lambda d: verdict('A Appendix Section Heading' in d['text'] and has(r'AppRef:.{0,20}?\bA\b', d['text']), 'Appendix Section Heading' in d['text'], 'letter A missing'),
     lambda h: verdict('data-number="A"' in h['raw'] and has(r'AppRef:.{0,20}?\bA\b', h['text']), 'Appendix Section Heading' in h['text'], 'letter A missing'),
     lambda m: verdict(has(r'^# A Appendix Section Heading', m['raw']) and has(r'AppRef:.{0,20}?\bA\b', m['flat']), 'Appendix Section Heading' in m['raw'], 'letter A missing')),
    ('Hindi text', r'हिन्दी में \textbf{लेख}',
     lambda d: verdict('हिन्दी में' in d['text'] and has(WR_FLAG.format('b', 'लेख'), d['xml']), 'हिन्दी में' in d['text'], 'bold dropped'),
     lambda h: verdict('हिन्दी में' in h['text'] and has(r'<(?:strong|b)>लेख</(?:strong|b)>', h['raw']), 'हिन्दी में' in h['text'], 'bold dropped'),
     lambda m: verdict('हिन्दी में **लेख**' in m['raw'], 'हिन्दी में' in m['raw'], 'bold dropped')),
    ('Special characters', r"SpecChars: \& \% \$ \# \_ \{ \} \textbackslash{} \textdegree{} ``quoted'' -- --- \'e \~n \c{c}",
     lambda d: special_ok(d['text']), lambda h: special_ok(h['text']), lambda m: special_ok(m['flat'])),
]


def run_subdir(subdir, output, to_format, extra=()):
    os.makedirs(subdir, exist_ok=True)
    return subprocess.run(
        ['pandoc', '../main.tex', '--output', output, '--from', '../reader/export.lua', '--to', to_format,
         '--standalone', *extra, '--number-sections', '--resource-path=..', '--extract-media=.'],
        cwd=subdir, capture_output=True, text=True, timeout=120, env={**os.environ, 'TEXINPUTS': '..:'},
    )


def main():
    with tempfile.TemporaryDirectory() as work:
        project = os.path.join(work, 'project')
        os.makedirs(os.path.join(project, 'reader'))
        export_cases.WORK = work
        export_cases.prepare()
        for name in ('logo.png', 'refs.bib'):
            shutil.copy(os.path.join(work, name), os.path.join(project, name))
        for name in READER_FILES:
            shutil.copy(os.path.join(READER_DIR, name), os.path.join(project, 'reader', name))
        tex = PREAMBLE + '\n\n' + '\n\n'.join(f[1] for f in FIELDS if f[1]) + '\n\n\\end{document}\n'
        open(os.path.join(project, 'main.tex'), 'w', encoding='utf-8').write(tex)

        html_dir, md_dir = os.path.join(project, 'html-out'), os.path.join(project, 'md-out')
        runs = [
            ('docx', export_cases.convert(project, 'main.docx', ('--to', 'docx'))),
            ('html', run_subdir(html_dir, 'main.html', 'html', ('--mathml',))),
            ('markdown', run_subdir(md_dir, 'main.md', 'gfm')),
        ]
        for label, res in runs:
            if res.returncode:
                print(f'{label} export failed ({res.returncode}): {res.stderr}', file=sys.stderr)
                return res.returncode

        d, h, m = read_docx(os.path.join(project, 'main.docx')), read_html(os.path.join(html_dir, 'main.html'), html_dir), read_md(os.path.join(md_dir, 'main.md'), md_dir)
        print('| Field | Word | HTML | Markdown |\n| --- | --- | --- | --- |')
        for label, _, cd, ch, cm in FIELDS:
            print(f'| {label} | {cd(d)} | {ch(h)} | {cm(m)} |')
    return 0


if __name__ == '__main__':
    sys.exit(main())
