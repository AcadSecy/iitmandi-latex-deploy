import fs from 'fs'
import path from 'path'
import { expect } from 'chai'
import { findFindings } from '../../frontend/js/findings'
import { compiled, findAll, project, read } from './samples'

const WRITTEN = '\nOutput written on output.pdf (84 pages, 123 bytes).\n'
const LOG = `This is pdfTeX, Version 3
(./main.tex
Overfull \\hbox (4.2pt too wide) in paragraph at lines 3--4
[]\\OT1/cmr/m/n/10 a

Overfull \\hbox (30.5pt too wide) in paragraph at lines 3--4
[]\\OT1/cmr/m/n/10 a

Overfull \\hbox (40.0pt too wide) in paragraph at lines 3--5
[]\\OT1/cmr/m/n/10 a

(./chapters/one.tex
Overfull \\hbox (72.27pt too wide) in alignment at lines 2--9
 [] []

LaTeX Warning: Reference \`fig:no' on page 1 undefined on input line 2.

) (./main.bbl
Overfull \\hbox (28.5pt too wide) in paragraph at lines 7--8
[]\\OT1/cmr/m/n/10 a

)
Overfull \\vbox (20.0pt too high) detected at line 6
 []

LaTeX Warning: Label \`twice' multiply defined.

)${WRITTEN}`

const text = project({
  'main.tex':
    '\\documentclass{article}\n\\begin{document}\nA very long line\n\\input{chapters/one}\n\\ref{fine}\n\\end{document}',
  'chapters/one.tex': 'x\n\\begin{tabular}{l}a\\end{tabular} \\ref{fig:no}',
})
const exists = (name: string) => text.paths.has(name)

