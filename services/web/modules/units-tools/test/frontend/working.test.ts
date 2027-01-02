import { expect } from 'chai'
import { startMathJax } from '../../../latex-practice/test/frontend/helpers/mathjax'
import { Digits } from '../../../line-fit/frontend/js/lab-numbers'
import { parseFormula } from '../../frontend/js/expression'
import {
  bareDegrees,
  mixedSizes,
  readRow,
  ReadRow,
  resultRatio,
  Row,
  spreadRow,
  unitOfResult,
  unitRatio,
} from '../../frontend/js/measured-rows'
import { propagate } from '../../frontend/js/propagation'
import { parseUnit, typedUnit, Unit } from '../../frontend/js/unit-names'
import {
  resultLatex,
  resultOf,
  stepNumber,
  widthOf,
  Work,
  workingCode,
  workingPreview,
} from '../../frontend/js/working'

const unitOf = (text: string): Unit => {
  const reading = parseUnit(text)
  if ('problem' in reading) throw new Error(text)
  return reading.unit
}

export function workOf(
  text: string,
  typed: Record<string, [string, string, string]>,
  more: Partial<Work> = {}
): Work {
  const formula = parseFormula(text)
  const rows = new Map<string, ReadRow>()
  for (const [name, [value, error, unit]] of Object.entries(typed)) {
    const row = readRow({ value, error, unit })
    if ('problem' in row) throw new Error(`${name}: ${row.problem}`)
    rows.set(name, row)
  }
  const answer = propagate(formula, rows)
  if ('problem' in answer) throw new Error(answer.problem.kind)
  const unit = unitOfResult(
    formula.expression,
    new Map([...rows].map(([name, row]) => [name, row.isAngle ? [] : row.unit]))
  )
  return {
    name: formula.result ?? 'f',
    formula,
    rows,
    propagated: answer.result,
    unit: 'unit' in unit ? unit.unit : [],
    digits: 'auto' as Digits,
    sign: 'Delta',
    look: { commands: 'qty', per: 'power', isCompact: false },
    ...more,
  }
}

export const WORDS = {
  measured: 'The measured values are',
  working: 'With independent errors:',
  radians: 'Angles count in radians.',
  largest: (name: string, percent: string) =>
    `Most of it: ${name}, ${percent}.`,
}

export const WORKS: Work[] = [
  workOf('g = 4*pi^2*L/T^2', {
    L: ['1.000', '0.001', 'm'],
    T: ['2.007', '0.010', 's'],
  }),
  workOf(
    'n = sin(i)/sin(r)',
    { i: ['45', '1', 'deg'], r: ['28', '1', 'deg'] },
    { sign: 'sigma' }
  ),
  workOf('rho = 4*m/(pi*d^2*h)', {
    m: ['56.20', '0.01', 'g'],
    d: ['1.520', '0.005', 'cm'],
    h: ['3.98', '0.02', 'cm'],
  }),
  workOf('V = V_0*exp(-t/(R*C_1))', {
    V_0: ['12.0', '0.1', 'V'],
    t: ['2.5e-3', '1e-5', 's'],
    R: ['1.00e3', '10', 'ohm'],
    C_1: ['2.20e-6', '5%', 'F'],
  }),
  workOf('R = R1*R2/(R1+R2)', {
    R1: ['100', '1', 'ohm'],
    R2: ['220', '2', 'ohm'],
  }),
  workOf('E = 1/2*m*v^2', {
    m: ['9.11e-31', '', 'kg'],
    v: ['2.5e6', '1e5', 'm/s'],
  }),
  workOf('DeltaT = T_2 - T_1', {
    T_2: ['-3.5', '0.5', 'K'],
    T_1: ['-12.25', '0.25', 'K'],
  }),
  workOf('s = a + b + c + d + f_1', {
    a: ['1.0', '0.1', 'mm'],
    b: ['2.0', '0.1', 'mm'],
    c: ['3.0', '0.2', 'mm'],
    d: ['4.0', '0.1', 'mm'],
    f_1: ['5.0', '0.3', 'mm'],
  }),
]

