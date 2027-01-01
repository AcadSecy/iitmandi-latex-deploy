import { expect } from 'chai'
import {
  add,
  equal,
  isOne,
  isZero,
  mul,
  neg,
  ONE,
  parseRational,
  Rational,
  rational,
  rationalLatex,
  ZERO,
} from '../../frontend/js/rational'
import {
  applyOperation,
  characteristicPolynomial,
  determinant,
  Echelon,
  equalMatrices,
  evaluate,
  identity,
  inverse,
  luDecomposition,
  Matrix,
  multiply,
  nullSpace,
  quadraticRoots,
  rationalRoots,
  reducedRowEchelon,
  rowEchelon,
  solve,
  transpose,
} from '../../frontend/js/linear-algebra'

// the same "random" numbers in every run
function generator(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296
  }
}
const random = generator(2027)
const whole = (from: number, to: number) =>
  from + Math.floor(random() * (to - from + 1))
const fraction = () =>
  random() < 0.6 ? rational(whole(-9, 9)) : rational(whole(-9, 9), whole(1, 7))
const randomMatrix = (rows: number, columns: number, zeros = 0.2): Matrix =>
  Array.from({ length: rows }, () =>
    Array.from({ length: columns }, () =>
      random() < zeros ? ZERO : fraction()
    )
  )
// a product of two thin matrices has at most their rank
const thinMatrix = (rows: number, columns: number, rank: number) =>
  multiply(randomMatrix(rows, rank), randomMatrix(rank, columns))
const matrix = (rows: number[][]): Matrix =>
  rows.map(row => row.map(value => rational(value)))
const expectSame = (a: Matrix, b: Matrix) =>
  expect(a.map(row => row.map(rationalLatex))).to.deep.equal(
    b.map(row => row.map(rationalLatex))
  )

// by the definition: the sum over all permutations
function leibniz(m: Matrix, row = 0, used: number[] = []): Rational {
  if (row === m.length) return ONE
  let sum = ZERO
  for (let c = 0; c < m.length; c++) {
    if (used.includes(c)) continue
    const before = used.filter(other => other > c).length
    const part = mul(m[row][c], leibniz(m, row + 1, [...used, c]))
    sum = add(sum, before % 2 ? neg(part) : part)
  }
  return sum
}

function expectEchelon({ matrix, pivots }: Echelon, reduced: boolean) {
  pivots.forEach((c, r) => {
    if (r > 0) expect(c).to.be.greaterThan(pivots[r - 1])
    expect(matrix[r].slice(0, c).every(isZero)).to.be.true
    expect(isZero(matrix[r][c])).to.be.false
    matrix.forEach((row, other) => {
      if (other > r) expect(isZero(row[c])).to.be.true
      if (reduced && other < r) expect(isZero(row[c])).to.be.true
    })
    if (reduced) expect(isOne(matrix[r][c])).to.be.true
  })
  expect(matrix.slice(pivots.length).every(row => row.every(isZero))).to.be.true
}

function expectStepsLeadThere(start: Matrix, { steps, matrix }: Echelon) {
  let current = start
  for (const step of steps) {
    // operations over one arrow never use a row that another one changes
    const changed = step.operations.map(({ row }) => row)
    for (const operation of step.operations) {
      if (operation.kind === 'add')
        expect(changed).not.to.include(operation.from)
      if (operation.kind === 'scale') expect(isZero(operation.by)).to.be.false
      current = applyOperation(current, operation)
    }
    expectSame(current, step.matrix)
  }
  expectSame(current, matrix)
}

