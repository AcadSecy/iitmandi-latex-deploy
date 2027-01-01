import { expect } from 'chai'
import { isInvalidEntry, tidyEntry } from '../../frontend/js/entries'
import {
  addPoly,
  EntryError,
  mulPoly,
  parsePoly,
  Poly,
  polyLatex,
} from '../../frontend/js/algebra'
import {
  add,
  equal,
  mul,
  ONE,
  Rational,
  rational,
  ZERO,
} from '../../frontend/js/rational'

const calculated = (text: string) => polyLatex(parsePoly(tidyEntry(text)))
const problem = (text: string) => {
  try {
    parsePoly(tidyEntry(text))
  } catch (error) {
    if (error instanceof EntryError) return error.kind
    throw error
  }
  return null
}

describe('matrix tools: entries', function () {
  it('writes what the user types as tidy LaTeX', function () {
    const samples: [string, string][] = [
      ['3/4', '\\frac{3}{4}'],
      ['-3 / 4', '-\\frac{3}{4}'],
      ['−2', '-2'],
      ['a_11', 'a_{11}'],
      ['a_{11}', 'a_{11}'],
      ['x^12', 'x^{12}'],
      ['x^2', 'x^2'],
      ['lambda', '\\lambda'],
      ['λ', '\\lambda'],
      ['2λx', '2\\lambda x'],
      ['λ-1', '\\lambda-1'],
      ['lambda - 1', '\\lambda - 1'],
      ['\\lambda', '\\lambda'],
      ['cos(theta)', '\\cos(\\theta)'],
      ['-sin θ', '-\\sin \\theta'],
      ['sqrt(2)', '\\sqrt{2}'],
      ['$x$', 'x'],
      ['...', '\\dots'],
      ['⋱', '\\ddots'],
      ['2*a', '2 \\cdot a'],
      ['A^*', 'A^*'],
      ['\\text{if alpha}', '\\text{if alpha}'],
      ['1.5', '1.5'],
      ['', ''],
    ]
    for (const [typed, latex] of samples) {
      expect(tidyEntry(typed), typed).to.equal(latex)
      expect(isInvalidEntry(tidyEntry(typed)), typed).to.be.false
    }
  })

  it('leaves upright text as it is', function () {
    expect(tidyEntry('\\text{for } x')).to.equal('\\text{for } x')
    expect(tidyEntry('\\text{a * b} + alpha')).to.equal(
      '\\text{a * b} + \\alpha'
    )
  })

  it('refuses what would break the matrix or the document', function () {
    for (const text of [
      '\\frac{1}{2',
      '2}',
      'a & b',
      'a \\\\ b',
      '50%',
      '#1',
      '$x',
      'a_',
      'x^',
      'x^2^3',
      'a_1_2',
      '\\begin{pmatrix}',
      '\\end{document}',
      'é',
      'x\\',
      '\\left(x',
    ]) {
      expect(isInvalidEntry(tidyEntry(text)), text).to.be.true
    }
    expect(isInvalidEntry('50\\%')).to.be.false
  })
})

