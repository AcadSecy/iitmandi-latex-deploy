import { readFileSync } from 'node:fs'
import path from 'node:path'
import { expect } from 'chai'
import { derivative } from '../../frontend/js/derivative'
import { FormulaError, parseFormula } from '../../frontend/js/expression'
import { expressionLatex, nameLatex } from '../../frontend/js/expression-latex'
import {
  Measured,
  meanOf,
  propagate,
  readReadings,
} from '../../frontend/js/propagation'

type Sample = [string, [string, number, number][], number, number]

const work = (text: string, measured: [string, number, number][]) => {
  const answer = propagate(
    parseFormula(text),
    new Map<string, Measured>(
      measured.map(([name, value, error]) => [name, { value, error }])
    )
  )
  if ('problem' in answer) throw new Error(`${text}: ${answer.problem.kind}`)
  return answer.result
}
const slopes = (text: string, name: string) =>
  expressionLatex(derivative(parseFormula(text).expression, name))
const problem = (text: string) => {
  try {
    parseFormula(text)
  } catch (error) {
    if (error instanceof FormulaError) return error.problem.kind
    throw error
  }
  return null
}

describe('formulas', function () {
  const value = (text: string, x = 2) =>
    work(text, [['x', x, 0]].slice(0, text.includes('x') ? 1 : 0) as any).value

  it('follows the usual order', function () {
    expect(value('2+3*4^2')).to.equal(50)
    expect(value('-3^2')).to.equal(-9)
    expect(value('2^3^2')).to.equal(512)
    expect(value('2^-1')).to.equal(0.5)
    expect(value('8/4/2')).to.equal(1)
    expect(value('8-4-2')).to.equal(2)
    expect(value('2 x')).to.equal(4)
    expect(value('2x^2')).to.equal(8)
    expect(value('2(x+1)')).to.equal(6)
    expect(value('(x+1)(x-1)')).to.equal(3)
    expect(value('6/2 x')).to.equal(6)
    expect(value('1.5e2*x')).to.equal(300)
    expect(value('x²')).to.equal(4)
    expect(value('x**3')).to.equal(8)
    expect(value('√(x+2)')).to.equal(2)
    expect(value('log(1000)')).to.be.closeTo(3, 1e-12)
    expect(value('ln(e^2)')).to.be.closeTo(2, 1e-12)
    expect(value('sin^2(x) + cos^2(x)')).to.be.closeTo(1, 1e-12)
    expect(value('2π')).to.be.closeTo(6.283185, 1e-6)
    expect(value('log_10(100)')).to.be.closeTo(2, 1e-12)
  })

  it('takes the signs of a copied formula apart', function () {
    expect(parseFormula('T = 2π√(L/g)').names).to.deep.equal(['L', 'g'])
    expect(parseFormula('A = πd²/4').names).to.deep.equal(['d'])
    expect(value('2π√(x+2)')).to.be.closeTo(4 * Math.PI, 1e-12)
    expect(value('πx²/4')).to.be.closeTo(Math.PI, 1e-12)
  })

  it('reads sin⁻¹ as the angle', function () {
    for (const text of ['sin⁻¹(x/4)', 'sin^-1(x/4)', 'sin^(-1)(x/4)']) {
      expect(value(text), text).to.be.closeTo(Math.PI / 6, 1e-12)
    }
    expect(value('1/sin(x)')).to.be.closeTo(1 / Math.sin(2), 1e-12)
    expect(problem('ln^-1(x)')).to.equal('sign')
    expect(problem('sin^-2(x)')).to.equal('sign')
  })

  it('finds the quantities and the name of the result', function () {
    const { result, names } = parseFormula('g = 4*pi^2*L/T_1^2 + θ')
    expect(result).to.equal('g')
    expect(names).to.deep.equal(['L', 'T_1', 'θ'])
    expect(parseFormula('mgh').names).to.deep.equal(['mgh'])
    expect(parseFormula('U/I').result).to.equal(null)
  })

  it('says what is wrong', function () {
    for (const [text, kind] of [
      ['', 'empty'],
      ['x +', 'end'],
      ['(x', 'brackets'],
      ['x)', 'brackets'],
      ['x $ 2', 'sign'],
      ['* x', 'sign'],
      ['sin x', 'function'],
      ['a + b = c', 'left'],
      ['= x', 'left'],
      ['a = b = c', 'sign'],
      ['1e999', 'number'],
      ['3.2.1*x', 'number'],
      ['1 000*x', 'number'],
      ['x'.repeat(401), 'long'],
      ['constructor(x)', null],
    ] as const) {
      expect(problem(text), text).to.equal(kind)
    }
  })

  it('takes deep brackets', function () {
    expect(value(`${'('.repeat(150)}x${')'.repeat(150)}`)).to.equal(2)
  })
})

