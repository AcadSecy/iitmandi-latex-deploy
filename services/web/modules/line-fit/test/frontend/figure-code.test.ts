import { expect } from 'chai'
import { Fit, fitLine, Model } from '../../frontend/js/fit'
import {
  codeNeeds,
  FigureInput,
  figureCode,
  freeLabel,
  labelLatex,
  labelName,
  lineFormula,
  needsVersion,
  resultsLatex,
  resultsTable,
  resultUnits,
} from '../../frontend/js/figure-code'
import { labelParts } from '../../frontend/js/label-parts'
import type { CleanReading } from '../../frontend/js/table-reading'
import {
  commonExponent,
  linearTicks,
  logTicks,
  tickText,
} from '../../frontend/js/ticks'
import { preambleChanges } from '../../../editor-toolbox/frontend/js/preamble-needs'

const readingsOf = (
  x: string[],
  y: string[],
  ey?: string[],
  ex?: string[]
): CleanReading[] =>
  x.map((value, row) => ({
    row,
    x: value,
    y: y[row],
    ex: ex?.[row] ?? null,
    ey: ey?.[row] ?? null,
  }))

function fitOf(readings: CleanReading[], model: Model): Fit {
  const result = fitLine(
    readings.map(({ x, y, ex, ey }) => ({
      x: Number(x),
      y: Number(y),
      ex: ex === null ? null : Number(ex),
      ey: ey === null ? null : Number(ey),
    })),
    model
  )
  if ('problem' in result) throw new Error(result.problem.kind)
  return result.fit
}

const codeOf = (
  readings: CleanReading[],
  model: Model,
  more: Partial<FigureInput> = {}
) =>
  figureCode({
    readings,
    fit: fitOf(readings, model),
    xlabel: 'Time (s)',
    ylabel: 'Speed (m/s)',
    legend: { points: 'Readings', line: 'Best line' },
    residuals: null,
    logAxes: false,
    toZero: false,
    caption: 'Speed against time',
    label: 'fig:line-fit',
    setsVersion: false,
    ...more,
  })

const X = ['1.0', '2.0', '3.0', '4.0']
const Y = ['2.10', '3.90', '6.20', '7.90']