describe('matrix tools: calculating with letters', function () {
  it('collects equal terms', function () {
    const samples: [string, string][] = [
      ['a + a', '2a'],
      ['a - a', '0'],
      ['b a + a b', '2ba'],
      ['(a+b)^2', 'a^{2} + 2ab + b^{2}'],
      ['(a+b)(a-b)', 'a^{2} - b^{2}'],
      ['x/2 + x/3', '\\frac{5}{6}x'],
      ['\\frac{x+1}{2}', '\\frac{1}{2}x + \\frac{1}{2}'],
      ['0.5 a_11', '\\frac{1}{2}a_{11}'],
      ['a_{11} \\cdot a_{12}', 'a_{11}a_{12}'],
      ['2 \\left( x - 1 \\right)', '2x - 2'],
      ['lambda x lambda', '\\lambda^{2}x'],
      ['\\sqrt{2} \\cdot \\sqrt{2}', '2'],
      ['\\sqrt{x+1}^3', 'x\\sqrt{x + 1} + \\sqrt{x + 1}'],
      ['\\cos\\theta \\cos\\theta', '\\cos^{2}\\theta'],
      ['\\sin^2\\theta + \\sin^{2}\\theta', '2\\sin^{2}\\theta'],
      ['\\sin 2\\theta \\cos\\theta', '\\sin2\\theta\\cos\\theta'],
      ['\\cos\\theta \\cdot x', 'x\\cos\\theta'],
      ['\\frac{a}{b} + \\frac{a}{b}', '2 \\cdot \\frac{a}{b}'],
      ["x' + x'", "2x'"],
      ['\\bar{z} + z', '\\bar{z} + z'],
      ['e^{x} + e^{x}', '2e^{x}'],
      ['-x', '-x'],
      ['2^3', '8'],
      ['x^0', '1'],
    ]
    for (const [typed, latex] of samples) {
      expect(calculated(typed), typed).to.equal(latex)
    }
  })

  it('takes one digit where LaTeX does', function () {
    expect(polyLatex(parsePoly('\\frac12x'))).to.equal('\\frac{1}{2}x')
    expect(polyLatex(parsePoly('\\sqrt2x'))).to.equal('\\sqrt{2}x')
    expect(() => parsePoly('\\frac{1}23')).to.throw(EntryError)
  })

  it('refuses what can be read in two ways', function () {
    for (const text of [
      'f(x)',
      'a(b+1)',
      '1/2a',
      '2 3',
      'a2',
      '2 \\frac{1}{2}',
      '\\cos\\theta x',
      '\\cos x(a+b)',
      '\\cos x/2',
    ]) {
      expect(problem(text), text).to.equal('ambiguous')
    }
  })

  it('refuses what it does not know', function () {
    for (const text of [
      '\\dots',
      '\\vdots',
      '\\int x',
      '|x|',
      'a,b',
      '\\infty',
      'x^{20}',
      '(a+b)^{n}',
      'a/0',
      '1 +',
      '(a+b',
      'a \\pm b',
      '\\sqrt[3]{x}',
      '\\sin^{-1}x',
    ]) {
      expect(problem(text), text).to.equal('unsupported')
    }
  })

  // random expressions against their value for given letters
  it('keeps the value, also after writing and reading again', function () {
    let seed = 11
    const random = () =>
      (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296
    const whole = (from: number, to: number) =>
      from + Math.floor(random() * (to - from + 1))
    const letters: Record<string, Rational> = {
      a: rational(3, 7),
      'b_{12}': rational(-5, 2),
      '\\lambda': rational(11, 3),
      x: rational(-2),
    }
    const names = Object.keys(letters)
    const valueOf = (poly: Poly) =>
      poly.reduce(
        (sum, { coefficient, factors }) =>
          add(
            sum,
            factors.reduce((product, { atom, power }) => {
              for (let i = 0; i < power; i++) {
                product = mul(product, letters[atom.latex])
              }
              return product
            }, coefficient)
          ),
        ZERO
      )
    const make = (depth: number): [string, Rational] => {
      const kind = depth === 0 ? whole(0, 1) : whole(0, 5)
      if (kind === 0) {
        const name = names[whole(0, names.length - 1)]
        return [name, letters[name]]
      }
      if (kind === 1) {
        const n = whole(0, 9)
        const d = whole(1, 5)
        return d === 1 ? [`${n}`, rational(n)] : [`(${n}/${d})`, rational(n, d)]
      }
      const [a, av] = make(depth - 1)
      if (kind === 2) return [`(${a})^2`, mul(av, av)]
      const [b, bv] = make(depth - 1)
      if (kind === 3) return [`(${a} + ${b})`, add(av, bv)]
      if (kind === 4) return [`(${a} - ${b})`, add(av, mul(bv, rational(-1)))]
      return [`(${a}) \\cdot (${b})`, mul(av, bv)]
    }
    for (let i = 0; i < 400; i++) {
      const [text, value] = make(3)
      const poly = parsePoly(text)
      expect(equal(valueOf(poly), value), text).to.be.true
      const again = parsePoly(polyLatex(poly))
      expect(equal(valueOf(again), value), polyLatex(poly)).to.be.true
      expect(addPoly(poly, mulPoly(again, parsePoly('-1')))).to.deep.equal([])
    }
    expect(equal(valueOf(parsePoly('1')), ONE)).to.be.true
  })
})
