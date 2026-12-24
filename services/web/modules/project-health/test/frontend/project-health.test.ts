import { expect } from 'chai'
import fs from 'fs'
import path from 'path'
import BibLogParser from '@/ide/log-parser/bib-log-parser'
import {
  analyseCompileLog,
  compileWroteLog,
  MAX_LOG_SIZE,
  problemCount,
  projectPathCandidates,
} from '../../frontend/js/project-health'

// Logs of doc/testing/fixtures/project-health-49, compiled with the
// platform's TeX Live 2026 image and latexmk options (LatexRunner.js):
// bibtex.* is main.tex (natbib and BibTeX, 130 pages), biber.* is
// main-biblatex.tex (biblatex and Biber), chapter-only.log is main.tex
// compiled with "Compile one chapter" for chapters/introduction after a full
// compile, chapter-first-compile.log the same on a project never compiled
// before. subfolder-main.log is thesis/main.tex, which inputs
// chapters/one.tex and ../shared/defs.tex, each referring to a missing label.
const fixture = (name: string) =>
  fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8')

// the fixture project's files, as the file tree would resolve them
const PROJECT_FILES = new Set([
  'main.tex',
  'main-biblatex.tex',
  'chapters/introduction.tex',
  'chapters/methods.tex',
  'chapters/results.tex',
  'sections/background.tex',
  'sections/deep/detail.tex',
  'refs/primary.bib',
  'refs/secondary.bib',
])
const resolveFile = (file: string) => (PROJECT_FILES.has(file) ? file : null)

// as handleLogFiles does for each .blg file
const bibEntries = (blg: string) => {
  const { errors, warnings } = new BibLogParser(blg, { maxErrors: 100 }).parse()
  return [...errors, ...warnings]
}

const at = (file: string, line: number | null) => ({
  file,
  line,
  projectPath: file,
})

