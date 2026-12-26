import { expect } from 'chai'
import React from 'react'
import { render, fireEvent, cleanup } from '@testing-library/react'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { history, undo } from '@codemirror/commands'
import { BibtexFieldValue } from '../../../../shared/bibtex/bibtex-field-value.mts'
import { extension } from '../../frontend/js/extensions/bib-editor-extension'
import {
  BIB_ENTRIES_EVENT,
  BIB_WRITE_EVENT,
  BIB_WRITE_FAILED_EVENT,
  dispatchBibMutation,
  type BibEntriesDetail,
} from '../../frontend/js/utils/bib-editor-events'
import {
  fromBibFormString,
  toBibFormString,
} from '../../frontend/js/utils/bib-field-edit'
import { planBibFieldWrite } from '../../frontend/js/utils/bib-write'
import {
  parseBibFile,
  parseBibEntryAt,
} from '../../frontend/js/utils/bib-entry-position'
import { getBibEntryDiagnostics } from '../../frontend/js/utils/bib-entry-diagnostics'
import { validateBibSource } from '../../frontend/js/utils/bib-source-diagnostics'
import { analyzeBibSyntax } from '../../frontend/js/utils/bib-syntax-ranges'
import { displayCitationKey } from '../../frontend/js/utils/bib-key-generation'
import {
  splitImportText,
  buildImportRows,
} from '../../frontend/js/utils/bib-import'
import { fieldLabel } from '../../frontend/js/utils/bib-field-labels'
import BibEntryForm from '../../frontend/js/components/bib-entry-form'
import BibNameField from '../../frontend/js/components/bib-name-field'

interface Sample {
  label: string
  raw: string
  kind: 'entry' | 'nonentry' | 'dupfield'
}

const samples: Sample[] = []
const add = (label: string, raw: string, kind: Sample['kind'] = 'entry') =>
  samples.push({ label, raw, kind })

// Non-entry directives and comments
add('top-comment-encoding', `% Encoding: UTF-8\n`, 'nonentry')
add(
  'string-brace',
  `@string{jtx = "Transactions on Signal Processing"}\n`,
  'nonentry'
)
add('string-paren', `@string(puba = {Example Press})\n`, 'nonentry')
add('string-concat', `@string{full = jtx # " and Systems"}\n`, 'nonentry')
add(
  'string-multi',
  `@STRING{jan_s = "January", feb_s = "February"}\n`,
  'nonentry'
)
add('preamble-brace', `@preamble{"\\newcommand{\\noop}[1]{}"}\n`, 'nonentry')
add(
  'preamble-paren',
  `@preamble( {\\providecommand{\\url}[1]{#1}} )\n`,
  'nonentry'
)
add('comment-meta', `@Comment{tool-meta: databaseType:bibtex;}\n`, 'nonentry')
add(
  'comment-fake-entry',
  `@comment{\n@article{fakeInComment,\n  title = {Should Never Appear},\n  year = 1999,\n}\n}\n`,
  'nonentry'
)
add(
  'comment-unmatched-quote',
  `@comment{ text with " unmatched quote and % percent and # hash }\n`,
  'nonentry'
)
add(
  'comment-paren',
  `@comment( paren comment with @book{fakeParen, title={Nope}} )\n`,
  'nonentry'
)
add('junk-email', `Contact author@example.org for reprints.\n`, 'nonentry')
add(
  'junk-percent-commented-entry',
  `Note % @article{commentedOut, title={No}}\n`,
  'nonentry'
)

// 1. Mendeley-style exports (15)
for (let i = 1; i <= 15; i++) {
  const month = i % 3 === 0 ? 'jan' : i % 3 === 1 ? '{feb}' : '"mar"'
  add(
    `mendeley-${i}`,
    `@article{Mendeley${i},
abstract = {This is an abstract number ${i} with line one
and line two continuing here with 50\\% accuracy.},
author = {Patel, Rohan and Singh, Meera${i > 10 ? ' and {Example Lab}' : ''}},
doi = {10.1000/j.comp.${2010 + i}.00${i}},
file = {:C\\:/Users/student/Papers/paper_${i}.pdf:pdf},
issn = {0167-739X},
journal = {Future Generation Computer Systems},
keywords = {machine learning,bibtex,export-${i}},
mendeley-groups = {Thesis/Chapter ${(i % 4) + 1}},
mendeley-tags = {read,important},
month = ${month},
number = {${i}},
pages = {${i * 10}--${i * 10 + 9}},
publisher = {Example Publishing},
title = {{Mendeley} Paper ${i}: A {Study} on \\LaTeX\\ Exports},
url = {https://example.org/science/article/pii/S0167739X${i}},
volume = {${50 + i}},
year = {${2010 + (i % 15)}}
}\n`
  )
}

// 2. Zotero-style exports (15)
for (let i = 1; i <= 15; i++) {
  add(
    `zotero-${i}`,
    `@article{zotero_key_${i},
\ttitle = {Zotero Export ${i}: Testing \\& Escaping \\% \\_ \\$ \\#},
\tvolume = {${i}},
\turl = {https://example.org/zotero/${i}?a=1&b=2#sec${i}},
\tdoi = {10.1000/300000${i}.300010${i}},
\tshorttitle = {Zotero ${i}},
\tpages = {${i}--${i + 12}},
\tnumber = {${(i % 4) + 1}},
\tjournaltitle = {Journal of {Open} {Source} Software},
\tauthor = {Verma, Ananya and {de la Vega}, Carlos${i === 7 ? " and O'Brien, Liam" : ''}},
\turldate = {2024-0${(i % 9) + 1}-15},
\tdate = {202${i % 5}-0${(i % 9) + 1}-${String((i % 28) + 1).padStart(2, '0')}},
\tlangid = {english},
\tkeywords = {zotero, biblatex, item-${i}},
\tfile = {PDF:/home/user/storage/ABC${i}/paper.pdf:application/pdf},
\tnote = ${i % 2 === 0 ? `"Quoted note with {braces} and #hash# ${i}"` : `{Braced note ${i} with "quotes" inside}`},
}\n`
  )
}

