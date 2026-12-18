import { expect } from 'chai'
import path from 'path-browserify'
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
})
