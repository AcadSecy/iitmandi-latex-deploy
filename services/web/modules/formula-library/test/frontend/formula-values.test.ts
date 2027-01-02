import { expect } from 'chai'
import { FORMULAS } from '../../frontend/js/content'
import { integral, parts, sides, Value, Values } from './tex-value'

// Each formula is worked out with numbers, from the LaTeX itself. For a law of
// nature the left side is a value known from elsewhere or worked out by hand.

const byId = new Map(FORMULAS.map(formula => [formula.id, formula]))
const checked = new Set<string>()

const near = (a: number, b: number, tolerance: number) =>
  Math.abs(a - b) <= tolerance * Math.max(1e-300, Math.abs(a), Math.abs(b)) ||
  (Math.abs(a) < 1e-12 && Math.abs(b) < 1e-12)

type How = { part?: number | number[]; tolerance?: number; sign?: 1 | -1 }

/** Puts the values in the LaTeX and compares the sides */
function check(id: string, values: Values, how: How = {}) {
  const formula = byId.get(id)
  if (!formula) throw new Error(`no formula ${id}`)
  const tolerance = how.tolerance ?? 1e-8
  const all = parts(formula.tex)
  const which =
    how.part === undefined ? all.map((_, i) => i) : [how.part].flat()
  const signs = how.sign
    ? [how.sign]
    : /\\pm|\\mp/.test(formula.tex)
      ? ([1, -1] as const)
      : ([1] as const)
  for (const index of which) {
    for (const sign of signs) {
      const [first, ...others] = sides(all[index], values, sign)
      expect(others.length, `${id}: two sides`).to.be.greaterThan(0)
      let left = first.value
      for (const { relation, value } of others) {
        const shown = `${id}, part ${index}: ${left} ${relation} ${value}`
        if (relation === '\\le' || relation === '<') {
          expect(left <= value * (1 + 1e-12), shown).to.equal(true)
        } else if (relation === '\\ge' || relation === '>') {
          expect(left >= value * (1 - 1e-12), shown).to.equal(true)
        } else {
          expect(near(left, value, tolerance), shown).to.equal(true)
        }
        left = value
      }
    }
  }
  checked.add(id)
}

/** For what the reader of the LaTeX does not know: compares two numbers */
function same(id: string, a: number, b: number, tolerance = 1e-6) {
  expect(byId.has(id), id).to.equal(true)
  expect(near(a, b, tolerance), `${id}: ${a} and ${b}`).to.equal(true)
  checked.add(id)
}

const slope = (f: (x: number) => number, x: number, h = 1e-5) =>
  (f(x + h) - f(x - h)) / (2 * h)
const bend = (f: (x: number) => number, x: number, h = 1e-4) =>
  (f(x + h) - 2 * f(x) + f(x - h)) / (h * h)
const sum = (from: number, to: number, f: (k: number) => number) => {
  let total = 0
  for (let k = from; k <= to; k++) total += f(k)
  return total
}
const { PI, E, sin, cos, tan, exp, sqrt, log, atan } = Math

// constants of nature (CODATA 2018)
const G = 6.6743e-11
const g = 9.80665
const c = 299792458
const h = 6.62607015e-34
const hbar = h / (2 * PI)
const k_B = 1.380649e-23
const e = 1.602176634e-19
const m_e = 9.1093837e-31
const varepsilon_0 = 8.8541878e-12
const mu_0 = 1.25663706e-6
const N_A = 6.02214076e23
const R = k_B * N_A
const F = e * N_A

// Statements without a number to compare, compared with textbooks instead
const READ_ONLY = [
  'rank-nullity',
  'singular-value-decomposition',
  'central-limit-theorem',
  'friction',
  'force-on-wire',
  'maxwell-integral',
  'kirchhoff-laws',
  'pid-controller',
  'state-space',
  'controllability',
]

