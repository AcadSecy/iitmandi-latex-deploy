import {
  add,
  div,
  equal,
  gcd,
  isOne,
  isZero,
  mul,
  neg,
  ONE,
  rational,
  Rational,
  sign,
  sub,
  ZERO,
} from './rational'

export type Matrix = Rational[][]

export type RowOperation =
  | { kind: 'swap'; row: number; with: number }
  | { kind: 'scale'; row: number; by: Rational }
  /** Adds `times` times the row `from` */
  | { kind: 'add'; row: number; from: number; times: Rational }

/** Row operations that go over one arrow, and the matrix after them */
export type Step = { operations: RowOperation[]; matrix: Matrix }

export const identity = (size: number): Matrix =>
  Array.from({ length: size }, (_, r) =>
    Array.from({ length: size }, (_, c) => (r === c ? ONE : ZERO))
  )

export const transpose = <T>(matrix: T[][]): T[][] =>
  matrix[0].map((_, c) => matrix.map(row => row[c]))

export const multiply = (a: Matrix, b: Matrix): Matrix =>
  a.map(row =>
    b[0].map((_, c) =>
      row.reduce((sum, value, k) => add(sum, mul(value, b[k][c])), ZERO)
    )
  )

export const equalMatrices = (a: Matrix, b: Matrix) =>
  a.length === b.length &&
  a.every(
    (row, r) =>
      row.length === b[r].length &&
      row.every((value, c) => equal(value, b[r][c]))
  )

export const augment = (a: Matrix, b: Matrix): Matrix =>
  a.map((row, r) => [...row, ...b[r]])

export function applyOperation(matrix: Matrix, operation: RowOperation) {
  const next = matrix.map(row => [...row])
  switch (operation.kind) {
    case 'swap':
      next[operation.row] = matrix[operation.with]
      next[operation.with] = matrix[operation.row]
      break
    case 'scale':
      next[operation.row] = matrix[operation.row].map(value =>
        mul(value, operation.by)
      )
      break
    case 'add':
      next[operation.row] = matrix[operation.row].map((value, c) =>
        add(value, mul(matrix[operation.from][c], operation.times))
      )
  }
  return next
}

function step(matrix: Matrix, operations: RowOperation[]): Step {
  return { operations, matrix: operations.reduce(applyOperation, matrix) }
}

export type Echelon = {
  steps: Step[]
  matrix: Matrix
  /** The column of the first number in each row that is not all zero */
  pivots: number[]
}

const last = (steps: Step[], start: Matrix) =>
  steps.length > 0 ? steps[steps.length - 1].matrix : start

/**
 * Row echelon form by swaps and by adding multiples of rows only. Pivots are
 * looked for in the first `columns` columns (all by default).
 */
export function rowEchelon(start: Matrix, columns = start[0].length): Echelon {
  const steps: Step[] = []
  const pivots: number[] = []
  let matrix = start
  for (let c = 0; c < columns && pivots.length < start.length; c++) {
    const row = pivots.length
    const found = matrix.findIndex(
      (values, r) => r >= row && !isZero(values[c])
    )
    if (found === -1) continue
    if (found !== row) {
      steps.push(step(matrix, [{ kind: 'swap', row, with: found }]))
      matrix = last(steps, start)
    }
    const operations: RowOperation[] = []
    for (let r = row + 1; r < matrix.length; r++) {
      if (isZero(matrix[r][c])) continue
      const times = neg(div(matrix[r][c], matrix[row][c]))
      operations.push({ kind: 'add', row: r, from: row, times })
    }
    if (operations.length > 0) {
      steps.push(step(matrix, operations))
      matrix = last(steps, start)
    }
    pivots.push(c)
  }
  return { steps, matrix, pivots }
}

