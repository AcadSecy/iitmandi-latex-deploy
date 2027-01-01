import { expect } from 'chai'
import { readText } from '../../../submit-check/frontend/js/document-text'
import { checkSlides, wordsOn } from '../../frontend/js/check-slides'

const words = (count: number) =>
  Array.from({ length: count }, (_, i) => `word${i}`).join(' ')

const read = async (
  body: string,
  more: Record<string, string> = {},
  head = ''
) =>
  (await readText(
    new Map([
      [
        'main.tex',
        `\\documentclass{beamer}\n${head}\n\\begin{document}\n${body}\n\\end{document}\n`,
      ],
      ...Object.entries(more),
    ]),
    'main.tex'
  ))!
const kinds = async (body: string, head = '') =>
  checkSlides(await read(body, {}, head)).map(({ findings }) =>
    findings.map(({ kind }) => kind)
  )

describe('slide layouts: the check', function () {
  it('finds nothing on good slides', async function () {
    expect(
      await kinds(
        [
          '\\begin{frame}\\titlepage\\end{frame}',
          '\\begin{frame}{Why}\\begin{itemize}\\item a\\item b\\end{itemize}\\end{frame}',
          '\\begin{frame}[plain]Big words\\end{frame}',
          '\\begin{frame}\\frametitle{Yes} $x$\\end{frame}',
          '\\begin{frame}\\includegraphics[width=\\textwidth]{a}\\end{frame}',
          '\\frame{\\tableofcontents}',
        ].join('\n')
      )
    ).to.deep.equal([[], [], [], [], [], []])
  })

  it('finds what makes slides hard to read', async function () {
    expect(
      await kinds(
        [
          `\\begin{frame}{A}${words(70)}\\end{frame}`,
          `\\begin{frame}{B}${'\\item x\n'.repeat(9)}\\end{frame}`,
          '\\begin{frame}{C}{\\tiny x}\\includegraphics{a}\\end{frame}',
          '\\begin{frame}some words\\end{frame}',
          `\\begin{frame}[fragile]{D}\n\\begin{verbatim}\n${'x\n'.repeat(20)}\\end{verbatim}\n\\end{frame}`,
          `\\begin{frame}[allowframebreaks]{E}${words(200)}\\end{frame}`,
        ].join('\n')
      )
    ).to.deep.equal([
      ['words'],
      ['items'],
      ['tiny', 'picture'],
      ['title'],
      ['code'],
      [],
    ])
  })

  it('does not look at comments, and knows a usual size', async function () {
    expect(
      await kinds(
        '% \\begin{frame}x\\end{frame}\n\\begin{frame}{A}\\includegraphics{a}\\end{frame}',
        '\\setkeys{Gin}{width=0.8\\linewidth}'
      )
    ).to.deep.equal([[]])
  })

  it('counts the words that are read', function () {
    expect(
      wordsOn(
        "\\begin{itemize}\\item<2-> Don't use $x + y$ \\textbf{big words}\\note{not this}\\end{itemize}"
      )
    ).to.equal(4)
    expect(wordsOn('\\includegraphics[width=3cm]{my/file} ok')).to.equal(1)
    expect(wordsOn('भारत की राजधानी')).to.equal(3)
  })

  it('finds the slide of a page that is too high, in its own file', async function () {
    const document = await read(
      '\\input{part}\n\\begin{frame}{Two}\\end{frame}',
      {
        'part.tex': '\n\\begin{frame}{One}\n  Text\n\\end{frame}\n',
      }
    )
    const slides = checkSlides(document, [
      { points: 41, place: { path: 'part.tex', line: 4 } },
      { points: 99, place: { path: 'other.tex', line: 4 } },
      { points: 99, place: null },
    ])
    expect(slides.map(({ title }) => title)).to.deep.equal(['One', 'Two'])
    expect(slides[0].findings).to.deep.equal([
      { kind: 'overflow', place: { path: 'part.tex', line: 2 }, count: 3 },
    ])
    expect(slides[1].findings).to.deep.equal([])
  })

  it('is quick with many slides', async function () {
    const document = await read(
      `\\begin{frame}{A}\\begin{itemize}\\item ${words(40)}\\end{itemize}\\end{frame}\n`.repeat(
        600
      )
    )
    const start = performance.now()
    expect(checkSlides(document)).to.have.length(600)
    expect(performance.now() - start).to.be.below(1500)
  })
})