describe('line fit: LaTeX of the figure', function () {
  it('writes a figure that a student can read', function () {
    expect(codeOf(readingsOf(X, Y, ['0.1', '0.1', '0.2', '0.2']), 'line')).to
      .equal(`\\begin{figure}[htbp]
    \\centering
    \\pgfplotstableread[row sep=\\\\]{
        x    y     dy  \\\\
        1.0  2.10  0.1 \\\\
        2.0  3.90  0.1 \\\\
        3.0  6.20  0.2 \\\\
        4.0  7.90  0.2 \\\\
    }\\readings
    \\begin{tikzpicture}
        \\begin{axis}[
            xlabel={Time (s)},
            ylabel={Speed (m/s)},
            legend pos=north west,
        ]
            \\addplot[only marks, mark=*, mark size=1.6pt, blue,
                error bars/.cd, y dir=both, y explicit]
                table[x=x, y=y, y error=dy] {\\readings};
            \\addlegendentry{Readings}
            \\addplot[red, thick, domain=1:4, samples=2]
                {1.95618*x + 0.0932584};
            \\addlegendentry{Best line}
        \\end{axis}
    \\end{tikzpicture}
    \\caption{Speed against time}
    \\label{fig:line-fit}
\\end{figure}`)
  })

  it('leaves out what is not wanted', function () {
    const code = codeOf(readingsOf(X, Y), 'line', {
      legend: null,
      caption: ' ',
      xlabel: '',
    })
    for (const part of [
      'legend',
      'caption',
      'label{',
      'xlabel',
      'error bars',
      'pgfplotsset',
    ]) {
      expect(code).to.not.contain(part)
    }
    expect(codeOf(readingsOf(X, Y), 'line', { setsVersion: true })).to.contain(
      '\\pgfplotsset{compat=1.18}'
    )
  })

  it('adds the residuals with the same x range', function () {
    const code = codeOf(readingsOf(X, Y), 'line', {
      residuals: 'Residual (m/s)',
      toZero: true,
    })
    expect(code.match(/xmin=-0\.32, xmax=4\.32/g)).to.have.length(2)
    expect(code).to.contain('1.0  2.10  0.03  \\\\')
    expect(code).to.contain('table[x=x, y=r]')
    expect(code).to.contain('domain=0:4')
    expect(code.match(/xlabel=/g)).to.have.length(1)
    expect(code.match(/\\begin\{axis\}/g)).to.have.length(2)
  })

  it('draws curves and logarithmic axes', function () {
    const decay = readingsOf(
      ['0', '1', '2', '3'],
      ['10.2', '7.1', '5.3', '3.7']
    )
    const curve = codeOf(decay, 'exponential')
    expect(curve).to.contain('samples=60')
    expect(curve).to.match(/\{10\.\d+\*exp\(-0\.3\d+\*x\)\};/)
    expect(curve).to.contain('legend pos=north east')
    const straight = codeOf(decay, 'exponential', { logAxes: true })
    expect(straight).to.contain('\\begin{semilogyaxis}')
    expect(straight).to.contain('ytick={')
    expect(straight).to.contain('samples=2')
    const power = codeOf(
      readingsOf(['1', '10', '100'], ['3', '30.5', '299']),
      'power',
      { logAxes: true }
    )
    expect(power).to.contain('\\begin{loglogaxis}')
    expect(power).to.contain('xtick={1, 2, 5, 10, 20, 50, 100}')
    // a line has no logarithmic axes
    expect(codeOf(readingsOf(X, Y), 'line', { logAxes: true })).to.contain(
      '\\begin{axis}'
    )
  })

  it('counts from the first reading when large numbers would cancel', function () {
    const years = readingsOf(
      ['2001', '2002', '2003', '2004'],
      ['10.1', '12', '13.9', '16.1']
    )
    const fit = fitOf(years, 'line')
    expect(lineFormula(fit, [2001, 2004])).to.equal('1.99*(x - 2001) + 10.04')
    // the years are not written as 2,001
    expect(codeOf(years, 'line')).to.contain(
      'tick label style={/pgf/number format/.cd, 1000 sep={}, /tikz/.cd}'
    )
    expect(
      lineFormula(
        { ...fit, model: 'exponential', slope: 0.5, intercept: 1e-300 },
        [1400, 1404]
      )
    ).to.match(/^10142\.3\*exp\(0\.5\*\(x - 1400\)\)$/)
  })

  it('writes signs and powers that TeX can read', function () {
    const fit = fitOf(readingsOf(X, Y), 'line')
    const line = (slope: number, intercept: number, model: Model = 'line') =>
      lineFormula({ ...fit, model, slope, intercept }, [1, 4])
    expect(line(-2, -3)).to.equal('-2*x - 3')
    expect(line(1.6e-19, 2e-20)).to.equal('1.6e-19*x + 2e-20')
    expect(line(2, 0)).to.equal('2*x')
    expect(line(-1.5, 2, 'power')).to.equal('2*x^(-1.5)')
    expect(line(2, 0, 'origin')).to.equal('2*x')
  })

  it('keeps small ticks from becoming powers of ten', function () {
    const code = codeOf(readingsOf(['0.02', '0.06', '0.1', '0.14'], Y), 'line')
    expect(code).to.contain(
      'tick label style={/pgf/number format/.cd, fixed, precision=4, /tikz/.cd}'
    )
  })

  it('gives the keys of pgfplots back after the number style', function () {
    // years with small residuals: the power of ten beside the second plot was
    // an unknown key and an error in LaTeX
    const code = codeOf(
      readingsOf(
        ['2015', '2016', '2017', '2018'],
        ['1.1', '1.13', '1.2', '1.22']
      ),
      'line',
      { residuals: 'Residual' }
    )
    expect(code.match(/number format\/\.cd/g)).to.have.length(1)
    expect(code).to.contain('1000 sep={}, /tikz/.cd}')
  })

  it('counts from a start where TeX cannot tell the values apart', function () {
    const code = codeOf(
      readingsOf(
        ['1700000000', '1700000010.5', '1700000020', '1700000030'],
        ['101325.0', '101325.4', '101325.9', '101326.2']
      ),
      'line'
    )
    expect(code).to.contain('% x - 1700000000\n')
    expect(code).to.contain('% y - 101320\n')
    expect(code).to.match(/\n +10\.5 +5\.4 +\\\\\n/)
    expect(code).to.contain('domain=0:30')
    expect(code).to.contain('xtick={0, 20}')
    expect(code).to.contain('xticklabels={1700000000, 1700000020}')
    expect(code).to.contain('scaled x ticks=false')
    const [, b, a] = /\{(\S+)\*x \+ (\S+)\};/.exec(code)!
    for (const [x, y] of [
      [0, 5],
      [30, 6.2],
    ]) {
      expect(Number(b) * x + Number(a)).to.be.closeTo(y, 0.1)
    }
  })

  it('writes the numbers beside the marks when a power of ten hides them', function () {
    const code = codeOf(
      readingsOf(['49990', '50000', '50010'], ['1', '2', '3.1']),
      'line'
    )
    // pgfplots would write 5, 5 and 5
    expect(code).to.contain('xtick={49990, 50000, 50010}')
    expect(code).to.contain('xticklabels={49990, 50000, 50010}')
    expect(code).to.not.contain('% x')
  })

  it('keeps 200 readings short', function () {
    const x = Array.from({ length: 200 }, (_, i) => String(i))
    const code = codeOf(readingsOf(x, x), 'line')
    expect(code.split('\n').length).to.be.below(230)
    expect(Math.max(...code.split('\n').map(line => line.length))).to.be.below(
      100
    )
  })
})