describe('ready to submit: what the last compile says', function () {
  it('knows the state of the PDF', function () {
    const state = (input: Parameters<typeof compiled>[0]) => compiled(input).pdf
    expect(state({})).to.equal('ready')
    expect(state({ compiling: true, uncompiled: true })).to.equal('making')
    expect(state({ logEntries: undefined })).to.equal('making')
    expect(state({ hasPdf: false })).to.equal('none')
    expect(state({ hasPdf: false, error: 'failure' })).to.equal('failed')
    expect(state({ uncompiled: true })).to.equal('old')
    expect(state({ isPartial: true, error: 'timedout' })).to.equal('partial')
    // the PDF before is still on show
    expect(state({ error: 'timedout' })).to.equal('failed')
    expect(state({ error: 'failure' })).to.equal('failed')
    expect(state({ stoppedOnFirstError: true })).to.equal('failed')
    expect(state({ error: 'rate-limited' })).to.equal('old')
    expect(state({ includeOnly: 'chapters/one' })).to.equal('chapter')
    expect(state({ draft: true })).to.equal('draft')
  })

  it('reads the pages and the wide lines', function () {
    const facts = compiled({ rawLog: LOG, exists })
    expect(facts.pages).to.equal(84)
    expect(
      facts.wide.map(({ points, place, list }) => ({ points, place, list }))
    ).to.deep.equal([
      { points: 40, place: { path: 'main.tex', line: 3 }, list: null },
      {
        points: 72.27,
        place: { path: 'chapters/one.tex', line: 2 },
        list: null,
      },
      { points: 28.5, place: null, list: 'references' },
    ])
    expect(facts.tall).to.have.length(1)
  })

  it('says them in millimetres, with the line', async function () {
    const facts = compiled({ rawLog: LOG, exists })
    const { findings } = findFindings(await read(text), facts, {
      pages: 80,
      abstract: null,
    })
    expect(
      findings.map(({ reason, quote, values }) => [
        reason,
        quote,
        values.mm ?? values.over ?? '',
      ])
    ).to.deep.equal([
      // the log has the last word: \ref{fine} is found there
      ['reference', 'fig:no', ''],
      ['label-twice', 'twice', ''],
      ['wide', 'A very long line', 14],
      ['wide', '\\begin{tabular}{l}a\\end{tabular} \\ref{fig:no}', 25],
      ['wide-references', '', 10],
      ['too-many-pages', '', 4],
    ])
  })

  it('finds the file of a paragraph that LaTeX ends after the file', async function () {
    const rawLog = `This is pdfTeX
(./main.tex
(./chapters/one.tex
)
Overfull \\hbox (40.0pt too wide) in paragraph at lines 1--5
[]\\T1/cmr/m/n/10 Thunderstorms|
 []

)${WRITTEN}`
    const two = project({
      'main.tex':
        '\\documentclass{article}\n\\begin{document}\nx\n\\input{chapters/one}\n\\end{document}',
      'chapters/one.tex': 'Thunderstorms and more',
    })
    expect(
      await findAll(two, { compile: compiled({ rawLog, exists }) })
    ).to.deep.equal(['wide: Thunderstorms and more (chapters/one.tex:1)'])
  })

  it('tells of slides that are too full, and of no other page', async function () {
    const rawLog = `This is pdfTeX\n(./main.tex\nOverfull \\vbox (31.0pt too high) detected at line 5\n []\n\n)${WRITTEN}`
    const of = (name: string) =>
      findAll(
        project({
          'main.tex': `\\documentclass{${name}}\n\\begin{document}\n\\begin{frame}{Results}\nMuch\n\\end{frame}\n\\end{document}`,
        }),
        { compile: compiled({ rawLog }) }
      )
    expect(await of('beamer')).to.deep.equal([
      'tall: \\end{frame} (main.tex:5)',
    ])
    expect(await of('article')).to.deep.equal([])
  })

  it('does not use the lines of an old log', async function () {
    const facts = compiled({ rawLog: LOG, exists, uncompiled: true })
    expect(facts.wide).to.deep.equal([])
    expect(facts.isComplete).to.equal(false)
    expect(await findAll(text, { compile: facts })).to.deep.equal([
      'pdf-old:  ()',
      'reference: fig:no (chapters/one.tex:2)',
      'reference: fine (main.tex:5)',
    ])
  })

  it('tells of errors that LaTeX went past', async function () {
    const facts = compiled({
      exists,
      logEntries: {
        all: [],
        errors: [
          {
            message: 'Undefined control sequence.',
            file: './main.tex',
            line: 3,
          },
          { message: 'Missing $ inserted.' },
        ],
      },
    })
    expect(facts.errors).to.deep.equal({
      count: 2,
      message: 'Undefined control sequence.',
      place: { path: 'main.tex', line: 3 },
    })
    expect((await findAll(text, { compile: facts }))[0]).to.equal(
      'pdf-errors: Undefined control sequence. (main.tex:3)'
    )
  })

  it('does not confuse a missing picture name with another file prefix', function () {
    const facts = compiled({
      rawLog:
        "! LaTeX Error: File `fig.sty' not found.\n! LaTeX Error: File `plot.png' not found.\n! LaTeX Error: File `chart' not found.\nOutput written on output.pdf (1 page, 1 bytes).",
    })
    expect(facts.saidMissing('fig')).to.equal(false)
    expect(facts.saidMissing('plot')).to.equal(true)
    expect(facts.saidMissing('chart')).to.equal(true)
  })

  it('does not count what only makes the next compile slower', function () {
    const message =
      'Package memoize Error: Extraction of externs from document "output.pdf" was unsuccessful.'
    expect(
      compiled({ logEntries: { all: [], errors: [{ message }] } }).errors
    ).to.equal(null)
  })

  it('gives no number of pages for one chapter', function () {
    expect(compiled({ includeOnly: 'a', rawLog: LOG }).pages).to.equal(null)
    expect(compiled({ rawLog: 'This is pdfTeX' }).pages).to.equal(null)
    expect(compiled({ rawLog: '' }).pages).to.equal(null)
  })

  it('reads the logs of the Project check', function () {
    const log = (name: string) =>
      fs.readFileSync(
        path.join(
          __dirname,
          '../../../project-health/test/frontend/fixtures',
          name
        ),
        'utf8'
      )
    for (const name of ['bibtex.log', 'biber.log', 'subfolder-main.log']) {
      const facts = compiled({ rawLog: log(name) })
      expect(facts.pages, name).to.be.greaterThan(0)
      expect(facts.health?.references.length, name).to.be.greaterThan(0)
    }
    expect(compiled({ rawLog: log('chapter-only.log') }).isComplete).to.equal(
      false
    )
  })
})
