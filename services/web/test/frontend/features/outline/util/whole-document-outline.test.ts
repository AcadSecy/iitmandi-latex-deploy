import { expect } from 'chai'
import path from 'path-browserify'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import {
  buildWholeDocumentOutline,
  WholeDocumentOutlineCache,
} from '@/features/outline/util/whole-document-outline'

// A snapshot of the given files that finds included files like the project
// snapshot does: from the root, then from the including file's folder
const fileSnapshot = (files: Record<string, string>) => ({
  locateFile(filePath: string, currentPath = '/') {
    for (const base of ['/', currentPath]) {
      for (const extension of ['', '.tex']) {
        const pathname = path.resolve(base, filePath + extension).substring(1)
        if (pathname in files) {
          return pathname
        }
      }
    }
    return null
  },
  getDocContents: (pathname: string) => files[pathname] ?? null,
})

const thesis = {
  'main.tex': [
    '\\documentclass{book}',
    '\\input{macros}',
    '\\begin{document}',
    '\\input{frontmatter/abstract}',
    '% \\include{chapters/old}',
    '\\include{chapters/introduction}',
    '\\include{chapters/conclusion}',
    '\\appendix',
    '\\include{chapters/appendix}',
    '\\end{document}',
  ].join('\n'),
  'macros.tex': '\\newcommand{\\mysection}[1]{\\section{#1}}\n',
  'frontmatter/abstract.tex': '\\chapter*{Abstract}\nText.\n',
  'chapters/introduction.tex': [
    '\\chapter{Introduction}',
    '\\section{Motivation}',
    '\\input{chapters/figures/plot}',
    '\\section{Outline}',
  ].join('\n'),
  'chapters/figures/plot.tex': '\n\n\\subsection{The plot}\n',
  'chapters/conclusion.tex': '% the end\n\\chapter{Conclusion}\n',
  'chapters/appendix.tex': '\\chapter{Proofs}\n\\input{appendix-loop}\n',
  // found from the including file's folder, and includes its includer
  'chapters/appendix-loop.tex':
    '\\section{Loop}\n\\input{chapters/appendix}\n\\input{chapters/appendix-loop}\n',
  'chapters/old.tex': '\\chapter{Old}\n',
  'unused.tex': '\\chapter{Unused}\n',
}