// 3. JabRef-style exports (15, including parenthesized entries)
for (let i = 1; i <= 15; i++) {
  const isParen = i >= 11
  const open = isParen ? '(' : '{'
  const close = isParen ? ')' : '}'
  const extra =
    i === 12
      ? `  title   = {Paren (inside) Title ${i}},\n`
      : i === 13
        ? `  title   = "Quoted (paren) Title ${i}",\n`
        : i === 14
          ? `  title   = "Quoted ) close paren ${i}",\n`
          : i === 15
            ? `  title   = {Braced ) close paren ${i}},\n`
            : `  title   = {JabRef Entry ${i}},\n`
  add(
    `jabref-${i}`,
    `@Article${open}JabRef${i},
  author  = {Gupta, Vikram and Nair, Kavita},
${extra}  journal = {Journal of Testing},
  year    = {${2005 + i}},
  groups  = {Chapter1, Reading},
  owner   = {student},
  timestamp = {2024.03.${String(i).padStart(2, '0')}},
  ranking = {rank${(i % 5) + 1}},
  readstatus = {read},
  priority = {prio1},
  creationdate = {2024-03-${String(i).padStart(2, '0')}T10:00:00},
  modificationdate = {2024-03-${String(i).padStart(2, '0')}T12:00:00},
${close}\n`
  )
}

// 4. Google Scholar-style exports (15)
for (let i = 1; i <= 15; i++) {
  const type =
    i % 5 === 0
      ? 'book'
      : i % 5 === 1
        ? 'article'
        : i % 5 === 2
          ? 'inproceedings'
          : i % 5 === 3
            ? 'phdthesis'
            : 'misc'
  add(
    `scholar-${i}`,
    `@${type}{scholar${i},
  title={Scholar Paper ${i} with {Acronym}},
  author={Kumar, Raj and Rao, Priya${i % 3 === 0 ? ' and others' : ''}},
  ${type === 'inproceedings' ? `booktitle={Proceedings of Conf ${i}},` : type === 'book' ? `edition={2nd},` : type === 'phdthesis' ? `school={Example Institute},` : type === 'misc' ? `howpublished={Online},` : `journal={Scholar Journal},`}
  volume={${i}},
  number={${(i % 3) + 1}},
  pages={${i}0--${i}9},
  year={${2010 + i}},
  publisher={Publisher ${i}}
}\n`
  )
}

// 5. Scopus-style exports (15)
for (let i = 1; i <= 15; i++) {
  add(
    `scopus-${i}`,
    `@ARTICLE{Scopus${2010 + i}_${i},
author={Iyer, S. and Banerjee, T. and Joshi, K.},
title={Scopus Indexed Study ${i}: Thermal {Analysis}},
journal={International Journal of Engineering ${i}},
year={${2010 + i}},
volume={${100 + i}},
number={${(i % 6) + 1}},
art_number={${1000 + i}},
pages={1--15},
doi={10.1000/s12345-02${i % 5}-${String(i).padStart(4, '0')}-x},
note={cited By ${i * 7}},
url={https://example.org/inward/record.uri?eid=2-s2.0-850${i}&doi=10.1000%2fs12345&partnerID=40&md5=deadbeef${i}},
document_type={Article},
source={Scopus},
abbreviated_source_title={Int. J. Eng.},
author_keywords={heat transfer; CFD; run ${i}},
affiliation={Example Institute of Technology},
references={AuthorA, J. (2010) Something; AuthorB, J. (2015) Other ${i}},
correspondence_address1={Iyer, S.; email: test@example.edu},
}\n`
  )
}

// 6. IEEE-style exports (15)
for (let i = 1; i <= 15; i++) {
  const isConf = i % 2 === 1
  add(
    `ieee-${i}`,
    `@${isConf ? 'INPROCEEDINGS' : 'ARTICLE'}{IEEE_${i},
  author={A. B. Mehta and C. D. Desai},
  ${isConf ? `booktitle={202${i % 5} International Conference on Systems (ICS)},` : `journal={Transactions on Systems},`}
  title={Systems Paper ${i}: Complexity is $O(n^${i})$ with \\{Braces\\}},
  year={202${i % 5}},
  volume={${i}},
  number={${(i % 4) + 1}},
  pages={${i * 100}-${i * 100 + 6}},
  abstract={Abstract ${i} with percentages 99.5\\% and symbols \\& more.},
  keywords={Neural networks;Latency;Benchmark ${i}},
  doi={10.1000/ICS.202${i % 5}.000${i}},
  ISSN={2325-${String(1000 + i)}},
  month={May},}\n`
  )
}

