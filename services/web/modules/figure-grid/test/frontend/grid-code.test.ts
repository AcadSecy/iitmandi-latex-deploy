import { expect } from 'chai'
import {
  captionCode,
  captionProblem,
  flavourOf,
  Grid,
  gridCode,
  gridLabels,
  gridRows,
  isInSlide,
  LAYOUTS,
  sizeThatFits,
} from '../../frontend/js/grid-code'
import { readPageSize } from '../../../table-fit/frontend/js/page-size'

const ARTICLE = readPageSize(null)
const grid = (ratios: number[], more: Partial<Grid> = {}): Grid => ({
  pictures: ratios.map((ratio, i) => ({
    path: `images/p${i + 1}.png`,
    ratio,
    caption: `Part ${i + 1}`,
  })),
  layout: [ratios.length],
  sizing: 'height',
  size: null,
  caption: 'All parts',
  across: false,
  ...more,
})
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)

describe('widths of the pictures', function () {
  it('fits every layout in the line with room for the gaps', function () {
    for (const [count, layouts] of Object.entries(LAYOUTS)) {
      const ratios = [1.5, 0.66, 1, 2.35, 0.5, 1.33].slice(0, Number(count))
      for (const layout of layouts) {
        expect(sum(layout)).to.equal(Number(count))
        for (const sizing of ['height', 'width'] as const) {
          for (const { widths } of gridRows(grid(ratios, { layout, sizing }))) {
            expect(sum(widths) + 0.03 * (widths.length - 1)).to.be.at.most(1)
            expect(Math.min(...widths)).to.be.greaterThan(0.04)
          }
        }
      }
    }
  })

  it('makes pictures of a row equally high', function () {
    const ratios = [1.5, 0.66, 1]
    const [{ widths }] = gridRows(grid(ratios))
    const heights = widths.map((width, i) => width / ratios[i])
    expect(Math.max(...heights) - Math.min(...heights)).to.be.lessThan(0.003)
    expect(sum(widths)).to.be.closeTo(0.94, 0.003)
  })

  it('keeps equal widths in a shorter row, and a lone picture wide', function () {
    const rows = gridRows(
      grid([1, 1, 1, 1, 1], { layout: [3, 2], sizing: 'width' })
    )
    expect(new Set(rows.flatMap(({ widths }) => widths)).size).to.equal(1)
    expect(rows.map(({ full }) => full)).to.deep.equal([true, false])
    const wide = gridRows(grid([3, 1, 1], { layout: [1, 2], sizing: 'width' }))
    expect(wide[0].widths).to.deep.equal([1])
  })

  it('makes tall figures smaller, so that they fit on the page', function () {
    expect(sizeThatFits(grid([1.5, 1.5]), ARTICLE)).to.equal(100)
    const tall = grid([0.6, 0.6, 0.6], { layout: [1, 1, 1] })
    expect(sizeThatFits(tall, ARTICLE)).to.be.lessThan(50)
  })
})