describe('matrix tools: fractions', function () {
  it('reads whole numbers, decimals and fractions exactly', function () {
    const value = (text: string) => {
      const parsed = parseRational(text)
      return parsed && rationalLatex(parsed)
    }
    expect(value('12')).to.equal('12')
    expect(value(' - 7 ')).to.equal('-7')
    expect(value('0.1')).to.equal('\\frac{1}{10}')
    expect(value('.5')).to.equal('\\frac{1}{2}')
    expect(value('5.')).to.equal('5')
    expect(value('-1.25')).to.equal('-\\frac{5}{4}')
    expect(value('6/4')).to.equal('\\frac{3}{2}')
    expect(value('-6/-4')).to.equal('\\frac{3}{2}')
    expect(value('1/(-3)')).to.equal('-\\frac{1}{3}')
    expect(value('\\frac{3}{4}')).to.equal('\\frac{3}{4}')
    expect(value('-\\dfrac{ 10 }{ 5 }')).to.equal('-2')
    expect(value('\\frac12')).to.equal('\\frac{1}{2}')
    expect(value('1.5e-3')).to.equal('\\frac{3}{2000}')
    expect(value('2E3')).to.equal('2000')
  })

  it('knows what is not a number', function () {
    for (const text of [
      '',
      '-',
      '.',
      'a',
      '1/0',
      '\\frac{1}{0}',
      '1/2/3',
      '1 2',
      '1,5',
      '50%',
      '1e999',
      '9'.repeat(31),
      '--1',
      'e5',
    ]) {
      expect(parseRational(text), text).to.be.null
    }
  })
})

