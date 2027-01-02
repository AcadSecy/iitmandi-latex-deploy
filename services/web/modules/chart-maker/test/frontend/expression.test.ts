import { expect } from 'chai'
import {
  hasAngles,
  mathCode,
  pgfCode,
  readEnd,
  readExpression,
  readNumber,
  valueOf,
} from '../../frontend/js/expression'

const read = (text: string) => {
  const result = readExpression(text)
  if ('problem' in result) throw new Error(JSON.stringify(result.problem))
  return result.expression
}
const at = (text: string, x: number) => valueOf(read(text), x)
const problem = (text: string) => {
  const result = readExpression(text)
  return 'problem' in result ? result.problem : null
}

describe('chart expression', function () {
  it('works functions out as they are meant', function () {
    for (const [text, x, value] of [
      ['2x^2 - 3', 3, 15],
      ['-x^2', 3, -9],
      ['(-x)^2', 3, 9],
      ['2^3^2', 0, 512],
      ['(x+1)(x-1)', 4, 15],
      ['2x sin(x)', Math.PI / 2, Math.PI],
      ['sin 2x', Math.PI / 4, 1],
      ['sin x cos x', Math.PI / 4, 0.5],
      ['sin^2(x) + cos^2 (x)', 1.3, 1],
      ['sin^-1(x)', 1, Math.PI / 2],
      ['e^(-x/2)', 2, 1 / Math.E],
      ['e^-x', 1, 1 / Math.E],
      ['x^-1', 4, 0.25],
      ['xe^x', 1, Math.E],
      ['|x - 3| + 1', 1, 3],
      ['2|x|', -2, 4],
      ['|(|x| - 3)|', 1, 2],
      ['y = √(x) · 2', 9, 6],
      ['f(x) = x²', 5, 25],
      ['log(x)', 1000, 3],
      ['ln(x)', Math.E, 1],
      ['max(x, 2)', 1, 2],
      ['3 - 2 - 1', 0, 0],
      ['8 / 2 / 2', 0, 2],
      ['2 * -3', 0, -6],
      ['6e2x', 1, 600],
      ['2πx', 1, 2 * Math.PI],
      ['1.5e3', 0, 1500],
    ] as const) {
      expect(at(text, x), text).to.be.closeTo(value, 1e-9)
    }
  })

  it('has no value where the function has none', function () {
    expect(at('ln(x)', -1)).to.be.NaN
    expect(at('2 ln|x| + 1', -Math.E)).to.be.closeTo(3, 1e-12)
    expect(Number.isFinite(at('1/x', 0))).to.equal(false)
  })

  it('says what is wrong', function () {
    expect(problem(' ')).to.deep.equal({ kind: 'empty' })
    expect(problem('2 + foo(x)')).to.deep.equal({ kind: 'name', text: 'foo' })
    expect(problem('x + t')).to.deep.equal({ kind: 'name', text: 't' })
    expect(problem('x \\ 2')).to.deep.equal({ kind: 'character', text: '\\' })
    expect(problem('x; 2')?.kind).to.equal('character')
    expect(problem('(x + 1')).to.deep.equal({ kind: 'brackets' })
    expect(problem('x + 1)')).to.deep.equal({ kind: 'brackets' })
    expect(problem('|x')).to.deep.equal({ kind: 'brackets' })
    for (const text of [
      'x +',
      'x ^',
      '* x',
      'sin',
      'sin()',
      'max(x)',
      'sin(x, 2)',
      'x,2',
    ]) {
      expect(problem(text)?.kind, text).to.equal('incomplete')
    }
  })

  it('writes code that pgfplots reads the same way', function () {
    for (const [text, code] of [
      ['-x^2', '-(x^2)'],
      ['-x/2', '-x/2'],
      ['-x^2/2', '-(x^2/2)'],
      ['2x sin x', '2*x*sin(x)'],
      ['(x+1)(x-1)', '(x + 1)*(x - 1)'],
      ['x - (2 - x)', 'x - (2 - x)'],
      ['1/(2x)', '1/(2*x)'],
      ['x^-1', 'x^(-1)'],
      ['2^3^2', '2^(3^2)'],
      ['(x^2)^3', '(x^2)^3'],
      ['e^(-x/2)', 'exp(-x/2)'],
      ['e^2x', 'exp(2)*x'],
      ['3e', '3*e'],
      ['log x', 'log10(x)'],
      ['x + -2', 'x + (-2)'],
      ['2 * -x', '2*(-x)'],
      ['sin^2(x)', 'sin(x)^2'],
    ] as const) {
      expect(pgfCode(read(text)), text).to.equal(code)
    }
  })

  it('gives the same values for the code that it writes', function () {
    for (const text of [
      '-x^2 + 3x - 1',
      '2^-x/(1+x)',
      '-(x-2)^2/4',
      '|x-2|x^3',
      '-2(-x)^3',
    ]) {
      for (const x of [0.5, 1, 2.5]) {
        expect(at(pgfCode(read(text)), x), text).to.be.closeTo(
          at(text, x),
          1e-9
        )
      }
    }
  })

  it('writes the function for the legend', function () {
    for (const [text, math] of [
      ['2x^2 - 3', '2x^{2} - 3'],
      ['e^(-x/2) cos 3x', 'e^{-x/2}\\,\\cos(3x)'],
      ['sin^2 (x)', '\\sin^{2}(x)'],
      ['sqrt(x+1)', '\\sqrt{x + 1}'],
      ['2*3', '2 \\cdot 3'],
      ['2pi x', '2\\pi\\,x'],
      ['|x|', '|x|'],
    ] as const) {
      expect(mathCode(read(text)), text).to.equal(math)
    }
  })

  it('knows angles and reads the ends of a function', function () {
    expect(hasAngles(read('2 + sin(x)'))).to.equal(true)
    expect(hasAngles(read('sinh(x)'))).to.equal(false)
    expect(readNumber('-2,5')).to.equal(-2.5)
    expect(readNumber('2pi')).to.be.closeTo(6.283185, 1e-6)
    expect(readNumber('x')).to.equal(null)
    expect(readNumber('1/0')).to.equal(null)
    expect(readNumber('')).to.equal(null)
    expect(readEnd('2π')).to.include({ code: '2*pi', hasPi: true })
  })
})