describe('the rows of measured values', function () {
  const row = (value: string, error = '', unit = ''): Row => ({
    value,
    error,
    unit,
  })
  it('spread over three fields', function () {
    expect(spreadRow(row('4.70 +- 0.05 mm'))).to.deep.equal(
      row('4.70', '0.05', 'mm')
    )
    expect(spreadRow(row('5.0 ± 2 % V'))).to.deep.equal(row('5.0', '2 %', 'V'))
    expect(spreadRow(row('5.0 +- 2%', '', 'V'))).to.deep.equal(
      row('5.0', '2%', 'V')
    )
    expect(spreadRow(row('4.70(5) mm'))).to.deep.equal(
      row('4.70', '0.05', 'mm')
    )
    expect(spreadRow(row('(1.60 ± 0.03)e-19 C'))).to.deep.equal(
      row('1.60e-19', '0.03e-19', 'C')
    )
    expect(spreadRow(row('9.8 m/s^2', '0.1'))).to.deep.equal(
      row('9.8', '0.1', 'm/s^2')
    )
    expect(spreadRow(row('3.0 x 10^8 m/s')).value).to.equal('3.0e8')
    expect(spreadRow(row('5 1/s')).unit).to.equal('1/s')
    expect(spreadRow(row('4.70', '0.1', 'mm'))).to.deep.equal(
      row('4.70', '0.1', 'mm')
    )
    expect(spreadRow(row('abc +'))).to.deep.equal(row('abc +'))
  })

  it('are read with errors in percent and angles in radians', function () {
    const read = (one: Row) => {
      const result = readRow(one)
      if ('problem' in result) throw new Error(result.problem)
      return result
    }
    expect(read(row('200', '5%')).error).to.be.closeTo(10, 1e-9)
    expect(read(row('200', '5%')).number.error).to.equal('10')
    expect(read(row('200', '± 0.5')).error).to.equal(0.5)
    const angle = read(row('30', '0.5', 'deg'))
    expect(angle.value).to.be.closeTo(Math.PI / 6, 1e-12)
    expect(angle.error).to.be.closeTo(Math.PI / 360, 1e-12)
    expect(read(row('1.5e3', '20')).number.error).to.equal('0.020')
    expect(readRow(row(''))).to.deep.equal({ problem: 'empty' })
    expect(readRow(row('x'))).to.deep.equal({ problem: 'value' })
    expect(readRow(row('1', 'x'))).to.deep.equal({ problem: 'error' })
    expect(readRow(row('1', '1', 'm/('))).to.deep.equal({ problem: 'unit' })
  })

  it('reads a bare power of ten as an uncertainty', function () {
    expect(readRow(row('5e2', '10^2', 'm'))).to.include({
      value: 500,
      error: 100,
    })
  })
})