describe('line fit: labels', function () {
  it('escapes text and sets units upright', function () {
    expect(labelLatex('Speed (m/s)')).to.equal('Speed (m/s)')
    expect(labelLatex('a (m/s^2)')).to.equal('a ($\\mathrm{m/s^{2}}$)')
    expect(labelLatex('T^2 (s^2)')).to.equal('T$^{2}$ ($\\mathrm{s^{2}}$)')
    expect(labelLatex('Angle θ (°)')).to.equal(
      'Angle $\\theta$ ($\\mathrm{{}^{\\circ}}$)'
    )
    expect(labelLatex('100% of A & B_total #1')).to.equal(
      '100\\% of A \\& B\\_total \\#1'
    )
    expect(labelLatex('v_0 and m²')).to.equal('v$_{0}$ and m$^{2}$')
    expect(labelLatex('{x')).to.equal('\\{x')
    expect(labelLatex('समय (s)')).to.equal('समय (s)')
  })

  it('keeps math between dollar signs, if it is whole', function () {
    expect(labelLatex('Force $F_x$ & more')).to.equal('Force $F_x$ \\& more')
    expect(labelLatex('$F_{x$')).to.equal('\\$F\\_\\{x\\$')
    expect(labelLatex('costs 5$')).to.equal('costs 5\\$')
  })

  it('makes a name for references', function () {
    expect(labelName(' fig:my plot% ')).to.equal('fig:my-plot')
    expect(freeLabel('\\label{fig:a} \\label{ fig:a-2 }', 'fig:a')).to.equal(
      'fig:a-3'
    )
    expect(freeLabel('', 'fig:a')).to.equal('fig:a')
  })

  it('shows them in the preview', function () {
    const shown = (label: string) =>
      labelParts(label)
        .map(({ text, shift }) =>
          shift === 'up' ? `^${text}` : shift === 'down' ? `_${text}` : text
        )
        .join('|')
    expect(shown('a (m/s^2)')).to.equal('a (m/s|^2|)')
    expect(shown('$\\lambda_{max}$ (nm)')).to.equal('λ|_max| (nm)')
    expect(shown('B_total')).to.equal('B_total')
    expect(shown('v_0')).to.equal('v|_0')
    expect(shown('costs 5$')).to.equal('costs 5$')
  })
})

