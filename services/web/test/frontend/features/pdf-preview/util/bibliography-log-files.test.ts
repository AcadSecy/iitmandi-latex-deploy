import { expect } from 'chai'
import fetchMock from 'fetch-mock'
import { selectActiveBlgFiles } from '../../../../../frontend/js/features/pdf-preview/util/bibliography-log-files'
import { handleLogFiles } from '../../../../../frontend/js/features/pdf-preview/util/output-files'

const MAX_LOG_SIZE = 1024 * 1024

function makeFile(filePath: string) {
  return { path: filePath, url: `/${filePath}`, type: 'blg' } as any
}

const BIBTEX_BLG_WITH_ERROR = [
  'This is BibTeX, Version 0.99d (TeX Live 2026)',
  'Database file #1: oldrefs.bib',
  "I was expecting a `,' or a `}'---line 4 of file oldrefs.bib",
  ' :  title = {Broken',
  ' :  author = {Alice}',
  "I'm skipping whatever remains of this entry",
].join('\n')

describe('selectActiveBlgFiles (#23)', function () {
  it('skips output.blg when the main log shows no bibliography', function () {
    const outputFiles = new Map([['output.blg', makeFile('output.blg')]])
    const mainLog = 'This is pdfTeX\n(./main.tex\n[1]\n)\n'

    expect(
      selectActiveBlgFiles(outputFiles, mainLog, MAX_LOG_SIZE)
    ).to.deep.equal([])
  })

  it('keeps output.blg when output.bbl was read, including across a wrapped 79-char line', function () {
    const outputFiles = new Map([['output.blg', makeFile('output.blg')]])
    const prefix = '(compiles/0123456789abcdef01234567'
    const padded =
      prefix + '0'.repeat(79 - prefix.length) + '\n01234567/output.bbl)\n'

    expect(
      selectActiveBlgFiles(outputFiles, '(./output.bbl)', MAX_LOG_SIZE)
    ).to.have.length(1)
    expect(
      selectActiveBlgFiles(outputFiles, padded, MAX_LOG_SIZE)
    ).to.have.length(1)
  })

  it('keeps output.blg when output.bbl is reported missing', function () {
    const outputFiles = new Map([['output.blg', makeFile('output.blg')]])
    const mainLog = 'This is pdfTeX\n(./main.tex\nNo file output.bbl.\n)\n'

    expect(
      selectActiveBlgFiles(outputFiles, mainLog, MAX_LOG_SIZE)
    ).to.have.length(1)
  })

  it('keeps .blg files when the main log uses biblatex', function () {
    const outputFiles = new Map([
      ['output.blg', makeFile('output.blg')],
      ['output1-blx.blg', makeFile('output1-blx.blg')],
    ])

    expect(
      selectActiveBlgFiles(
        outputFiles,
        'Package: biblatex 2025/01/01 v3.20',
        MAX_LOG_SIZE
      )
    ).to.have.length(2)
    expect(
      selectActiveBlgFiles(
        outputFiles,
        'Package biblatex Warning: No "backend" specified.',
        MAX_LOG_SIZE
      )
    ).to.have.length(2)
    expect(
      selectActiveBlgFiles(
        outputFiles,
        '(/usr/local/texlive/2026/texmf-dist/tex/latex/biblatex/biblatex.sty',
        MAX_LOG_SIZE
      )
    ).to.have.length(2)
    expect(
      selectActiveBlgFiles(
        outputFiles,
        'Package: mybiblatex 2025/01/01 v1.0',
        MAX_LOG_SIZE
      )
    ).to.have.length(0)
  })

  it('filters chapterbib and multibib .blg files individually', function () {
    const outputFiles = new Map([
      ['output.blg', makeFile('output.blg')],
      ['chapters/ch1.blg', makeFile('chapters/ch1.blg')],
      ['chapters/ch2.blg', makeFile('chapters/ch2.blg')],
      ['sec.blg', makeFile('sec.blg')],
    ])
    const mainLog = [
      'This is pdfTeX',
      '(./main.tex',
      '(./chapters/ch1.bbl)',
      'No file sec.bbl.',
      ')',
    ].join('\n')

    const active = selectActiveBlgFiles(outputFiles, mainLog, MAX_LOG_SIZE)
    expect(active.map(file => file.path)).to.deep.equal([
      'chapters/ch1.blg',
      'sec.blg',
    ])
  })

  it('falls back to basename when the log omits the subdirectory, without matching another subdirectory', function () {
    const outputFiles = new Map([
      ['sub1/refs.blg', makeFile('sub1/refs.blg')],
      ['sub2/refs.blg', makeFile('sub2/refs.blg')],
    ])

    expect(
      selectActiveBlgFiles(outputFiles, '(./sub2/refs.bbl)', MAX_LOG_SIZE).map(
        file => file.path
      )
    ).to.deep.equal(['sub2/refs.blg'])

    expect(
      selectActiveBlgFiles(outputFiles, '(./refs.bbl)', MAX_LOG_SIZE).map(
        file => file.path
      )
    ).to.deep.equal(['sub1/refs.blg', 'sub2/refs.blg'])
  })

  it('keeps all .blg files when the main log is missing, empty, or may be truncated', function () {
    const outputFiles = new Map([['output.blg', makeFile('output.blg')]])

    expect(
      selectActiveBlgFiles(outputFiles, null, MAX_LOG_SIZE)
    ).to.have.length(1)
    expect(selectActiveBlgFiles(outputFiles, '', MAX_LOG_SIZE)).to.have.length(
      1
    )
    expect(
      selectActiveBlgFiles(outputFiles, 'x'.repeat(MAX_LOG_SIZE), MAX_LOG_SIZE)
    ).to.have.length(1)
  })
})