describe('matrix tools: linear algebra', function () {
  this.timeout(60000)

  it('finds determinants that agree with the definition', function () {
    for (let i = 0; i < 120; i++) {
      const size = whole(1, 5)
      const a = i % 5 ? randomMatrix(size, size) : thinMatrix(size, size, 2)
      const { value, echelon } = determinant(a)
      expect(rationalLatex(value)).to.equal(rationalLatex(leibniz(a)))
      expectStepsLeadThere(a, echelon)
      expect(equal(determinant(transpose(a)).value, value)).to.be.true
    }
  })

  it('finds determinants that multiply', function () {
    for (let i = 0; i < 60; i++) {
      const size = whole(1, 8)
      const a = randomMatrix(size, size)
      const b = randomMatrix(size, size)
      expect(
        equal(
          determinant(multiply(a, b)).value,
          mul(determinant(a).value, determinant(b).value)
        )
      ).to.be.true
    }
  })

  it('finds inverses that give I from both sides', function () {
    let singular = 0
    for (let i = 0; i < 120; i++) {
      const size = whole(1, 8)
      const a =
        i % 6 ? randomMatrix(size, size, 0.4) : thinMatrix(size, size, 3)
      const { value } = inverse(a)
      if (isZero(determinant(a).value)) {
        singular++
        expect(value).to.be.null
        continue
      }
      expectSame(multiply(a, value!), identity(size))
      expectSame(multiply(value!, a), identity(size))
    }
    expect(singular).to.be.greaterThan(5)
  })

  it('finds echelon forms by steps that lead there', function () {
    for (let i = 0; i < 200; i++) {
      const rows = whole(1, 8)
      const columns = whole(1, 8)
      const a =
        i % 3
          ? randomMatrix(rows, columns, 0.5)
          : thinMatrix(rows, columns, whole(1, 3))
      const echelon = rowEchelon(a)
      expectEchelon(echelon, false)
      expectStepsLeadThere(a, echelon)
      const reduced = reducedRowEchelon(a)
      expectEchelon(reduced, true)
      expectStepsLeadThere(a, reduced)
      expect(reduced.pivots).to.deep.equal(echelon.pivots)
      // the reduced form does not depend on the way there
      const shuffled = [...a].reverse()
      expectSame(reducedRowEchelon(shuffled).matrix, reduced.matrix)
      // row rank is column rank
      expect(rowEchelon(transpose(a)).pivots.length).to.equal(
        echelon.pivots.length
      )
      if (i % 3 === 0) expect(echelon.pivots.length).to.be.at.most(3)
    }
  })

  it('solves Ax = b in all three cases', function () {
    const seen = { none: 0, unique: 0, many: 0 }
    for (let i = 0; i < 300; i++) {
      const rows = whole(1, 6)
      const columns = whole(1, 6)
      const a =
        i % 2
          ? randomMatrix(rows, columns, 0.3)
          : thinMatrix(rows, columns, whole(1, 2))
      const known = randomMatrix(columns, 1)
      const b = i % 3 ? multiply(a, known) : randomMatrix(rows, 1)
      const { solution, echelon } = solve(
        a,
        b.map(([value]) => value)
      )
      const augmented = a.map((row, r) => [...row, ...b[r]])
      expectStepsLeadThere(augmented, echelon)
      seen[solution.kind]++
      const rank = rowEchelon(a).pivots.length
      const augmentedRank = rowEchelon(augmented).pivots.length
      if (solution.kind === 'none') {
        expect(augmentedRank).to.equal(rank + 1)
        expect(i % 3).to.equal(0)
        continue
      }
      expect(augmentedRank).to.equal(rank)
      expect(solution.kind).to.equal(rank === columns ? 'unique' : 'many')
      const column = (values: Rational[]) => values.map(value => [value])
      expectSame(multiply(a, column(solution.particular)), b)
      expect(solution.directions.length).to.equal(columns - rank)
      for (const direction of solution.directions) {
        expect(multiply(a, column(direction)).every(([v]) => isZero(v))).to.be
          .true
      }
      if (solution.directions.length > 0) {
        expect(rowEchelon(solution.directions).pivots.length).to.equal(
          solution.directions.length
        )
      }
    }
    expect(seen.none).to.be.greaterThan(20)
    expect(seen.unique).to.be.greaterThan(20)
    expect(seen.many).to.be.greaterThan(20)
  })

  it('finds PA = LU for every shape', function () {
    let swaps = 0
    for (let i = 0; i < 150; i++) {
      const rows = whole(1, 8)
      const columns = i % 2 ? rows : whole(1, 8)
      const a = randomMatrix(rows, columns, 0.5)
      const { lower, upper, permutation, swapped } = luDecomposition(a)
      if (swapped) swaps++
      expectSame(multiply(permutation, a), multiply(lower, upper))
      if (!swapped) expectSame(permutation, identity(rows))
      expectSame(multiply(permutation, transpose(permutation)), identity(rows))
      lower.forEach((row, r) =>
        row.forEach((value, c) => {
          if (r === c) expect(isOne(value)).to.be.true
          if (c > r) expect(isZero(value)).to.be.true
        })
      )
      upper.forEach(
        (row, r) => expect(row.slice(0, r).every(isZero)).to.be.true
      )
    }
    expect(swaps).to.be.greaterThan(20)
  })

  it('finds characteristic polynomials: p(x) = det(xI - A) and p(A) = 0', function () {
    for (let i = 0; i < 60; i++) {
      const size = whole(1, 6)
      const a = randomMatrix(size, size)
      const p = characteristicPolynomial(a)
      expect(p.length).to.equal(size + 1)
      expect(isOne(p[size])).to.be.true
      const x = fraction()
      const shifted = a.map((row, r) =>
        row.map((value, c) => (r === c ? add(x, neg(value)) : neg(value)))
      )
      expect(equal(evaluate(p, x), determinant(shifted).value)).to.be.true
      // Cayley and Hamilton
      let sum = identity(size).map(row => row.map(() => ZERO))
      for (let k = size; k >= 0; k--) {
        sum = multiply(sum, a).map((row, r) =>
          row.map((value, c) => (r === c ? add(value, p[k]) : value))
        )
      }
      expect(sum.every(row => row.every(isZero))).to.be.true
    }
  })

  it('finds every rational eigenvalue with its multiplicity and vectors', function () {
    for (let i = 0; i < 60; i++) {
      const size = whole(1, 6)
      const values = Array.from({ length: size }, () =>
        random() < 0.3 ? rational(whole(-5, 5), 2) : rational(whole(-3, 3))
      )
      // S D S^-1 has the eigenvalues that are in D
      let s = randomMatrix(size, size)
      while (isZero(determinant(s).value)) s = randomMatrix(size, size)
      const d = identity(size).map((row, r) => row.map(v => mul(v, values[r])))
      const a = multiply(multiply(s, d), inverse(s).value!)
      const { roots, rest } = rationalRoots(characteristicPolynomial(a))
      expect(rest).to.deep.equal([ONE])
      expect(roots.reduce((sum, { times }) => sum + times, 0)).to.equal(size)
      for (const { value, times } of roots) {
        expect(values.filter(other => equal(other, value)).length).to.equal(
          times
        )
        const shifted = a.map((row, r) =>
          row.map((v, c) => (r === c ? add(v, neg(value)) : v))
        )
        const vectors = nullSpace(shifted)
        expect(vectors.length).to.equal(times)
        for (const vector of vectors) {
          expect(vector.some(v => !isZero(v))).to.be.true
          expect(vector.every(v => v.d === 1n)).to.be.true
          const column = vector.map(v => [v])
          expect(
            equalMatrices(
              multiply(a, column),
              column.map(([v]) => [mul(v, value)])
            )
          ).to.be.true
        }
      }
    }
  })

  it('leaves the part without rational roots', function () {
    // (x - 3)^2 (x^2 - 2) and x^3 - 2
    const first = [-18, 12, 7, -6, 1].map(value => rational(value))
    const { roots, rest } = rationalRoots(first)
    expect(
      roots.map(({ value, times }) => [Number(value.n), times])
    ).to.deep.equal([[3, 2]])
    expect(rest.map(rationalLatex)).to.deep.equal(['-2', '0', '1'])
    const cubic = rationalRoots([-2, 0, 0, 1].map(value => rational(value)))
    expect(cubic.roots).to.deep.equal([])
    expect(cubic.rest.length).to.equal(4)
  })

  it('finds large roots quickly', function () {
    const huge = 10n ** 40n + 7n
    const { roots } = rationalRoots([
      rational(huge * 6n),
      rational(-huge - 6n),
      ONE,
    ])
    expect(roots.map(({ value }) => value.n)).to.deep.equal([6n, huge])
  })

  it('writes the other roots of a quadratic exactly', function () {
    for (let i = 0; i < 300; i++) {
      const b = fraction()
      const c = fraction()
      if (rationalRoots([c, b, ONE]).roots.length > 0) continue
      const { middle, factor, radicand, imaginary } = quadraticRoots([c, b])
      // the roots add up to -b and multiply to c
      expect(equal(add(middle, middle), neg(b))).to.be.true
      const square = mul(mul(factor, factor), rational(radicand))
      expect(
        equal(add(mul(middle, middle), imaginary ? square : neg(square)), c)
      ).to.be.true
      expect(radicand % 4n === 0n || radicand % 9n === 0n).to.be.false
    }
  })

  it('gives the results of a worked example', function () {
    const a = matrix([
      [2, 1, 1],
      [4, -6, 0],
      [-2, 7, 2],
    ])
    expect(rationalLatex(determinant(a).value)).to.equal('-16')
    const { solution } = solve(a, [rational(5), rational(-2), rational(9)])
    expect(solution).to.deep.equal({
      kind: 'unique',
      particular: [ONE, ONE, rational(2)],
      directions: [],
      free: [],
    })
  })

  it('finds rational roots of large polynomials quickly', function () {
    const a: Matrix = [
      [
        rational(-31778761695n, 1n),
        rational(-25159311957n, 7n),
        rational(-70917841330n, 79n),
        rational(1234567891n, 13n),
      ],
      [
        rational(-15729211628n, 19n),
        rational(250061515888n, 83n),
        rational(-709962871816n, 97n),
        rational(987654321n, 17n),
      ],
      [
        rational(5555555551n, 23n),
        rational(-4444444447n, 29n),
        rational(3333333331n, 31n),
        rational(-2222222227n, 37n),
      ],
      [
        rational(1111111111n, 41n),
        rational(7777777773n, 43n),
        rational(-8888888887n, 47n),
        rational(6666666661n, 53n),
      ],
    ]
    const p = characteristicPolynomial(a)
    const start = Date.now()
    const { roots, rest } = rationalRoots(p)
    expect(Date.now() - start).to.be.lessThan(200)
    expect(roots).to.deep.equal([])
    expect(rest).to.have.length(5)
  })
})