// 7. Delimiters, concatenation, comments, crossref, odd field order (27)
add(
  'concat-string-ref',
  `@article{concat1,
  author = {AuthorA, Jane},
  title = {Using String Refs},
  journal = jtx # " on Things",
  year = 2020,
}\n`
)
add(
  'concat-multi-parts',
  `@article{concat2,
  author = "A. " # {B.} # " C.",
  title = {Part } # 1 # { of } # {Series},
  journal = {J.} # " " # puba,
  year = 2021,
}\n`
)
add(
  'literal-hash-braced',
  `@misc{hash1,
  title = {C# Programming and Issue #42},
  note = {Double ## hash and #jtx# literal},
  year = 2022,
}\n`
)
add(
  'literal-hash-quoted',
  `@misc{hash2,
  title = "C# Programming and #tag#",
  note = "A ## B",
  year = 2022,
}\n`
)
add(
  'quoted-with-braces-and-at',
  `@misc{quotedAt,
  title = "Not an @article{inside, title={x}} entry",
  note = "Percent 50% inside quote, {braced} inside",
  year = 2020,
}\n`
)
add(
  'braced-with-at-and-percent',
  `@misc{bracedAt,
  title = {Fake @book{inside2, title={y}} and 100% raw},
  note = {Contains "double quotes" and 'single quotes'},
  year = 2020,
}\n`
)
add(
  'quoted-with-protected-quote',
  `@misc{protQuote,
  title = "A {"} quoted bit",
  note = "Another {"} {here}",
  year = 2020,
}\n`
)
add(
  'quoted-with-unbalanced-rbrace',
  `@misc{unbalRbrace,
  title = {Safe Title},
  note = "a}b",
  year = 2020,
}\n`
)
add(
  'header-comments-everywhere',
  `@article{% comment before key
  hdrComment % comment after key
  , % comment after comma
  title = {Header Comments} % comment after value before comma
  , % comment after comma before next field
  year = 2020 % comment after last value without comma
  % final comment
}\n`
)
add(
  'last-field-comma-comment',
  `@article{commaComment,
  title = {Trailing Comma Comment},
  year = 2020, % trailing inline comment
  % trailing standalone comment
}\n`
)
add(
  'last-field-no-comma-no-newline',
  `@article{tightEnd, title={Tight}, year=2020}`
)
add(
  'last-field-comment-then-comma',
  `\n@article{commentThenComma,
  title = {Comment Before Comma} % inline
  ,
}\n`
)
add('key-only', `@misc{onlyKey}\n`)
add('key-only-comma', `@misc{onlyKeyComma,}\n`)
add('key-only-spaces', `@misc{onlyKeySpaces   }\n`)
add(
  'crossref-child',
  `@inproceedings{crossChild,
  crossref = {crossParent},
  title = {Child Paper},
  author = {Sen, Amit},
  pages = {10--20},
}\n`
)
add(
  'crossref-parent',
  `@proceedings{crossParent,
  title = {Big Conf},
  year = 2019,
  booktitle = {Big Conf},
  editor = {Roy, Deep},
}\n`
)
add(
  'odd-field-order-nospace',
  `@Book{oddOrder,YEAR=1999,title={Odd},Author="AuthorC, Sam",publisher={AW},ISBN={0-201-03801-3}}\n`
)
add(
  'whitespace-and-empty-values',
  `@misc{wsVals,
  title = {  Leading and trailing spaces  },
  note = {},
  abstract = "",
  keywords = {   },
  year = {2021},
}\n`
)
add(
  'multiline-abstract-indent',
  `@article{multiAbs,
  title = {Line one
    line two
      line three},
  abstract = {Paragraph one.

    Paragraph two with #hash and 50%.
  End.},
  year = 2022,
}\n`
)
add(
  'custom-entry-type',
  `@dataset{ds1,
  author = {Open Data},
  title = {Sensor Dataset},
  year = {2023},
  url = {https://example.org/data},
}\n`
)
add(
  'mixed-case-space-before-open',
  `  @InCollection  {  mixedSpace ,
\tTitle\t=\t{Spaced Out},
\tBookTitle = {Edited Volume},
\tAuthor = {van der Sample, Johan and de Test, Hugo},
\tYear = 1900
}\n`
)
add(
  'trailing-spaces-after-value-before-comma',
  `@article{trailWs,
  title = {Value With Gap}   ,   
  year = 2020   ,   
}\n`
)
add(
  'bare-number-and-string-month',
  `@article{bareNum,
  title = {Numbers},
  year = 2023,
  volume = 12,
  number = 3,
  pages = 42,
  month = oct,
  journal = jtx,
}\n`
)
add(
  'quoted-number-and-braced-month',
  `@article{quotedNum,
  title = {Quoted Numbers},
  year = "2023",
  volume = "12",
  month = {oct},
  journal = {J},
}\n`
)
add(
  'dollar-replace-patterns',
  `@article{dol1,
  title = {Price $& and $$ and $' and $\` and $1},
  year = 2020,
}\n`
)
add(
  'key-touching-percent-comment',
  `@article{keyPct%comment
, title = {T}, year = 2020}\n`
)

