import { expect } from 'chai'
import { listCode, shapeOf, textLatex } from '../../frontend/js/make-lists'

describe('the lists as LaTeX', function () {
  it('fits the class of the document', function () {
    const shape = (head: string) => shapeOf(`% \\documentclass{book}\n${head}`)
    expect(shape('\\documentclass{article}')).to.deep.equal({
      heading: 'section',
      canBreak: true,
    })
    expect(shape('\\documentclass[12pt]{iitmandi-thesis}').heading).to.equal(
      'chapter'
    )
    expect(shape('\\documentclass{beamer}')).to.deep.equal({
      heading: null,
      canBreak: false,
    })
    expect(
      shape('\\documentclass[a4paper,twocolumn]{article}').canBreak
    ).to.equal(false)
    expect(shape('\\documentclass{IEEEtran}').canBreak).to.equal(false)
  })

  it('escapes words and keeps formulas', function () {
    expect(textLatex('50% of R&D_1 #2')).to.equal('50\\% of R\\&D\\_1 \\#2')
    expect(textLatex('mass at $t_0$')).to.equal('mass at $t_0$')
    expect(textLatex('costs $5')).to.equal('costs \\$5')
    expect(textLatex('a $x{$ b')).to.equal('a \\$x\\{\\$ b')
  })

  it('writes the abbreviations', function () {
    const { code, needs } = listCode(
      'abbreviations',
      [
        { short: 'MRI', meaning: 'magnetic resonance imaging' },
        { short: 'R&D', meaning: 'research & development' },
      ],
      { heading: 'section', canBreak: true }
    )
    expect(code).to.equal(`\\section*{List of abbreviations}
\\addcontentsline{toc}{section}{List of abbreviations}

\\noindent
\\begin{tabular}{@{}ll@{}}
  MRI & Magnetic resonance imaging \\\\
  R\\&D & Research \\& development \\\\
\\end{tabular}`)
    expect(needs.packages).to.deep.equal([])
  })

  it('writes the symbols with their units', function () {
    const { code, needs } = listCode(
      'symbols',
      [
        { short: 'v', meaning: 'speed', unit: 'm/s' },
        { short: '\\rho_a', meaning: 'density of air', unit: 'kg m^-3' },
        { short: 'n', meaning: 'number of cars', unit: '' },
      ],
      { heading: null, canBreak: false }
    )
    expect(code).to.equal(`\\noindent
\\begin{tabular}{@{}lll@{}}
  \\toprule
  Symbol & Meaning & Unit \\\\
  \\midrule
  $v$ & Speed & m/s \\\\
  $\\rho_a$ & Density of air & $\\mathrm{kg\\,m^{-3}}$ \\\\
  $n$ & Number of cars & \\\\
  \\bottomrule
\\end{tabular}`)
    expect(needs.packages).to.deep.equal([{ name: 'booktabs' }])
  })

  it('goes on over several pages when it is long', function () {
    const rows = Array.from({ length: 40 }, (_, i) => ({
      short: `A${i}`,
      meaning: 'many words '.repeat(6),
    }))
    const shape = { heading: 'section' as const, canBreak: true }
    const { code, needs } = listCode('abbreviations', rows, shape)
    expect(code).to.include('\\begin{longtable}[l]{@{}lp{0.75\\linewidth}@{}}')
    expect(needs.packages).to.deep.equal([{ name: 'longtable' }])
    expect(
      listCode('abbreviations', rows, { ...shape, canBreak: false }).code
    ).to.include('\\begin{tabular}')
  })
})