describe('handleLogFiles integration (#23 and #35)', function () {
  afterEach(function () {
    fetchMock.removeRoutes().clearHistory()
  })

  it('does not fetch or report errors from a stale output.blg', async function () {
    fetchMock.get(
      'https://www.test-overleaf.com/output.log',
      new Response('This is pdfTeX\n(./main.tex\n[1]\n)\n')
    )
    fetchMock.get(
      'https://www.test-overleaf.com/output.blg',
      new Response(BIBTEX_BLG_WITH_ERROR)
    )

    const outputFiles = new Map([
      [
        'output.log',
        { path: 'output.log', url: '/output.log', type: 'log' } as any,
      ],
      ['output.blg', makeFile('output.blg')],
    ])

    const result = await handleLogFiles(
      outputFiles,
      {} as any,
      new AbortController().signal
    )

    expect(result.logEntries.errors).to.have.length(0)
    expect(
      fetchMock.callHistory.calls('https://www.test-overleaf.com/output.blg')
    ).to.have.length(0)
  })

  it('still reports errors from output.blg when output.bbl is read', async function () {
    fetchMock.get(
      'https://www.test-overleaf.com/output.log',
      new Response('This is pdfTeX\n(./main.tex\n(./output.bbl)\n)\n')
    )
    fetchMock.get(
      'https://www.test-overleaf.com/output.blg',
      new Response(BIBTEX_BLG_WITH_ERROR)
    )

    const outputFiles = new Map([
      [
        'output.log',
        { path: 'output.log', url: '/output.log', type: 'log' } as any,
      ],
      ['output.blg', makeFile('output.blg')],
    ])

    const result = await handleLogFiles(
      outputFiles,
      {} as any,
      new AbortController().signal
    )

    expect(result.logEntries.errors).to.have.length(1)
    expect(result.logEntries.errors[0].file).to.equal('oldrefs.bib')
  })

  it('resolves the \\usepackage line of a wrong package option via getSource', async function () {
    const log = [
      'This is pdfTeX',
      '(./main.tex',
      '(/usr/local/texlive/2026/texmf-dist/tex/latex/geometry/geometry.sty',
      "! LaTeX Error: Unknown option `bogus' for package `geometry'.",
      'l.1008 \\ProcessOptions\\relax',
      ')',
      ')',
    ].join('\n')
    fetchMock.get('https://www.test-overleaf.com/output.log', new Response(log))

    const source = [
      '\\documentclass{article}',
      '\\usepackage[bogus]{geometry}',
      '\\begin{document}',
      'Hello',
      '\\end{document}',
    ].join('\n')

    const outputFiles = new Map([
      [
        'output.log',
        { path: 'output.log', url: '/output.log', type: 'log' } as any,
      ],
    ])

    const result = await handleLogFiles(
      outputFiles,
      {} as any,
      new AbortController().signal,
      file => (file === './main.tex' ? source : undefined)
    )

    expect(result.logEntries.errors[0]).to.include({
      file: './main.tex',
      line: 2,
      ruleId: 'hint_unknown_package_option',
      message: "Unknown option 'bogus' for package 'geometry'",
    })
    expect(result.logEntries.all[0].line).to.equal(2)
  })

  it('reports missing .bib files from output.stdout while skipping a stale output.blg', async function () {
    fetchMock.get(
      'https://www.test-overleaf.com/output.log',
      new Response('This is pdfTeX\n(./main.tex\n[1]\n)\n')
    )
    fetchMock.get(
      'https://www.test-overleaf.com/output.stdout',
      new Response(
        [
          'Latexmk: Found bibliography file(s):',
          '  missing.bib',
          'Bib file(s) not found in search path:',
          '  missing.bib',
        ].join('\n')
      )
    )
    fetchMock.get(
      'https://www.test-overleaf.com/output.blg',
      new Response(BIBTEX_BLG_WITH_ERROR)
    )

    const outputFiles = new Map([
      [
        'output.log',
        { path: 'output.log', url: '/output.log', type: 'log' } as any,
      ],
      [
        'output.stdout',
        { path: 'output.stdout', url: '/output.stdout', type: 'stdout' } as any,
      ],
      ['output.blg', makeFile('output.blg')],
    ])

    const result = await handleLogFiles(
      outputFiles,
      {} as any,
      new AbortController().signal
    )

    expect(result.logEntries.errors).to.have.length(1)
    expect(result.logEntries.errors[0].message).to.include('missing.bib')
    expect(
      fetchMock.callHistory.calls('https://www.test-overleaf.com/output.blg')
    ).to.have.length(0)
  })
})