describe('the code of the figure', function () {
  it('writes subfigure blocks side by side', function () {
    expect(gridCode(grid([1, 1]), ARTICLE, 'subcaption', new Set(['fig:p1'])))
      .to.equal(String.raw`\begin{figure}[htbp]
  \centering
  \begin{subfigure}[t]{0.485\linewidth}
    \centering
    \includegraphics[width=\linewidth]{images/p1.png}
    \caption{Part 1}
    \label{fig:p1-2}
  \end{subfigure}%
  \hfill
  \begin{subfigure}[t]{0.485\linewidth}
    \centering
    \includegraphics[width=\linewidth]{images/p2.png}
    \caption{Part 2}
    \label{fig:p2}
  \end{subfigure}
  \caption{All parts}
  \label{fig:all-parts}
\end{figure}`)
  })

  it('starts each row with an empty line and sizes the pictures', function () {
    const code = gridCode(
      grid([1, 1, 1], { layout: [1, 2], size: 70 }),
      ARTICLE,
      'subcaption',
      new Set()
    )
    expect(code).to.contain('\\end{subfigure}\n\n  \\medskip\n  \\begin{sub')
    expect(code.match(/width=0\.7\\linewidth/g)).to.have.length(3)
  })

  it('writes for subfig and subfigure when the project uses them', function () {
    const two = grid([1, 1])
    two.pictures[0].caption = 'In [a, b]'
    expect(gridCode(two, ARTICLE, 'subfig', new Set())).to.contain(
      String.raw`  \subfloat[{In [a, b]}\label{fig:p1}]{%
    \includegraphics[width=0.485\linewidth]{images/p1.png}}%
  \hfill
  \subfloat[Part 2\label{fig:p2}]{%
    \includegraphics[width=0.485\linewidth]{images/p2.png}}

  \caption{All parts}`
    )
    expect(gridCode(two, ARTICLE, 'subfigure', new Set())).to.contain(
      '\\subfigure[Part 2]{\\label{fig:p2}%'
    )
    const main = (pkg: string) =>
      `\\documentclass{article}\n\\usepackage{${pkg}}\n\\begin{document}\n\\end{document}`
    expect(flavourOf(main('subfig'))).to.equal('subfig')
    expect(flavourOf(main('graphicx,subfigure'))).to.equal('subfigure')
    expect(flavourOf(main('subcaption'))).to.equal('subcaption')
    expect(flavourOf(null)).to.equal('subcaption')
  })

  it('goes over both columns and on slides', function () {
    const both = gridCode(
      grid([1, 1], { across: true }),
      ARTICLE,
      'subcaption',
      new Set()
    )
    expect(both).to.match(/^\\begin\{figure\*\}\[tp\]/)
    expect(both).to.match(/\\end\{figure\*\}$/)
    const beamer = readPageSize(
      '\\documentclass{beamer}\n\\begin{document}\n\\end{document}'
    )
    expect(gridCode(grid([1, 1]), beamer, 'subcaption', new Set())).to.match(
      /^\\begin\{figure\}\n/
    )
  })

  it('escapes captions and keeps math', function () {
    expect(captionCode(' 50% of a_b & $x_1^{2}$  #3 ')).to.equal(
      '50\\% of a\\_b \\& $x_1^{2}$ \\#3'
    )
    expect(captionCode('costs $5')).to.equal('costs \\$5')
    expect(captionCode('हिंदी')).to.equal('हिंदी')
    expect(captionProblem('$x_{1$')).to.equal(true)
    expect(captionProblem('$a \\\\$')).to.equal(false)
    expect(captionProblem('50% {')).to.equal(false)
  })

  it('makes labels that are new, short and plain', function () {
    const { parts, whole } = gridLabels(
      {
        pictures: [
          { path: 'a/Été 2026.png', ratio: 1, caption: '' },
          { path: 'b/Été 2026.png', ratio: 1, caption: '' },
          { path: 'हिंदी.png', ratio: 1, caption: '' },
        ],
        caption:
          'A very long caption that goes on and on for more than one line',
      },
      new Set()
    )
    expect(parts).to.deep.equal([
      'fig:ete-2026',
      'fig:ete-2026-2',
      'fig:part-c',
    ])
    expect(whole).to.equal('fig:a-very-long-caption-that')
  })

  it('sees whether the cursor is in a slide', function () {
    expect(isInSlide('\\begin{frame}{A}\ntext')).to.equal(true)
    expect(isInSlide('\\begin{frame}{A}\\end{frame}\n')).to.equal(false)
    expect(isInSlide('\\frame{\n\\frametitle{A} text')).to.equal(true)
    expect(isInSlide('\\frame{text}\n')).to.equal(false)
    expect(
      isInSlide('\\begin{frame}{A}\\end{frame}\n\\verb|\\begin{frame}|\n')
    ).to.equal(false)
  })

  it('keeps a frame between commented verbatim markers', function () {
    expect(
      isInSlide('% \\begin{verbatim}\n\\begin{frame}{A}\n% \\end{verbatim}\n')
    ).to.equal(true)
  })
})
