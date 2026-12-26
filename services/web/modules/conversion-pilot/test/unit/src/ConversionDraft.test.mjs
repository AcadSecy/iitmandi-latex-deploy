import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import Path from 'node:path'
import { buildDraft } from '../../../app/src/ConversionDraft.mjs'

const OPTIONS = { fileName: 'notes.pdf', appName: 'IIT Mandi LaTeX' }
const SIZE = [595, 842]

const t = (text, flags = {}) => ({ t: text, ...flags })
const paragraph = (...runs) => ({
  type: 'paragraph',
  runs: runs.map(run => (typeof run === 'string' ? t(run) : run)),
})
const heading = (level, number, text) => ({
  type: 'heading',
  level,
  number,
  runs: [t(text)],
})
const page = (number, blocks, more = {}) => ({
  page: number,
  route: 'text',
  size: SIZE,
  columns: 1,
  blocks,
  notes: [],
  ...more,
})
const pdf = (...pages) => ({ ok: true, kind: 'pdf', body: 10, pages })
const build = (...pages) => buildDraft(pdf(...pages), OPTIONS)
const codes = view => view.notices.map(notice => notice.code)
/** What stands between \begin{document} and \end{document}, without the comments */
const body = built =>
  built.draft
    .slice(
      built.draft.indexOf('\\begin{document}') + 16,
      built.draft.indexOf('\\end{document}')
    )
    .replace(/^%.*\n/gm, '')
    .trim()

/** A ruled table with a cell over all columns, one over two rows and one over two columns */
const TERM = {
  type: 'table',
  box: [100, 200, 500, 280],
  rows: [
    [[t('Winter term')], [], []],
    [[t('Monday')], [t('9:00')], [t('Physics')]],
    [[], [t('10:00')], [t('Maths'), t(' ', { br: 1 }), t('second year')]],
    [[t('Tuesday')], [t('no classes')], []],
  ],
  ruled: [1, 2, 3],
  closed: true,
  walls: true,
  align: ['l', 'c', 'l'],
  joined: [
    [0, 0, 1, 3, 'c'],
    [1, 0, 2, 1, 'l'],
    [3, 1, 1, 2, 'c'],
  ],
  widths: [0.25, 0.15, 0.6],
  caption: [],
  label: null,
}