describe('buildWholeDocumentOutline', function () {
  it('lists the headings of every included file in compile order', function () {
    const items = buildWholeDocumentOutline(fileSnapshot(thesis), 'main.tex')
    expect(items).to.deep.equal([
      {
        level: 3,
        title: 'Abstract',
        line: 1,
        path: 'frontmatter/abstract.tex',
      },
      {
        level: 3,
        title: 'Introduction',
        line: 1,
        path: 'chapters/introduction.tex',
      },
      {
        level: 4,
        title: 'Motivation',
        line: 2,
        path: 'chapters/introduction.tex',
      },
      {
        level: 5,
        title: 'The plot',
        line: 3,
        path: 'chapters/figures/plot.tex',
      },
      {
        level: 4,
        title: 'Outline',
        line: 4,
        path: 'chapters/introduction.tex',
      },
      {
        level: 3,
        title: 'Conclusion',
        line: 2,
        path: 'chapters/conclusion.tex',
      },
      { level: 3, title: 'Proofs', line: 1, path: 'chapters/appendix.tex' },
      { level: 4, title: 'Loop', line: 1, path: 'chapters/appendix-loop.tex' },
    ])
  })

  it('leaves out files that the main file does not reach', function () {
    const titles = buildWholeDocumentOutline(
      fileSnapshot(thesis),
      'main.tex'
    ).map(item => item.title)
    expect(titles).not.to.include('Unused')
    expect(titles).not.to.include('Old')
  })

  it('follows \\subfile and the brace-less \\input', function () {
    const items = buildWholeDocumentOutline(
      fileSnapshot({
        'main.tex': '\\section{A}\n\\subfile{parts/b}\n\\input parts/c\n',
        'parts/b.tex': '\\section{B}\n',
        'parts/c.tex': '\\section{C}\n',
      }),
      'main.tex'
    )
    expect(items.map(item => item.title)).to.deep.equal(['A', 'B', 'C'])
  })

  it('parses only the files that changed', function () {
    const cache: WholeDocumentOutlineCache = new Map()
    const files = { ...thesis }
    buildWholeDocumentOutline(fileSnapshot(files), 'main.tex', cache)
    const introduction = cache.get('chapters/introduction.tex')

    files['chapters/conclusion.tex'] = '\\chapter{Final remarks}\n'
    const items = buildWholeDocumentOutline(
      fileSnapshot(files),
      'main.tex',
      cache
    )

    expect(cache.get('chapters/introduction.tex')).to.equal(introduction)
    expect(items.map(item => item.title)).to.include('Final remarks')
    expect(items.map(item => item.title)).not.to.include('Conclusion')
  })

  it('gives nothing when the main file is missing', function () {
    expect(
      buildWholeDocumentOutline(fileSnapshot({}), 'main.tex')
    ).to.deep.equal([])
  })

  it('drops files from the cache once they are no longer included', function () {
    const cache: WholeDocumentOutlineCache = new Map()
    const files = { ...thesis }
    buildWholeDocumentOutline(fileSnapshot(files), 'main.tex', cache)
    expect(cache.has('chapters/conclusion.tex')).to.equal(true)

    files['main.tex'] =
      '\\documentclass{book}\n\\begin{document}\n\\include{chapters/introduction}\n\\end{document}\n'
    buildWholeDocumentOutline(fileSnapshot(files), 'main.tex', cache)
    expect(cache.has('chapters/conclusion.tex')).to.equal(false)
    expect(cache.has('chapters/introduction.tex')).to.equal(true)
  })

  it('updates headings accurately across incremental edits to the same file', function () {
    const cache: WholeDocumentOutlineCache = new Map()
    const files: Record<string, string> = {
      'main.tex':
        '\\documentclass{article}\n\\begin{document}\n\\section{First}\n' +
        'Prose line.\n'.repeat(200) +
        '\\section{Second}\n\\end{document}\n',
    }
    const read = () =>
      buildWholeDocumentOutline(fileSnapshot(files), 'main.tex', cache).map(
        item => [item.level, item.title, item.line]
      )

    expect(read()).to.deep.equal([
      [4, 'First', 3],
      [4, 'Second', 204],
    ])

    files['main.tex'] = files['main.tex'].replace(
      '\\section{Second}',
      '\\section{Updated}\n\\subsection{Added}'
    )
    expect(read()).to.deep.equal([
      [4, 'First', 3],
      [4, 'Updated', 204],
      [5, 'Added', 205],
    ])

    files['main.tex'] = files['main.tex'].replace('\\section{First}\n', '')
    expect(read()).to.deep.equal([
      [4, 'Updated', 203],
      [5, 'Added', 204],
    ])
  })

  it('matches a fresh parse across randomized edits including Hindi, emoji, empty, and long text', function () {
    const cache: WholeDocumentOutlineCache = new Map()
    let text =
      '\\documentclass{article}\n\\begin{document}\n' +
      '\\section{परिचय}\n' +
      'सामान्य पाठ 😀 और सूत्र $x=1$.\n'.repeat(120) +
      '\\subsection{द्वितीय}\n\\end{document}\n'
    let seed = 0x12345678
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 0x100000000
    }
    const snippets = [
      '',
      'a',
      '\n',
      'शोध हिन्दी ',
      '😁',
      '\\section{नया}\n',
      '\\subsection{उपशीर्षक ' + 'x'.repeat(200) + '}\n',
      '\\section{Empty}\n',
    ]

    for (let step = 0; step < 40; step++) {
      if (step === 20) {
        text = ''
      } else if (step === 21) {
        text =
          '\\documentclass{article}\n\\begin{document}\n\\section{पुनः}\n\\end{document}\n'
      } else {
        const from = Math.floor(nextRand() * (text.length + 1))
        const delLen = Math.floor(
          nextRand() * Math.min(40, text.length - from + 1)
        )
        const insert = snippets[Math.floor(nextRand() * snippets.length)]
        text = text.slice(0, from) + insert + text.slice(from + delLen)
      }
      const files = { 'main.tex': text }
      const snap = fileSnapshot(files)
      const cached = buildWholeDocumentOutline(snap, 'main.tex', cache).map(
        item => [item.level, item.title, item.line]
      )
      const fresh = buildWholeDocumentOutline(snap, 'main.tex').map(item => [
        item.level,
        item.title,
        item.line,
      ])
      expect(cached, `step ${step}`).to.deep.equal(fresh)
    }
  })

  it('skips repeated type checks for irrelevant syntax nodes', function () {
    const doc = [
      '\\documentclass{article}',
      '\\begin{document}',
      '\\section{Intro}',
      'Word one two three and $x+y=z$.\n'.repeat(100),
      '\\end{document}',
    ].join('\n')
    const sampleTree = LaTeXLanguage.parser.parse(doc)
    const proto = Object.getPrototypeOf(sampleTree.topNode.type)
    const origIs = proto.is
    let totalNodes = 0
    sampleTree.iterate({
      enter() {
        totalNodes++
      },
    })
    let isCalls = 0
    proto.is = function (...args: any[]) {
      isCalls++
      return origIs.apply(this, args)
    }
    try {
      const items = buildWholeDocumentOutline(
        fileSnapshot({ 'main.tex': doc }),
        'main.tex'
      )
      expect(items.map(item => item.title)).to.deep.equal(['Intro'])
      // With node types cached in a WeakSet, irrelevant nodes do not repeat type.is checks.
      expect(isCalls).to.be.lessThan(totalNodes / 2)
    } finally {
      proto.is = origIs
    }
  })
})