// 8. Hindi / Devanagari / Unicode / LaTeX accents (10)
add(
  'hindi-basic',
  `@article{hindi1,
  author = {शर्मा, आशा and वर्मा, राहुल},
  title = {मशीन लर्निंग के लिए हिंदी डेटासेट},
  journal = {भारतीय विज्ञान पत्रिका},
  year = 2024,
  abstract = {यह एक परीक्षण सारांश है जिसमें संयुक्ताक्षर क्ष, त्र, ज्ञ और नुक्ता क़, ख़, ड़ शामिल हैं।},
}\n`
)
add(
  'hindi-key',
  `@article{शर्मा2024,
  author = {आशा शर्मा and प्रिया गुप्ता},
  title = {देवनागरी कुंजी परीक्षण},
  journal = {शोध पत्रिका},
  year = {2024},
}\n`
)
add(
  'hindi-mixed-braces',
  `@inproceedings{hindiMixed,
  author = {ठाकुर, विकास and {उदाहरण अनुसंधान समूह}},
  title = {{Hindi} और {English} मिश्रित शीर्षक: {NLP} अध्ययन},
  booktitle = {समेकित सम्मेलन},
  year = 2023,
}\n`
)
add(
  'hindi-quoted',
  `@book{hindiQuoted,
  author = "त्रिपाठी, मोहन",
  title = "आधुनिक हिंदी व्याकरण और विज्ञान",
  publisher = "दिल्ली प्रकाशन",
  year = "2022",
}\n`
)
add(
  'hindi-and-in-name',
  `@article{hindiAnd,
  author = {चंद, राम and आनंद, सुनील and {रिसर्च and डेवलपमेंट टीम}},
  title = {नाम में and अक्षर},
  year = 2023,
}\n`
)
add(
  'unicode-multilingual',
  `@article{multiLang,
  author = {M{\\"u}ller, J{\\"o}rg and Ren{\\'e}, Fran{\\c{c}}ois and Łukasz, Kowalski and 田中, 太郎},
  title = {日本語と العربية と Ελληνικά: α + β = μ},
  journal = {naïve café},
  year = 2021,
}\n`
)
add(
  'latex-accents-braced',
  `@book{accents1,
  author = {Sample{\\H{o}}s, Paul and {A}uthor, D. E. and Sørensen, A.},
  title = {\\'{E}l\\\x60{e}ments de {G}\\'{e}om\\'{e}trie},
  publisher = {Éditions},
  year = 1995,
}\n`
)
add(
  'emoji-and-surrogate',
  `@misc{emoji1,
  author = {Tester, A.},
  title = {Emoji title 🧪🔬 with math ∑∫},
  note = {Supplemental note 😀},
  year = 2024,
}\n`
)
add(
  'author-12-names',
  `@article{manyAuthors,
  author = {A1, B1 and A2, B2 and A3, B3 and A4, B4 and A5, B5 and A6, B6 and A7, B7 and A8, B8 and A9, B9 and A10, B10 and A11, B11 and A12, B12},
  title = {Twelve Authors},
  journal = {J},
  year = 2024,
}\n`
)
add(
  'author-braced-and',
  `@article{bracedAnd,
  author = {{Ministry of Science and Technology} and {R and D Division}},
  title = {Braced Org Names with and},
  journal = {Gov Report},
  year = 2024,
}\n`
)

// 9. Duplicate keys & keyless entries (6 clean + 2 duplicate-field)
add(
  'dup-key-1',
  `@article{sameKey,
  author = {First, Author},
  title = {First Paper With Same Key},
  journal = {J1},
  year = 2020,
}\n`
)
add(
  'dup-key-2',
  `@article{sameKey,
  author = {Second, Author},
  title = {Second Paper With Same Key},
  journal = {J2},
  year = 2021,
}\n`
)
add(
  'dup-key-3-diff-type',
  `@book{sameKey,
  author = {Third, Author},
  title = {Third Entry Different Type},
  publisher = {P3},
  year = 2022,
}\n`
)
add(
  'keyless-1',
  `@article{,
  author = {NoKey, One},
  title = {First Keyless},
  journal = {J},
  year = 2021,
}\n`
)
add(
  'keyless-2',
  `@book{,
  author = {NoKey, Two},
  title = {Second Keyless},
  publisher = {P},
  year = 2022,
}\n`
)
add(
  'keyless-with-comment',
  `@article{, % comment after empty key comma
  title = {Keyless Comment},
  year = 2023,
}\n`
)
add(
  'dup-field-same-case',
  `@article{dupField1,
  title = {First Title},
  title = {Second Title},
  year = 2020,
}\n`,
  'dupfield'
)
add(
  'dup-field-mixed-case',
  `@article{dupField2,
  Title = {First Mixed},
  title = {Second Mixed},
  year = 2020,
}\n`,
  'dupfield'
)

// 10. Very long fields (8)
const longTitle = 'LongTitle '.repeat(500).trim()
const longAbstract = 'Long abstract sentence with words and details. '
  .repeat(260)
  .trim()
const longJournal = 'International Journal of Extremely Long Names '
  .repeat(16)
  .trim()
const longUrl =
  'https://example.org/path/' + 'segment/'.repeat(95) + '?a=1&b=2%203#frag'
const longAuthor80 = Array.from(
  { length: 80 },
  (_, idx) => `Surname${idx}, GivenName${idx}`
).join(' and ')
const longSingleAuthor =
  'VeryLongCorporateAndInstitutionalResearchConsortiumName'.repeat(4)
const longKey = 'k' + 'x'.repeat(180)
const manyConcat = Array.from({ length: 50 }, (_, idx) => `{part${idx}}`).join(
  ' # '
)

add(
  'long-title-5k',
  `@article{longTitle1,
  author = {AuthorA, John},
  title = {${longTitle}},
  journal = {J},
  year = 2024,
}\n`
)
add(
  'long-abstract-12k',
  `@article{longAbs1,
  author = {AuthorA, John},
  title = {Short Title},
  abstract = {${longAbstract}},
  year = 2024,
}\n`
)
add(
  'long-journal-700',
  `@article{longJour1,
  author = {AuthorA, John},
  title = {Long Journal},
  journal = {${longJournal}},
  year = 2024,
}\n`
)
add(
  'long-url-800',
  `@misc{longUrl1,
  title = {Long URL},
  url = {${longUrl}},
  year = 2024,
}\n`
)
add(
  'long-authors-80',
  `@article{longAuth80,
  author = {${longAuthor80}},
  title = {Eighty Authors},
  journal = {Physics},
  year = 2024,
}\n`
)
add(
  'long-single-author',
  `@article{longSingleAuth,
  author = {${longSingleAuthor}},
  title = {Long Single Author},
  journal = {J},
  year = 2024,
}\n`
)
add(
  'long-key-180',
  `@article{${longKey},
  author = {AuthorA, John},
  title = {Long Key},
  year = 2024,
}\n`
)
add(
  'many-concat-50',
  `@article{manyConcat,
  author = {AuthorA, John},
  title = ${manyConcat},
  year = 2024,
}\n`
)