/** Reduced row echelon form: pivots are 1, with zeros above and below them */
export function reducedRowEchelon(
  start: Matrix,
  columns = start[0].length
): Echelon {
  const { steps, matrix: echelon, pivots } = rowEchelon(start, columns)
  let matrix = echelon
  for (let row = pivots.length - 1; row >= 0; row--) {
    const c = pivots[row]
    const pivot = matrix[row][c]
    if (!isOne(pivot)) {
      steps.push(step(matrix, [{ kind: 'scale', row, by: div(ONE, pivot) }]))
      matrix = last(steps, start)
    }
    const operations: RowOperation[] = []
    for (let r = row - 1; r >= 0; r--) {
      if (isZero(matrix[r][c])) continue
      operations.push({
        kind: 'add',
        row: r,
        from: row,
        times: neg(matrix[r][c]),
      })
    }
    if (operations.length > 0) {
      steps.push(step(matrix, operations))
      matrix = last(steps, start)
    }
  }
  return { steps, matrix, pivots }
}

/** The determinant from the echelon form: each swap changes its sign */
export function determinant(matrix: Matrix) {
  const echelon = rowEchelon(matrix)
  const swaps = echelon.steps.filter(({ operations }) =>
    operations.some(({ kind }) => kind === 'swap')
  ).length
  const diagonal = echelon.matrix.map((row, r) => row[r])
  const product = diagonal.reduce(mul, ONE)
  return {
    value: swaps % 2 ? neg(product) : product,
    swaps,
    diagonal,
    echelon,
  }
}

export function inverse(matrix: Matrix) {
  const size = matrix.length
  const echelon = reducedRowEchelon(augment(matrix, identity(size)), size)
  return {
    value:
      echelon.pivots.length === size
        ? echelon.matrix.map(row => row.slice(size))
        : null,
    echelon,
  }
}

export type Solution =
  | { kind: 'none'; row: number }
  | {
      kind: 'unique' | 'many'
      particular: Rational[]
      /** One vector for each free unknown */
      directions: Rational[][]
      free: number[]
    }

function readSolution({ matrix, pivots }: Echelon, unknowns: number): Solution {
  const row = matrix.findIndex(
    (values, r) => r >= pivots.length && !isZero(values[unknowns])
  )
  if (row !== -1) return { kind: 'none', row }
  const free = Array.from({ length: unknowns }, (_, c) => c).filter(
    c => !pivots.includes(c)
  )
  const particular = new Array<Rational>(unknowns).fill(ZERO)
  pivots.forEach((c, r) => {
    particular[c] = matrix[r][unknowns]
  })
  const directions = free.map(column => {
    const direction = new Array<Rational>(unknowns).fill(ZERO)
    direction[column] = ONE
    pivots.forEach((c, r) => {
      direction[c] = neg(matrix[r][column])
    })
    return direction
  })
  return {
    kind: free.length > 0 ? 'many' : 'unique',
    particular,
    directions,
    free,
  }
}

/** All solutions of Ax = b */
export function solve(a: Matrix, b: Rational[]) {
  const unknowns = a[0].length
  const start = augment(
    a,
    b.map(value => [value])
  )
  // an echelon form with a row 0 = c is enough to see that there is none
  const forward = rowEchelon(start, unknowns)
  const early = readSolution(forward, unknowns)
  if (early.kind === 'none') return { solution: early, echelon: forward }
  const echelon = reducedRowEchelon(start, unknowns)
  return { solution: readSolution(echelon, unknowns), echelon }
}

/** Vectors that span the solutions of Ax = 0 */
export function nullSpace(matrix: Matrix) {
  const { solution } = solve(
    matrix,
    matrix.map(() => ZERO)
  )
  return solution.kind === 'none' ? [] : solution.directions.map(tidyVector)
}

/** The same direction with whole numbers that have no common divisor */
export function tidyVector(vector: Rational[]) {
  const bottom = vector.reduce((l, { d }) => (l / gcd(l, d)) * d, 1n)
  const whole = vector.map(({ n, d }) => n * (bottom / d))
  const divisor = whole.reduce(gcd, 0n) || 1n
  const first = whole.find(value => value !== 0n) ?? 1n
  return whole.map(value => rational(value / (first < 0n ? -divisor : divisor)))
}

