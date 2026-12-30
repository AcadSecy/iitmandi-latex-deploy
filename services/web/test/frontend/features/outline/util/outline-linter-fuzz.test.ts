import { expect } from 'chai'
import { buildWholeDocumentOutline } from '@/features/outline/util/whole-document-outline'
import LintWorker from '@/features/source-editor/languages/latex/linter/latex-linter.worker'

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const TOKENS = [
  '{',
  '}',
  '\\textbf{',
  '\\section{Hello 😀}',
  '\\subsection{क्ष\u200Dत्र}',
  '\\paragraph{مرحبا}',
  '\\begin{itemize}',
  '\\end{itemize}',
  '\\input{a.tex}',
  '\n',
  '\r\n',
  '\r',
  '\u2028',
  '\\',
  '% comment\n',
  'word ',
]

describe('outline and linter random nesting', function () {
  this.timeout(3000)

  it('handles CRLF/CR line endings in whole-document outline and deep nesting in linter', function () {
    const rng = mulberry32(88888)
    const linter = new LintWorker()
    for (let i = 0; i < 200; i++) {
      const count = 5 + Math.floor(rng() * 25)
      let doc = ''
      for (let j = 0; j < count; j++) {
        doc += TOKENS[Math.floor(rng() * TOKENS.length)]
      }
      buildWholeDocumentOutline(
        {
          getDocContents: p =>
            p === 'main.tex' ? doc : '\\section{A}\r\n\\input{main.tex}',
          locateFile: p => (p === 'main.tex' || p === 'a.tex' ? p : null),
        },
        'main.tex'
      )
      linter.Parse(doc)
    }

    const items = buildWholeDocumentOutline(
      {
        getDocContents: () => '\\section{A}\r\n\\subsection{B}\r\\section{C}\n',
        locateFile: p => p,
      },
      'main.tex'
    )
    expect(items.map(item => [item.title, item.line])).to.deep.equal([
      ['A', 1],
      ['B', 2],
      ['C', 3],
    ])

    expect(() =>
      linter.Parse('\\textbf{'.repeat(10_000) + 'hello')
    ).not.to.throw()
  })
})