describe('the unit of the result', function () {
  const resultUnit = (text: string, units: Record<string, string>) => {
    const result = unitOfResult(
      parseFormula(text).expression,
      new Map(Object.entries(units).map(([name, unit]) => [name, unitOf(unit)]))
    )
    return 'unit' in result ? typedUnit(result.unit) : Object.keys(result)[0]
  }
  it('follows from the formula', function () {
    const pendulum = { L: 'm', T: 's' }
    expect(resultUnit('4*pi^2*L/T^2', pendulum)).to.equal('m s^-2')
    expect(resultUnit('2*pi*sqrt(L/g)', { L: 'm', g: 'm/s^2' })).to.equal('s')
    expect(resultUnit('sin(x)', { x: 'rad' })).to.equal('')
    expect(resultUnit('a + b', { a: 'mm', b: 'mm' })).to.equal('mm')
    expect(resultUnit('a + b', { a: 'mm', b: 'cm' })).to.equal('clash')
    expect(resultUnit('a + 1', { a: 'mm' })).to.equal('clash')
    expect(resultUnit('exp(a)', { a: 'mm' })).to.equal('inFunction')
    expect(resultUnit('exp(a/b)', { a: 'mm', b: 'mm' })).to.equal('')
    expect(resultUnit('exp(a/b)', { a: 'mm', b: 'm' })).to.equal('inFunction')
    expect(resultUnit('exp(-t/(R*C))', { t: 's', R: 'ohm', C: 'F' })).to.equal(
      ''
    )
    expect(resultUnit('U/I + R', { U: 'V', I: 'A', R: 'ohm' })).to.equal(
      'V A^-1'
    )
    expect(resultUnit('U/I + R', { U: 'mV', I: 'A', R: 'ohm' })).to.equal(
      'clash'
    )
  })
  it('tells how many of one unit another is', function () {
    for (const [from, to, ratio] of [
      ['V mA^-1', 'ohm', 1000],
      ['cm s^-2', 'm/s^2', 0.01],
      ['kg m^2 s^-2', 'J', 1],
      ['J', 'eV', 1 / 1.602176634e-19],
      ['N mm^-2', 'MPa', 1],
      ['km/h', 'm/s', 1 / 3.6],
      ['mm/m', '%', 0.1],
      ['mm Hg', 'atm', 133.322387415 / 101325],
      ['V', 'A', null],
      ['°C', 'K', null],
    ] as const) {
      const found = unitRatio(unitOf(from), unitOf(to))
      if (ratio === null) expect(found, from).to.equal(null)
      else expect(found! / ratio, from).to.be.closeTo(1, 1e-9)
    }
    const cubed = unitOfResult(
      parseFormula('a^3').expression,
      new Map([['a', unitOf('m^(1/3)')]])
    )
    expect('unit' in cubed && unitRatio(cubed.unit, unitOf('m'))).to.equal(1)
    const seventh = unitOfResult(
      parseFormula('a^7').expression,
      new Map([['a', unitOf('m^(1/7)')]])
    )
    expect('unit' in seventh && unitRatio(seventh.unit, unitOf('m'))).to.equal(
      1
    )
  })
  it('changes the result to the unit that is asked for', function () {
    const ratio = (work: Work, unit: string) =>
      resultRatio(work.formula, work.rows, work.unit, unitOf(unit))
    const ohm = workOf('R = U/I', {
      U: ['5.02', '0.05', 'V'],
      I: ['210', '5', 'mA'],
    })
    expect(ratio(ohm, 'ohm')).to.equal(1000)
    expect(ratio(ohm, 'N')).to.equal(null)
    const changed = {
      ...ohm,
      unit: unitOf('ohm'),
      change: { from: ohm.unit, ratio: 1000 },
    }
    const result = '\\qty[separate-uncertainty]{23.9 +- 0.6}{\\ohm}'
    expect(resultLatex(changed)).to.equal(`R = ${result}`)
    const working = workingCode(changed, WORDS)
    expect(working).to.contain(
      'R &= \\qty[separate-uncertainty]{0.0239 +- 0.0006}{\\volt\\per\\milli\\ampere}'
    )
    expect(working).to.contain(`&= ${result}\n\\end{align*}`)

    // angles come out in radians
    const angle = { a: ['60', '1', 'deg'], b: ['20', '1', 'deg'] } as Record<
      string,
      [string, string, string]
    >
    expect(ratio(workOf('D = a - b', angle), 'deg')).to.be.closeTo(
      180 / Math.PI,
      1e-9
    )
    const x: Record<string, [string, string, string]> = {
      x: ['0.5', '0.1', ''],
    }
    expect(ratio(workOf('asin(x)', x), 'deg')).to.be.closeTo(57.29578, 1e-5)
    expect(ratio(workOf('asin(x)*180/pi', x), 'deg')).to.equal(1)
    // without units nothing is known
    expect(ratio(workOf('2*x', x), 'deg')).to.equal(1)
    expect(ratio(workOf('100*x', x), '%')).to.equal(1)
    expect(ratio(workOf('2*x', x), 'm')).to.equal(null)
  })

  it('converts a dimensionless ratio to a percentage', function () {
    const work = workOf('p = x/y', {
      x: ['2', '0.1', 'm'],
      y: ['4', '', 'm'],
    })
    const unit = unitOf('%')
    const ratio = resultRatio(work.formula, work.rows, work.unit, unit)
    expect(ratio).to.equal(100)
    const result = resultOf({
      ...work,
      unit,
      change: { from: work.unit, ratio: ratio! },
    })
    expect(result.value).to.equal(50)
    expect(result.error).to.be.closeTo(2.5, 1e-12)
  })

  it('keeps a ratio the formula has already multiplied by 100', function () {
    const rows: Record<string, [string, string, string]> = {
      x: ['2', '0.1', 'm'],
      y: ['4', '', 'm'],
    }
    for (const formula of ['100*x/y', 'x/y*100']) {
      const work = workOf(formula, rows)
      expect(
        resultRatio(work.formula, work.rows, work.unit, unitOf('%'))
      ).to.equal(1)
    }
    const cancelled = workOf('(100*x)/(100*y)', rows)
    expect(
      resultRatio(
        cancelled.formula,
        cancelled.rows,
        cancelled.unit,
        unitOf('%')
      )
    ).to.equal(100)
  })

  it('counts factors of 100 on both sides of a fraction', function () {
    const rows: Record<string, [string, string, string]> = {
      x: ['2', '', 'm'],
      y: ['4', '', 'm'],
    }
    for (const [formula, ratio] of [
      ['(100*x)/100/y', 100],
      ['(100*100*x)/(100*y)', 1],
      ['x/(y/100)', 1],
      ['-(100*x/y)', 1],
    ] as const) {
      const work = workOf(formula, rows)
      expect(
        resultRatio(work.formula, work.rows, work.unit, unitOf('%')),
        formula
      ).to.equal(ratio)
    }
  })

  it('notices an angle that looks like degrees', function () {
    const bare = (text: string, x: [string, string, string]) => {
      const { formula, rows } = workOf(text, { x })
      return bareDegrees(formula, rows)
    }
    expect(bare('sin(x/2)', ['45', '1', ''])).to.equal('x')
    expect(bare('1 + sin(x)', ['45', '1', 'deg'])).to.equal(null)
    expect(bare('sin(x)', ['0.5', '0.1', ''])).to.equal(null)
    expect(bare('sin(2*pi*x)', ['45', '1', ''])).to.equal(null)
    expect(bare('sin(x*pi/180)', ['45', '1', ''])).to.equal(null)
    expect(bare('x^2', ['45', '1', ''])).to.equal(null)
  })
  it('notices two sizes of one unit', function () {
    expect(mixedSizes([unitOf('cm'), unitOf('m/s')])).to.deep.equal(['cm', 'm'])
    expect(mixedSizes([unitOf('m'), unitOf('m/s')])).to.equal(null)
  })
})