describe('partial derivatives', function () {
  it('are as short as one would write them', function () {
    for (const [text, name, expected] of [
      ['4*pi^2*L/T^2', 'L', '\\frac{4 \\pi^2}{T^2}'],
      ['4*pi^2*L/T^2', 'T', '-\\frac{8 \\pi^2 L}{T^3}'],
      ['U/I', 'U', '\\frac{1}{I}'],
      ['U/I', 'I', '-\\frac{U}{I^2}'],
      ['a*b', 'a', 'b'],
      ['a + b', 'a', '1'],
      ['a - b', 'b', '-1'],
      ['1/2*m*v^2', 'v', 'm v'],
      ['0.5*m*v^2', 'm', '0.5 v^2'],
      ['sqrt(x)', 'x', '\\frac{1}{2 \\sqrt{x}}'],
      ['x^3', 'x', '3 x^2'],
      ['x^(1/2)', 'x', '\\frac{1}{2 \\sqrt{x}}'],
      ['1/x', 'x', '-\\frac{1}{x^2}'],
      ['sin(x)', 'x', '\\cos(x)'],
      ['cos(2*x)', 'x', '-2 \\sin(2 x)'],
      ['ln(x)', 'x', '\\frac{1}{x}'],
      ['x + x^2', 'x', '1 + 2 x'],
      ['a^2 + b^2', 'b', '2 b'],
      ['y', 'x', '0'],
      ['2*pi*sqrt(L/g)', 'L', '\\frac{\\pi}{g \\sqrt{\\frac{L}{g}}}'],
      ['R1*R2/(R1+R2)', 'R1', null],
      ['V0*exp(-t/(R*C))', 't', null],
    ] as const) {
      if (expected) expect(slopes(text, name), text).to.equal(expected)
      else expect(slopes(text, name).length, text).to.be.below(90)
    }
  })
})