describe('analyseCompileLog', function () {
  describe('a nested multi-file project with two .bib files', function () {
    it('reports each problem BibTeX and LaTeX logged, with its source locations', function () {
      const health = analyseCompileLog({
        rawLog: fixture('bibtex.log'),
        bibEntries: bibEntries(fixture('bibtex.blg')),
        resolveFile,
      })

      expect(health.citations).to.deep.equal([
        {
          key: 'missing2020',
          occurrences: [
            at('sections/background.tex', 3),
            at('chapters/results.tex', 2),
          ],
          notInDatabase: true,
        },
      ])
      expect(health.references).to.deep.equal([
        {
          key: 'sec:nowhere',
          occurrences: [at('sections/deep/detail.tex', 4)],
        },
        { key: 'tab:summary', occurrences: [at('chapters/results.tex', 3)] },
      ])
      expect(health.labels).to.deep.equal([{ key: 'sec:overview' }])
      expect(health.bibKeys).to.deep.equal([
        {
          key: 'shared2019',
          repeats: [at('refs/secondary.bib', 9)],
          inBibliography: false,
        },
      ])
      expect(health.limits).to.deep.equal([])
      expect(problemCount(health)).to.equal(5)
    })

    it('does not report valid citations or labels made by a custom macro', function () {
      const health = analyseCompileLog({
        rawLog: fixture('bibtex.log'),
        bibEntries: bibEntries(fixture('bibtex.blg')),
        resolveFile,
      })
      const keys = [
        ...health.citations,
        ...health.references,
        ...health.labels,
        ...health.bibKeys,
      ].map(item => item.key)
      // \figlabel{pipeline} defines fig:pipeline; both .bib files are read
      for (const valid of [
        'fig:pipeline',
        'chap:introduction',
        'sec:background',
        'knuth1984',
        'lamport1994',
      ]) {
        expect(keys).not.to.include(valid)
      }
    })

    it('reads biblatex and Biber logs the same way', function () {
      const health = analyseCompileLog({
        rawLog: fixture('biber.log'),
        bibEntries: bibEntries(fixture('biber.blg')),
        resolveFile,
      })

      // biblatex quotes the key 'like this'
      expect(health.citations).to.deep.equal([
        {
          key: 'missing2020',
          occurrences: [
            at('sections/background.tex', 3),
            at('chapters/results.tex', 2),
          ],
          notInDatabase: true,
        },
      ])
      expect(health.references.map(item => item.key)).to.deep.equal([
        'sec:nowhere',
        'tab:summary',
      ])
      expect(health.labels).to.deep.equal([{ key: 'sec:overview' }])
      // Biber names the file of the skipped entry, not its line
      expect(health.bibKeys).to.deep.equal([
        {
          key: 'shared2019',
          repeats: [at('refs/secondary.bib', null)],
          inBibliography: false,
        },
      ])
      expect(health.limits).to.deep.equal([])
    })
  })

  describe('duplicates', function () {
    it('keeps duplicate BibTeX keys apart from duplicate LaTeX labels of the same name', function () {
      const health = analyseCompileLog({
        rawLog: [
          'This is pdfTeX',
          '(./main.tex',
          '(./output.aux',
          '',
          "LaTeX Warning: Label `knuth1984' multiply defined.",
          '',
          ')',
          ')',
        ].join('\n'),
        bibEntries: [
          {
            message: 'Repeated entry\n : @book{knuth1984\n :          ,',
            file: 'refs/primary.bib',
            line: '20',
          },
        ],
        resolveFile,
      })
      expect(health.labels).to.deep.equal([{ key: 'knuth1984' }])
      expect(health.bibKeys).to.deep.equal([
        {
          key: 'knuth1984',
          repeats: [at('refs/primary.bib', 20)],
          inBibliography: false,
        },
      ])
    })

    it('never takes the .aux file a duplicate label is reported in for its location', function () {
      // LaTeX reports sec:overview while reading chapters/methods.aux
      const log = fixture('bibtex.log')
      expect(log).to.match(
        /\(\.\/chapters\/methods\.aux\n\nLaTeX Warning: Label `sec:overview' multiply defined\./
      )
      const health = analyseCompileLog({ rawLog: log, resolveFile })
      expect(health.labels).to.deep.equal([{ key: 'sec:overview' }])
    })

    it('lists a key cited twice on one line once, and twice on different lines twice', function () {
      const health = analyseCompileLog({
        rawLog: [
          'This is pdfTeX',
          '(./main.tex',
          "LaTeX Warning: Citation `a' on page 1 undefined on input line 5.",
          '',
          "LaTeX Warning: Citation `a' on page 1 undefined on input line 5.",
          '',
          "LaTeX Warning: Citation `a' on page 2 undefined on input line 9.",
          '',
          ')',
        ].join('\n'),
        resolveFile,
      })
      expect(health.citations[0].occurrences).to.deep.equal([
        at('main.tex', 5),
        at('main.tex', 9),
      ])
    })

    it('reports bibliography items natbib found twice', function () {
      const health = analyseCompileLog({
        rawLog: [
          'This is pdfTeX',
          '(./main.tex (./output.bbl',
          '',
          "Package natbib Warning: Citation `rao2019' multiply defined.",
          '',
          '))',
        ].join('\n'),
        resolveFile,
      })
      expect(health.bibKeys).to.deep.equal([
        { key: 'rao2019', repeats: [], inBibliography: true },
      ])
      expect(health.labels).to.deep.equal([])
    })
  })

  describe('locations', function () {
    it('names a file that is not in the project without linking it', function () {
      const health = analyseCompileLog({
        rawLog: [
          'This is pdfTeX',
          '(./main.tex (./generated/table.tex',
          "LaTeX Warning: Reference `tab:x' on page 1 undefined on input line 2.",
          '',
          '))',
        ].join('\n'),
        resolveFile,
      })
      expect(health.references[0].occurrences).to.deep.equal([
        { file: 'generated/table.tex', line: 2, projectPath: null },
      ])
    })

    it('gives no location when the log names none', function () {
      const health = analyseCompileLog({
        rawLog: 'This is pdfTeX\n(./main.tex)\n',
        bibEntries: [
          { message: 'I didn\'t find a database entry for "nocited"' },
        ],
        resolveFile,
      })
      expect(health.citations).to.deep.equal([
        { key: 'nocited', occurrences: [], notInDatabase: true },
      ])
    })

    it('reads a missing key that holds an apostrophe', function () {
      const health = analyseCompileLog({
        rawLog: [
          'This is pdfTeX',
          '(./main.tex',
          "LaTeX Warning: Citation `o'brien' on page 1 undefined on input line 3.",
          '',
          ')',
        ].join('\n'),
        bibEntries: [
          { message: 'I didn\'t find a database entry for "o\'brien"' },
          {
            message:
              "I didn't find a database entry for 'd'arc1431' (section 0)",
          },
          {
            message:
              "I didn't find a database entry for 'o'connor' (section 'main')",
          },
          {
            message: 'I didn\'t find a database entry for "other" -- "note"',
          },
        ],
        resolveFile,
      })
      expect(
        health.citations.map(({ key, notInDatabase }) => [key, notInDatabase])
      ).to.have.deep.members([
        ["o'brien", true],
        ["d'arc1431", true],
        ["o'connor", true],
      ])
    })

    it('resolves paths relative to the main document folder', function () {
      const health = analyseCompileLog({
        rawLog: [
          'This is pdfTeX',
          '(/compile/thesis/main.tex (./chapters/one.tex',
          "LaTeX Warning: Reference `x' on page 1 undefined on input line 7.",
          '',
          '))',
        ].join('\n'),
        resolveFile: file =>
          file === 'chapters/one.tex' ? 'thesis/chapters/one.tex' : null,
      })
      expect(health.references[0].occurrences).to.deep.equal([
        {
          file: 'chapters/one.tex',
          line: 7,
          projectPath: 'thesis/chapters/one.tex',
        },
      ])
    })

    it('resolves a path that steps out of the main document folder', function () {
      const files = new Set([
        'thesis/main.tex',
        'thesis/chapters/one.tex',
        'shared/defs.tex',
      ])
      const health = analyseCompileLog({
        rawLog: fixture('subfolder-main.log'),
        resolveFile: file =>
          projectPathCandidates('thesis', file).find(path => files.has(path)) ??
          null,
      })
      expect(health.references).to.deep.equal([
        {
          key: 'sec:one',
          occurrences: [
            {
              file: 'chapters/one.tex',
              line: 2,
              projectPath: 'thesis/chapters/one.tex',
            },
          ],
        },
        {
          key: 'tab:shared',
          occurrences: [
            {
              file: '../shared/defs.tex',
              line: 2,
              projectPath: 'shared/defs.tex',
            },
          ],
        },
      ])
    })

    it('lists the project paths a log path may be', function () {
      expect(projectPathCandidates('', 'chapters/one.tex')).to.deep.equal([
        'chapters/one.tex',
      ])
      expect(projectPathCandidates('thesis', 'chapters/one.tex')).to.deep.equal(
        ['thesis/chapters/one.tex', 'chapters/one.tex']
      )
      expect(
        projectPathCandidates('thesis', '../shared/defs.tex')
      ).to.deep.equal(['shared/defs.tex'])
      expect(projectPathCandidates('a/b', './../c/../d.tex')).to.deep.equal([
        'a/d.tex',
      ])
      // outside the project, or not a project path at all
      expect(projectPathCandidates('', '../defs.tex')).to.deep.equal([])
      expect(
        projectPathCandidates(
          'thesis',
          '/usr/local/texlive/2026/texmf-dist/tex/latex/base/report.cls'
        )
      ).to.deep.equal([])
    })
  })

  describe('what the log does not cover', function () {
    it('lists the chapters a chapter compile left out', function () {
      const health = analyseCompileLog({
        rawLog: fixture('chapter-only.log'),
        bibEntries: bibEntries(fixture('bibtex.blg')),
        includeOnly: 'chapters/introduction',
        resolveFile,
      })
      expect(health.limits).to.deep.equal([
        {
          type: 'not-typeset',
          files: ['chapters/methods.tex', 'chapters/results.tex'],
          chapter: 'chapters/introduction',
        },
      ])
      // only what the introduction typeset
      expect(health.citations[0].occurrences).to.deep.equal([
        at('sections/background.tex', 3),
      ])
      expect(health.references.map(item => item.key)).to.deep.equal([
        'sec:nowhere',
      ])
    })

    it('finds parts left out by \\includeonly in the preamble', function () {
      const health = analyseCompileLog({
        rawLog: fixture('chapter-only.log'),
        resolveFile,
      })
      expect(health.limits).to.deep.equal([
        {
          type: 'not-typeset',
          files: ['chapters/methods.tex', 'chapters/results.tex'],
          chapter: null,
        },
      ])
    })

    it('finds parts left out before they were ever compiled', function () {
      // LaTeX logs "No file chapters/methods.aux." for these
      for (const includeOnly of [undefined, 'chapters/introduction']) {
        const health = analyseCompileLog({
          rawLog: fixture('chapter-first-compile.log'),
          includeOnly,
          resolveFile,
        })
        expect(health.limits).to.deep.equal([
          {
            type: 'not-typeset',
            files: ['chapters/methods.tex', 'chapters/results.tex'],
            chapter: includeOnly ?? null,
          },
        ])
      }
    })

    it('lists each left-out part once when the main document is in a folder', function () {
      // the log reads each .aux file twice
      const health = analyseCompileLog({
        rawLog: fixture('chapter-only.log'),
        resolveFile: file =>
          PROJECT_FILES.has(file) ? `thesis/${file}` : null,
      })
      expect(health.limits).to.deep.equal([
        {
          type: 'not-typeset',
          files: ['thesis/chapters/methods.tex', 'thesis/chapters/results.tex'],
          chapter: null,
        },
      ])
    })

    it('does not certify a project when there is no log', function () {
      for (const rawLog of ['', null]) {
        const health = analyseCompileLog({ rawLog, resolveFile })
        expect(health.limits).to.deep.equal([{ type: 'log-unreadable' }])
      }
    })

    it('hides citations and references from a compile that stopped at the first error', function () {
      const health = analyseCompileLog({
        rawLog: fixture('bibtex.log'),
        bibEntries: bibEntries(fixture('bibtex.blg')),
        stoppedOnFirstError: true,
        resolveFile,
      })
      expect(health.citations).to.deep.equal([])
      expect(health.references).to.deep.equal([])
      expect(health.labels).to.have.length(1)
      expect(health.limits).to.deep.equal([{ type: 'stopped-on-first-error' }])
    })

    it('marks results from stopped, failed and refused compiles', function () {
      const limitFor = (error: string) =>
        analyseCompileLog({ rawLog: fixture('bibtex.log'), error, resolveFile })
          .limits
      expect(limitFor('timedout')).to.deep.equal([{ type: 'compile-stopped' }])
      expect(limitFor('terminated')).to.deep.equal([
        { type: 'compile-stopped' },
      ])
      expect(limitFor('failure')).to.deep.equal([{ type: 'compile-failed' }])
      expect(limitFor('too-recently-compiled')).to.deep.equal([
        { type: 'no-new-log', error: 'too-recently-compiled' },
      ])
    })

    it('knows which compile errors come with a log', function () {
      for (const error of [undefined, 'timedout', 'terminated', 'failure']) {
        expect(compileWroteLog(error), String(error)).to.equal(true)
      }
      // the request failed before the server answered, or was refused
      for (const error of ['error', 'rate-limited', 'too-recently-compiled']) {
        expect(compileWroteLog(error), error).to.equal(false)
      }
    })

    it('marks a log whose last pass asked for another run', function () {
      const health = analyseCompileLog({
        rawLog: [
          'This is pdfTeX',
          '(./main.tex',
          'LaTeX Warning: Label(s) may have changed. Rerun to get cross-references right.',
          '',
          ')',
        ].join('\n'),
        resolveFile,
      })
      expect(health.limits).to.deep.equal([{ type: 'rerun-requested' }])
    })

    it('says so when the log reports problems without naming them', function () {
      const health = analyseCompileLog({
        rawLog: [
          'This is pdfTeX',
          '(./main.tex',
          'LaTeX Warning: There were undefined references.',
          '',
          'LaTeX Warning: There were multiply-defined labels.',
          '',
          ')',
        ].join('\n'),
        resolveFile,
      })
      expect(health.limits).to.deep.equal([
        { type: 'unnamed-undefined' },
        { type: 'unnamed-multiply-defined' },
      ])
    })

    it('marks a log longer than the part the editor fetches', function () {
      const log = fixture('bibtex.log')
      const long = log + ' '.repeat(MAX_LOG_SIZE)
      const health = analyseCompileLog({ rawLog: long, resolveFile })
      expect(health.limits).to.deep.include({ type: 'log-truncated' })
    })
  })

  describe('size', function () {
    it('reads a 1 MiB log of a long project quickly', function () {
      // the 130-page log's chapters, repeated up to the 1 MiB the editor reads
      const log = fixture('bibtex.log')
      const start = log.indexOf('(./chapters/introduction.tex')
      const end = log.indexOf('(./chapters/results.tex')
      const body = log.slice(start, end)
      const head = log.slice(0, start)
      const tail = log.slice(end)
      const copies = Math.floor(
        (MAX_LOG_SIZE - head.length - tail.length) / body.length
      )
      const longLog = head + body.repeat(copies) + tail
      expect(longLog.length).to.be.within(
        MAX_LOG_SIZE - body.length,
        MAX_LOG_SIZE
      )

      const t0 = performance.now()
      const health = analyseCompileLog({
        rawLog: longLog,
        bibEntries: bibEntries(fixture('bibtex.blg')),
        resolveFile,
      })
      const elapsed = performance.now() - t0

      // every copy of the chapters reports the same two locations
      expect(health.citations[0].occurrences).to.have.length(2)
      expect(health.references).to.have.length(2)
      // eslint-disable-next-line no-console
      console.log(
        `      analysed ${(longLog.length / 1024).toFixed(0)} KiB of log in ${elapsed.toFixed(0)} ms`
      )
      expect(elapsed).to.be.below(1000)
    })
  })
})
