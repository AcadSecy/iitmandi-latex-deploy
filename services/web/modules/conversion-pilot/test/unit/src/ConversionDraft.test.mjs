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
      .and.contain('\\begin{gathered}[c]\n[a,b)')
    expect(built.draft)
      .to.contain('\n{}[a] & 1')
      .and.contain('\n{}*b & 2')
      .and.contain('\n{}[c] & 3')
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
          page(1, [{ type: 'figure', box: [100, 200, 140, 400] }], { turn: 45 })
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