describe('line fit: results', function () {
  const readings = readingsOf(X, Y, ['0.1', '0.1', '0.2', '0.2'])

  it('takes the units from the headings', function () {
    const line = fitOf(readings, 'line')
    const units = resultUnits('line', 'Time (s)', 'Speed (m/s)')
    expect(resultsLatex(line, units, 'auto')).to.deep.equal({
      slope: '(1.96 \\pm 0.07)\\,\\mathrm{m/s^{2}}',
      intercept: '(0.09 \\pm 0.14)\\,\\mathrm{m/s}',
      rSquared: '0.9967',
      chiSquared: '1.4',
    })
    expect(resultUnits('line', 'Time', 'Speed (m/s)').slope).to.equal(null)
    expect(resultUnits('power', 'Time (s)', 'Speed (m/s)')).to.deep.equal({
      slope: null,
      intercept: null,
    })
    expect(resultUnits('exponential', 't (s)', 'U (V)').slope).to.deep.equal([
      { symbol: 's', power: -1 },
    ])
  })

  it('writes a table', function () {
    const fit = fitOf(readings, 'origin')
    const code = resultsTable(
      'origin',
      resultsLatex(fit, resultUnits('origin', 't (s)', 's (m)'), 1),
      4,
      {
        caption: 'Results',
        quantity: 'Quantity',
        value: 'Value',
        slope: 'Slope',
        intercept: 'Intercept',
        chiSquared: 'per degree of freedom',
        readings: 'Readings',
      },
      'tab:line-fit'
    )
    expect(code).to.contain('\\caption{Results $y = bx$}')
    expect(code).to.contain(
      'Slope $b$ & $(2.00 \\pm 0.03)\\,\\mathrm{m/s}$ \\\\'
    )
    expect(code).to.not.contain('Intercept')
    expect(codeNeeds(code).packages!.map(({ name }) => name)).to.include(
      'booktabs'
    )
  })
})

describe('line fit: preamble', function () {
  const main = (preamble: string) =>
    `\\documentclass{article}\n${preamble}\\begin{document}\n\\end{document}\n`
  const apply = (doc: string, code: string) =>
    preambleChanges(doc, codeNeeds(code)).reduceRight(
      (text, { from, to, insert }) =>
        text.slice(0, from) + insert + text.slice(to),
      doc
    )

  it('loads pgfplots with its version, once', function () {
    const once = apply(main(''), '')
    expect(once).to.equal(
      main('\\usepackage{pgfplots}\n\\pgfplotsset{compat=1.18}\n')
    )
    expect(apply(once, '')).to.equal(once)
    expect(apply(main('\\usepackage{pgfplots}\n'), '')).to.equal(
      main('\\usepackage{pgfplots}\n')
    )
    expect(apply(main(''), '$\\text{a}$')).to.contain('\\usepackage{amsmath}')
  })

  it('sets the version in the figure only when nothing else does', function () {
    expect(needsVersion(main(''), true)).to.equal(false)
    expect(needsVersion(main('\\usepackage{pgfplots}\n'), true)).to.equal(true)
    expect(
      needsVersion(
        main('\\usepackage{pgfplots}\n\\pgfplotsset{compat=newest}\n'),
        true
      )
    ).to.equal(false)
    expect(
      needsVersion(
        main('\\usepackage{pgfplots}\n% \\pgfplotsset{compat=1.9}\n'),
        true
      )
    ).to.equal(true)
    expect(needsVersion('\\section{A}', false)).to.equal(true)
  })
})

describe('line fit: marks of the axes', function () {
  it('uses round numbers', function () {
    expect(linearTicks([0, 1], 5)).to.deep.equal([0, 0.2, 0.4, 0.6, 0.8, 1])
    expect(linearTicks([-0.3, 0.3], 6)).to.deep.equal([
      -0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3,
    ])
    expect(linearTicks([1.5e-19, 6.5e-19], 5)).to.deep.equal([
      2e-19, 3e-19, 4e-19, 5e-19, 6e-19,
    ])
    expect(linearTicks([2000.7, 2005.3], 7)).to.deep.equal([
      2001, 2002, 2003, 2004, 2005,
    ])
  })

  it('uses 1, 2 and 5 on logarithmic axes', function () {
    expect(logTicks([0.9, 110])).to.deep.equal([1, 2, 5, 10, 20, 50, 100])
    expect(logTicks([2.5, 4.5])).to.deep.equal([3, 4])
    expect(logTicks([0.5, 2e6])).to.deep.equal([1, 10, 100, 1e3, 1e4, 1e5, 1e6])
  })

  it('takes a power of ten out', function () {
    expect(commonExponent([0.02, 0.04])).to.equal(-2)
    expect(commonExponent([0.05, 0.1])).to.equal(0)
    expect(commonExponent([5000, 9000])).to.equal(0)
    expect(commonExponent([0, 20000])).to.equal(4)
    expect(commonExponent([0])).to.equal(0)
    expect(tickText(-3e-19, -19)).to.equal('−3')
    expect(tickText(0, 4)).to.equal('0')
  })
})