/** PA = LU with row swaps only where a pivot would be zero */
export function luDecomposition(matrix: Matrix) {
  const size = matrix.length
  const { steps, matrix: upper } = rowEchelon(matrix)
  const order = Array.from({ length: size }, (_, r) => r)
  let lower = identity(size).map(row => row.map(() => ZERO))
  for (const { operations } of steps) {
    for (const operation of operations) {
      if (operation.kind === 'swap') {
        const { row, with: other } = operation
        ;[order[row], order[other]] = [order[other], order[row]]
        lower = lower.map((values, r) =>
          r === row ? lower[other] : r === other ? lower[row] : values
        )
      } else if (operation.kind === 'add') {
        lower[operation.row][operation.from] = neg(operation.times)
      }
    }
  }
  const unit = identity(size)
  return {
    lower: lower.map((row, r) =>
      row.map((value, c) => (r === c ? ONE : value))
    ),
    upper,
    permutation: order.map(r => unit[r]),
    swapped: order.some((r, i) => r !== i),
    steps,
  }
}

// ---- polynomials in one variable, as lists of coefficients from x^0 up ----

export type Polynomial = Rational[]

export const evaluate = (polynomial: Polynomial, x: Rational) =>
  polynomial.reduceRight((sum, value) => add(mul(sum, x), value), ZERO)

/** det(xI - A), by the method of Faddeev and LeVerrier */
export function characteristicPolynomial(matrix: Matrix): Polynomial {
  const size = matrix.length
  const coefficients = new Array<Rational>(size + 1).fill(ZERO)
  coefficients[size] = ONE
  let power = identity(size).map(row => row.map(() => ZERO))
  for (let k = 1; k <= size; k++) {
    const known = coefficients[size - k + 1]
    power = multiply(matrix, power).map((row, r) =>
      row.map((value, c) => (r === c ? add(value, known) : value))
    )
    const product = multiply(matrix, power)
    const trace = product.reduce((sum, row, r) => add(sum, row[r]), ZERO)
    coefficients[size - k] = div(neg(trace), rational(k))
  }
  return coefficients
}

/** The polynomial divided by (x - root) */
function deflate(polynomial: Polynomial, root: Rational): Polynomial {
  const quotient: Polynomial = []
  let carry = ZERO
  for (let i = polynomial.length - 1; i > 0; i--) {
    carry = add(mul(carry, root), polynomial[i])
    quotient.unshift(carry)
  }
  return quotient
}

function divideWithRest(a: Polynomial, b: Polynomial) {
  let rest = [...a]
  const quotient = new Array<Rational>(
    Math.max(a.length - b.length + 1, 0)
  ).fill(ZERO)
  while (rest.length >= b.length) {
    const factor = div(rest[rest.length - 1], b[b.length - 1])
    const shift = rest.length - b.length
    quotient[shift] = factor
    rest = rest.map((value, i) =>
      i >= shift ? sub(value, mul(factor, b[i - shift])) : value
    )
    rest.pop()
    while (rest.length > 0 && isZero(rest[rest.length - 1])) rest.pop()
  }
  return { quotient, rest }
}

const remainder = (a: Polynomial, b: Polynomial) => divideWithRest(a, b).rest
const quotient = (a: Polynomial, b: Polynomial) => divideWithRest(a, b).quotient

const derivative = (polynomial: Polynomial): Polynomial =>
  polynomial.slice(1).map((value, i) => mul(value, rational(i + 1)))

// Scales by a positive rational so coefficients stay small integers and signs stay the same
function primitive(polynomial: Polynomial): Polynomial {
  if (polynomial.length === 0) return polynomial
  const scale = polynomial.reduce((l, { d }) => (l / gcd(l, d)) * d, 1n)
  const whole = polynomial.map(({ n, d }) => n * (scale / d))
  const divisor = whole.reduce(gcd, 0n) || 1n
  return whole.map(value => rational(value / divisor))
}

// How many different real roots are greater than x, by Sturm's theorem
function signChanges(sequence: Polynomial[], x: Rational) {
  let changes = 0
  let before = 0
  for (const polynomial of sequence) {
    const now = sign(evaluate(polynomial, x))
    if (now !== 0 && before !== 0 && now !== before) changes++
    if (now !== 0) before = now
  }
  return changes
}