describe('formula library: values', function () {
  it('algebra', function () {
    for (const sign of [1, -1] as const) {
      const x = sign === 1 ? 3 : -0.5
      check('quadratic-formula', { a: 2, b: -5, c: -3, x }, { sign })
    }
    check('vieta', { alpha: 3, beta: -0.5, a: 2, b: -5, c: -3 })
    const two = { a: 1.7, b: 0.6 }
    check('square-of-sum', two)
    check('difference-of-squares', two)
    check('cube-of-sum', two)
    check('sum-of-cubes', two)
    check('binomial-theorem', { ...two, n: 5 })
    check('binomial-coefficient', { n: 9, k: 4 })
    same('binomial-coefficient', 126, (9 * 8 * 7 * 6) / 24)
    check('permutations', { P: () => 7 * 6 * 5, n: 7, k: 3 })
    check('pascal-rule', { n: 8, k: 3 })
    const small = (1 + 0.001) ** 2.5
    same('binomial-series', small, 1 + 2.5e-3 + ((2.5 * 1.5) / 2) * 1e-6, 1e-8)
    check('arithmetic-series', { S_n: 3 + 7 + 11 + 15 + 19, n: 5, a: 3, d: 4 })
    check('geometric-series', { S_n: 3 + 6 + 12 + 24, n: 4, a: 3, r: 2 })
    check('infinite-geometric-series', { a: 3, r: 0.4 })
    check('sum-of-integers', { n: 12 })
    check('sum-of-squares', { n: 12 })
    check('sum-of-first-cubes', { n: 12 })
    check('logarithm-rules', { b: 3, x: 2.2, y: 5.1, p: -1.5 })
    check('change-of-base', { b: 3, x: 2.2 })
    check('am-gm', { a: 2, b: 5 })
    check('am-gm', { a: 4, b: 4 })
    check('triangle-inequality', { a: -2, b: 5 })
    check('stirling', { n: 100 }, { tolerance: 1e-3 })
    same('inclusion-exclusion', 7, 5 + 4 - 2)
    check('partial-fractions', { x: 0.3, a: 2, b: -1.1 })
  })

  it('trigonometry', function () {
    const angles = { A: 0.7, B: -1.9 }
    for (const id of [
      'sin2-cos2',
      'sec2-tan2',
      'sine-of-sum',
      'cosine-of-sum',
      'tangent-of-sum',
      'sine-of-double-angle',
      'cosine-of-double-angle',
      'tangent-of-double-angle',
      'power-reduction',
      'triple-angle',
      'sum-of-sines',
      'sum-of-cosines',
      'product-of-sines',
      'product-of-cosines',
      'product-sine-cosine',
    ]) {
      check(id, angles)
    }
    // a triangle with the corners (0, 0), (4, 0) and (1, 3)
    const a = sqrt(18)
    const b = sqrt(10)
    const c = 4
    const angle = (x: number, y: number, z: number) =>
      Math.acos((y * y + z * z - x * x) / (2 * y * z))
    const triangle = {
      a,
      b,
      c,
      A: angle(a, b, c),
      B: angle(b, a, c),
      C: PI - angle(a, b, c) - angle(b, a, c),
    }
    check('law-of-sines', { ...triangle, R: (a * b * c) / (4 * 6) })
    check('law-of-cosines', triangle)
    check('area-of-triangle', { ...triangle, S: 6 })
    check('heron', { ...triangle, S: 6, s: (a + b + c) / 2 })
    check('harmonic-addition', {
      a: 3,
      b: 4,
      R: 5,
      x: 0.4,
      varphi: Math.atan2(4, 3),
    })
    check('tan-half-angle', { x: 1.3, t: tan(0.65) }, { part: [0, 1] })
    same(
      'tan-half-angle',
      1 / slope(x => tan(x / 2), 1.3),
      2 / (1 + tan(0.65) ** 2)
    )
    check('sum-of-arctangents', { x: 0.8, y: -2.1 })
    check('hyperbolic-functions', { x: 0.9 })
    check('hyperbolic-identity', { x: 0.9 })
  })

  it('calculus', function () {
    const f: Value = x => sin(x) * exp(x / 3)
    const f1 = (x: number) => exp(x / 3) * (cos(x) + sin(x) / 3)
    same('derivative-definition', slope(f, 1.2), f1(1.2))
    same(
      'power-rule',
      slope(x => x ** 2.5, 1.4),
      2.5 * 1.4 ** 1.5
    )
    same(
      'power-rule',
      integral(x => x ** 2.5, 1, 2),
      (2 ** 3.5 - 1) / 3.5
    )
    same(
      'product-rule',
      slope(x => sin(x) * log(x), 2),
      cos(2) * log(2) + sin(2) / 2
    )
    same(
      'quotient-rule',
      slope(x => sin(x) / log(x), 2),
      (cos(2) * log(2) - sin(2) / 2) / log(2) ** 2
    )
    same(
      'chain-rule',
      slope(x => sin(x ** 3), 1.1),
      cos(1.1 ** 3) * 3 * 1.21
    )
    same(
      'chain-rule-partial',
      slope(t => cos(t) ** 2 * (t * t), 0.8),
      2 * cos(0.8) * 0.64 * -sin(0.8) + cos(0.8) ** 2 * 1.6
    )
    // the second derivative of x^2 e^x
    same(
      'leibniz-product',
      bend(x => x * x * exp(x), 1),
      2 * E + 2 * 2 * E + E
    )
    same('derivatives-inverse-trig', slope(Math.asin, 0.4), 1 / sqrt(1 - 0.16))
    same('derivatives-inverse-trig', slope(atan, 0.4), 1 / 1.16)
    // x^3 on [0, 3] has the mean slope 9 at sqrt(3)
    check('mean-value-theorem', {
      "f'": x => 3 * x * x,
      f: x => x ** 3,
      a: 0,
      b: 3,
      c: sqrt(3),
    })
    same('lhospital', (1 - cos(1e-3)) / 1e-3 ** 2, 0.5)
    same('limit-sine', sin(1e-4) / 1e-4, 1)
    same('limit-e', (1 + 1.5 / 1e7) ** 1e7, exp(1.5))
    check('fundamental-theorem', { f: f1, F: f, a: 0.5, b: 2 }, { part: 0 })
    same(
      'integration-by-parts',
      integral(x => x * cos(x), 0, 2),
      2 * sin(2) - integral(sin, 0, 2)
    )
    check('integration-by-substitution', {
      f,
      g: x => x * x,
      "g'": x => 2 * x,
      a: 0.5,
      b: 1.5,
    })
    same(
      'taylor-series',
      sum(0, 20, n => (E * 0.5 ** n) / fact(n)),
      exp(1.5)
    )
    // the remainder after the constant and linear term of e^x at 0
    const xi = log((exp(1) - 2) * 2)
    expect(xi).to.be.within(0, 1)
    same('taylor-remainder', E, 1 + 1 + exp(xi) / 2)
    const series = { x: 0.7 }
    const whole = { part: 0 }
    const firstSides = (id: string, x: number) => {
      // the dots at the end stand for the rest of the sum
      const tex = byId.get(id)!.tex
      const text = tex.slice(0, tex.lastIndexOf(' = '))
      const [left, right] = sides(text, { x })
      same(id, left.value, right.value)
      const terms = tex
        .slice(tex.lastIndexOf(' = ') + 3)
        .replace(/ [-+] \\cdots$/, '')
      same(
        id,
        sides(terms, { x: 0.02 })[0].value,
        sides(text, { x: 0.02 })[0].value,
        1e-5
      )
    }
    firstSides('exponential-series', 0.7)
    firstSides('sine-series', 0.7)
    firstSides('cosine-series', 0.7)
    firstSides('logarithm-series', 0.7)
    check('arctangent-series', series, whole)
    same('basel-sum', sum(1, 2e5, n => 1 / n ** 2) + 1 / 2e5, (PI * PI) / 6)
    same('ratio-test', 1 / 3, (11 / 3 ** 11 / (10 / 3 ** 10)) * (10 / 11))
    const a = 1.6
    const antiderivative = (
      id: string,
      F: (x: number) => number,
      f: (x: number) => number,
      x: number
    ) => same(id, slope(F, x), f(x))
    antiderivative(
      'integral-arctangent',
      x => atan(x / a) / a,
      x => 1 / (x * x + a * a),
      0.7
    )
    antiderivative(
      'integral-arcsine',
      x => Math.asin(x / a),
      x => 1 / sqrt(a * a - x * x),
      0.7
    )
    for (const x of [0.7, 2.7, -3]) {
      antiderivative(
        'integral-log-fraction',
        x => log(Math.abs((x - a) / (x + a))) / (2 * a),
        x => 1 / (x * x - a * a),
        x
      )
    }
    antiderivative(
      'integral-root',
      x => log(Math.abs(x + sqrt(x * x + a * a))),
      x => 1 / sqrt(x * x + a * a),
      0.7
    )
    for (const x of [2.7, -2.7]) {
      antiderivative(
        'integral-root',
        x => log(Math.abs(x + sqrt(x * x - a * a))),
        x => 1 / sqrt(x * x - a * a),
        x
      )
    }
    antiderivative(
      'integral-secant',
      x => log(Math.abs(1 / cos(x) + tan(x))),
      x => 1 / cos(x),
      2
    )
    antiderivative('integral-secant', x => -log(Math.abs(cos(x))), tan, 2)
    antiderivative(
      'integral-exp-trig',
      x => (exp(a * x) * (a * cos(3 * x) + 3 * sin(3 * x))) / (a * a + 9),
      x => exp(a * x) * cos(3 * x),
      0.7
    )
    check('gaussian-integral', { a })
    check('gaussian-second-moment', { a })
    const Gamma = (z: number) =>
      integral(u => 4 * u ** (4 * z - 1) * exp(-(u ** 4)), 0, 4)
    check('gamma-function', { Gamma, z: 2.4 }, { tolerance: 1e-6 })
    same('gamma-function', Gamma(5), 24)
    same('gamma-function', Gamma(0.5), sqrt(PI))
    check(
      'beta-function',
      {
        B: (x, y) =>
          2 *
          integral(
            t => sin(t) ** (2 * x - 1) * cos(t) ** (2 * y - 1),
            0,
            PI / 2
          ),
        Gamma,
        x: 2.5,
        y: 3,
      },
      { tolerance: 1e-6 }
    )
    // f = sin(xt) between x and x^2
    same(
      'leibniz-integral-rule',
      slope(x => integral(t => sin(x * t), x, x * x), 1.3),
      sin(1.3 ** 3) * 2.6 -
        sin(1.3 ** 2) +
        integral(t => t * cos(1.3 * t), 1.3, 1.69)
    )
    // a quarter of a circle, half a ball and half a sphere with the radius 2
    same(
      'arc-length',
      integral(x => sqrt(1 + (x * x) / (4 - x * x)), 0, sqrt(2)),
      PI / 2
    )
    check('volume-of-revolution', {
      V: (16 * PI) / 3,
      f: x => sqrt(4 - x * x),
      a: 0,
      b: 2,
    })
    check('surface-of-revolution', {
      S: 4 * PI * 1.5,
      f: x => sqrt(4 - x * x),
      "f'": x => -x / sqrt(4 - x * x),
      a: 0,
      b: 1.5,
    })
    check('curvature', {
      kappa: 0.5,
      "y''": -4 / (4 - 1) ** 1.5,
      "y'": -1 / sqrt(3),
    })
    // xy on x + y = 2 is largest at (1, 1), where its gradient is (1, 1)
    const along = (x: number) => x * (2 - x)
    same('lagrange-multipliers', slope(along, 1) + 1, 1)
    same(
      'lagrange-multipliers',
      slope(x => x * 1, 1),
      slope(y => 1 * y, 1)
    )
    check('hessian-test', { D: -4, f_xx: 2, f_yy: -2, f_xy: 0 })
    let guess = 1
    for (let i = 0; i < 6; i++) guess -= (guess * guess - 2) / (2 * guess)
    same('newton-raphson', guess, sqrt(2))
    same(
      'trapezoidal-rule',
      integral(x => x ** 2, 1, 3),
      (0.02 / 2) * (1 + 2 * sum(1, 99, k => (1 + k * 0.02) ** 2) + 9),
      1e-4
    )
    check('simpson-rule', { f: x => x ** 3 - 2 * x * x + 5, a: 1, b: 3 })
  })

  it('linear algebra', function () {
    type M = number[][]
    const times = (a: M, b: M) =>
      a.map(row =>
        b[0].map((_, j) => sum(0, b.length - 1, k => row[k] * b[k][j]))
      )
    const det2 = ([[a, b], [c, d]]: M) => a * d - b * c
    const turn = (a: M) => a[0].map((_, j) => a.map(row => row[j]))
    const inverse2 = (m: M) => {
      const [[a, b], [c, d]] = m
      return [
        [d, -b],
        [-c, a],
      ].map(row => row.map(x => x / det2(m)))
    }
    const equal = (id: string, a: M, b: M) =>
      a.forEach((row, i) =>
        row.forEach((x, j) => same(id, x + 10, b[i][j] + 10))
      )
    const A = [
      [2, 1],
      [1, 3],
    ]
    const B = [
      [0.5, -1],
      [4, 2],
    ]
    // the area of the parallelogram from (3, 1) to (1, 2)
    same(
      'determinant-2x2',
      det2([
        [3, 1],
        [1, 2],
      ]),
      5
    )
    const [[a, b, cc], [d, ee, f], [gg, hh, i]] = [
      [2, -1, 3],
      [0, 4, 1],
      [5, 2, -2],
    ]
    same(
      'determinant-3x3',
      a * (ee * i - f * hh) - b * (d * i - f * gg) + cc * (d * hh - ee * gg),
      // by the rule of Sarrus
      a * ee * i +
        b * f * gg +
        cc * d * hh -
        cc * ee * gg -
        b * d * i -
        a * f * hh
    )
    equal('inverse-2x2', times(B, inverse2(B)), [
      [1, 0],
      [0, 1],
    ])
    equal('inverse-adjugate', times(B, inverse2(B)), [
      [1, 0],
      [0, 1],
    ])
    equal(
      'inverse-of-product',
      inverse2(times(A, B)),
      times(inverse2(B), inverse2(A))
    )
    equal('inverse-of-product', turn(times(A, B)), times(turn(B), turn(A)))
    same('determinant-of-product', det2(times(A, B)), det2(A) * det2(B))
    // 2x + y = 4, x + 3y = 7
    same(
      'cramer-rule',
      det2([
        [4, 1],
        [7, 3],
      ]) / det2(A),
      1
    )
    same(
      'cramer-rule',
      det2([
        [2, 4],
        [1, 7],
      ]) / det2(A),
      2
    )
    const l1 = (5 + sqrt(5)) / 2
    const l2 = (5 - sqrt(5)) / 2
    same('eigenvalue-equation', 2 * 1 + (l1 - 2), l1)
    same('eigenvalue-equation', 1 + 3 * (l1 - 2), l1 * (l1 - 2))
    same('trace-and-determinant', l1 + l2, 5)
    same('trace-and-determinant', l1 * l2, det2(A))
    const A2 = times(A, A)
    equal(
      'cayley-hamilton',
      A2.map((row, i) =>
        row.map((x, j) => x - 5 * A[i][j] + (i === j ? 5 : 0))
      ),
      [
        [0, 0],
        [0, 0],
      ]
    )
    const P = [
      [1, 1],
      [l1 - 2, l2 - 2],
    ]
    const D3 = [
      [l1 ** 3, 0],
      [0, l2 ** 3],
    ]
    equal('diagonalisation', times(A, A2), times(times(P, D3), inverse2(P)))
    const n1 = Math.hypot(...turn(P)[0])
    const n2 = Math.hypot(...turn(P)[1])
    const Q = P.map(([x, y]) => [x / n1, y / n2])
    equal(
      'spectral-theorem',
      times(
        times(Q, [
          [l1, 0],
          [0, l2],
        ]),
        turn(Q)
      ),
      A
    )
    equal('spectral-theorem', times(turn(Q), Q), [
      [1, 0],
      [0, 1],
    ])
    // the line through (0, 1), (1, 3), (2, 4) by the formula for a slope
    const X = [
      [1, 0],
      [1, 1],
      [1, 2],
    ]
    const y = [[1], [3], [4]]
    const solution = times(inverse2(times(turn(X), X)), times(turn(X), y))
    equal('least-squares', solution, [[7 / 6], [1.5]])
    same('dot-product', 3 * 1 + 4 * 0, 5 * 1 * cos(Math.atan2(4, 3)))
    expect(Math.abs(3 * 1 - 4 * 2)).to.be.lessThan(5 * sqrt(5))
    checked.add('cauchy-schwarz')
    // what is left of v after the projection is at right angles to u
    const k = (3 * 1 + 4 * 2) / (1 + 4)
    same('projection', (3 - k) * 1 + (4 - 2 * k) * 2 + 1, 1)
    same('gram-schmidt', (3 - k) * 1 + (4 - 2 * k) * 2 + 1, 1)
    const turned = times(
      [
        [cos(PI / 2), -sin(PI / 2)],
        [sin(PI / 2), cos(PI / 2)],
      ],
      [[1], [0]]
    )
    equal('rotation-matrix', turned, [[0], [1]])
    // e^(At) of a rotation generator is a rotation
    let term: M = [
      [1, 0],
      [0, 1],
    ]
    let total = term
    for (let n = 1; n < 25; n++) {
      term = times(term, [
        [0, -0.8 / n],
        [0.8 / n, 0],
      ])
      total = total.map((row, i) => row.map((x, j) => x + term[i][j]))
    }
    equal('matrix-exponential', total, [
      [cos(0.8), -sin(0.8)],
      [sin(0.8), cos(0.8)],
    ])
  })

  it('probability', function () {
    same('conditional-probability', 1 / 3, 1 / 6 / (1 / 2))
    // a test with 99 percent hits and 5 percent false alarms, 1 of 100 ill
    const PB = 0.99 * 0.01 + 0.05 * 0.99
    same('total-probability', PB, 0.0594)
    same('bayes', (0.99 * 0.01) / PB, 1 / 6)
    // a die: even or more than four
    same('probability-of-union', 4 / 6, 3 / 6 + 2 / 6 - 1 / 6)
    const die = (f: (x: number) => number) => sum(1, 6, f) / 6
    same(
      'expected-value',
      die(x => x),
      3.5
    )
    same(
      'variance',
      die(x => (x - 3.5) ** 2),
      die(x => x * x) - 3.5 ** 2
    )
    same(
      'linear-combination',
      die(x => 2 * x + 5),
      2 * 3.5 + 5
    )
    same(
      'linear-combination',
      die(x => (2 * x + 5 - 12) ** 2),
      4 * (35 / 12)
    )
    // X a die, Y its square
    const mean = 91 / 6
    const cov = die(x => x ** 3) - 3.5 * mean
    same(
      'covariance',
      cov,
      die(x => (x - 3.5) * (x * x - mean))
    )
    const varY = die(x => (x * x - mean) ** 2)
    same(
      'variance-of-sum',
      die(x => (x + x * x - 3.5 - mean) ** 2),
      35 / 12 + varY + 2 * cov
    )
    const binomial = (k: number) =>
      sides('\\binom{n}{k} p^k (1-p)^{n-k}', { n: 10, k, p: 0.3 })[0].value
    same('binomial-distribution', sum(0, 10, binomial), 1)
    same(
      'binomial-distribution',
      sum(0, 10, k => k * binomial(k)),
      3
    )
    same(
      'binomial-distribution',
      sum(0, 10, k => (k - 3) ** 2 * binomial(k)),
      2.1
    )
    const poisson = (k: number) => (2.5 ** k * exp(-2.5)) / fact(k)
    same('poisson-distribution', sum(0, 60, poisson), 1)
    same(
      'poisson-distribution',
      sum(0, 60, k => k * poisson(k)),
      2.5
    )
    same(
      'poisson-distribution',
      sum(0, 60, k => (k - 2.5) ** 2 * poisson(k)),
      2.5
    )
    same(
      'geometric-distribution',
      sum(1, 300, k => 0.7 ** (k - 1) * 0.3),
      1
    )
    same(
      'geometric-distribution',
      sum(1, 300, k => k * 0.7 ** (k - 1) * 0.3),
      1 / 0.3
    )
    same(
      'uniform-distribution',
      integral(x => x / 3, 2, 5),
      3.5
    )
    same(
      'uniform-distribution',
      integral(x => (x - 3.5) ** 2 / 3, 2, 5),
      9 / 12
    )
    same(
      'exponential-distribution',
      integral(x => x * 2 * exp(-2 * x), 0, 40),
      0.5
    )
    same(
      'exponential-distribution',
      integral(x => (x - 0.5) ** 2 * 2 * exp(-2 * x), 0, 40),
      0.25
    )
    const normal = (x: number) =>
      sides(byId.get('normal-distribution')!.tex.split('f(x) = ')[1], {
        x,
        mu: 1,
        sigma: 2,
      })[0].value
    same('normal-distribution', integral(normal, -25, 27), 1)
    same(
      'normal-distribution',
      integral(x => x * normal(x), -25, 27),
      1
    )
    same(
      'normal-distribution',
      integral(x => (x - 1) ** 2 * normal(x), -25, 27),
      4
    )
    same('normal-distribution', integral(normal, -1, 3), 0.6826894921)
    same(
      'standard-score',
      integral(x => ((x - 1) / 2) ** 2 * normal(x), -25, 27),
      1
    )
    // 2, 4, 9
    same('sample-mean-variance', (9 + 1 + 16) / 2, (4 + 16 + 81 - 3 * 25) / 2)
    // the mean of two dice
    same(
      'standard-error',
      sqrt(die(x => die(y => ((x + y) / 2 - 3.5) ** 2))),
      sqrt(35 / 12) / sqrt(2)
    )
    same(
      'confidence-interval',
      integral(x => exp((-x * x) / 2) / sqrt(2 * PI), -1.96, 1.96),
      0.95,
      1e-4
    )
    same('t-statistic', (5 - 3) / (sqrt(13) / sqrt(3)), 0.9607689)
    same('chi-square', (8 - 10) ** 2 / 10 + (12 - 10) ** 2 / 10, 0.8)
    // (0, 1), (1, 3), (2, 4): the derivative of the sum of squares is zero
    const b = (-1 * (1 - 8 / 3) + 1 * (4 - 8 / 3)) / 2
    const a = 8 / 3 - b
    const errors = (a: number, b: number) =>
      (1 - a) ** 2 + (3 - a - b) ** 2 + (4 - a - 2 * b) ** 2
    same('linear-regression', slope(x => errors(x, b), a) + 1, 1)
    same('linear-regression', slope(x => errors(a, x), b) + 1, 1)
    expect(2 / 6).to.be.at.most(3.5 / 5)
    checked.add('markov-inequality')
    expect(2 / 6).to.be.at.most(1 / 1.4 ** 2)
    checked.add('chebyshev')
    same(
      'moment-generating-function',
      slope(t => die(x => exp(t * x)), 0),
      3.5
    )
  })

  it('differential equations', function () {
    // y' = 2x y with y(0) = 3
    same(
      'separable-equation',
      slope(x => 3 * exp(x * x), 0.8),
      2 * 0.8 * 3 * exp(0.64)
    )
    // y' + 2y = x: mu = e^(2x)
    const y1 = (x: number) =>
      (integral(s => exp(2 * s) * s, 0, x) + 3) / exp(2 * x)
    same('linear-first-order', slope(y1, 0.9) + 2 * y1(0.9), 0.9)
    // y' + y = y^3: v = y^-2, v' - 2v = -2
    const v = (x: number) => 1 + 4 * exp(2 * x)
    same('bernoulli-equation', slope(v, 0.3) + (1 - 3) * v(0.3), (1 - 3) * 1)
    const y3 = (x: number) => v(x) ** (1 / (1 - 3))
    same('bernoulli-equation', slope(y3, 0.3) + y3(0.3), y3(0.3) ** 3)
    // F = x^2 y + sin y
    same(
      'exact-equation',
      slope(y => 2 * 1.2 * y, 0.5),
      slope(x => x * x + cos(0.5), 1.2)
    )
    const residue = (
      y: (x: number) => number,
      a: number,
      b: number,
      c: number
    ) => a * bend(y, 0.4) + b * slope(y, 0.4) + c * y(0.4) + 1
    same(
      'characteristic-equation',
      residue(x => exp(-2 * x), 1, 5, 6),
      1
    )
    same(
      'real-roots-solution',
      residue(x => 2 * exp(-2 * x) - exp(-3 * x), 1, 5, 6),
      1
    )
    same(
      'real-roots-solution',
      residue(x => (2 + 5 * x) * exp(-2 * x), 1, 4, 4),
      1
    )
    same(
      'complex-roots-solution',
      residue(x => exp(-x) * (2 * cos(3 * x) - sin(3 * x)), 1, 2, 10),
      1
    )
    same('wronskian', cos(0.3) * cos(0.3) - sin(0.3) * -sin(0.3), 1)
    // y'' + y = x with cos x and sin x, W = 1
    const yp = (x: number) =>
      -cos(x) * integral(s => sin(s) * s, 0, x) +
      sin(x) * integral(s => cos(s) * s, 0, x)
    same('variation-of-parameters', bend(yp, 0.9) + yp(0.9), 0.9)
    // m^2 + (4 - 1)m + 2 = 0 has the roots -1 and -2
    const euler = (x: number) => x ** -2
    same(
      'cauchy-euler-equation',
      1.7 ** 2 * bend(euler, 1.7) +
        4 * 1.7 * slope(euler, 1.7) +
        2 * euler(1.7) +
        1,
      1
    )
    const P3 = (x: number) => (5 * x ** 3 - 3 * x) / 2
    same(
      'legendre-equation',
      (1 - 0.16) * bend(P3, 0.4) - 0.8 * slope(P3, 0.4) + 12 * P3(0.4) + 1,
      1
    )
    // the second derivative of (x^2 - 1)^2, divided by 8
    same(
      'rodrigues',
      bend(x => (x * x - 1) ** 2, 0.4) / (4 * 2),
      (3 * 0.16 - 1) / 2
    )
    const J = (x: number) => integral(t => cos(2 * t - x * sin(t)), 0, PI) / PI
    same(
      'bessel-equation',
      9 * bend(J, 3) + 3 * slope(J, 3) + (9 - 4) * J(3) + 1,
      1
    )
    const logistic = (t: number) =>
      sides(parts(byId.get('logistic-growth')!.tex)[1].split('N(t) = ')[1], {
        K: 50,
        N_0: 5,
        r: 0.6,
        t,
      })[0].value
    same('logistic-growth', logistic(0), 5)
    same(
      'logistic-growth',
      slope(logistic, 2),
      0.6 * logistic(2) * (1 - logistic(2) / 50)
    )
    const heat = (x: number, t: number) =>
      exp((-x * x) / (4 * 0.7 * t)) / sqrt(t)
    same(
      'heat-equation',
      slope(t => heat(0.5, t), 1.1),
      0.7 * bend(x => heat(x, 1.1), 0.5)
    )
    const mode = (x: number, t: number) =>
      sin((2 * PI * x) / 3) * exp(-0.7 * ((2 * PI) / 3) ** 2 * t)
    same(
      'heat-equation-solution',
      slope(t => mode(0.5, t), 0.3),
      0.7 * bend(x => mode(x, 0.3), 0.5)
    )
    same(
      'heat-equation-solution',
      (2 / 3) * integral(x => mode(x, 0) * sin((2 * PI * x) / 3), 0, 3),
      1
    )
    const wave = (x: number, t: number) =>
      (sin(x - 2 * t) + sin(x + 2 * t)) / 2 +
      integral(s => exp(-s * s), x - 2 * t, x + 2 * t) / 4
    same(
      'dalembert',
      bend(t => wave(0.3, t), 0.4),
      4 * bend(x => wave(x, 0.4), 0.3),
      1e-5
    )
    same(
      'dalembert',
      slope(t => wave(0.3, t), 0),
      exp(-0.09)
    )
    same(
      'laplace-equation',
      bend(x => x ** 3 - 3 * x * 0.64, 0.5) +
        bend(y => 0.125 - 1.5 * y * y, 0.8) +
        1,
      1
    )
    // y' = x + y from (0, 1) to x = 1
    const exact = 2 * E - 2
    let euler1 = 1
    for (let n = 0; n < 1e5; n++) euler1 += 1e-5 * (n * 1e-5 + euler1)
    same('euler-method', euler1, exact, 1e-4)
    let rk = 1
    const H = 0.1
    const slopeAt = (x: number, y: number) => x + y
    for (let n = 0; n < 10; n++) {
      const x = n * H
      const k1 = slopeAt(x, rk)
      const k2 = slopeAt(x + H / 2, rk + (H / 2) * k1)
      const k3 = slopeAt(x + H / 2, rk + (H / 2) * k2)
      const k4 = slopeAt(x + H, rk + H * k3)
      rk += (H / 6) * (k1 + 2 * k2 + 2 * k3 + k4)
    }
    same('runge-kutta', rk, exact, 1e-5)
  })

  it('Fourier and Laplace', function () {
    // f(x) = x on [-L, L]
    const L = 1.5
    const a = (n: number) =>
      integral(x => x * x * cos((n * PI * x) / L), -L, L) / L
    const b = (n: number) => integral(x => x * sin((n * PI * x) / L), -L, L) / L
    same('fourier-coefficients', b(3), (2 * L) / (3 * PI))
    same(
      'fourier-series',
      a(0) / 2 +
        sum(
          1,
          300,
          n =>
            ((4 * L * L * (-1) ** n) / (n * PI) ** 2) * cos((n * PI * 0.5) / L)
        ),
      0.25,
      1e-3
    )
    same('fourier-series', a(4), (4 * L * L) / (4 * PI) ** 2)
    same(
      'parseval-series',
      integral(x => x * x, -L, L) / L,
      sum(1, 1e5, n => ((2 * L) / (n * PI)) ** 2),
      1e-4
    )
    // cos(3 w0 t) has c_3 = 1/2
    same(
      'complex-fourier-series',
      integral(t => cos(3 * PI * t) * cos(3 * PI * t), 0, 2) / 2,
      0.5
    )
    const width = 0.8
    const w = 1.3
    const re = (f: (t: number) => number, w: number) =>
      integral(t => f(t) * cos(w * t), -12, 12, 1500)
    const im = (f: (t: number) => number, w: number) =>
      -integral(t => f(t) * sin(w * t), -12, 12, 1500)
    const bell = (t: number) => exp(-width * t * t)
    const bellHat = (w: number) =>
      sqrt(PI / width) * exp((-w * w) / (4 * width))
    same('fourier-gaussian', re(bell, w), bellHat(w))
    same('fourier-transform', re(bell, 0), sqrt(PI / width))
    same(
      'inverse-fourier-transform',
      integral(w => bellHat(w) * cos(w * 0.6), -15, 15) / (2 * PI),
      bell(0.6)
    )
    same(
      'fourier-derivative',
      im(t => slope(bell, t), w),
      w * bellHat(w)
    )
    same(
      'fourier-shift',
      re(t => bell(t - 0.5), w),
      cos(0.5 * w) * bellHat(w)
    )
    same(
      'fourier-shift',
      im(t => bell(t - 0.5), w),
      -sin(0.5 * w) * bellHat(w)
    )
    same(
      'fourier-rectangle',
      integral(t => cos(w * t), -1, 1),
      (2 * sin(w)) / w
    )
    const folded = (t: number) =>
      integral(s => bell(s) * bell(t - s), -10, 10, 200)
    same('convolution-theorem', re(folded, w), bellHat(w) ** 2, 1e-5)
    same(
      'plancherel',
      integral(t => bell(t) ** 2, -9, 9),
      integral(w => bellHat(w) ** 2, -15, 15) / (2 * PI)
    )
    const samples = [1, 4, -2, 0.5, 3]
    const X = [0, 1, 2, 3, 4].map(k => [
      sum(0, 4, n => samples[n] * cos((2 * PI * k * n) / 5)),
      -sum(0, 4, n => samples[n] * sin((2 * PI * k * n) / 5)),
    ])
    same(
      'discrete-fourier-transform',
      samples[3],
      sum(
        0,
        4,
        k =>
          X[k][0] * cos((2 * PI * k * 3) / 5) -
          X[k][1] * sin((2 * PI * k * 3) / 5)
      ) / 5
    )
    const lap = (f: (t: number) => number, s: number) =>
      integral(t => f(t) * exp(-s * t), 0, 45, 3000)
    same(
      'laplace-transform',
      lap(() => 1, 2),
      0.5
    )
    same(
      'laplace-powers',
      lap(t => t ** 3, 2),
      6 / 2 ** 4
    )
    same(
      'laplace-powers',
      lap(t => exp(0.5 * t), 2),
      1 / 1.5
    )
    same(
      'laplace-sine-cosine',
      lap(t => sin(3 * t), 2),
      3 / (4 + 9)
    )
    same(
      'laplace-sine-cosine',
      lap(t => cos(3 * t), 2),
      2 / (4 + 9)
    )
    const f = (t: number) => cos(3 * t) + t
    const Fs = (s: number) => s / (s * s + 9) + 1 / (s * s)
    same(
      'laplace-derivatives',
      lap(t => -3 * sin(3 * t) + 1, 2),
      2 * Fs(2) - 1
    )
    same(
      'laplace-derivatives',
      lap(t => -9 * cos(3 * t), 2),
      4 * Fs(2) - 2 * 1 - 1
    )
    same(
      'laplace-integral',
      lap(t => sin(3 * t) / 3 + (t * t) / 2, 2),
      Fs(2) / 2
    )
    same(
      'laplace-shifts',
      lap(t => exp(0.5 * t) * f(t), 2),
      Fs(1.5)
    )
    same(
      'laplace-shifts',
      integral(t => f(t - 1) * exp(-2 * t), 1, 45, 3000),
      exp(-2) * Fs(2)
    )
    // t folded with sin t is t - sin t
    same(
      'laplace-convolution',
      lap(t => t - sin(t), 2),
      (1 / 4) * (1 / 5)
    )
    // 3 - 2e^(-t)
    const S = (s: number) => s * (3 / s - 2 / (s + 1))
    same('final-value-theorem', S(1e9), 1)
    same('final-value-theorem', S(1e-9), 3)
  })

  type C = [number, number]
  const mul = ([a, b]: C, [x, y]: C): C => [a * x - b * y, a * y + b * x]
  const over = (z: C, [x, y]: C): C => {
    const size = x * x + y * y
    return mul(z, [x / size, -y / size])
  }
  const power = (z: C, n: number): C =>
    n === 0 ? [1, 0] : mul(z, power(z, n - 1))
  const cexp = ([x, y]: C): C => [exp(x) * cos(y), exp(x) * sin(y)]
  /** The integral of f around a circle, divided by 2 pi i */
  const around = (f: (z: C) => C, [x, y]: C, r: number): C => {
    const n = 2000
    let total: C = [0, 0]
    for (let k = 0; k < n; k++) {
      const step: C = [r * cos((2 * PI * k) / n), r * sin((2 * PI * k) / n)]
      const [a, b] = mul(f([x + step[0], y + step[1]]), step)
      total = [total[0] + a / n, total[1] + b / n]
    }
    return total
  }

  it('complex analysis', function () {
    const t = 0.8
    const series = (z: C) => {
      let term: C = [1, 0]
      let total: C = [1, 0]
      for (let n = 1; n < 30; n++) {
        term = mul(term, [z[0] / n, z[1] / n])
        total = [total[0] + term[0], total[1] + term[1]]
      }
      return total
    }
    same('euler-formula', series([0, t])[0], cos(t))
    same('euler-formula', series([0, t])[1], sin(t))
    same('polar-form', Math.hypot(3, 4) * sin(Math.atan2(4, 3)), 4)
    same('de-moivre', power([cos(t), sin(t)], 5)[1], sin(5 * t))
    const plus = cexp([0, t])
    const minus = cexp([0, -t])
    same('complex-sine-cosine', (plus[0] + minus[0]) / 2, cos(t))
    same(
      'complex-sine-cosine',
      over([plus[0] - minus[0], plus[1] - minus[1]], [0, 2])[0],
      sin(t)
    )
    for (const k of [0, 1, 2]) {
      const angle = (t + 2 * PI * k) / 3
      const root: C = [2 ** (1 / 3) * cos(angle), 2 ** (1 / 3) * sin(angle)]
      same('complex-roots', power(root, 3)[0], 2 * cos(t))
    }
    const back = cexp([log(5), Math.atan2(4, 3) + 2 * PI])
    same('complex-logarithm', back[0], 3)
    // z^3 = (x^3 - 3xy^2) + i(3x^2 y - y^3)
    const u = (x: number, y: number) => x ** 3 - 3 * x * y * y
    const v = (x: number, y: number) => 3 * x * x * y - y ** 3
    same(
      'cauchy-riemann',
      slope(x => u(x, 0.7), 1.1),
      slope(y => v(1.1, y), 0.7)
    )
    same(
      'cauchy-riemann',
      slope(y => u(1.1, y), 0.7),
      -slope(x => v(x, 0.7), 1.1)
    )
    same('cauchy-theorem', around(cexp, [1, 1], 2)[0] + 1, 1)
    const a: C = [0.3, 0.2]
    const less = (z: C): C => [z[0] - a[0], z[1] - a[1]]
    same(
      'cauchy-integral-formula',
      around(z => over(cexp(z), less(z)), [0, 0], 2)[0],
      cexp(a)[0]
    )
    same(
      'cauchy-derivatives',
      6 * around(z => over(cexp(z), power(less(z), 4)), [0, 0], 2)[1],
      cexp(a)[1]
    )
    // 1 / (z (z - 1)) + 3 / z: the residues are -1 + 3 and 1
    const poles = (z: C): C => {
      const first = over([1, 0], mul(z, [z[0] - 1, z[1]]))
      const second = over([3, 0], z)
      return [first[0] + second[0], first[1] + second[1]]
    }
    same('residue-theorem', around(poles, [0, 0], 2)[0], 2 + 1)
    same('residue-simple-pole', around(poles, [1, 0], 0.5)[0], 1)
    // e^z / z^3 at 0: half the second derivative of e^z
    same(
      'residue-higher-pole',
      around(z => over(cexp(z), power(z, 3)), [0, 0], 1)[0],
      1 / 2
    )
    // 1 / (z (1 - z)) = 1/z + 1 + z + ... for 0 < |z| < 1: c_2 = 1
    const ring = (z: C) => over([1, 0], mul(z, [1 - z[0], -z[1]]))
    same(
      'laurent-series',
      around(z => over(ring(z), power(z, 3)), [0, 0], 0.5)[0],
      1
    )
    // f = z^2 (z - 1) / (z + 1)^3 has f'/f = 2/z + 1/(z - 1) - 3/(z + 1)
    const quotient = (z: C): C => {
      const one = over([2, 0], z)
      const two = over([1, 0], [z[0] - 1, z[1]])
      const three = over([-3, 0], [z[0] + 1, z[1]])
      return [one[0] + two[0] + three[0], one[1] + two[1] + three[1]]
    }
    same('argument-principle', around(quotient, [0.5, 0], 1)[0], 3)
    same('argument-principle', around(quotient, [0, 0], 2)[0] + 1, 3 - 3 + 1)
    expect(2 * PI * Math.hypot(...around(ring, [0, 0], 0.5))).to.be.at.most(
      (1 / 0.25) * PI
    )
    checked.add('ml-inequality')
  })

  it('vector calculus', function () {
    type V = [number, number, number]
    type Scalar = (p: V) => number
    type Field = (p: V) => V
    const H = 1e-4
    const partial =
      (f: Scalar, axis: number): Scalar =>
      p => {
        const up = [...p] as V
        const down = [...p] as V
        up[axis] += H
        down[axis] -= H
        return (f(up) - f(down)) / (2 * H)
      }
    const grad =
      (f: Scalar): Field =>
      p =>
        [0, 1, 2].map(i => partial(f, i)(p)) as V
    const part =
      (A: Field, i: number): Scalar =>
      p =>
        A(p)[i]
    const div =
      (A: Field): Scalar =>
      p =>
        sum(0, 2, i => partial(part(A, i), i)(p))
    const curl =
      (A: Field): Field =>
      p =>
        [0, 1, 2].map(
          i =>
            partial(part(A, (i + 2) % 3), (i + 1) % 3)(p) -
            partial(part(A, (i + 1) % 3), (i + 2) % 3)(p)
        ) as V
    const lap = (f: Scalar): Scalar => div(grad(f))
    const cross = (a: V, b: V): V => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ]
    const dot = (a: V, b: V) => sum(0, 2, i => a[i] * b[i])
    const equal = (id: string, a: V, b: V) =>
      a.forEach((x, i) => same(id, x + 10, b[i] + 10, 1e-5))
    const p: V = [0.7, -0.4, 1.1]
    const f: Scalar = ([x, y, z]) => x * x * y + sin(z) * y * y + x * z
    const A: Field = ([x, y, z]) => [x * y * z, y * y + z, x * x - z * z * y]
    const B: Field = ([x, y, z]) => [sin(y), x * z, x + y * y]
    const [x, y, z] = p
    equal('gradient', grad(f)(p), [
      2 * x * y + z,
      x * x + 2 * y * sin(z),
      cos(z) * y * y + x,
    ])
    same('divergence', div(A)(p), y * z + 2 * y - 2 * z * y)
    equal('curl', curl(A)(p), [-z * z - 1, x * y - 2 * x, -x * z])
    same('laplacian', lap(f)(p), 2 * y + 2 * sin(z) - sin(z) * y * y, 1e-5)
    // in other coordinates, for a function written in both ways
    const rho = Math.hypot(x, y)
    const phi = Math.atan2(y, x)
    const inCylinder = (rho: number, phi: number, z: number) =>
      f([rho * cos(phi), rho * sin(phi), z])
    same(
      'laplacian-cylindrical',
      slope(s => s * slope(s => inCylinder(s, phi, z), s, H), rho, H) / rho +
        bend(t => inCylinder(rho, t, z), phi) / rho ** 2 +
        bend(z => inCylinder(rho, phi, z), z),
      lap(f)(p),
      1e-5
    )
    const r = Math.hypot(...p)
    const theta = Math.acos(z / r)
    const inBall = (r: number, theta: number, phi: number) =>
      f([r * sin(theta) * cos(phi), r * sin(theta) * sin(phi), r * cos(theta)])
    same(
      'laplacian-spherical',
      slope(s => s * s * slope(s => inBall(s, theta, phi), s, H), r, H) /
        r ** 2 +
        slope(t => sin(t) * slope(t => inBall(r, t, phi), t, H), theta, H) /
          (r * r * sin(theta)) +
        bend(t => inBall(r, theta, t), phi) / (r * sin(theta)) ** 2,
      lap(f)(p),
      1e-5
    )
    const u: V = [2 / 3, -1 / 3, 2 / 3]
    same(
      'directional-derivative',
      slope(s => f([x + s * u[0], y + s * u[1], z + s * u[2]]), 0),
      dot(grad(f)(p), u)
    )
    const [a, b, c]: V[] = [
      [1, 2, -1],
      [0.5, -3, 2],
      [4, 1, 1],
    ]
    same('cross-product', dot(cross(a, b), a) + 1, 1)
    same(
      'cross-product',
      Math.hypot(...cross(a, b)) ** 2 + dot(a, b) ** 2,
      dot(a, a) * dot(b, b)
    )
    equal('cross-product', cross([1, 0, 0], [0, 1, 0]), [0, 0, 1])
    same('scalar-triple-product', dot(a, cross(b, c)), dot(b, cross(c, a)))
    same('scalar-triple-product', dot(a, cross(b, c)), dot(c, cross(a, b)))
    equal(
      'vector-triple-product',
      cross(a, cross(b, c)),
      [0, 1, 2].map(i => b[i] * dot(a, c) - c[i] * dot(a, b)) as V
    )
    // the cube from 0 to 1 and its six faces
    const grid = (g: (s: number, t: number) => number) =>
      integral(s => integral(t => g(s, t), 0, 1, 2), 0, 1, 2)
    same(
      'gauss-theorem',
      integral(z => grid((x, y) => div(A)([x, y, z])), 0, 1, 2),
      grid(
        (s, t) =>
          A([1, s, t])[0] -
          A([0, s, t])[0] +
          A([s, 1, t])[1] -
          A([s, 0, t])[1] +
          A([s, t, 1])[2] -
          A([s, t, 0])[2]
      )
    )
    // the unit square in the plane z = 1, seen from above
    const edge = integral(
      s =>
        A([s, 0, 1])[0] + A([1, s, 1])[1] - A([s, 1, 1])[0] - A([0, s, 1])[1],
      0,
      1
    )
    same(
      'stokes-theorem',
      grid((x, y) => curl(A)([x, y, 1])[2]),
      edge
    )
    same(
      'green-theorem',
      grid(
        (x, y) =>
          partial(part(A, 1), 0)([x, y, 1]) - partial(part(A, 0), 1)([x, y, 1])
      ),
      edge
    )
    const path = (t: number): V => [t, t * t, sin(t)]
    same(
      'gradient-theorem',
      integral(t => dot(grad(f)(path(t)), [1, 2 * t, cos(t)]), 0, 1, 50),
      f([1, 1, sin(1)]) - f([0, 0, 0])
    )
    equal('curl-of-gradient', curl(grad(f))(p), [0, 0, 0])
    same('curl-of-gradient', div(curl(A))(p) + 1, 1, 1e-5)
    const lapA = [0, 1, 2].map(i => lap(part(A, i))(p))
    equal(
      'curl-of-curl',
      curl(curl(A))(p),
      grad(div(A))(p).map((x, i) => x - lapA[i]) as V
    )
    const fA: Field = p => A(p).map(x => f(p) * x) as V
    same(
      'divergence-of-product',
      div(fA)(p),
      f(p) * div(A)(p) + dot(A(p), grad(f)(p))
    )
    equal(
      'divergence-of-product',
      curl(fA)(p),
      curl(A)(p).map((x, i) => f(p) * x + cross(grad(f)(p), A(p))[i]) as V
    )
    same(
      'divergence-of-cross-product',
      div(p => cross(A(p), B(p)))(p),
      dot(B(p), curl(A)(p)) - dot(A(p), curl(B)(p))
    )
    same('volume-elements', integral(s => s, 0, 2) * 2 * PI * 3, PI * 4 * 3)
    same(
      'volume-elements',
      integral(s => s * s, 0, 2) * integral(sin, 0, PI) * 2 * PI,
      (4 / 3) * PI * 8
    )
    // polar coordinates: x_r = cos t, x_t = -r sin t, y_r = sin t, y_t = r cos t
    same('jacobian', cos(0.6) * 2 * cos(0.6) - -2 * sin(0.6) * sin(0.6), 2)
  })

  it('mechanics', function () {
    check('velocity-time', { v: 11, u: 3, a: 2, t: 4 })
    check('distance-time', {
      s: integral(t => 3 + 2 * t, 0, 4),
      u: 3,
      a: 2,
      t: 4,
    })
    check('velocity-distance', { v: 11, u: 3, a: 2, s: 28 })
    // step by step instead of by the formula
    const T = (2 * 20 * sin(0.9)) / g
    const top = 20 * sin(0.9) * (T / 2) - (g * (T / 2) ** 2) / 2
    check('projectile', {
      R: 20 * cos(0.9) * T,
      H: top,
      T,
      u: 20,
      theta: 0.9,
      g,
    })
    same(
      'newton-second-law',
      slope(t => 2 * t ** 3, 1.5),
      2 * 3 * 1.5 ** 2
    )
    same(
      'impulse',
      integral(t => 2 * 6 * t, 0, 2),
      2 * 3 * 4
    )
    // x = t^2 with the mass 2: F = 4, from x = 1 to x = 9
    same('work-energy', 4 * 8, 0.5 * 2 * 6 ** 2 - 0.5 * 2 * 2 ** 2)
    same(
      'power-of-force',
      slope(t => 4 * t * t, 3),
      4 * 6
    )
    same('centripetal-acceleration', -bend(t => 2 * cos(3 * t), 0), 9 * 2)
    check('centripetal-acceleration', { a: 18, v: 6, r: 2, omega: 3 })
    same('centre-of-mass', (1 * 0 + 3 * 4) / 4, 3)
    const hit = { m_1: 2, m_2: 5, u_1: 4, u_2: -1 }
    const v1 = (-3 * 4 + 2 * 5 * -1) / 7
    const v2 = (3 * -1 + 2 * 2 * 4) / 7
    check('elastic-collision', { ...hit, v_1: v1, v_2: v2 })
    same('elastic-collision', 2 * v1 + 5 * v2, 2 * 4 - 5)
    same('elastic-collision', v2 - v1, 4 + 1)
    let speed = 0
    for (let m = 10; m > 4; m -= 1e-4) speed += (3 * 1e-4) / m
    check(
      'rocket-equation',
      { 'Delta v': speed, v_e: 3, m_0: 10, m_f: 4 },
      { tolerance: 1e-4 }
    )
    // a mass at x = 2 that is thrown up: L = m x v, torque = -m g x
    same(
      'torque',
      slope(t => 3 * 2 * (5 - g * t), 0.2),
      -2 * 3 * g
    )
    same(
      'rotation-fixed-axis',
      0.5 * 3 * (2 * 4) ** 2,
      0.5 * (3 * 2 ** 2) * 4 ** 2
    )
    const M = 5
    const disc = (M / (PI * 4)) * 2 * PI * integral(r => r ** 3, 0, 2)
    const ball = integral(
      z => 0.5 * (M / ((4 / 3) * PI * 8)) * PI * (4 - z * z) ** 2,
      -2,
      2
    )
    const rod = (M / 3) * integral(x => x * x, -1.5, 1.5)
    check('moments-of-inertia', {
      I_disc: disc,
      I_sphere: ball,
      I_rod: rod,
      M,
      R: 2,
      L: 3,
    })
    check('parallel-axis', {
      I: (M / 3) * integral(x => x * x, 0, 3),
      I_cm: rod,
      M,
      d: 1.5,
    })
    const earth = { G, M: 5.9722e24, R: 6.371e6 }
    check(
      'newton-gravitation',
      { F: 9.82, U: -6.256e7, G, m_1: earth.M, m_2: 1, r: earth.R },
      { tolerance: 1e-3 }
    )
    check('escape-velocity', { ...earth, v_esc: 11186 }, { tolerance: 1e-3 })
    check(
      'kepler-third-law',
      { T: 365.256 * 86400, G, M: 1.98841e30, a: 1.495979e11 },
      { tolerance: 1e-3 }
    )
    same(
      'simple-pendulum',
      bend(t => 0.01 * cos(sqrt(g / 2) * t), 0.3),
      -(g / 2) * 0.01 * cos(sqrt(g / 2) * 0.3)
    )
    check('simple-pendulum', { T: 2.00641, L: 1, g }, { tolerance: 1e-5 })
    check('spring-mass', {
      F: -8,
      k: 4,
      x: 2,
      T: PI,
      m: 1,
      U: integral(x => 4 * x, 0, 2),
    })
    const gamma = 0.3 / 4
    const swing = (t: number) =>
      5 * exp(-gamma * t) * cos(sqrt(6 / 2 - gamma ** 2) * t + 0.4)
    same(
      'damped-oscillator',
      2 * bend(swing, 1) + 0.3 * slope(swing, 1) + 6 * swing(1) + 1,
      1
    )
    // a free body at rest at (r, 0) seen from a turning frame
    const w = 0.7
    const seen = (t: number) => [2 * cos(w * t), -2 * sin(w * t)]
    const velocity = [0, 1].map(i => slope(t => seen(t)[i], 0.5))
    const acceleration = [0, 1].map(i => bend(t => seen(t)[i], 0.5))
    // w x v = w(-v_y, v_x), w x (w x r) = -w^2 r
    same(
      'rotating-frame',
      acceleration[0],
      2 * w * velocity[1] + w * w * seen(0.5)[0]
    )
    same(
      'rotating-frame',
      acceleration[1],
      -2 * w * velocity[0] + w * w * seen(0.5)[1]
    )
    // L = m x'^2 / 2 - k x^2 / 2
    same('euler-lagrange', bend(t => cos(2 * t), 0.3) + 4 * cos(0.6) + 1, 1)
    same(
      'hamilton-equations',
      slope(t => -2 * sin(2 * t), 0.3),
      -4 * cos(0.6)
    )
  })

  it('waves and optics', function () {
    same(
      'harmonic-motion',
      bend(t => 3 * cos(2 * t + 1), 0.4) + 4 * 3 * cos(1.8) + 1,
      1
    )
    const travelling = (x: number, t: number) => sin(3 * x - 6 * t + 0.2)
    same(
      'wave-equation',
      bend(t => travelling(0.3, t), 0.5),
      4 * bend(x => travelling(x, 0.5), 0.3)
    )
    check(
      'travelling-wave',
      { k: 3, lambda: (2 * PI) / 3, v: 2, omega: 6, f: 6 / (2 * PI) },
      { part: [1, 2] }
    )
    check('standing-wave', {
      y: 2 * 1.5 * sin(0.6) * cos(1.4),
      A: 1.5,
      k: 3,
      x: 0.2,
      omega: 2,
      t: 0.7,
    })
    check('string-wave', { v: 20, T: 4, mu: 0.01, f_n: 30, n: 3, L: 1 })
    same('organ-pipes', 340 / (4 * 0.85), 100)
    same('organ-pipes', (2 * 340) / (2 * 0.85), 400)
    check(
      'sound-speed',
      {
        v: 343.2,
        gamma: 1.4,
        p: 101325,
        rho: 1.2041,
        R,
        T: 293.15,
        M: 0.028965,
      },
      { tolerance: 1e-3 }
    )
    check('sound-level', { beta: 60, I: 1e-6, I_0: 1e-12 })
    check('beats', { f_1: 5, f_2: 4.2, t: 0.37 })
    check('doppler', {
      "f'": 770 * (340 / 320),
      f: 700,
      v: 340,
      v_o: 34,
      v_s: 20,
    })
    check('snell-law', {
      n_1: 1,
      n_2: 1.5,
      theta_1: PI / 6,
      theta_2: Math.asin(1 / 3),
    })
    check(
      'critical-angle',
      { theta_c: (41.81 * PI) / 180, n_2: 1, n_1: 1.5 },
      { tolerance: 1e-4 }
    )
    // an object 30 in front of a lens of 20: the image is real, 60 behind it
    check('lens-equation', { f: 20, v: 60, u: -30, m: -2 })
    // an object 30 in front of a hollow mirror of 20: 60 in front, upside down
    check('mirror-equation', { f: -20, R: -40, v: -60, u: -30, m: -2 })
    // both surfaces bulge outwards: a converging lens
    check('lensmaker', { f: 20, n: 1.5, R_1: 20, R_2: -20 })
    check('double-slit', {
      d: 1e-4,
      theta: Math.asin(0.01),
      m: 2,
      lambda: 5e-7,
      'Delta y': 5e-3,
      D: 1,
    })
    const amplitude = (beta: number) =>
      integral(x => cos(2 * beta * x), -0.5, 0.5)
    check(
      'single-slit',
      { I: () => 4 * amplitude(1.3) ** 2, I_0: 4, beta: 1.3, theta: 0.2 },
      { part: 0 }
    )
    same('single-slit', amplitude(PI) + 1, 1)
    same('grating', 2e-6 * (0.5 - 0.2), 1 * 6e-7)
    check(
      'rayleigh-criterion',
      { theta_min: 2.8e-7, lambda: 5.5e-7, D: 2.4 },
      { tolerance: 5e-3 }
    )
    check('thin-film', {
      n: 4 / 3,
      d: (1.5 * 4e-7) / (8 / 3),
      theta: 0,
      m: 1,
      lambda: 4e-7,
    })
    const inGlass = Math.asin(sin(atan(1.5)) / 1.5)
    same('brewster', atan(1.5) + inGlass, PI / 2)
    check('malus', { I: 1, I_0: 4, theta: PI / 3 })
  })

  it('electromagnetism', function () {
    const k = 8.9875518e9
    same('coulomb-law', 1 / (4 * PI * varepsilon_0), k)
    same(
      'coulomb-law',
      (k * e * e) / (G * m_e * 1.67262192e-27),
      2.2687e39,
      1e-3
    )
    same('point-charge', -slope(r => k / r, 2), k / 4)
    same('gauss-law', (k / 9) * 4 * PI * 9, 1 / varepsilon_0)
    same(
      'field-from-potential',
      k / 5 - k / 2,
      -integral(r => k / r ** 2, 2, 5)
    )
    // a ball with a constant charge density: V = -rho r^2 / (6 eps) inside
    same(
      'poisson-electrostatics',
      (6 * -3) / (6 * varepsilon_0),
      -3 / varepsilon_0
    )
    const d = 1e-3
    const two =
      1 / Math.hypot(3 - (d / 2) * cos(0.6), (d / 2) * sin(0.6)) -
      1 / Math.hypot(3 + (d / 2) * cos(0.6), (d / 2) * sin(0.6))
    same('electric-dipole', two, (d * cos(0.6)) / 9, 1e-5)
    check('parallel-plate-capacitor', {
      C: 8.8541878e-10,
      varepsilon_r: 1,
      varepsilon_0,
      A: 0.01,
      d: 1e-4,
    })
    check(
      'capacitor-energy',
      { U: integral(q => q / 3, 0, 6), C: 3, V: 2, Q: 6 },
      { part: 0 }
    )
    same(
      'capacitor-energy',
      (0.5 * varepsilon_0 * 0.01 * 25) / 1e-4,
      0.5 * varepsilon_0 * (5 / 1e-4) ** 2 * 0.01 * 1e-4
    )
    check('ohm-law', { V: 12, I: 3, R: 4 }, { part: 0 })
    check('resistivity', { R: 0.0168, rho: 1.68e-8, L: 1, A: 1e-6 })
    check('electric-power', { P: 36, V: 12, I: 3, R: 4 })
    // m v^2 / r = q v B
    check('cyclotron', { r: 3, m: 2, v: 6, q: -4, B: 1, omega: 2 })
    same('lorentz-force', (2 * 36) / 3, 4 * 6 * 1)
    const wire =
      (mu_0 / (4 * PI)) *
      integral(z => 0.5 / (0.25 + z * z) ** 1.5, -Infinity, Infinity)
    same('biot-savart', wire, mu_0 / (2 * PI * 0.5))
    same('ampere-law', wire * 2 * PI * 0.5, mu_0)
    check(
      'field-of-wire',
      { B_wire: 2e-5, mu_0, I: 10, r: 0.1, B_solenoid: 4 * PI * 1e-3, n: 1000 },
      { tolerance: 1e-6 }
    )
    same(
      'field-of-wire',
      integral(
        z => (1000 * mu_0 * 0.01) / (2 * (0.01 + z * z) ** 1.5),
        -Infinity,
        Infinity
      ),
      mu_0 * 1000
    )
    check('field-of-loop', {
      B: (mu_0 / (4 * PI)) * ((2 * PI * 0.3) / 0.25) * (0.3 / 0.5),
      mu_0,
      I: 1,
      R: 0.3,
      z: 0.4,
    })
    // a loop that turns in the field: flux = B A cos(wt)
    same(
      'faraday-law',
      -slope(t => 2 * 3 * cos(5 * t), 0.1),
      2 * 3 * 5 * sin(0.5)
    )
    same(
      'inductor',
      integral(t => 2 * 3 * (3 * t), 0, 2),
      0.5 * 2 * 6 ** 2
    )
    // a long coil: L = mu n^2 A l, B = mu n I
    same(
      'inductor',
      0.5 * mu_0 * 1e6 * 0.01 * 4,
      ((mu_0 * 1e3 * 2) ** 2 / (2 * mu_0)) * 0.01
    )
    check(
      'speed-of-light',
      { c, mu_0, varepsilon_0, E_0: c * 2, B_0: 2 },
      { part: [1, 2] }
    )
    // E = cos(z - ct) along x and B = E/c along y
    same(
      'maxwell-differential',
      slope(z => cos(z - 0.5), 0.2),
      -slope(t => cos(0.2 - t * c) / c, 0.5 / c, 1e-5 / c)
    )
    same(
      'maxwell-differential',
      -slope(z => cos(z - 0.5) / c, 0.2),
      mu_0 * varepsilon_0 * slope(t => cos(0.2 - t * c), 0.5 / c, 1e-5 / c)
    )
    same(
      'poynting-vector',
      (1 / mu_0) * (1 / c) * (integral(t => cos(t) ** 2, 0, 2 * PI) / (2 * PI)),
      0.5 * c * varepsilon_0
    )
    same(
      'charge-conservation',
      slope(x => 3 * sin(x - 3 * 0.2), 0.5) +
        slope(t => sin(0.5 - 3 * t), 0.2) +
        1,
      1
    )
    check(
      'skin-depth',
      { delta: 9.22e-3, mu: mu_0, sigma: 5.96e7, omega: 2 * PI * 50 },
      { tolerance: 2e-3 }
    )
  })

  it('thermodynamics', function () {
    check(
      'ideal-gas',
      { p: 101325, V: 0.022414, n: 1, R, T: 273.15, N: N_A, k_B },
      { tolerance: 1e-4 }
    )
    // at the critical point p = a/(27b^2), V = 3nb, T = 8a/(27Rb)
    check('van-der-waals', {
      p: 1 / 27,
      a: 1,
      n: 1,
      V: 3,
      b: 1,
      R: 1,
      T: 8 / 27,
    })
    check('first-law', { 'Delta U': 3, Q: 5, W: 2 }, { part: 0 })
    check('isothermal-work', {
      W: integral(V => (2 * R * 300) / V, 1, 3),
      n: 2,
      R,
      T: 300,
      V_2: 3,
      V_1: 1,
    })
    // step by step: dT = -(gamma - 1) T dV / V
    let T = 300
    for (let V = 1; V < 2; V += 1e-5) T -= (0.4 * T * 1e-5) / V
    same('adiabatic-process', T * 2 ** 0.4, 300, 1e-4)
    same('mayer-relation', 3.5 * R - 2.5 * R, R)
    check('equipartition', {
      U: 1.5 * R * 300,
      f: 3,
      n: 1,
      R,
      T: 300,
      C_V: 1.5 * R,
      gamma: 5 / 3,
    })
    same(
      'entropy',
      integral(T => (2 * 1.5 * R) / T, 300, 450),
      2 * 1.5 * R * log(1.5)
    )
    // engine between 500 and 300 with too little work
    expect(100 / 500 - 70 / 300).to.be.at.most(0)
    checked.add('clausius-inequality')
    check('carnot-efficiency', {
      eta: 0.4,
      W: 40,
      Q_h: 100,
      T_c: 300,
      T_h: 500,
    })
    same('coefficient-of-performance', 60 / 40, 300 / (500 - 300))
    same('coefficient-of-performance', 100 / 40, 60 / 40 + 1)
    // temperatures around the cycle with r = 8
    const [t1, t3] = [300, 1800]
    const t2 = t1 * 8 ** 0.4
    const t4 = t3 / 8 ** 0.4
    check('otto-cycle', { eta: 1 - (t4 - t1) / (t3 - t2), r: 8, gamma: 1.4 })
    // an ideal gas with S = ln V + 1.5 ln T and F = -T ln V - 1.5 T ln T (R = 1)
    const F = (T: number, V: number) => 1.5 * T - T * (log(V) + 1.5 * log(T))
    const S = (T: number, V: number) => log(V) + 1.5 * log(T)
    same('thermodynamic-potentials', F(2, 3), 1.5 * 2 - 2 * S(2, 3))
    same(
      'fundamental-relations',
      slope(V => F(2, V), 3),
      -2 / 3
    )
    same(
      'fundamental-relations',
      slope(T => F(T, 3), 2),
      -S(2, 3)
    )
    same(
      'maxwell-relations',
      slope(V => S(2, V), 3),
      slope(T => T / 3, 2)
    )
    same(
      'maxwell-relations',
      slope(p => S(2, 2 / p), 0.5),
      -slope(T => T / 0.5, 2)
    )
    // at constant S: T = k V^(-2/3), p = T/V
    const s = S(2, 3)
    const Tof = (V: number, S: number) => exp((S - log(V)) / 1.5)
    same(
      'maxwell-relations',
      slope(V => Tof(V, s), 3),
      -slope(S => Tof(3, S) / 3, s)
    )
    const Tp = (p: number, S: number) => exp((S + log(p)) / 2.5)
    same(
      'maxwell-relations',
      slope(p => Tp(p, s), 2 / 3),
      slope(S => Tp(2 / 3, S) / (2 / 3), s)
    )
    // water: 40.66 kJ/mol, half the pressure at about 81 degrees
    check(
      'clausius-clapeyron',
      {
        p_2: 0.5 * 101325,
        p_1: 101325,
        L: 40660 * 1.02,
        R,
        T_2: 354.5,
        T_1: 373.15,
      },
      { part: 1, tolerance: 2e-2 }
    )
    same(
      'clausius-clapeyron',
      slope(T => exp((-4 / R) * (1 / T - 1 / 300)), 300),
      (4 * 1) / (300 * (R * 300))
    )
    same('boltzmann-entropy', k_B * log(2 ** 50), 50 * k_B * log(2))
    const Z = (T: number) => 1 + exp(-1 / T)
    const free = (T: number) => -T * log(Z(T))
    same(
      'partition-function',
      free(0.7) - 0.7 * slope(free, 0.7),
      exp(-1 / 0.7) / Z(0.7)
    )
    const m = 4.65e-26
    const maxwell = (v: number) =>
      sides(byId.get('maxwell-boltzmann')!.tex.split('f(v) = ')[1], {
        m,
        k_B,
        T: 300,
        v,
      })[0].value
    same('maxwell-boltzmann', integral(maxwell, 0, 5000), 1)
    check('molecular-speeds', {
      k_B,
      T: 300,
      m,
      v_rms: sqrt(integral(v => v * v * maxwell(v), 0, 5000)),
      'bar v': integral(v => v * maxwell(v), 0, 5000),
      v_p: sqrt((2 * k_B * 300) / m),
    })
    same(
      'molecular-speeds',
      slope(maxwell, sqrt((2 * k_B * 300) / m), 1e-2) + 1,
      1
    )
    same(
      'heat-conduction',
      -0.8 * slope(x => 300 - 50 * x, 0.1),
      (0.8 * 1 * 10) / 0.2
    )
    check(
      'heat-conduction',
      { 'dot Q': 400, k: 0.8, A: 10, T_1: 300, T_2: 290, L: 0.2 },
      { part: 1 }
    )
    const cool = (t: number) => 20 + 60 * exp(-0.1 * t)
    same('newton-cooling', slope(cool, 3), -0.1 * (cool(3) - 20))
    // the sun
    check(
      'stefan-boltzmann',
      {
        P: 3.828e26,
        varepsilon: 1,
        sigma: 5.670374e-8,
        A: 4 * PI * 6.957e8 ** 2,
        T: 5772,
      },
      { tolerance: 1e-3 }
    )
    same(
      'stefan-boltzmann',
      5.670374e-8,
      (2 * PI ** 5 * k_B ** 4) / (15 * h ** 3 * c * c)
    )
  })

  it('quantum and modern physics', function () {
    // light of 500 nm has 2.48 eV
    check(
      'photon-energy',
      {
        E: 2.4797 * e,
        h,
        f: c / 5e-7,
        c,
        lambda: 5e-7,
        hbar,
        omega: (2 * PI * c) / 5e-7,
        p: 1.32521e-27,
      },
      { tolerance: 1e-4 }
    )
    // an electron after 100 V: 0.1227 nm
    const v = sqrt((200 * e) / m_e)
    check(
      'de-broglie',
      { lambda: 1.2264e-10, h, p: m_e * v, m: m_e, v },
      { tolerance: 1e-3 }
    )
    check('photoelectric-effect', {
      K_max: 0.2 * e,
      h,
      f: (2.5 * e) / h,
      phi: 2.3 * e,
      e,
      V_0: 0.2,
    })
    check(
      'compton',
      {
        "lambda'": 1e-12 + 2.42631e-12,
        lambda: 1e-12,
        h,
        m_e,
        c,
        theta: PI / 2,
      },
      { tolerance: 1e-5 }
    )
    check('bragg-law', { d: 2e-10, theta: PI / 6, n: 1, lambda: 2e-10 })
    const planck = (f: number) =>
      sides(byId.get('planck-law')!.tex.split('u(f, T) = ')[1], {
        h,
        f,
        c,
        k_B,
        T: 5772,
      })[0].value
    same(
      'planck-law',
      integral(x => planck(x * 1e14) * 1e14, 1e-6, 60),
      (4 * 5.670374e-8 * 5772 ** 4) / c
    )
    const perWave = (x: number) => 1 / (x ** 5 * (exp(1 / x) - 1))
    const peak = 2.897772e-3 / ((h * c) / k_B)
    same('wien-law', slope(perWave, peak, 1e-5) / perWave(peak) + 1, 1, 1e-4)
    check('wien-law', { b: 2.897772e-3, mK: 1 }, { part: 1, tolerance: 1e-3 })
    const psi = (x: number) => (2 / PI) ** 0.25 * exp(-x * x)
    same(
      'normalisation',
      integral(x => psi(x) ** 2, -8, 8),
      1
    )
    const dx = sqrt(integral(x => x * x * psi(x) ** 2, -8, 8))
    const dp = sqrt(integral(x => slope(psi, x) ** 2, -8, 8))
    same('uncertainty-principle', dx * dp, 0.5)
    // hbar = m = 1: a free wave cos(kx - wt) + i sin(kx - wt), w = k^2 / 2
    same(
      'schrodinger-time-dependent',
      -slope(t => sin(2 * 0.3 - 2 * t), 0.4),
      -0.5 * bend(x => cos(2 * x - 0.8), 0.3)
    )
    const box = (x: number) => sqrt(2 / 1.5) * sin((3 * PI * x) / 1.5)
    same(
      'particle-in-a-box',
      integral(x => box(x) ** 2, 0, 1.5),
      1
    )
    same(
      'particle-in-a-box',
      (-0.5 * bend(box, 0.4)) / box(0.4),
      (9 * PI * PI) / (2 * 1.5 ** 2)
    )
    check(
      'particle-in-a-box',
      { E_n: 9 * 0.3760301 * e, n: 3, hbar, m: m_e, L: 1e-9, h },
      { part: 0, tolerance: 1e-5 }
    )
    const ground = (x: number) => exp((-x * x) / 2)
    same(
      'schrodinger-stationary',
      -0.5 * bend(ground, 0.6) + 0.18 * ground(0.6),
      0.5 * ground(0.6)
    )
    same(
      'quantum-oscillator',
      -0.5 * bend(x => x * ground(x), 0.6) + 0.18 * 0.6 * ground(0.6),
      1.5 * 0.6 * ground(0.6)
    )
    // [x, d/dx] f = -f
    same(
      'commutator',
      0.6 * slope(ground, 0.6) - slope(x => x * ground(x), 0.6),
      -ground(0.6)
    )
    check(
      'hydrogen-levels',
      { E_n: (-13.6057 * e) / 4, m_e, e, varepsilon_0, h, n: 2, eV: e },
      { tolerance: 1e-3 }
    )
    check(
      'bohr-radius',
      {
        a_0: 5.291772e-11,
        varepsilon_0,
        hbar,
        m_e,
        e,
        m: 1,
        r_n: 4 * 5.291772e-11,
        n: 2,
      },
      { tolerance: 1e-3 }
    )
    // the red line of hydrogen in vacuum (infinitely heavy nucleus)
    check(
      'rydberg-formula',
      { lambda: 6.5611e-7, R_infty: 10973731.6, n_1: 2, n_2: 3, 'm^-1': 1 },
      { tolerance: 1e-3 }
    )
    // the exact result for a rectangular barrier falls with the same exponent
    const tunnel = (L: number) =>
      1 / (1 + Math.sinh(2 * L) ** 2 / (4 * 0.5 * 0.5))
    same('tunnelling', log(tunnel(6) / tunnel(5)), -2 * 2, 1e-4)
    same('fermi-dirac', 1 / (exp(0) + 1), 0.5)
    // the mean number for a state with any number of particles
    const weights = (n: number) => exp(-0.8 * n)
    same(
      'fermi-dirac',
      sum(0, 200, n => n * weights(n)) / sum(0, 200, weights),
      1 / (exp(0.8) - 1)
    )
    check(
      'lorentz-factor',
      { gamma: 1.25, v: 0.6 * c, c, 'Delta t': 5, L: 0.8, L_0: 1 },
      { part: [0, 2] }
    )
    // x^2 - (ct)^2 stays the same
    const moved = (x: number, t: number) => [
      1.25 * (x - 0.6 * t),
      1.25 * (t - 0.6 * x),
    ]
    const [x1, time1] = moved(3, 2)
    same('lorentz-transformation', x1 * x1 - time1 * time1, 9 - 4)
    check('lorentz-transformation', {
      "x'": x1,
      "t'": time1,
      gamma: 1.25,
      x: 3,
      v: 0.6,
      t: 2,
      c: 1,
    })
    check('velocity-addition', { u: 0.8, "u'": 0.5, v: 0.5, c: 1 })
    check('mass-energy', { E: 1.25, gamma: 1.25, m: 1, c: 1, E_0: 1, p: 0.75 })
    // helium 4: 28.3 MeV
    check(
      'binding-energy',
      {
        E_B: 28.2957e6 * e,
        Z: 2,
        m_p: 1.67262192e-27,
        A: 4,
        m_n: 1.6749275e-27,
        M: 6.6446573e-27,
        c,
      },
      { tolerance: 1e-3 }
    )
    same(
      'radioactive-decay',
      slope(t => 5 * exp(-0.3 * t), 2),
      -0.3 * 5 * exp(-0.6)
    )
    same('radioactive-decay', exp(-0.3 * (log(2) / 0.3)), 0.5)
  })

  it('signals and circuits', function () {
    check('resistors-in-series', { R_series: 9, R_1: 3, R_2: 6, R_parallel: 2 })
    check('capacitors-in-series', {
      C_series: 2,
      C_1: 3,
      C_2: 6,
      C_parallel: 9,
    })
    // 12 V or 12 A over 2 and 4
    check('voltage-divider', { V_2: 8, V: 12, R_1: 2, R_2: 4, I_2: 4, I: 12 })
    // the resistance between two corners is the same in both forms
    const [Ra, Rb, Rc] = [5, 2, 3]
    const star = (x: number, y: number) => (x * y) / 10
    check('star-delta', { R_1: 0.6, R_a: Ra, R_b: Rb, R_c: Rc })
    same(
      'star-delta',
      star(Rb, Rc) + star(Rc, Ra),
      1 / (1 / Rc + 1 / (Ra + Rb))
    )
    const load = (x: number) => (12 / (4 + x)) ** 2 * x
    same('maximum-power-transfer', slope(load, 4) + 1, 1)
    check('maximum-power-transfer', {
      P_max: load(4),
      R_L: 4,
      R_th: 4,
      V_th: 12,
    })
    const charge = (t: number) => 5 * (1 - exp(-t / 0.5))
    same('rc-circuit', 0.5 * slope(charge, 0.3) + charge(0.3), 5)
    same('rc-circuit', -0.5 * slope(t => 5 * exp(-t / 0.5), 0.3), 5 * exp(-0.6))
    const current = (t: number) => (12 / 4) * (1 - exp((-4 * t) / 2))
    same('rl-circuit', 2 * slope(current, 0.3) + 4 * current(0.3), 12)
    // i = cos(3t) through R = 4, L = 2, C = 0.1: the peak of the voltage
    const X = 3 * 2 - 1 / 0.3
    const voltage = (t: number) =>
      4 * cos(3 * t) - 6 * sin(3 * t) + sin(3 * t) / 0.3
    const highest = Math.max(
      ...Array.from({ length: 1e4 }, (_, i) => voltage(i * 2.1e-4))
    )
    same('impedance', highest, sqrt(16 + X * X))
    check('lc-resonance', {
      omega_0: 10,
      L: 0.1,
      C: 0.1,
      Q: 0.5,
      R: 2,
      'Delta omega': 20,
    })
    same(
      'rms-value',
      sqrt(integral(t => (325.269 * sin(2 * PI * t)) ** 2, 0, 1)),
      325.269 / sqrt(2)
    )
    same(
      'ac-power',
      integral(
        t => 2 * sqrt(2) * sin(t) * 3 * sqrt(2) * sin(t - 0.5),
        0,
        2 * PI
      ) /
        (2 * PI),
      6 * cos(0.5)
    )
    const phase = (t: number, k: number) =>
      10 * sin(t - (2 * PI * k) / 3) * 2 * sin(t - (2 * PI * k) / 3 - 0.5)
    const line = Math.max(
      ...Array.from(
        { length: 7e3 },
        (_, i) => 10 * sin(i / 1000) - 10 * sin(i / 1000 - (2 * PI) / 3)
      )
    )
    same(
      'three-phase',
      sum(0, 2, k => phase(0.3, k)),
      sqrt(3) * (line / sqrt(2)) * (2 / sqrt(2)) * cos(0.5)
    )
    check('transformer', {
      V_1: 230,
      V_2: 23,
      N_1: 1000,
      N_2: 100,
      I_2: 5,
      I_1: 0.5,
    })
    check(
      'diode-equation',
      {
        I: 4.7e-3,
        I_S: 1e-14,
        V: 0.695,
        n: 1,
        V_T: 0.02585,
        k_B,
        T: 300,
        q: e,
      },
      { tolerance: 2e-2 }
    )
    // the current at the end of the triode region
    const triode = (v: number) => 2 * ((3 - 1) * v - (v * v) / 2)
    same('mosfet-saturation', triode(2), 0.5 * 2 * (3 - 1) ** 2)
    // no current into the input pin, which is at 0 V or at the input voltage
    const [inverted, other] = parts(byId.get('op-amp-gain')!.tex).map(
      tex => sides(tex.split(' = ')[1], { R_f: 4, R_1: 2 })[0].value
    )
    same('op-amp-gain', 3 / 2, (0 - 3 * inverted) / 4)
    same('op-amp-gain', 3 / 2, (3 * other - 3) / 4)
    check('decibel', { G_dB: 20, P_2: 100, P_1: 1, V_2: 10, V_1: 1 })
    check('decibel', { G_dB: 20, P_2: 100, P_1: 1, V_2: -10, V_1: 1 })
    // an RC filter answers a step with 1 - e^-t
    same(
      'system-convolution',
      integral(s => exp(-(0.9 - s)), 0, 0.9),
      1 - exp(-0.9)
    )
    same(
      'z-transform',
      sum(0, 300, n => 0.5 ** n * 1.5 ** -n),
      1 / (1 - 0.5 / 1.5)
    )
    // 3 Hz and 7 Hz look the same with 10 samples in a second
    same('sampling-theorem', cos(2 * PI * 3 * 0.4), cos(2 * PI * 7 * 0.4))
    check(
      'shannon-capacity',
      { C: 29902, B: 3000, S: 1000, N: 1 },
      { tolerance: 1e-4 }
    )
  })

  it('control', function () {
    // y = G (r - H y)
    const y = 5 / (1 + 5 * 0.4)
    same('closed-loop', y, 5 * (1 - 0.4 * y))
    const first = (t: number) => 3 * (1 - exp(-t / 0.5))
    same('first-order-response', 0.5 * slope(first, 0.3) + first(0.3), 3)
    const [zeta, omega_n] = [0.4, 3]
    const answer = (t: number) =>
      sides(
        parts(byId.get('second-order-step-response')!.tex)[0].split(
          'y(t) = '
        )[1],
        {
          zeta,
          omega_n,
          t,
          omega_d: omega_n * sqrt(1 - zeta ** 2),
          theta: Math.acos(zeta),
        }
      )[0].value
    same('second-order-step-response', answer(0) + 1, 1)
    same('second-order-step-response', slope(answer, 0) + 1, 1)
    same(
      'second-order-system',
      bend(answer, 0.7) +
        2 * zeta * omega_n * slope(answer, 0.7) +
        omega_n ** 2 * answer(0.7),
      omega_n ** 2
    )
    const t_p = PI / (omega_n * sqrt(1 - zeta ** 2))
    same('settling-time', slope(answer, t_p) + 1, 1)
    expect(exp(-zeta * omega_n * (4 / (zeta * omega_n)))).to.be.lessThan(0.02)
    check('overshoot', { M_p: answer(t_p) - 1, zeta })
    // G = 4 / (s + 2): the closed loop goes to 4/6
    same('steady-state-error', 1 / (1 + 4 / 2), 1 - 4 / 6)
    // G = 4 / (s (s + 2)) follows t with the delay 1/2
    same('error-constants', 1 / (4 / 2), 0.5)
    // x' = -2x + u
    const state = (t: number) =>
      exp(-2 * t) * 3 + integral(s => exp(-2 * (t - s)) * sin(s), 0, t)
    same('state-space-solution', slope(state, 0.8), -2 * state(0.8) + sin(0.8))
    same(
      'state-space-transfer',
      integral(t => 5 * exp(-2 * t) * exp(-3 * t), 0, 20),
      5 / (3 + 2)
    )
    // s = -1 + 2i is a pole of 1 + K / (s (s + 2)) for K = 5
    const s: C = [-1, 2]
    const open = over([5, 0], mul(s, [1, 2]))
    same('root-locus', Math.hypot(...open), 1)
    same('root-locus', Math.abs(Math.atan2(open[1], open[0])), PI)
    // G = 1 / (s (s + 1)^2): the phase is -180 at w = 1, where |G| = 1/2
    const G1 = over([1, 0], mul([0, 1], power([1, 1], 2)))
    same('stability-margins', Math.atan2(G1[1], G1[0]) ** 2, PI ** 2)
    same('stability-margins', 1 / Math.hypot(...G1), 2)
  })

  it('fluid mechanics', function () {
    check('hydrostatic-pressure', {
      p: 199391.5,
      p_0: 101325,
      rho: 1000,
      g,
      h: 10,
    })
    same('buoyancy', 1000 * g * (0.5 - 0.2) * 2, 1000 * g * 0.6)
    check('bernoulli-fluid', {
      p: 1e5,
      rho: 1000,
      v: 2,
      g: 10,
      z: 1,
      const: 112000,
    })
    same('flow-continuity', 1000 * 0.02 * 3, 1000 * 0.01 * 6)
    check('torricelli', {
      v: sqrt((2 * 101325) / 1000),
      g,
      h: 101325 / 1000 / g,
    })
    // both equations by hand: 2 and 1 with v1 = 3
    check('venturi', {
      Q: 6,
      A_2: 1,
      A_1: 2,
      p_1: 0.5 * 1000 * (36 - 9),
      p_2: 0,
      rho: 1000,
    })
    check('reynolds-number', {
      Re: 1e5,
      rho: 1000,
      v: 1,
      D: 0.1,
      mu: 1e-3,
      nu: 1e-6,
    })
    // the profile (R^2 - r^2) dp / (4 mu L)
    const flow = integral(
      r => (2 * PI * r * ((4 - r * r) * 7)) / (4 * 0.3 * 5),
      0,
      2
    )
    check('poiseuille', { Q: flow, R: 2, 'Delta p': 7, mu: 0.3, L: 5 })
    same(
      'viscosity-law',
      0.3 * -slope(r => ((4 - r * r) * 7) / (4 * 0.3 * 5), 2) * 2 * PI * 2 * 5,
      7 * PI * 4
    )
    const mean = flow / (PI * 4)
    const Re = (900 * mean * 4) / 0.3
    check('darcy-weisbach', {
      h_f: 7 / (900 * g),
      f: 64 / Re,
      Re,
      L: 5,
      D: 4,
      v: mean,
      g,
    })
    const drop = (2 * 1e-6 * (2500 - 1000) * g) / (9 * 1)
    check('stokes-drag', {
      F: (4 / 3) * PI * 1e-9 * 1500 * g,
      mu: 1,
      R: 1e-3,
      v: drop,
      v_t: drop,
      rho_s: 2500,
      rho_f: 1000,
      g,
    })
    check('drag-and-lift', {
      F_D: 90,
      C_D: 0.3,
      rho: 1.2,
      v: 20,
      A: 1.25,
      F_L: 300,
      C_L: 1,
    })
    // flow between plates: u = y (1 - y) G / (2 mu)
    same('navier-stokes', 0.3 * bend(y => (y * (1 - y) * 4) / 0.6, 0.3), -4)
    // the work to make a drop larger: 4 pi R^2 dp = 8 pi R sigma
    same(
      'surface-tension',
      slope(R => 0.07 * 4 * PI * R * R, 2) / (4 * PI * 4),
      (2 * 0.07) / 2
    )
    check(
      'capillary-rise',
      { h: 0.01484, sigma: 0.0728, theta: 0, rho: 1000, g, r: 1e-3 },
      { tolerance: 1e-3 }
    )
    check(
      'mach-number',
      { Ma: 2, v: 686.4, a: 343.2, gamma: 1.4, R_s: 287.05, T: 293.15 },
      { tolerance: 1e-3 }
    )
  })

  it('strength of materials', function () {
    check('stress-and-strain', {
      sigma: 2e8,
      F: 2e4,
      A: 1e-4,
      varepsilon: 1e-3,
      'Delta L': 2e-3,
      L: 2,
      E: 2e11,
    })
    check('elongation-of-bar', { delta: 2e-3, F: 2e4, L: 2, A: 1e-4, E: 2e11 })
    check('thermal-stress', {
      'Delta L': 1.2e-3,
      alpha: 1.2e-5,
      L: 2,
      'Delta T': 50,
      sigma: 1.2e8,
      E: 2e11,
    })
    check('thermal-stress', {
      'Delta L': -1.2e-3,
      alpha: 1.2e-5,
      L: 2,
      'Delta T': -50,
      sigma: -1.2e8,
      E: 2e11,
    })
    check('thermal-stress', {
      'Delta L': -1.2e-3,
      alpha: -1.2e-5,
      L: 2,
      'Delta T': 50,
      sigma: 1.2e8,
      E: 2e11,
    })
    check('shear-stress', { tau: 50, V: 100, A: 2, G: 25, gamma: 2 })
    check('poisson-ratio', {
      nu: 0.3,
      varepsilon_lateral: -3e-4,
      varepsilon_axial: 1e-3,
    })
    check('elastic-constants', { E: 200, nu: 0.25, G: 80, K: 400 / 3 })
    // the same pressure on all sides: 3 eps = -p / K
    const strain = (-1 / 200) * (1 - 0.25 * 2)
    check('hooke-law-3d', {
      varepsilon_x: strain,
      E: 200,
      sigma_x: -1,
      sigma_y: -1,
      sigma_z: -1,
      nu: 0.25,
    })
    same('hooke-law-3d', 3 * strain, -1 / (400 / 3))
    check('bending-stress', {
      M: 500,
      I: 2e-6,
      sigma: 5e6,
      y: 0.02,
      E: 2e11,
      R: 800,
    })
    same(
      'bending-stress',
      integral(y => (((500 * y) / 2e-6) * y * (2e-6 * 12)) / 1e-3, -0.05, 0.05),
      500
    )
    check(
      'second-moment-of-area',
      {
        I_rectangle: integral(y => 2 * y * y, -1.5, 1.5),
        b: 2,
        h: 3,
        I_circle: integral(y => 2 * sqrt(4 - y * y) * y * y, -2, 2, 4000),
        d: 4,
      },
      { tolerance: 1e-6 }
    )
    // in a rectangle the shear stress adds up to the shear force
    same(
      'beam-shear-stress',
      integral(
        y => ((10 * (2 * (2.25 - y * y))) / 2 / (4.5 * 2)) * 2,
        -1.5,
        1.5
      ),
      10
    )
    // a cantilever from 0 to L = 2, with a force at the end and a load
    const EI = 7
    const twice = (moment: (x: number) => number, x: number) =>
      integral(s => (x - s) * moment(s), 0, x) / EI
    check('cantilever-deflection', {
      delta_F: -twice(x => -3 * (2 - x), 2),
      F: 3,
      L: 2,
      E: 7,
      I: 1,
      delta_w: -twice(x => (-5 * (2 - x) ** 2) / 2, 2),
      w: 5,
    })
    // a beam on two supports, where y(0) = y(L) = 0
    const sag = (moment: (x: number) => number) => {
      const end =
        integral(s => (2 - s) * moment(s), 0, 1) +
        integral(s => (2 - s) * moment(s), 1, 2)
      return end / EI / 2 - twice(moment, 1)
    }
    check('simply-supported-deflection', {
      delta_F: sag(x => (x < 1 ? 1.5 * x : 1.5 * (2 - x))),
      F: 3,
      L: 2,
      E: 7,
      I: 1,
      delta_w: sag(x => (5 * x * (2 - x)) / 2),
      w: 5,
    })
    same(
      'load-shear-moment',
      bend(x => (5 * x * (2 - x)) / 2, 0.7),
      -5
    )
    const J = integral(r => 2 * PI * r ** 3, 0, 1.5)
    check('torsion', {
      T: 7,
      J,
      tau: (7 * 1.2) / J,
      r: 1.2,
      G: 50,
      theta: (7 * 4) / (50 * J),
      L: 4,
      d: 3,
    })
    // the stress on all planes
    const normal = (t: number) =>
      50 * cos(t) ** 2 - 10 * sin(t) ** 2 + 2 * 40 * sin(t) * cos(t)
    const planes = Array.from({ length: 31416 }, (_, i) => normal(i / 1e4))
    check(
      'principal-stresses',
      {
        'sigma_1,2': Math.max(...planes),
        sigma_x: 50,
        sigma_y: -10,
        tau_xy: 40,
      },
      { sign: 1, tolerance: 1e-6 }
    )
    check(
      'principal-stresses',
      {
        'sigma_1,2': Math.min(...planes),
        sigma_x: 50,
        sigma_y: -10,
        tau_xy: 40,
      },
      { sign: -1, tolerance: 1e-6 }
    )
    // pure shear: sqrt(3) tau
    check('von-mises', { sigma_v: sqrt(3) * 10, sigma_1: 10, sigma_2: -10 })
    same(
      'euler-buckling',
      -EI * bend(x => sin((PI * x) / 2), 0.7),
      ((PI * PI * EI) / 4) * sin((0.7 * PI) / 2)
    )
    // half a cylinder of the length 1: p d = 2 t sigma
    check('thin-cylinder', {
      sigma_h: 100,
      p: 2,
      d: 1,
      t: 0.01,
      sigma_l: (2 * (PI / 4)) / (PI * 0.01),
    })
    check('strain-energy', {
      U: 0.5 * 2e4 * 2e-3,
      F: 2e4,
      L: 2,
      A: 1e-4,
      E: 2e11,
      u: 20 / 2e-4,
      sigma: 2e8,
    })
  })

  it('chemistry', function () {
    check('ph', { pH: 3, '[H^+]': 1e-3, pOH: 11 })
    check(
      'henderson-hasselbalch',
      { pH: 5.0555, p: 1, K_a: 4.7545, '[A^-]': 0.2, '[HA]': 0.1 },
      { tolerance: 1e-5 }
    )
    // x^2 / (0.1 - x) = Ka
    const x = (-1.8e-5 + sqrt(1.8e-5 ** 2 + 4 * 1.8e-6)) / 2
    check(
      'acid-dissociation',
      { K_a: 1.8e-5, '[H^+]': x, '[A^-]': x, '[HA]': 0.1 - x, c: 0.1 },
      { tolerance: 1e-2 }
    )
    // N2 + 3 H2 = 2 NH3 from partial pressures: p = [X] R T
    same(
      'equilibrium-constant',
      (2 * 9) ** 2 / (1 * 9 * (3 * 9) ** 3),
      (4 / 27) * 9 ** -2
    )
    const K = exp(5000 / (R * 298))
    same('gibbs-reaction', -R * 298 * log(K), -5000)
    const Kof = (T: number) => exp(-(8000 - T * 20) / (R * T))
    same(
      'vant-hoff',
      log(Kof(350) / Kof(300)),
      (-8000 / R) * (1 / 350 - 1 / 300)
    )
    // 59 mV for a factor of ten
    same('nernst-equation', ((R * 298.15) / F) * log(10), 0.05916, 1e-4)
    same('cell-free-energy', -2 * F * 1.1, -212267, 1e-4)
    // one faraday sets one mole of silver free
    check('faraday-electrolysis', { m: 107.87, M: 107.87, I: 1, t: F, z: 1, F })
    const rate = (T: number) => 1e10 * exp(-50000 / (R * T))
    check('arrhenius', {
      k: rate(300),
      A: 1e10,
      E_a: 50000,
      R,
      T: 300,
      k_2: rate(310),
      k_1: rate(300),
      T_1: 300,
      T_2: 310,
    })
    const A1 = (t: number) => 2 * exp(-0.3 * t)
    same('first-order-reaction', -slope(A1, 1.5), 0.3 * A1(1.5))
    same('first-order-reaction', A1(log(2) / 0.3), 1)
    const A2 = (t: number) => 1 / (1 / 2 + 0.3 * t)
    same('second-order-reaction', -slope(A2, 1.5), 0.3 * A2(1.5) ** 2)
    same('second-order-reaction', A2(1 / (0.3 * 2)), 1)
    same('rate-law', -slope(A2, 1.5), 0.3 * A2(1.5) ** 2)
    check('michaelis-menten', { v: 5, v_max: 10, '[S]': 3, K_M: 3 })
    check('beer-lambert', {
      A: 2,
      I_0: 100,
      I: 1,
      varepsilon: 200,
      l: 1,
      c: 0.01,
    })
    same('raoult-law', 0.25 * 100 + 0.75 * 40, 55)
    // sea water freezes near -1.9 degrees, and its osmotic pressure is 27 bar
    same('colligative-properties', 2 * 1.86 * 0.51, 1.9, 1e-2)
    check(
      'osmotic-pressure',
      { Pi: 27.3e5, i: 2, c: 551, R, T: 298 },
      { tolerance: 1e-2 }
    )
    // methane: -393.5 - 2 x 285.8 + 74.6
    same('hess-law', -393.5 + 2 * -285.8 - (-74.6 + 2 * 0), -890.5)
  })

  it('leaves few formulas to reading alone', function () {
    const left = FORMULAS.map(({ id }) => id).filter(id => !checked.has(id))
    expect(left).to.deep.equal(READ_ONLY)
  })
})

function fact(n: number): number {
  return n <= 1 ? 1 : n * fact(n - 1)
}
