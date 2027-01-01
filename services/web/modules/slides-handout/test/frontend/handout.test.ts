import { expect } from 'chai'
import {
  handoutFile,
  isPlainName,
  LAYOUTS,
  pagesFor,
  paperFor,
} from '../../frontend/js/handout'
import {
  deckPaths,
  ratioOf,
  readDeck,
  slideTitles,
} from '../../frontend/js/read-slides'

const OPTIONS = {
  layout: '4',
  grey: true,
  numbers: true,
  frames: true,
} as const

const balance = (text: string) =>
  [...text.replace(/\\[{}]/g, '').replace(/%.*/g, '')].reduce(
    (sum, c) => sum + (c === '{' ? 1 : c === '}' ? -1 : 0),
    0
  )

describe('slides handout: slides with notes on a second screen', function () {
  it('does not print a slide of the sheet before in an empty place', function () {
    const code = handoutFile('talk.tex', 16 / 9, OPTIONS)
    expect(code).to.contain(
      '\\let\\csname pgfpages@p@#1@copy\\endcsname\\relax'
    )
  })
})

describe('slides handout: the paper', function () {
  for (const ratio of [4 / 3, 16 / 9, 1.25, 1.41]) {
    for (const layout of LAYOUTS) {
      it(`has room for ${layout} slides of ${ratio.toFixed(2)}`, function () {
        const paper = paperFor(layout, ratio)
        expect(paper.slides).to.have.length(Number(layout))
        expect([paper.width, paper.height].sort()).to.deep.equal([210, 297])
        for (const [i, a] of paper.slides.entries()) {
          expect(a.width / a.height).to.be.closeTo(ratio, 0.01)
          expect(a.x).to.be.at.least(12)
          expect(a.y).to.be.at.least(12)
          expect(a.x + a.width).to.be.at.most(paper.width - 11.9)
          // free for the number of the page
          expect(a.y + a.height).to.be.at.most(paper.number.y - 5)
          for (const b of paper.slides.slice(i + 1)) {
            const apart = b.x >= a.x + a.width + 5 || b.y >= a.y + a.height + 5
            expect(apart).to.equal(true)
          }
        }
      })
    }
  }

  it('puts the lines for notes beside their slide', function () {
    const { slides, notes } = paperFor('3', 16 / 9)
    expect(notes).to.have.length(3)
    notes.forEach(({ from, to, ys }, i) => {
      expect(from).to.be.greaterThan(slides[i].x + slides[i].width)
      expect(to).to.equal(198)
      expect(ys.length).to.be.at.least(8)
      expect(ys[0]).to.be.greaterThan(slides[i].y)
      if (slides[i + 1]) expect(ys.at(-1)).to.be.lessThan(slides[i + 1].y)
    })
  })

  it('counts the pages', function () {
    expect(pagesFor(12, '4')).to.equal(3)
    expect(pagesFor(13, '4')).to.equal(4)
    expect(pagesFor(0, '6')).to.equal(1)
  })
})

describe('slides handout: the file', function () {
  it('reads the slides, and never holds a copy of them', function () {
    const code = handoutFile('talk.tex', 16 / 9, OPTIONS)
    expect(code).to.include('\\input{talk.tex}')
    expect(code).to.include('{gray}{xcolor}')
    expect(code).to.include('logical pages=5')
    expect(code).to.include('last logical shipout=4')
    expect(code.match(/\\putslide\{\d\}/g)).to.have.length(4)
    expect(balance(code)).to.equal(0)
  })

  it('is taken for a main file, but not for the main file of the project', function () {
    const lines = handoutFile('talk.tex', 1.6, OPTIONS).split('\n')
    expect(lines.some(line => /^[^%]*\\documentclass/.test(line))).to.equal(
      true
    )
    expect(lines.some(line => /^\s*\\documentclass/.test(line))).to.equal(false)
  })

  it('leaves out what is not wanted', function () {
    const code = handoutFile('talk.tex', 1.6, {
      layout: '6',
      grey: false,
      numbers: false,
      frames: false,
    })
    expect(code).not.to.match(/gray|drawsheet|handoutpage|slideframe/)
    expect(code).to.include('logical pages=6')
    expect(balance(code)).to.equal(0)
  })

  it('has short lines, and keeps the engine that the slides ask for', function () {
    for (const layout of LAYOUTS) {
      const code = handoutFile('talk.tex', 4 / 3, { ...OPTIONS, layout })
      expect(balance(code)).to.equal(0)
      for (const line of code.split('\n')) {
        expect(line.length).to.be.at.most(100)
      }
    }
    expect(
      handoutFile('a.tex', 1.3, OPTIONS, 'xelatex').split('\n')[0]
    ).to.equal('% !TEX program = xelatex')
  })

  it('knows names that TeX cannot read', function () {
    expect(isPlainName('my slides_2-b.tex')).to.equal(true)
    expect(isPlainName('50%.tex')).to.equal(false)
    expect(isPlainName('a#b.tex')).to.equal(false)
  })
})

const SLIDES = String.raw`% !TEX program = lualatex
% \documentclass{article}
\documentclass[aspectratio=169,
  xcolor={dvipsnames}]{beamer}
\title{Rain}
\newcommand{\two}[1]{\begin{frame}{#1}\end{frame}}
\begin{document}
\begin{frame}\titlepage\end{frame}
%\begin{frame}{Not there}\end{frame}
\begin{frame}<1->[fragile, label={x}]{Code \& {DNA}}
\begin{verbatim}
\begin{frame}{No}
\end{verbatim}
\end{frame}
\begin{frame}<handout:0>{Backup}\end{frame}
\begin{frame}<beamer>{Screen}\end{frame}
\begin{frame}[plain]
  \frametitle<1>[short]{Long title}
\end{frame}
\frame{\frametitle{Old way} \pause x}
\input{more}
\end{document}
\begin{frame}{After the end}\end{frame}`

describe('slides handout: reading the slides', function () {
  const files = new Map([
    ['talk/main.tex', SLIDES],
    ['talk/more.tex', '\\begin{frame}{More}\\end{frame}'],
    ['report.tex', '\\documentclass{article} about beamer'],
    ['notes.tex', '% \\documentclass{beamer}'],
    ['b.tex', '\\documentclass{beamer}\\begin{document}\\end{document}'],
  ])

  it('finds the files that are slides', function () {
    expect(deckPaths(files)).to.deep.equal(['b.tex', 'talk/main.tex'])
  })

  it('reads the titles, the shape and the engine', async function () {
    const deck = await readDeck(files, 'talk/main.tex')
    expect(deck).to.deep.equal({
      path: 'talk/main.tex',
      ratio: 16 / 9,
      slides: ['', 'Code & DNA', 'Long title', 'Old way', 'More'],
      program: 'lualatex',
    })
    expect(await readDeck(files, 'report.tex')).to.equal(null)
    expect((await readDeck(files, 'b.tex'))!.slides).to.deep.equal([])
  })

  it('does not stop at slides that never end', function () {
    expect(
      slideTitles('\\begin{frame}{A} \\frame \\begin{frame')
    ).to.deep.equal(['A'])
  })

  it('knows the shapes of beamer', function () {
    expect(ratioOf('')).to.equal(4 / 3)
    expect(ratioOf('11pt, aspectratio=1610')).to.equal(1.6)
    expect(ratioOf('aspectratio=43')).to.equal(4 / 3)
    expect(ratioOf('aspectratio=54')).to.equal(1.25)
    expect(ratioOf('aspectratio=141')).to.equal(1.41)
    expect(ratioOf('aspectratio=149')).to.be.closeTo(14 / 9, 0.001)
  })
})
