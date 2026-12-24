import { expect } from 'chai'
import fetchMock from 'fetch-mock'
import {
  buildLogEntryAnnotations,
  handleLogFiles,
} from '../../../../../frontend/js/features/pdf-preview/util/output-files'
import type { LogEntry } from '../../../../../frontend/js/features/pdf-preview/util/types'
import type { Folder } from '../../../../../types/folder'

const fileTree: Folder = {
  _id: 'root',
  name: 'rootFolder',
  docs: [{ _id: 'doc-main', name: 'main.tex' }],
  fileRefs: [],
  folders: [],
}

describe('buildLogEntryAnnotations', function () {
  it('leaves entries with unknown line numbers at row -1 instead of line 1', function () {
    const entries: LogEntry[] = [
      {
        key: 'e1',
        file: 'main.tex',
        line: null as any,
        level: 'error',
        message: 'Runaway argument?',
        raw: 'Runaway argument?',
      },
      {
        key: 'e2',
        file: 'main.tex',
        line: undefined,
        level: 'error',
        message: 'Emergency stop.',
        raw: 'Emergency stop.',
      },
      {
        key: 'e3',
        file: 'main.tex',
        line: 0,
        level: 'error',
        message: 'Unknown line 0',
        raw: 'Unknown line 0',
      },
      {
        key: 'e4',
        file: 'main.tex',
        line: '' as any,
        level: 'warning',
        message: 'Empty line',
        raw: 'Empty line',
      },
      {
        key: 'e5',
        file: 'main.tex',
        line: 'abc' as any,
        level: 'error',
        message: 'Invalid line',
        raw: 'Invalid line',
      },
      {
        key: 'e6',
        file: 'main.tex',
        line: '0x1' as any,
        level: 'error',
        message: 'Hex line',
        raw: 'Hex line',
      },
      {
        key: 'e7',
        file: 'main.tex',
        line: '1e2' as any,
        level: 'error',
        message: 'Scientific line',
        raw: 'Scientific line',
      },
      {
        key: 'e8',
        file: 'main.tex',
        line: -2,
        level: 'error',
        message: 'Negative line',
        raw: 'Negative line',
      },
    ]

    const result = buildLogEntryAnnotations(entries, fileTree)

    expect(result['doc-main'].map(a => a.row)).to.deep.equal([
      -1, -1, -1, -1, -1, -1, -1, -1,
    ])
    expect(result['doc-main'].some(a => a.firstOnLine)).to.equal(false)
  })

  it('converts positive integer and numeric string lines to zero-based rows', function () {
    const entries: LogEntry[] = [
      {
        key: 'e1',
        file: 'main.tex',
        line: 5,
        level: 'error',
        message: 'Error on line 5',
        raw: 'Error on line 5',
      },
      {
        key: 'e2',
        file: 'main.tex',
        line: '12' as any,
        level: 'error',
        message: 'Error on line 12',
        raw: 'Error on line 12',
      },
    ]

    const result = buildLogEntryAnnotations(entries, fileTree)

    expect(result['doc-main'].map(a => [a.row, a.firstOnLine])).to.deep.equal([
      [4, true],
      [11, true],
    ])
  })
})

describe('handleLogFiles runaway argument resolution', function () {
  afterEach(function () {
    fetchMock.removeRoutes().clearHistory()
  })

  it('resolves a unique File ended runaway argument line in both errors and all entries', async function () {
    const log = [
      'This is pdfTeX',
      '(./main.tex',
      'Runaway argument?',
      '{bold text \\end {document} ',
      '! File ended while scanning use of \\text@command.',
      '<inserted text> ',
      '                \\par ',
      '<*> main.tex',
      '            ',
      "I suspect you have forgotten a `}',",
      ')',
    ].join('\n')
    fetchMock.get('https://www.test-overleaf.com/output.log', new Response(log))

    const source = [
      '\\documentclass{article}',
      '\\begin{document}',
      'Intro',
      'More',
      '\\textbf{bold text',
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

    expect(result.logEntries.errors[0].line).to.equal(5)
    expect(result.logEntries.all[0].line).to.equal(5)
  })

  it('keeps File ended runaway argument line null when source matches more than once', async function () {
    const log = [
      'This is pdfTeX',
      '(./main.tex',
      'Runaway argument?',
      '{bold text ',
      '! File ended while scanning use of \\text@command.',
      '<inserted text> ',
      '                \\par ',
      '<*> main.tex',
      '            ',
      ')',
    ].join('\n')
    fetchMock.get('https://www.test-overleaf.com/output.log', new Response(log))

    const source = [
      '\\documentclass{article}',
      '\\begin{document}',
      '\\textbf{bold text',
      '\\textbf{bold text',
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

    expect(result.logEntries.errors[0].line).to.equal(null)
    expect(result.logEntries.all[0].line).to.equal(null)
  })
})