describe('error propagation', function () {
  it('agrees with a pendulum worked out by hand', function () {
    const { value, error, shares, curved } = work('g = 4*pi^2*L/T^2', [
      ['L', 1, 0.001],
      ['T', 2.007, 0.01],
    ])
    expect(value).to.be.closeTo(9.800878, 1e-6)
    // 9.800878 sqrt(0.001^2 + (2 0.01 / 2.007)^2)
    expect(error).to.be.closeTo(0.0981574, 1e-6)
    expect(shares.map(({ share }) => share)[1]).to.be.closeTo(0.99003, 1e-4)
    expect(curved).to.equal(null)
  })

  it('agrees with Python for random formulas', function () {
    const file =
      process.env.FORMULAS ?? path.join(__dirname, 'random-formulas.json')
    const samples: Sample[] = JSON.parse(readFileSync(file, 'utf8'))
    for (const [text, measured, value, error] of samples) {
      const result = work(text, measured)
      expect(result.value / value, text).to.be.closeTo(1, 1e-7)
      expect(result.error / error, text).to.be.closeTo(1, 1e-6)
      const total = result.shares.reduce((sum, { share }) => sum + share, 0)
      expect(total, text).to.be.closeTo(1, 1e-9)
    }
  })

  it('adds a quantity that comes twice only once', function () {
    expect(work('x*x', [['x', 3, 0.1]]).error).to.be.closeTo(0.6, 1e-12)
    expect(work('x - x', [['x', 3, 0.1]]).error).to.equal(0)
  })

  it('warns when the errors are too large for it', function () {
    const isCurved = (...args: Parameters<typeof work>) =>
      work(...args).curved !== null
    expect(isCurved('1/x', [['x', 1, 0.01]])).to.equal(false)
    expect(isCurved('1/x', [['x', 1, 0.5]])).to.equal(true)
    expect(isCurved('exp(x)', [['x', 1, 0.05]])).to.equal(false)
    expect(isCurved('exp(x)', [['x', 1, 1]])).to.equal(true)
    // flat there, but not one error away
    expect(isCurved('cos(x)', [['x', 0, 0.3]])).to.equal(true)
    expect(
      isCurved('a*b', [
        ['a', 0, 1],
        ['b', 0, 1],
      ])
    ).to.equal(true)
    expect(isCurved('sqrt(x)', [['x', 0.1, 0.2]])).to.equal(true)
    expect(
      isCurved('a + 3*b', [
        ['a', 1, 50],
        ['b', 2, 9],
      ])
    ).to.equal(false)
    const { curved } = work('x^2', [['x', 1, 1]])
    expect(curved).to.deep.equal({ low: 0, high: 4 })
  })

  it('tells when there is no value', function () {
    const kind = (text: string, x: number) => {
      const answer = propagate(
        parseFormula(text),
        new Map([['x', { value: x, error: 0.1 }]])
      )
      return 'problem' in answer ? answer.problem.kind : null
    }
    expect(kind('1/x', 0)).to.equal('undefined')
    expect(kind('sqrt(x)', -1)).to.equal('undefined')
    expect(kind('ln(x)', 0)).to.equal('undefined')
    expect(kind('sqrt(x)', 0)).to.equal('steep')
  })
})

describe('repeated readings', function () {
  it('gives mean and standard error', function () {
    // worked out with the statistics module of Python
    const result = meanOf([2.31, 2.35, 2.28, 2.33, 2.3])!
    expect(result.mean).to.be.closeTo(2.314, 1e-12)
    expect(result.deviation).to.be.closeTo(0.0270185122, 1e-9)
    expect(result.standardError).to.be.closeTo(0.012083046, 1e-9)
    expect(meanOf([1])).to.equal(null)
    expect(meanOf([5, 5, 5])!.standardError).to.equal(0)
    expect(meanOf([1e9 + 0.1, 1e9 + 0.2, 1e9 + 0.3])!.deviation).to.be.closeTo(
      0.1,
      1e-6
    )
  })

  it('reads lists', function () {
    const numbers = (text: string) => readReadings(text).numbers
    expect(numbers('2.31\n2.35\n2.28')).to.deep.equal([2.31, 2.35, 2.28])
    expect(numbers('2.31, 2.35; 2.28\t2.3')).to.deep.equal([
      2.31, 2.35, 2.28, 2.3,
    ])
    expect(numbers('2,31\n2,35')).to.deep.equal([2.31, 2.35])
    expect(numbers('1,2,3')).to.deep.equal([1, 2, 3])
    expect(numbers('−1e-3 .5')).to.deep.equal([-0.001, 0.5])
    expect(readReadings('2.3 abc 2.4').bad).to.deep.equal(['abc'])
  })
})

describe('names in math', function () {
  it('gets indexes and Greek letters', function () {
    for (const [name, latex] of [
      ['L', 'L'],
      ['T_1', 'T_1'],
      ['R1', 'R_1'],
      ['R12', 'R_{12}'],
      ['theta', '\\theta'],
      ['θ', '\\theta'],
      ['L_eff', 'L_{\\mathrm{eff}}'],
      ['theta_0', '\\theta_0'],
      ['DeltaT', '\\Delta T'],
      ['mgh', '\\mathrm{mgh}'],
      ["x'", "x'"],
      ['लंबाई', '\\text{लंबाई}'],
    ]) {
      expect(nameLatex(name), name).to.equal(latex)
    }
  })
})