// 11. Broken entries tested against a trailing clean sentinel entry
const brokenSamples = [
  [
    'missing-key-comma',
    `@article{noComma\n  title = {No Comma After Key},\n  year = 2020,\n}\n`,
    true,
  ],
  [
    'missing-field-comma',
    `@article{noFieldComma,\n  title = {A}\n  year = 2020,\n}\n`,
    true,
  ],
  [
    'missing-equals',
    `@article{noEq,\n  title {No Equals},\n  year = 2020,\n}\n`,
    true,
  ],
  [
    'double-comma',
    `@article{dblComma,,\n  title = {Double Comma},\n  year = 2020,\n}\n`,
    true,
  ],
  [
    'bad-key-space',
    `@article{bad key,\n  title = {Bad Key Space},\n  year = 2020,\n}\n`,
    true,
  ],
  [
    'bad-key-percent',
    `@article{bad%key,\n  title = {Bad Key Percent},\n  year = 2020,\n}\n`,
    true,
  ],
  [
    'unclosed-quote',
    `@article{unclosedQuote,\n  title = "Never closed,\n  year = 2020,\n}\n`,
    false,
  ],
  [
    'unclosed-brace',
    `@article{unclosedBrace,\n  title = {Never closed,\n  year = 2020,\n`,
    false,
  ],
  ['empty-entry', `@article{}\n`, true],
  ['type-only', `@article\n`, true],
  ['missing-value', `@article{noVal,\n  title = ,\n  year = 2020,\n}\n`, true],
] as const

const validSamples = samples.filter(s => s.kind === 'entry')
const nonEntrySamples = samples.filter(s => s.kind === 'nonentry')
const dupFieldSamples = samples.filter(s => s.kind === 'dupfield')
const FULL_DOC = [...nonEntrySamples, ...validSamples, ...dupFieldSamples]
  .map(s => s.raw)
  .join('')

function mount(doc: string) {
  let detail: BibEntriesDetail | undefined
  let lastFailure: string | null = null
  const onEntries = (ev: Event) => {
    detail = (ev as CustomEvent<BibEntriesDetail>).detail
  }
  const onFail = (ev: Event) => {
    lastFailure = (ev as CustomEvent<{ reason: string }>).detail.reason
  }
  document.addEventListener(BIB_ENTRIES_EVENT, onEntries)
  document.addEventListener(BIB_WRITE_FAILED_EVENT, onFail)
  const view = new EditorView({
    state: EditorState.create({
      doc,
      extensions: [
        history(),
        extension({ currentDoc: { currentDoc: { doc_id: 'roundtrip-doc' } } }),
      ],
    }),
  })
  return {
    view,
    get detail() {
      return detail!
    },
    get lastFailure() {
      return lastFailure
    },
    dispose() {
      view.destroy()
      document.removeEventListener(BIB_ENTRIES_EVENT, onEntries)
      document.removeEventListener(BIB_WRITE_FAILED_EVENT, onFail)
    },
  }
}