/**
 * The whole numbers among the roots of a monic polynomial with whole
 * coefficients. Halves intervals that hold roots, so that the coefficients
 * need not be factored.
 */
function integerRoots(polynomial: Polynomial): bigint[] {
  if (polynomial.length < 2) return []
  const sequence = [primitive(polynomial), primitive(derivative(polynomial))]
  while (sequence[sequence.length - 1].length > 1) {
    const rest = remainder(
      sequence[sequence.length - 2],
      sequence[sequence.length - 1]
    )
    if (rest.length === 0) break
    sequence.push(primitive(rest.map(neg)))
  }
  // without the roots that are there more than once, as the count needs it
  const common = sequence[sequence.length - 1]
  const simple = sequence.map(term => quotient(term, common))
  const bound = polynomial.reduce(
    (most, { n }) => (n < 0n ? (-n > most ? -n : most) : n > most ? n : most),
    1n
  )
  const roots: bigint[] = []
  // roots in low < x <= high
  const search = (low: bigint, high: bigint, above: number, upTo: number) => {
    if (above === upTo) return
    if (high - low === 1n) {
      if (isZero(evaluate(polynomial, rational(high)))) roots.push(high)
      return
    }
    // rounds down for negative numbers too
    const middle = low + (high - low) / 2n
    const changes = signChanges(simple, rational(middle))
    search(low, middle, above, changes)
    search(middle, high, changes, upTo)
  }
  const low = -bound - 1n
  const high = bound + 1n
  search(
    low,
    high,
    signChanges(simple, rational(low)),
    signChanges(simple, rational(high))
  )
  return roots
}

export type Root = { value: Rational; times: number }

/**
 * The rational roots of a monic polynomial, from small to large, and what is
 * left after dividing them out.
 */
export function rationalRoots(polynomial: Polynomial): {
  roots: Root[]
  rest: Polynomial
} {
  // x = y / scale turns it into one with whole coefficients
  const scale = polynomial.reduce((l, { d }) => (l / gcd(l, d)) * d, 1n)
  const degree = polynomial.length - 1
  const whole = polynomial.map((value, i) =>
    mul(value, rational(scale ** BigInt(degree - i)))
  )
  const roots: Root[] = []
  let rest = polynomial
  for (const y of integerRoots(whole)) {
    const value = rational(y, scale)
    let times = 0
    while (rest.length > 1 && isZero(evaluate(rest, value))) {
      rest = deflate(rest, value)
      times++
    }
    roots.push({ value, times })
  }
  return { roots, rest }
}

/** (p ± s√r) / q, with ±i in place of ± when `imaginary` */
export type QuadraticRoots = {
  middle: Rational
  /** What stands before the root */
  factor: Rational
  radicand: bigint
  imaginary: boolean
}

/** The two roots of x² + bx + c when they are not rational */
export function quadraticRoots([c, b]: Polynomial): QuadraticRoots {
  const middle = div(neg(b), rational(2))
  const quarter = sub(mul(middle, middle), c)
  const imaginary = quarter.n < 0n
  // √(n/d) = √(n·d) / d
  let radicand = (imaginary ? -quarter.n : quarter.n) * quarter.d
  let outside = 1n
  // square factors up to a limit; what stays under the root is right anyway
  for (let i = 2n; i * i <= radicand && i < 20000n; i++) {
    while (radicand % (i * i) === 0n) {
      radicand /= i * i
      outside *= i
    }
  }
  const root = integerSquareRoot(radicand)
  if (root * root === radicand) {
    outside *= root
    radicand = 1n
  }
  return {
    middle,
    factor: rational(outside, quarter.d),
    radicand,
    imaginary,
  }
}

function integerSquareRoot(value: bigint) {
  if (value < 2n) return value
  let x = value
  let next = (x + 1n) / 2n
  while (next < x) {
    x = next
    next = (x + value / x) / 2n
  }
  return x
}
