import { expect } from 'chai'
import { readPageSize, toPoints } from '../../frontend/js/page-size'
import { longestWord, textWidth } from '../../frontend/js/text-width'

const size = (preamble: string) =>
  readPageSize(`${preamble}\n\\begin{document}\n\\end{document}`)

describe('the size of the page', function () {
  // as pdfLaTeX gives them: class, width of a line, height of the text
  const known: [string, number, number][] = [
    ['\\documentclass{article}', 345, 550],
    ['\\documentclass[a4paper,11pt]{report}', 360, 596],
    ['\\documentclass[12pt]{book}', 390, 548],
    ['\\documentclass[twocolumn]{article}', 229.5, 550],
    ['\\documentclass[a4paper,twocolumn]{article}', 221, 598],
    ['\\documentclass[conference]{IEEEtran}', 252, 672],
    ['\\documentclass[a4paper]{article}\\usepackage{geometry}', 418, 591],
    [
      '\\documentclass[a4paper]{article}\\usepackage[margin=2cm]{geometry}',
      483.7,
      731,
    ],
    [
      '\\documentclass[a4paper]{article}\\usepackage{geometry}\\geometry{left=3cm,right=2cm}',
      455.3,
      591,
    ],
    ['\\documentclass[a4paper]{scrartcl}', 418, 596],
    ['\\documentclass{iitmandi-thesis}', 441, 703],
  ]
  for (const [preamble, width, height] of known) {
    it(`reads ${preamble}`, function () {
      const page = size(preamble)
      expect(page.columnWidth).to.be.closeTo(width, 5)
      expect(page.textHeight).to.be.closeTo(height, 20)
    })
  }

  it('knows slides and a file without a preamble', function () {
    expect(size('\\documentclass[aspectratio=169]{beamer}')).to.include({
      beamer: true,
      columnWidth: 398.3,
    })
    expect(readPageSize(null)).to.include({ columnWidth: 345, beamer: false })
    expect(
      size('% \\documentclass{beamer}\n\\documentclass{article}').beamer
    ).to.equal(false)
  })

  it('reads lengths', function () {
    expect(toPoints('2.5cm')).to.be.closeTo(71.1, 0.1)
    expect(toPoints('0.5\\linewidth', 300)).to.equal(150)
    expect(toPoints('\\textwidth', 300)).to.equal(300)
    expect(toPoints('1cm+2pt')).to.equal(null)
  })
})

describe('the width of text', function () {
  it('measures words, math and commands', function () {
    expect(textWidth('Density')).to.be.closeTo(3.45, 0.1)
    expect(textWidth('\\textbf{Density}')).to.be.closeTo(3.96, 0.15)
    expect(textWidth('a \\& b')).to.be.closeTo(2.5, 0.1)
    expect(textWidth('a % comment')).to.equal(0.5)
    expect(textWidth('\\makecell{Two lines\\\\here}')).to.equal(
      textWidth('Two lines')
    )
    expect(textWidth('\\includegraphics[width=2cm]{a.png}')).to.be.closeTo(
      5.69,
      0.01
    )
    expect(
      textWidth('x\\footnote{A long note that is not here}')
    ).to.be.lessThan(1.2)
    expect(textWidth('\u0939\u093f\u0928\u094d\u0926\u0940')).to.be.within(
      2,
      3.5
    )
  })
  it('finds the longest word and goes on after broken input', function () {
    expect(longestWord('a longer b')).to.equal(textWidth('longer'))
    expect(textWidth('{{$^')).to.be.a('number')
    expect(longestWord('')).to.equal(0)
  })
})