describe('bib-editor roundtrip across 150+ varied entries', function () {
  this.timeout(30000)

  beforeEach(function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...window.metaAttributesCache.get('ol-ExposedSettings'),
      enableBibEditor: true,
    })
  })

  afterEach(() => cleanup())

  it('keeps everything else byte for byte when editing, adding, or deleting one field or header part', function () {
    const expectedCount = validSamples.length + dupFieldSamples.length
    expect(expectedCount + brokenSamples.length).to.be.at.least(150)

    const ctx = mount(FULL_DOC)
    try {
      expect(ctx.view.state.doc.toString()).to.equal(FULL_DOC)
      expect(ctx.detail.entries).to.have.length(expectedCount)

      for (let idx = 0; idx < expectedCount; idx++) {
        const snapshot = ctx.detail.entries[
          idx
        ] as (typeof ctx.detail.entries)[number] & {
          sourceFieldRanges?: {
            name: string
            fieldFrom: number
            valueFrom: number
            valueTo: number
          }[]
        }
        const entryId = snapshot.entry.id
        const { from, to } = snapshot
        const before = FULL_DOC.slice(0, from)
        const after = FULL_DOC.slice(to)
        const entryRaw = FULL_DOC.slice(from, to)
        const origRanges = snapshot.sourceFieldRanges
        expect(origRanges, `${entryId} trusted ranges`).to.be.an('array')

        const getCurrent = () => ctx.detail.entries[idx] as typeof snapshot
        const isDupField =
          snapshot.entry.key === 'dupField1' ||
          snapshot.entry.key === 'dupField2'

        // Edit one existing field
        const editField = snapshot.entry.hasField('year')
          ? 'year'
          : snapshot.entry.hasField('title')
            ? 'title'
            : 'note'
        const editValue = editField === 'year' ? '2099' : 'Changed Value {Test}'
        const curEdit = getCurrent().entry
        const nextEdit = curEdit.setField(
          editField,
          fromBibFormString(editValue, editField, curEdit.getField(editField))
        )
        expect(
          dispatchBibMutation(
            BIB_WRITE_EVENT,
            {
              entry: nextEdit,
              mode: 'existing',
              entryId,
              expectedEntry: curEdit,
              fieldTarget: { kind: 'field', name: editField },
            },
            ctx.view
          ),
          `${entryId}.${editField} edit`
        ).to.equal(true)

        const docAfterEdit = ctx.view.state.doc.toString()
        expect(docAfterEdit.startsWith(before), `${entryId} prefix`).to.equal(
          true
        )
        expect(docAfterEdit.endsWith(after), `${entryId} suffix`).to.equal(true)
        expect(ctx.detail.entries, `${entryId} count`).to.have.length(
          expectedCount
        )
        const afterEntry = getCurrent()
        const afterRaw = docAfterEdit.slice(
          before.length,
          docAfterEdit.length - after.length
        )
        expect(
          afterEntry.sourceFieldRanges,
          `${entryId} trusted after edit`
        ).to.be.an('array')
        for (let fi = 0; fi < origRanges!.length; fi++) {
          const origField = origRanges![fi]
          if (origField.name === editField) continue
          const origSlice = entryRaw.slice(
            origField.valueFrom,
            origField.valueTo
          )
          const updated = afterEntry.sourceFieldRanges![fi]
          expect(
            updated?.name,
            `${entryId}.${origField.name} position preserved`
          ).to.equal(origField.name)
          expect(
            afterRaw.slice(updated.valueFrom, updated.valueTo),
            `${entryId}.${origField.name}`
          ).to.equal(origSlice)
        }
        // Roundtrip through form helper on untouched fields must be exact
        if (!isDupField) {
          for (const origField of origRanges!) {
            const fv = curEdit.getField(origField.name)
            const rt = fromBibFormString(
              toBibFormString(fv, origField.name),
              origField.name,
              fv
            )
            expect(
              rt.toString(),
              `${entryId}.${origField.name} noop roundtrip`
            ).to.equal(fv.toString())
          }
        }
        undo(ctx.view)
        expect(ctx.view.state.doc.toString(), `${entryId} undo edit`).to.equal(
          FULL_DOC
        )

        // Add a new field
        const curAdd = getCurrent().entry
        expect(
          dispatchBibMutation(
            BIB_WRITE_EVENT,
            {
              entry: curAdd.setField(
                'xprobe',
                BibtexFieldValue.fromEditableString('probe val')
              ),
              mode: 'existing',
              entryId,
              expectedEntry: curAdd,
              fieldTarget: { kind: 'field', name: 'xprobe' },
            },
            ctx.view
          ),
          `${entryId}.xprobe add`
        ).to.equal(true)
        const docAfterAdd = ctx.view.state.doc.toString()
        expect(
          docAfterAdd.startsWith(before) && docAfterAdd.endsWith(after),
          `${entryId} add outside`
        ).to.equal(true)
        const afterAdd = getCurrent()
        const afterAddRaw = docAfterAdd.slice(
          before.length,
          docAfterAdd.length - after.length
        )
        for (let fi = 0; fi < origRanges!.length; fi++) {
          const origField = origRanges![fi]
          const origSlice = entryRaw.slice(
            origField.valueFrom,
            origField.valueTo
          )
          const updated = afterAdd.sourceFieldRanges![fi]
          expect(
            updated?.name,
            `${entryId}.${origField.name} kept on add`
          ).to.equal(origField.name)
          expect(
            afterAddRaw.slice(updated.valueFrom, updated.valueTo),
            `${entryId}.${origField.name} add`
          ).to.equal(origSlice)
        }
        undo(ctx.view)
        expect(ctx.view.state.doc.toString(), `${entryId} undo add`).to.equal(
          FULL_DOC
        )

        // Delete first field when entry has >= 2 distinct fields
        if (origRanges!.length >= 2 && !isDupField) {
          const delField = origRanges![0].name
          const curDel = getCurrent().entry
          expect(
            dispatchBibMutation(
              BIB_WRITE_EVENT,
              {
                entry: curDel.deleteField(delField),
                mode: 'existing',
                entryId,
                expectedEntry: curDel,
                fieldTarget: { kind: 'field', name: delField },
              },
              ctx.view
            ),
            `${entryId}.${delField} delete`
          ).to.equal(true)
          const docAfterDel = ctx.view.state.doc.toString()
          expect(
            docAfterDel.startsWith(before) && docAfterDel.endsWith(after),
            `${entryId} del outside`
          ).to.equal(true)
          undo(ctx.view)
          expect(ctx.view.state.doc.toString(), `${entryId} undo del`).to.equal(
            FULL_DOC
          )
        }

        // Rename citation key when non-empty
        if (snapshot.entry.key !== '') {
          const curKey = getCurrent().entry
          expect(
            dispatchBibMutation(
              BIB_WRITE_EVENT,
              {
                entry: curKey.setKey(`renamed_${idx}`),
                mode: 'existing',
                entryId,
                expectedEntry: curKey,
                fieldTarget: { kind: 'citation-key' },
              },
              ctx.view
            ),
            `${entryId} rename key`
          ).to.equal(true)
          const docAfterKey = ctx.view.state.doc.toString()
          expect(
            docAfterKey.startsWith(before) && docAfterKey.endsWith(after),
            `${entryId} key outside`
          ).to.equal(true)
          undo(ctx.view)
          expect(ctx.view.state.doc.toString(), `${entryId} undo key`).to.equal(
            FULL_DOC
          )
        }
      }
    } finally {
      ctx.dispose()
    }
  })

  it('preserves CRLF and CR line endings in direct planBibFieldWrite calls', function () {
    for (const nl of ['\r\n', '\r']) {
      const raw = `@article{le1,${nl}  title = {One},${nl}  year = 2020,${nl}}${nl}`
      const [parsed] = parseBibFile(raw)
      const slice = raw.slice(parsed.from, parsed.to)
      const added = planBibFieldWrite(
        slice,
        parsed.entry.setField(
          'doi',
          BibtexFieldValue.fromEditableString('10.1000/a')
        ),
        { kind: 'field', name: 'doi' },
        false
      )
      expect(added.ok).to.equal(true)
      if (added.ok) {
        expect(
          raw.slice(0, parsed.from + added.plan.from) +
            added.plan.insert +
            raw.slice(parsed.from + added.plan.to)
        ).to.equal(
          `@article{le1,${nl}  title = {One},${nl}  year = 2020,${nl}  doi = {10.1000/a},${nl}}${nl}`
        )
      }
    }
  })

  it('isolates broken entries from a following clean entry when delimiters close', function () {
    const sentinel = `\n@article{sentinelAfter,\n  author = {Safe, Person},\n  title = {Sentinel Entry},\n  journal = {J},\n  year = 2025,\n}\n`
    for (const [label, broken, expectSentinel] of brokenSamples) {
      const doc = broken + sentinel
      const ctx = mount(doc)
      try {
        const found = ctx.detail.entries.find(
          e => e.entry.key === 'sentinelAfter'
        )
        expect(Boolean(found), label).to.equal(expectSentinel)
        if (found) {
          const before = doc.slice(0, found.from)
          const after = doc.slice(found.to)
          expect(
            dispatchBibMutation(
              BIB_WRITE_EVENT,
              {
                entry: found.entry.setField(
                  'year',
                  BibtexFieldValue.fromEditableString('2099')
                ),
                mode: 'existing',
                entryId: found.entry.id,
                fieldTarget: { kind: 'field', name: 'year' },
              },
              ctx.view
            ),
            label
          ).to.equal(true)
          expect(ctx.view.state.doc.toString().startsWith(before)).to.equal(
            true
          )
          expect(ctx.view.state.doc.toString().endsWith(after)).to.equal(true)
        }
      } finally {
        ctx.dispose()
      }
    }
  })

  it('keeps keyless entries containing @ or followed by free text intact without phantom entries', function () {
    const cases: Array<[string, string, string[]]> = [
      [
        'braced-at',
        `@article{,\n  title = {fake @book{x, title={y}}},\n  year = 2020,\n}\n@article{real, title = {Real}}\n`,
        ['#0', 'real#0'],
      ],
      [
        'quoted-at',
        `@article{, title = "fake @book{x, title={y}}", year = 2020}\n`,
        ['#0'],
      ],
      [
        'paren-quoted-at',
        `@article(, title = "fake @book{x, title={y}}", year = 2020)\n`,
        ['#0'],
      ],
      [
        'email',
        `@article{, note = {a@b.com}, year = 2020}\n@article{real, title = {Real}}\n`,
        ['#0', 'real#0'],
      ],
      [
        'after-string-comment',
        `@article{, title = {fake @comment{c}}, year = 2020}\n@article{real, title = {Real}}\n`,
        ['#0', 'real#0'],
      ],
      [
        'dup-key-inside-title',
        `@article{,\n  title = {A @article{dup, title={fake}}},\n}\n@article{dup, title={Real}}\n`,
        ['#0', 'dup#0'],
      ],
      [
        'before-junk',
        `@article{,\n  title = {A},\n  year = 2020,\n}\nsome free text between entries\n@article{b,\n  title = {B},\n  year = 2021,\n}\n`,
        ['#0', 'b#0'],
      ],
      [
        'paren-before-junk',
        `@article(, title = {A}) some junk\n@article{b, title = {B}}\n`,
        ['#0', 'b#0'],
      ],
      [
        'trailing-text-same-line',
        `@article{, title = {A}} trailing junk\n`,
        ['#0'],
      ],
    ]

    for (const [label, doc, expectedIds] of cases) {
      const ctx = mount(doc)
      try {
        expect(
          ctx.detail.entries.map(e => e.entry.id),
          label
        ).to.deep.equal(expectedIds)
        expect(validateBibSource(doc), `${label} diagnostics`).to.deep.equal([])
        const first = ctx.detail
          .entries[0] as (typeof ctx.detail.entries)[number] & {
          sourceFieldRanges?: unknown[]
        }
        expect(
          getBibEntryDiagnostics(first),
          `${label} entry diag`
        ).to.deep.equal([])
        expect(first.sourceFieldRanges, `${label} trusted`).to.be.an('array')
        expect(
          parseBibEntryAt(doc, first.from)?.to,
          `${label} parseBibEntryAt`
        ).to.equal(first.to)

        // Editing one field must preserve every byte outside that field
        const before = doc.slice(0, first.from)
        const after = doc.slice(first.to)
        expect(
          dispatchBibMutation(
            BIB_WRITE_EVENT,
            {
              entry: first.entry.setField(
                'doi',
                BibtexFieldValue.fromEditableString('10.1000/k')
              ),
              mode: 'existing',
              entryId: first.entry.id,
              fieldTarget: { kind: 'field', name: 'doi' },
            },
            ctx.view
          ),
          `${label} edit`
        ).to.equal(true)
        const updated = ctx.view.state.doc.toString()
        expect(
          updated.startsWith(before) && updated.endsWith(after),
          `${label} outside bytes`
        ).to.equal(true)
        expect(
          ctx.detail.entries.map(e => e.entry.id),
          `${label} ids after edit`
        ).to.deep.equal(expectedIds)
      } finally {
        ctx.dispose()
      }
    }

    // Invalid-key entry containing @book{...} must not emit a phantom entry
    const badKeyDoc = `@article{bad key, title = {fake @book{x, title={y}}}, year = 2020}\n`
    const ctx = mount(badKeyDoc)
    try {
      expect(ctx.detail.entries.map(e => e.entry.id)).to.deep.equal(['bad#0'])
      expect(validateBibSource(badKeyDoc).map(d => d.code)).to.deep.equal([
        'citation_key_contains_invalid_characters',
      ])
    } finally {
      ctx.dispose()
    }

    // Import splitting must not extract a phantom @book entry from inside a keyless title
    const importRows = buildImportRows(
      splitImportText(
        `@article{, title = {Keyless @book{x, title={y}}}, year = 2024}\n`
      ),
      []
    )
    expect(importRows.filter(row => row.status === 'ok')).to.have.length(0)
  })

  it('returns plain string labels for Object.prototype field names', function () {
    expect(fieldLabel('constructor')).to.equal('Constructor')
    expect(fieldLabel('__proto__')).to.equal('Proto')
  })

  it('does not treat Object.prototype field names as validation errors in BibEntryForm', function () {
    const doc = `@article{p1,\n  author = {AuthorA, One},\n  title = {Valid Title},\n  journal = {Valid Journal},\n  year = 2024,\n  constructor = {Custom},\n}\n`
    const [parsed] = parseBibFile(doc)
    render(
      React.createElement(BibEntryForm, {
        entry: parsed.entry,
        kind: 'existing',
        existingIds: ['p1'],
        onFormChange: () => {},
        optionalExpanded: true,
        onOptionalExpandedChange: () => {},
      })
    )
    expect(document.activeElement?.id || '').to.not.equal('constructor')
  })

  it('does not rewrite an untouched author list when adding or removing a blank row', function () {
    const emitted: string[] = []
    const { container, unmount } = render(
      React.createElement(BibNameField, {
        fieldName: 'author',
        value: 'AuthorA, One AND AuthorB, Two',
        onChange: val => emitted.push(val),
        hideBraceErrors: false,
        onDraggingChange: () => {},
      })
    )
    const addBtn = container.querySelector(
      '.bibtex-name-add'
    ) as HTMLButtonElement
    fireEvent.click(addBtn)
    expect(emitted).to.deep.equal([])

    const removeButtons = container.querySelectorAll(
      '.bibtex-form-actions button'
    )
    expect(removeButtons).to.have.length(3)
    fireEvent.click(removeButtons[1])
    expect(emitted).to.deep.equal([])
    unmount()

    const tenAuthors = Array.from(
      { length: 10 },
      (_, i) => `A${i}, B${i}`
    ).join(' AND ')
    const emittedTen: string[] = []
    const ten = render(
      React.createElement(BibNameField, {
        fieldName: 'author',
        value: tenAuthors,
        onChange: val => emittedTen.push(val),
        hideBraceErrors: false,
        onDraggingChange: () => {},
      })
    )
    fireEvent.click(
      ten.container.querySelector('.bibtex-name-add') as HTMLButtonElement
    )
    expect(emittedTen).to.deep.equal([])
  })

  it('reuses a precomputed syntax projection and key set without changing output', function () {
    const doc = [
      '@article{Doe2020, author = {Jane Doe}, title = {One}, year = {2020}}',
      '@article{, author = {Jane Doe}, title = {Two}, year = {2020}}',
    ].join('\n\n')
    const syntax = analyzeBibSyntax(doc)
    const fromFull = parseBibFile(doc)
    const fromSyntax = parseBibFile(doc, undefined, undefined, syntax)
    expect(fromSyntax.map(e => [e.entry.key, e.from, e.to])).to.deep.equal(
      fromFull.map(e => [e.entry.key, e.from, e.to])
    )
    expect(validateBibSource(doc, syntax)).to.deep.equal(validateBibSource(doc))

    const keys = fromSyntax.map(e => e.entry.key)
    const keySet = new Set(keys)
    expect(displayCitationKey(fromSyntax[1].entry, keys, keySet)).to.equal(
      displayCitationKey(fromSyntax[1].entry, keys)
    )
    expect(displayCitationKey(fromSyntax[1].entry, keys, keySet)).to.equal(
      'Doe2020a'
    )
  })

  it('matches syntax reuse and key set across empty, malformed, Hindi, and very long entries', function () {
    expect(
      parseBibFile('', undefined, undefined, analyzeBibSyntax(''))
    ).to.deep.equal([])
    expect(validateBibSource('', analyzeBibSyntax(''))).to.deep.equal([])

    const longTitle = 'अ'.repeat(2000)
    const doc = [
      `@article{शर्मा2024, author = {राम शर्मा}, title = {${longTitle}}, year = {2024}}`,
      '@article{bad key, title = {Missing brace',
      '@article{, author = {राम शर्मा}, title = {दूसरा}, year = {2024}}',
      '@article{Dup, title = {One}, title = {Two}}',
    ].join('\n\n')
    const syntax = analyzeBibSyntax(doc)
    const fromFull = parseBibFile(doc)
    const fromSyntax = parseBibFile(doc, undefined, undefined, syntax)
    expect(fromSyntax.map(e => [e.entry.key, e.from, e.to])).to.deep.equal(
      fromFull.map(e => [e.entry.key, e.from, e.to])
    )
    expect(validateBibSource(doc, syntax)).to.deep.equal(validateBibSource(doc))

    const keys = fromSyntax.map(e => e.entry.key)
    const keySet = new Set(keys)
    const keyless = fromSyntax.find(e => !e.entry.key)
    expect(keyless).to.exist
    expect(displayCitationKey(keyless!.entry, keys, keySet)).to.equal(
      displayCitationKey(keyless!.entry, keys)
    )
  })
})