describe('the LaTeX of a result', function () {
  it('is rounded as in the lab', function () {
    expect(WORKS.map(resultLatex)).to.deep.equal([
      'g = \\qty[separate-uncertainty]{9.80 +- 0.10}{\\metre\\per\\second\\squared}',
      'n = \\num[separate-uncertainty]{1.51 +- 0.06}',
      '\\rho = \\qty[separate-uncertainty]{7.78 +- 0.06}{\\gram\\per\\centi\\metre\\cubed}',
      'V = \\qty[separate-uncertainty]{3.9 +- 0.2}{\\volt}',
      'R = \\qty[separate-uncertainty]{68.8 +- 0.5}{\\ohm}',
      'E = \\qty[separate-uncertainty]{2.8 +- 0.2 e-18}{\\kilo\\gram\\metre\\squared\\per\\second\\squared}',
      '\\Delta T = \\qty[separate-uncertainty]{8.8 +- 0.6}{\\kelvin}',
      's = \\qty[separate-uncertainty]{15.0 +- 0.4}{\\milli\\metre}',
    ])
  })

  it('writes the whole working', function () {
    expect(workingCode(WORKS[0], WORDS)).to.equal(
      String.raw`The measured values are
$L = \qty[separate-uncertainty]{1.000 +- 0.001}{\metre}$,
$T = \qty[separate-uncertainty]{2.007 +- 0.010}{\second}$.
With independent errors:
\begin{align*}
    g &= \frac{4 \pi^2 L}{T^2} = \frac{4 \times \pi^2 \times 1.000}{2.007^2} = 9.801 \\
    \frac{\partial g}{\partial L} &= \frac{4 \pi^2}{T^2} = 9.801 \\
    \frac{\partial g}{\partial T} &= -\frac{8 \pi^2 L}{T^3} = -9.767 \\
    \Delta g &= \sqrt{\left( \frac{\partial g}{\partial L} \Delta L \right)^2
        + \left( \frac{\partial g}{\partial T} \Delta T \right)^2} \\
    &= \sqrt{(9.801 \times 0.001)^2 + (9.767 \times 0.010)^2} \\
    &= 0.0982 \\
    g &= \qty[separate-uncertainty]{9.80 +- 0.10}{\metre\per\second\squared}
\end{align*}
Most of it: $T$, 99\,\%.`
    )
  })

  it('keeps lines short', function () {
    for (const work of WORKS) {
      for (const line of workingCode(work, WORDS).split('\n')) {
        expect(line.length, line).to.be.at.most(116)
      }
    }
  })

  it('writes numbers on the way', function () {
    expect(stepNumber(9.80087)).to.equal('9.801')
    expect(stepNumber(0.0000123456)).to.equal('1.235 \\times 10^{-5}')
    expect(stepNumber(123456)).to.equal('1.235 \\times 10^{5}')
    expect(stepNumber(0)).to.equal('0')
    expect(stepNumber(-1)).to.equal('-1')
    expect(stepNumber(-0.5)).to.equal('-0.5000')
    expect(stepNumber(220, 2)).to.equal('220')
  })

  it('guesses how wide a formula is', function () {
    expect(widthOf('\\frac{4 \\pi^2 L}{T^2}')).to.be.within(3, 8)
    expect(widthOf('a + b')).to.equal(3)
  })

  it('works without errors or measured values', function () {
    const exact = workOf('x = a^2', { a: ['3', '', 'm'] })
    expect(resultLatex(exact)).to.equal('x = \\qty{9}{\\metre\\squared}')
    expect(workingCode(exact, WORDS)).not.to.contain('partial')
    expect(workingCode(workOf('2+3', {}), WORDS)).to.contain('f &= 2 + 3')
  })

  it('can be drawn by MathJax', async function () {
    const running = startMathJax()
    try {
      for (const work of WORKS) {
        const code = workingPreview(work)
        const math = await running.MathJax.tex2svgPromise(code)
        expect(math.querySelector('[data-mjx-error]'), code).to.equal(null)
      }
    } finally {
      await running.stop()
    }
  })
})