describe('buildDraft', function () {
  it('makes a pdfLaTeX document with a marked section for each page', function () {
    const built = build(
      page(1, [paragraph('First page: 100% done')], {
        notes: [{ code: 'columns' }],
      }),
      page(2, [paragraph('Second page')])
    )
    expect(built).to.include({
      available: true,
      reason: null,
      original: 'original.pdf',
      engine: 'pdflatex',
    })
    const lines = built.draft.split('\n')
    expect(lines[0]).to.equal(
      '% Draft LaTeX made by IIT Mandi LaTeX from "notes.pdf" (2 pages).'
    )
    expect(lines).to.include.members([
      '\\documentclass[10pt]{article}',
      '\\usepackage[T1]{fontenc}',
      '\\begin{document}',
      '% ==== Page 1 of 2 ====',
      'First page: 100\\% done',
      '% ==== Page 2 of 2 ====',
      'Second page',
      '\\end{document}',
    ])
    expect(lines.indexOf('First page: 100\\% done')).to.be.below(
      lines.indexOf('% ==== Page 2 of 2 ====')
    )
    expect(
      built.pages.map(view => [view.page, view.route, codes(view)])
    ).to.deep.equal([
      [1, 'text', ['columns']],
      [2, 'text', []],
    ])
  })

  it('keeps the name of the file inside its comment', function () {
    const { draft } = buildDraft(pdf(page(1, [paragraph('x')])), {
      ...OPTIONS,
      fileName: 'a\n\\input{x}\r\u2028b.pdf',
    })
    expect(
      draft.split('\n').filter(line => line.includes('\\input'))
    ).to.satisfy(lines => lines.every(line => line.startsWith('%')))
  })

  it('writes headings, and leaves numbers to LaTeX only when it counts the same way', function () {
    const counted = body(
      build(
        page(1, [
          heading(1, '1', 'One'),
          heading(2, '1.1', 'Part'),
          heading(1, '2', 'Two'),
        ])
      )
    )
    expect(counted)
      .to.contain('\\section{One}')
      .and.contain('\\subsection{Part}')
      .and.contain('\\section{Two}')
    const other = body(
      build(page(1, [heading(1, '4', 'Four'), heading(1, '7', 'Seven')]))
    )
    expect(other).to.contain('\\section*{4').and.contain('\\section*{7')
  })

  it('writes styles, lists, footnotes, references and code', function () {
    const text = body(
      build(
        page(1, [
          paragraph(
            'Plain ',
            t('bold', { b: 1 }),
            ' ',
            t('slanted', { i: 1 }),
            ' ',
            t('type', { tt: 1 }),
            t('1', { sup: 1 })
          ),
          { type: 'item', label: '•', bullet: 1, x: 80, runs: [t('first')] },
          { type: 'item', label: '•', bullet: 1, x: 80, runs: [t('second')] },
          paragraph('See [1].'),
          { type: 'code', lines: ['if x:', '    y = "\\end{verbatim}"'] },
          { type: 'reference', label: '1', runs: [t('A. Author, Title.')] },
          { type: 'footnote', mark: '1', runs: [t('A note.')] },
        ])
      )
    )
    expect(text).to.contain(
      'Plain \\textbf{bold} \\textit{slanted} \\texttt{type}\\footnote{A note.}'
    )
    expect(text).to.contain(
      '\\begin{itemize}\n\\item first\n\\item second\n\\end{itemize}'
    )
    expect(text).to.contain('See \\cite{ref1}.')
    expect(text).to.contain(
      '\\begin{verbatim}\nif x:\n    y = "\\end {verbatim}"\n\\end{verbatim}'
    )
    expect(text).to.contain('\\bibitem{ref1} A. Author, Title.')
  })

  it('writes a formula as LaTeX only when it was checked, and else shows the original', function () {
    const good = build(
      page(1, [
        {
          type: 'equation',
          box: [100, 200, 300, 240],
          tex: ['a=b^{2}'],
          verified: true,
          number: '1',
        },
      ])
    )
    expect(body(good)).to.contain('a=b^{2}').and.not.contain('includegraphics')
    const unsure = build(
      page(3, [
        {
          type: 'equation',
          box: [100, 200, 300, 240],
          tex: ['a=b^{2}'],
          verified: false,
        },
      ])
    )
    expect(body(unsure)).to.contain(
      '\\includegraphics[page=3,viewport=100 602 300 642,clip]{original.pdf}'
    )
    expect(unsure.draft).to.contain('% a=b^{2}') // the reading, as a comment
    expect(codes(unsure.pages[0])).to.deep.equal(['formula-as-picture'])
    const empty = build(
      page(1, [
        {
          type: 'equation',
          box: [100, 200, 300, 240],
          tex: [],
          verified: true,
        },
      ])
    )
    expect(body(empty))
      .to.contain(
        '\\includegraphics[page=1,viewport=100 602 300 642,clip]{original.pdf}'
      )
      .and.not.contain('aligned')
    expect(codes(empty.pages[0])).to.deep.equal(['formula-as-picture'])
  })

  it('never lets a formula bring in a command that is not on the list', function () {
    const built = build(
      page(1, [
        {
          type: 'equation',
          box: [100, 200, 300, 240],
          tex: ['\\input{/etc/passwd}'],
          verified: true,
        },
        paragraph(
          'Inline ',
          { m: '\\write18{id}', t: 'w18', ok: true },
          ' and ',
          { m: 'x^{2}', t: 'x2', ok: true }
        ),
      ])
    )
    expect(built.draft).not.to.match(/\\(input|write)/)
    expect(body(built)).to.contain('Inline w18 and $x^{2}$')
    expect(codes(built.pages[0])).to.include.members([
      'formula-as-picture',
      'formula-as-text',
    ])
  })

  it('writes tables as tabular, or shows them when they could not be read', function () {
    const rows = [
      [[t('A')], [t('1 & 2')]],
      [[t('B')], [t('3')]],
    ]
    const read = build(
      page(1, [
        {
          type: 'table',
          box: [100, 200, 300, 240],
          rows,
          ruled: [1],
          align: ['l', 'r'],
          caption: [t('Data')],
          label: { number: '1' },
        },
      ])
    )
    expect(body(read))
      .to.contain('\\begin{tabular}{lr}')
      .and.contain('A & 1 \\& 2 \\\\\n\\midrule')
      .and.contain('\\caption{Data}')
    const shown = build(
      page(1, [
        {
          type: 'table',
          box: [100, 200, 300, 240],
          rows: null,
          caption: [],
          label: null,
        },
      ])
    )
    expect(body(shown)).to.contain('viewport=100 602 300 642')
  })

  it('shows a page that could not be read as a whole, and says so', function () {
    const built = build(
      page(1, [paragraph('Typed')]),
      page(2, [{ type: 'picture', box: [0, 0, ...SIZE], whole: 1 }], {
        route: 'picture',
        notes: [{ code: 'page-as-picture' }],
      })
    )
    expect(built.available).to.equal(true)
    expect(body(built)).to.contain('\\includegraphics[page=2,width=\\linewidth')
    expect(codes(built.pages[1])).to.deep.equal(['page-as-picture'])
  })

  it('keeps a bracket or a star at the start of a line from being taken as an option', function () {
    const rows = [
      [[t('[a]')], [t('1')]],
      [[t('*b')], [t('2')]],
      [[t('[c]')], [t('3')]],
    ]
    const built = build(
      page(1, [
        { type: 'heading', level: 0, runs: [t('Title')] },
        { type: 'author', runs: [t('First author')] },
        { type: 'author', runs: [t('[Second] author')] },
        { type: 'item', label: '•', bullet: 1, runs: [t('[x] first')] },
        {
          type: 'equation',
          box: [1, 1, 50, 50],
          tex: ['[a,b)', '[c,d)'],
          verified: true,
        },
        {
          type: 'table',
          box: [100, 200, 300, 240],
          rows,
          ruled: [],
          align: ['l', 'r'],
          caption: [],
          label: null,
        },
      ])
    )
    expect(built.draft)
      .to.contain('\\\\\n  {}[Second] author')
      .and.contain('\\item {}[x] first')
      .and.contain('\\begin{gathered}[c]\n[a,b) \\\\\n{}[c,d)')
    expect(built.draft)
      .to.contain('\n{}[a] & 1')
      .and.contain('\n{}*b & 2')
      .and.contain('\n{}[c] & 3')
  })

  it('keeps brackets and stars after line breaks safe in aligned equations and author lines', function () {
    const built = build(
      page(1, [
        { type: 'heading', level: 0, runs: [t('Title')] },
        { type: 'author', runs: [t('First author')] },
        { type: 'author', runs: [t(' [Second] author')] },
        {
          type: 'equation',
          box: [1, 1, 50, 50],
          tex: ['a=b', '[c]=d'],
          verified: true,
        },
        {
          type: 'equation',
          box: [1, 60, 50, 100],
          tex: ['a', '*b'],
          verified: true,
        },
      ])
    )
    expect(built.draft)
      .to.contain('\\\\\n  {}[Second] author')
      .and.contain('\\begin{aligned}[c]\na&=b \\\\\n{}[c]&=d')
      .and.contain('\\begin{gathered}[c]\na \\\\\n{}*b')
  })

  it('keeps footnotes out of headings, captions and tabular cells and ignores empty marks', function () {
    const built = build(
      page(1, [
        {
          type: 'heading',
          level: 1,
          number: '1',
          runs: [t('Intro'), t('1', { sup: 1 })],
        },
        {
          type: 'table',
          box: [50, 50, 300, 200],
          rows: [[[t('A'), t('2', { sup: 1 })], [t('B')]]],
          ruled: [],
          align: ['l', 'l'],
          caption: [t('Cap'), t('3', { sup: 1 })],
          label: { number: '1' },
        },
        paragraph('Word', t(' ', { sup: 1 }), 'next'),
        { type: 'footnote', mark: '1', runs: [t('Head note.')] },
        { type: 'footnote', mark: '2', runs: [t('Cell note.')] },
        { type: 'footnote', mark: '3', runs: [t('Cap note.')] },
        { type: 'footnote', mark: '', runs: [t('Ghost.')] },
      ])
    )
    const text = body(built)
    expect(text).not.to.contain('\\footnote{')
    expect(text)
      .to.contain('\\section{Intro\\textsuperscript{1}}')
      .and.contain('\\caption{Cap\\textsuperscript{3}}')
      .and.contain('A\\textsuperscript{2} & B \\\\')
      .and.contain('{\\footnotesize \\textsuperscript{1} Head note.\\par}')
      .and.contain('{\\footnotesize \\textsuperscript{2} Cell note.\\par}')
      .and.contain('{\\footnotesize \\textsuperscript{3} Cap note.\\par}')
  })

  it('does not split an aligned equation inside \\left...\\right', function () {
    const built = build(
      page(1, [
        {
          type: 'equation',
          box: [1, 1, 50, 50],
          tex: ['\\left(a = b\\right) + c', 'd = e'],
          verified: true,
        },
      ])
    )
    expect(body(built))
      .to.contain('\\begin{gathered}[c]\n\\left(a = b\\right) + c \\\\\nd = e')
      .and.not.contain('&')
  })

  it('removes blank lines inside non-long arguments and tabular cells', function () {
    const built = build(
      page(1, [
        { type: 'heading', level: 0, runs: [t('My\n\nTitle')] },
        { type: 'author', runs: [t('A\n \nB')] },
        heading(1, '1\n\n0', 'One\n\nTwo'),
        paragraph(t('X\n\nY', { b: 1 })),
        {
          type: 'table',
          box: [50, 50, 300, 200],
          rows: [[[t('p\n\nq')], [t('r')]]],
          ruled: [],
          align: ['l', 'l'],
          caption: [t('c\n\nd')],
          label: { number: '1\n\n2' },
        },
        {
          type: 'equation',
          box: [1, 1, 50, 50],
          tex: ['x=1'],
          verified: true,
          number: '1\n\n2',
        },
        {
          type: 'equation',
          box: [1, 60, 50, 90],
          tex: ['a=1'],
          verified: true,
          number: '3\n\n4',
        },
        {
          type: 'equation',
          box: [1, 95, 50, 125],
          tex: ['b=2'],
          verified: true,
          lined: true,
          number: '५\n \t \n६',
        },
        {
          type: 'equation',
          box: [1, 130, 50, 160],
          tex: ['c=3'],
          verified: true,
          lined: true,
          number: '',
        },
        {
          type: 'equation',
          box: [1, 165, 50, 195],
          tex: ['d=4'],
          verified: true,
          lined: true,
          number: '9\n\n' + 'x'.repeat(200),
        },
        { type: 'item', bullet: 0, label: 'a\n\nb', x: 72, runs: [t('Item')] },
        { type: 'reference', label: 'r\n\n1', runs: [t('Ref.')] },
        { type: 'footnote', mark: '1\n\n2', runs: [t('Note.')] },
      ])
    )
    expect(built.draft)
      .to.contain('\\title{My Title}')
      .and.contain('\\author{A B}')
      .and.contain('\\section*{1 0 One Two}')
      .and.contain('\\textbf{X Y}')
      .and.contain('\\renewcommand{\\thetable}{1 2}')
      .and.contain('\\caption{c d}')
      .and.contain('p q & r \\\\')
      .and.contain('\\tag{1 2}')
      .and.contain('\\tag{3 4}')
      .and.contain('\\tag{५ ६}')
      .and.contain('\\tag{9 xxxxxxxxxxxxxxxxx}')
      .and.contain('\\item[a b] Item')
      .and.contain('\\bibitem[r 1]{refr1} Ref.')
      .and.contain('{\\footnotesize \\textsuperscript{1 2} Note.\\par}')
  })

  it('escapes brackets in reference labels', function () {
    const built = build(
      page(1, [{ type: 'reference', label: 'A[1]', runs: [t('Ref.')] }])
    )
    expect(body(built)).to.contain('\\bibitem[A{[}1{]}]{refA1} Ref.')
  })

  it('keeps Latin-1 characters in verbatim listings after an unsupported character', function () {
    const built = build(
      page(1, [{ type: 'code', lines: ['a = "☃"', 'b = "é ü ß"'] }])
    )
    expect(body(built)).to.contain('a = "?"\nb = "é ü ß"')
  })

  it('starts a new list when numbering style changes or restarts at one', function () {
    const text = body(
      build(
        page(1, [
          { type: 'item', label: '(a)', bullet: 0, x: 72, runs: [t('Alpha')] },
          { type: 'item', label: '(b)', bullet: 0, x: 72, runs: [t('Beta')] },
          { type: 'item', label: '1.', bullet: 0, x: 72, runs: [t('One')] },
          { type: 'item', label: '2.', bullet: 0, x: 72, runs: [t('Two')] },
          {
            type: 'item',
            label: '1.',
            bullet: 0,
            x: 72,
            runs: [t('Again one')],
          },
          {
            type: 'item',
            label: '2.',
            bullet: 0,
            x: 72,
            runs: [t('Again two')],
          },
        ])
      )
    )
    expect(text).to.equal(
      [
        '\\begin{enumerate}',
        '\\item[(a)] Alpha',
        '\\item[(b)] Beta',
        '\\end{enumerate}',
        '',
        '\\begin{enumerate}',
        '\\item One',
        '\\item Two',
        '\\end{enumerate}',
        '',
        '\\begin{enumerate}',
        '\\item Again one',
        '\\item Again two',
        '\\end{enumerate}',
      ].join('\n')
    )
  })

  it('restarts alpha, question and Hindi lists without splitting a.-i.', function () {
    const items = labels =>
      labels.map((label, index) => ({
        type: 'item',
        label,
        bullet: 0,
        x: 72,
        runs: [t(`Item ${index}`)],
      }))
    const restarts = body(
      build(
        page(
          1,
          items([
            '(a)',
            '(b)',
            '(a)',
            '(b)',
            'a.',
            'b.',
            'a.',
            'Q1.',
            'Q2.',
            'Q1.',
            '(१)',
            '(२)',
            '(१)',
            '[१]',
            '[२]',
            '[१]',
          ])
        )
      )
    )
    expect(restarts.match(/\\begin\{enumerate\}/g)).to.have.length(10)
    const alphaThroughI = body(
      build(
        page(1, items(['a.', 'b.', 'c.', 'd.', 'e.', 'f.', 'g.', 'h.', 'i.']))
      )
    )
    expect(alphaThroughI.match(/\\begin\{enumerate\}/g)).to.have.length(1)
  })

  it('starts a new list in the right column of a two-column page instead of nesting it', function () {
    const built = build(
      page(
        1,
        [
          { type: 'item', label: '1.', bullet: 0, x: 72, runs: [t('L1')] },
          { type: 'item', label: '2.', bullet: 0, x: 72, runs: [t('L2')] },
          { type: 'item', label: '1.', bullet: 0, x: 310, runs: [t('R1')] },
          { type: 'item', label: '2.', bullet: 0, x: 310, runs: [t('R2')] },
        ],
        { columns: 2 }
      )
    )
    expect(body(built)).to.equal(
      '\\begin{enumerate}\n\\item L1\n\\item L2\n\\end{enumerate}\n\n\\begin{enumerate}\n\\item R1\n\\item R2\n\\end{enumerate}'
    )
  })

  it('keeps Hindi headings, tables, footnotes and text with XeLaTeX font switching', function () {
    const built = build(
      page(1, [
        { type: 'heading', level: 0, runs: [t('भारत का परिचय')] },
        { type: 'author', runs: [t('लेखक')] },
        heading(1, '१', 'प्रस्तावना'),
        paragraph(
          'यह हिंदी है। क्\u200dष ',
          t('मोटा', { b: 1 }),
          t('1', { sup: 1 })
        ),
        {
          type: 'table',
          box: [50, 50, 300, 200],
          rows: [
            [[t('नाम')], [t('मान')]],
            [[t('तांबा')], [t('25.0')]],
          ],
          ruled: [1],
          walls: true,
          align: ['l', 'r'],
          caption: [t('तालिका')],
          label: { number: '१' },
        },
        { type: 'footnote', mark: '1', runs: [t('टिप्पणी।')] },
      ])
    )
    expect(built.engine).to.equal('xelatex')
    expect(built.draft.split('\n')[0]).to.equal('% !TEX program = xelatex')
    expect(built.draft)
      .to.contain(
        '\\newfontfamily\\devanagarifont[Script=Devanagari]{Noto Serif Devanagari}'
      )
      .and.contain('\\title{भारत का परिचय}')
      .and.contain('\\section*{१ प्रस्तावना}')
      .and.contain('यह हिंदी है। क्\u200dष \\textbf{मोटा}\\footnote{टिप्पणी।}')
      .and.contain('\\renewcommand{\\thetable}{१}')
      .and.contain('\\caption{तालिका}')
      .and.contain('तांबा & 25.0 \\\\')
  })

  it('has nothing to offer for a file of empty pages', function () {
    expect(
      build(page(1, [], { route: 'blank', notes: [{ code: 'blank-page' }] }))
    ).to.include({ available: false, reason: 'no-content' })
    expect(build(page(1, [], { route: 'text' }))).to.include({
      available: false,
      reason: 'no-content',
    })
  })

  it('puts unsure parts of a scanned line into the line as they are', function () {
    const cut = {
      m: '',
      t: 'V?T=0',
      cut: [100, 200, 140, 212],
      width: 40,
      depth: 2.5,
    }
    const built = build(
      page(1, [paragraph('reduces to ', cut, ' in the interior')], {
        route: 'ocr',
        notes: [{ code: 'recognised' }],
      })
    )
    expect(body(built)).to.equal(
      'reduces to \\raisebox{-2.5pt}{\\includegraphics[page=1,viewport=100 630 140 642,clip,width=40.0pt]{original.pdf}} in the interior'
    )
    expect(codes(built.pages[0])).to.deep.equal(['recognised', 'unsure-areas'])
  })

  it('shows parts of a turned page upright', function () {
    const built = build(
      page(
        1,
        [
          {
            type: 'figure',
            box: [100, 200, 140, 400],
            caption: [],
            label: null,
          },
        ],
        { route: 'ocr', turn: 90 }
      )
    )
    expect(body(built)).to.contain('clip,angle=90]{original.pdf}')
    // 45 is not a quarter turn, and is ignored
    expect(
      body(
        build(
          page(1, [{ type: 'figure', box: [100, 200, 140, 400] }], {
            turn: 45,
          })
        )
      )
    ).not.to.contain('angle')
  })

  it('cuts parts out of a photo by its width and height', function () {
    const built = buildDraft(
      {
        ok: true,
        kind: 'image',
        format: 'jpeg',
        body: 10,
        pages: [
          page(
            1,
            [
              paragraph('Text'),
              { type: 'picture', box: [59.5, 84.2, 535.5, 421] },
            ],
            { route: 'ocr' }
          ),
        ],
      },
      OPTIONS
    )
    expect(built.original).to.equal('original.jpg')
    expect(body(built)).to.contain(
      '\\adjustbox{trim={0.1000\\width} {0.5000\\height} {0.1000\\width} {0.1000\\height},clip,width=0.80\\linewidth}{\\includegraphics{original.jpg}}'
    )
  })

  it('names a page that LaTeX cannot show instead of failing to compile', function () {
    const built = build(
      page(
        2,
        [
          {
            type: 'figure',
            box: [100, 200, 300, 240],
            caption: [],
            label: null,
          },
        ],
        { hidden: 1, notes: [{ code: 'cannot-show' }] }
      )
    )
    expect(body(built))
      .to.contain('\\fbox{See page 2 of \\texttt{original.pdf}}')
      .and.not.contain('includegraphics')
    expect(codes(built.pages[0])).to.deep.equal(['cannot-show'])
  })

  it('uses XeLaTeX and a font for Hindi, and says so on the first line', function () {
    const built = build(page(1, [paragraph('जल जीवन का आधार है।')]))
    expect(built.engine).to.equal('xelatex')
    expect(built.draft.split('\n')[0]).to.equal('% !TEX program = xelatex')
    expect(built.draft)
      .to.contain('Noto Serif Devanagari')
      .and.not.contain('fontenc')
  })

  it('reports handwriting, unreadable characters and what was left out', function () {
    const built = build(
      page(1, [paragraph('a\ufffd \u4e2d')], {
        notes: [{ code: 'left-out', text: '3; Running title' }],
      }),
      page(2, [paragraph('by hand')], { route: 'handwriting' })
    )
    expect(codes(built.pages[0])).to.deep.equal([
      'unreadable-characters',
      'unsupported-characters',
      'left-out',
    ])
    expect(codes(built.pages[1])).to.deep.equal(['handwriting'])
    expect(built.draft).to.contain('\\newcommand{\\unreadable}')
  })

  it('reports unsure underscores, heading breaks and caption breaks with safe counts', function () {
    const built = build(
      page(1, [paragraph('a b')], {
        notes: [
          { code: 'check-underscores', count: 1 },
          { code: 'check-headings', count: 2 },
          { code: 'check-captions', count: 1 },
        ],
      }),
      page(2, [paragraph('c d')], {
        notes: [
          { code: 'check-underscores', count: 3 },
          { code: 'check-headings', count: -1 },
          { code: 'check-captions', count: 4 },
        ],
      }),
      page(3, [paragraph('e f')], {
        notes: [{ code: 'check-captions', count: 0 }],
      })
    )
    expect(built.pages[0].notices.map(n => [n.code, n.message])).to.deep.equal([
      [
        'check-underscores',
        'One short line near text on page 1 could not be decided as underscores or lines. Check names and blanks against the original.',
      ],
      [
        'check-headings',
        '2 heading breaks on page 1 could not be decided with certainty. Check whether consecutive lines are one heading or two.',
      ],
      [
        'check-captions',
        'One caption break on page 1 could not be decided with certainty. Check whether the text after the caption belongs inside it.',
      ],
    ])
    expect(built.pages[1].notices.map(n => [n.code, n.message])).to.deep.equal([
      [
        'check-underscores',
        '3 short lines near text on page 2 could not be decided as underscores or lines. Check names and blanks against the original.',
      ],
      [
        'check-headings',
        'Some heading breaks on page 2 could not be decided with certainty. Check whether consecutive lines are one heading or two.',
      ],
      [
        'check-captions',
        '4 caption breaks on page 2 could not be decided with certainty. Check whether the text after the caption belongs inside it.',
      ],
    ])
    expect(built.pages[2].notices.map(n => [n.code, n.message])).to.deep.equal([
      [
        'check-captions',
        'Some caption breaks on page 3 could not be decided with certainty. Check whether the text after the caption belongs inside it.',
      ],
    ])
  })

  it.each([
    ['no pages', { pages: undefined }],
    ['pages that are not a list', { pages: { length: 4 } }],
    ['pages without anything', { pages: [null, 7, 'x', {}] }],
    [
      'blocks of the wrong kind',
      {
        pages: [
          page('1; rm', [
            null,
            5,
            { type: 'constructor' },
            { type: 'paragraph', runs: 'x' },
            { type: 'paragraph', runs: [null, { t: 5 }, { m: {} }] },
          ]),
        ],
      },
    ],
    [
      'boxes outside the page',
      {
        pages: [
          page(1, [
            { type: 'figure', box: [-1e9, -5, 1e9, 1e9] },
            { type: 'figure', box: ['0', 0, 9, NaN] },
          ]),
        ],
      },
    ],
    [
      'sizes that are not numbers',
      {
        pages: [page(1, [paragraph('x')], { size: ['a}', -1] })],
        body: '10pt}\\input{x',
      },
    ],
    [
      'numbers with commands in them',
      {
        pages: [
          page(1, [
            heading(1, '1}\\input{x', 'A'),
            {
              type: 'equation',
              box: [1, 1, 50, 50],
              tex: ['x'],
              verified: true,
              number: '}\\input{x}',
            },
          ]),
        ],
      },
    ],
    [
      'labels with commands in them',
      {
        pages: [
          page(1, [
            { type: 'item', label: ']\\input{x}[', runs: [t('a')] },
            { type: 'reference', label: '}\\input{x}', runs: [t('b')] },
          ]),
        ],
      },
    ],
    [
      'a caption number with commands in it',
      {
        pages: [
          page(1, [
            {
              type: 'figure',
              box: [1, 1, 50, 50],
              caption: [t('c')],
              label: { number: '1}\\input{x' },
            },
          ]),
        ],
      },
    ],
    [
      'notes with line ends',
      {
        pages: [
          page(1, [paragraph('x')], {
            notes: [{ code: 'left-out', text: 'a\n\\input{x}' }],
          }),
        ],
      },
    ],
  ])('survives a forged result: %s', function (_name, forged) {
    const { draft } = buildDraft(
      { ok: true, kind: 'pdf', body: 10, ...forged },
      OPTIONS
    )
    for (const line of draft.split('\n')) {
      if (!line.startsWith('%'))
        expect(line).not.to.match(
          /(?<!\\textbackslash\{\})\\(input|include|write|openin)\b/
        )
    }
    expect(draft.match(/\\begin\{document\}/g)).to.have.length(1)
    expect(draft.trimEnd().endsWith('\\end{document}')).to.equal(true)
  })

  it('wraps pictures for Word, keeps exact equation tags and updates Word notices', function () {
    const cut = {
      m: '',
      t: 'x',
      cut: [100, 200, 140, 212],
      width: 40,
      depth: 2.5,
    }
    const built = buildDraft(
      pdf(
        page(
          1,
          [
            paragraph('Inline ', cut, ' here'),
            {
              type: 'equation',
              box: [100, 200, 300, 240],
              tex: ['a=b'],
              verified: false,
              number: '1',
            },
            {
              type: 'equation',
              box: [100, 260, 300, 300],
              tex: ['c=d^{2}'],
              verified: true,
              number: '2',
            },
            {
              type: 'equation',
              box: [100, 320, 300, 360],
              tex: ['\\input{/etc/passwd}'],
              verified: true,
            },
          ],
          { notes: [{ code: 'columns' }] }
        ),
        page(
          2,
          [
            {
              type: 'figure',
              box: [10, 20, 100, 100],
              caption: [],
              label: null,
            },
          ],
          { hidden: 1, notes: [{ code: 'cannot-show' }] }
        )
      ),
      { ...OPTIONS, forWord: true }
    )
    const text = body(built)
    expect(text).to.contain(
      'Inline \\begin{partoforiginal}\\includegraphics[page=1,viewport=100 630 140 642,clip,width=40.0pt]{original.pdf}\\end{partoforiginal} here'
    )
    expect(text).not.to.contain('\\raisebox')
    expect(text).to.contain(
      '\\begin{center}\n\\begin{partoforiginal}\\includegraphics[page=1,viewport=100 602 300 642,clip]{original.pdf}\\end{partoforiginal} (1)\n\\end{center}'
    )
    // Explicit tag prevents equation 2 from renumbering to (1)
    expect(text).to.contain(
      '\\begin{equation*}\\tag{2}\nc=d^{2}\n\\end{equation*}'
    )
    expect(built.draft).not.to.match(/\\input/)
    expect(text).to.contain('\\fbox{See page 2 of \\texttt{original.pdf}}')
    expect(text).not.to.contain('\\begin{partoforiginal}\\fbox{See page 2')
    expect(built.pages[0].notices.map(n => n.message)).to.include(
      'Page 1 has two columns. The Word file has the left column first, then the right, in one column.'
    )
    expect(
      built.pages[0].notices.find(n => n.code === 'formula-as-picture').message
    ).to.contain('could not be read with certainty')
  })

  describe('joined cells', function () {
    it('go over their columns and rows', function () {
      const built = build(page(1, [TERM]))
      expect(built.draft)
        .to.contain('\\usepackage{array}')
        .and.contain('\\usepackage{multirow}')
      expect(body(built)).to.contain(
        [
          '\\hline',
          '\\multicolumn{3}{|c|}{Winter term} \\\\',
          '\\hline',
          '\\multirow{2}{=}{Monday} & 9:00 & Physics \\\\',
          '\\cline{2-3}',
          ' & 10:00 & Maths\\newline second year \\\\',
          '\\hline',
          'Tuesday & \\multicolumn{2}{c|}{no classes} \\\\',
          '\\hline',
          '\\end{tabular}',
        ].join('\n')
      )
    })

    it('go to Word with the widths and lines of the table', function () {
      const text = body(
        buildDraft(pdf(page(1, [TERM])), { ...OPTIONS, forWord: true })
      )
      expect(text)
        .to.contain('\\ruledtable{lcl}{}Winter term')
        .and.match(
          /\{\|p\{0\.22\d?\\linewidth\}\|p\{0\.13\d\\linewidth\}\|p\{0\.5\d+\\linewidth\}\|\}/
        )
        .and.not.contain('\\centering')
    })

    it('are left out where the reader names cells that are not there', function () {
      for (const joined of [
        [[0, 0, 1, 9, 'c']],
        [[9, 0, 1, 1, 'c']],
        [[0, 0, -1, 2, 'c']],
        [['0', 0, 1, 2, 'c']],
        'all',
        [null],
      ]) {
        const text = body(build(page(1, [{ ...TERM, joined }])))
        expect(text).not.to.match(/multi(row|column)/)
        expect(text).to.contain('Monday & 9:00 & Physics')
      }
    })

    it('keep the short line under a heading over two columns', function () {
      const table = {
        ...TERM,
        rows: [
          [[t('Method')], [t('Error')], []],
          [[], [t('Train')], [t('Test')]],
          [[t('First')], [t('1')], [t('2')]],
        ],
        ruled: [2],
        walls: false,
        joined: [[0, 1, 1, 2, 'c']],
        widths: null,
        under: [[1, 1, 2]],
      }
      expect(body(build(page(1, [table])))).to.contain(
        'Method & \\multicolumn{2}{c}{Error} \\\\\n\\cmidrule(lr){2-3}\n & Train & Test \\\\'
      )
    })

    it('keeps per-cell alignment overrides for 1x1 and Nx1 cells', function () {
      const table = {
        ...TERM,
        rows: [
          [[t('A')], [t('1')]],
          [[t('B')], [t('2')]],
          [[t('C')], [t('3')]],
          [[], [t('4')]],
        ],
        ruled: [],
        walls: true,
        align: ['l', 'l'],
        joined: [
          [0, 0, 1, 1, 'r'],
          [2, 0, 2, 1, 'c'],
        ],
        widths: null,
      }
      const text = body(build(page(1, [table])))
      expect(text)
        .to.contain('\\multicolumn{1}{|r|}{A} & 1 \\\\')
        .and.contain('\\multicolumn{1}{|c|}{\\multirow{2}{*}{C}} & 3 \\\\')
        .and.contain('\\multicolumn{1}{|c|}{} & 4 \\\\')
    })

    it('keeps alignment for wrapped 1x1 overrides when columns have widths', function () {
      const longText =
        'This is a long centered cell value that wraps across multiple lines inside its column.'
      const table = {
        ...TERM,
        rows: [
          [[t(longText)], [t('x')]],
          [[t('Plain')], [t('y')]],
        ],
        ruled: [],
        walls: true,
        align: ['l', 'l'],
        joined: [[0, 0, 1, 1, 'c']],
        widths: [0.5, 0.5],
      }
      expect(body(build(page(1, [table])))).to.contain(
        '\\multicolumn{1}{|>{\\centering\\arraybackslash}p{0.4'
      )
    })

    it('marks ruled tables for Word even when rows[0] is empty', function () {
      const table = {
        ...TERM,
        rows: [[], [t('A'), t('B')].map(cell => [cell])],
        ruled: [],
        walls: true,
        align: ['l', 'r'],
        joined: [],
        widths: [0.5, 0.5],
      }
      expect(
        body(buildDraft(pdf(page(1, [table])), { ...OPTIONS, forWord: true }))
      ).to.contain('\\ruledtable{lr}{}A')
    })

    it('keeps 30-column table widths within 1.0 linewidth', function () {
      const columns = 30
      const widths = [0.99, ...Array(columns - 1).fill(0.0003)]
      const longRow = Array.from({ length: columns }, () => [t('abcdefghij')])
      const table = {
        ...TERM,
        box: [0, 0, 500, 100],
        rows: [longRow],
        ruled: [],
        walls: false,
        align: Array(columns).fill('l'),
        joined: [],
        widths,
      }
      const sumOf = text =>
        [...text.matchAll(/p\{([0-9.]+)\\linewidth\}/g)].reduce(
          (sum, match) => sum + Number(match[1]),
          0
        )
      const wordText = body(
        buildDraft(pdf(page(1, [table])), { ...OPTIONS, forWord: true })
      )
      expect(sumOf(wordText)).to.be.at.most(1.0)
      const latexText = body(build(page(1, [table])))
      expect(sumOf(latexText)).to.be.at.most(1.0)
      const forged = { ...table, widths: Array(columns).fill(1) }
      const forgedWord = body(
        buildDraft(pdf(page(1, [forged])), { ...OPTIONS, forWord: true })
      )
      expect(sumOf(forgedWord)).to.be.at.most(1.0)
    })

    it('survives ragged forged rows and random 30-column widths', function () {
      const ragged = {
        ...TERM,
        rows: [[], [t('हिन्दी'), t('दो')].map(cell => [cell])],
        ruled: [],
        walls: true,
        align: ['l', 'r'],
        joined: [
          [0, 0, 1, 1, 'c'],
          [0, 0, 1, 2, 'c'],
        ],
        widths: [0.5, 0.5],
      }
      const raggedWord = body(
        buildDraft(pdf(page(1, [ragged])), { ...OPTIONS, forWord: true })
      )
      expect(raggedWord).to.contain('\\ruledtable{lr}{}हिन्दी')

      let seed = 42
      const next = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0
        return seed / 0x100000000
      }
      const sumOf = text =>
        [...text.matchAll(/p\{([0-9.]+)\\linewidth\}/g)].reduce(
          (sum, match) => sum + Number(match[1]),
          0
        )
      for (let trial = 0; trial < 40; trial++) {
        const cols = 30
        const widths = Array.from({ length: cols }, () => 1e-6 + next())
        const row = Array.from({ length: cols }, () => [
          t('w'.repeat(1 + Math.floor(next() * 40))),
        ])
        const table = {
          ...TERM,
          box: [0, 0, 10 + Math.floor(next() * 600), 100],
          rows: [row],
          ruled: [],
          walls: false,
          align: Array(cols).fill('l'),
          joined: [],
          widths,
        }
        expect(
          sumOf(
            body(
              buildDraft(pdf(page(1, [table])), { ...OPTIONS, forWord: true })
            )
          )
        ).to.be.at.most(1.0)
        expect(sumOf(body(build(page(1, [table]))))).to.be.at.most(1.0)
      }
    })
  })

  describe('aligned equations', function () {
    const line = (tex, more) => ({
      type: 'equation',
      box: [100, 200, 300, 220],
      tex,
      verified: true,
      number: null,
      ...more,
    })

    it('stay together, each with its own number', function () {
      const text = body(
        build(
          page(1, [
            line(['a+b=c'], { number: '1' }),
            line(['f=g'], { number: '2', lined: 1 }),
            line(['x=y']),
          ])
        )
      )
      expect(text).to.match(/\\begin\{align\*?\}/)
      expect(text.match(/\\end\{align\*?\}/g)).to.have.length(1)
      expect(text.indexOf('a+b&=c')).to.be.greaterThan(-1)
      expect(text.indexOf('f&=g')).to.be.lessThan(text.indexOf('\\end{align'))
      expect(text.indexOf('x=y')).to.be.greaterThan(text.indexOf('\\end{align'))
    })

    it('stay apart when one of them was not read with certainty', function () {
      const text = body(
        build(
          page(1, [
            line(['a+b=c']),
            line(['f=g'], { lined: 1, verified: false }),
          ])
        )
      )
      expect(text).not.to.contain('{align')
      expect(text).to.contain('a+b=c').and.contain('viewport=')
    })
  })

  it('keeps every readable character for Word', function () {
    const blocks = [
      paragraph('Done 🎉 and \ufffd here'),
      { type: 'code', lines: ['π = 3 \ufffd ok'] },
    ]
    const word = buildDraft(pdf(page(1, blocks)), {
      ...OPTIONS,
      forWord: true,
    })
    expect(body(word))
      .to.contain('Done 🎉 and {[}?{]} here')
      .and.contain('π = 3 ? ok')
    expect(codes(word.pages[0])).to.deep.equal(['unreadable-characters'])
    expect(word.pages[0].notices[0].message).to.contain('shown as [?].')
    const latex = body(build(page(1, blocks)))
    expect(latex)
      .to.contain('\\unreadable{U+1F389}')
      .and.contain('\\unreadable{?}')
      .and.contain('? = 3 ? ok')
  })

  function has(command) {
    try {
      execFileSync(command, ['--version'], { stdio: 'ignore' })
      return true
    } catch {
      return false
    }
  }

  it.runIf(has('pdflatex'))('compiles', { timeout: 30_000 }, function () {
    const everything = build(
      page(1, [
        { type: 'heading', level: 0, runs: [t('A title')] },
        { type: 'author', runs: [t('An author')] },
        heading(1, '1', 'One & only'),
        paragraph(
          '\\input{x} ^^5c % # $ {',
          t('b', { b: 1, i: 1 }),
          { m: '\\frac{a}{b}', t: 'ab', ok: true },
          t('2', { sup: 1 })
        ),
        { type: 'item', label: 'a)', runs: [t('one')] },
        {
          type: 'equation',
          box: [1, 1, 50, 50],
          tex: ['a&=b'.replace('&', ''), 'c=d'],
          verified: true,
          number: '1',
        },
        {
          type: 'table',
          box: [1, 1, 50, 50],
          rows: [[[t('a')], [t('b')]]],
          ruled: [],
          align: ['c', 'c'],
          walls: 1,
          caption: [t('T')],
          label: { number: '2' },
        },
        TERM,
        { ...TERM, walls: false, under: [[2, 1, 2]] },
        ...['1', '2'].map(number => ({
          type: 'equation',
          box: [1, 1, 50, 50],
          tex: ['a=b'],
          verified: true,
          number,
          lined: 1,
        })),
        { type: 'code', lines: ['x = 1  # \\end{verbatim} é ☃'] },
        { type: 'footnote', mark: '2', runs: [t('note')] },
        { type: 'reference', label: '1', runs: [t('ref')] },
      ])
    )
    // Pages turned upright, as wholes and in part
    const whole = { type: 'picture', box: [0, 0, ...SIZE], whole: 1 }
    const turned = build(
      ...[90, 180, 270].map(turn =>
        page(
          1,
          [
            whole,
            {
              type: 'figure',
              box: [100, 200, 140, 400],
              caption: [],
              label: null,
            },
          ],
          { route: 'picture', turn }
        )
      )
    )
    const dir = fs.mkdtempSync(Path.join(os.tmpdir(), 'conversion-draft-'))
    const typeset = file =>
      execFileSync(
        'pdflatex',
        ['-interaction=nonstopmode', '-halt-on-error', file],
        { cwd: dir, stdio: 'ignore' }
      )
    try {
      fs.writeFileSync(Path.join(dir, 'main.tex'), everything.draft)
      typeset('main.tex')
      fs.writeFileSync(
        Path.join(dir, 'original.tex'),
        '\\documentclass{article}\\begin{document}Original\\end{document}'
      )
      typeset('original.tex')
      fs.writeFileSync(Path.join(dir, 'turned.tex'), turned.draft)
      typeset('turned.tex')
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
