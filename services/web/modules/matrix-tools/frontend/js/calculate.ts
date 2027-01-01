import {
  addPoly,
  constant,
  constantValue,
  EntryError,
  joinLatex,
  mulPoly,
  parsePoly,
  Poly,
  polyLatex,
} from './algebra'
import { isInvalidEntry, tidyEntry } from './entries'
import {
  augment,
  characteristicPolynomial,
  determinant,
  identity,
  inverse,
  luDecomposition,
  Matrix,
  multiply,
  nullSpace,
  Polynomial,
  QuadraticRoots,
  quadraticRoots,
  rationalRoots,
  reducedRowEchelon,
  rowEchelon,
  solve,
  Step,
  transpose,
} from './linear-algebra'
import {
  arrowLatex,
  Brackets,
  chain,
  Display,
  displayLatex,
  mathWidth,
  matrixLatex,
  Row,
} from './matrix-latex'
import {
  isOne,
  isZero,
  neg,
  parseRational,
  Rational,
  rational,
  rationalLatex,
  signedLatex,
} from './rational'

export const MAX_SIZE = 8
export const MAX_POWER = 10

export const OPERATIONS = [
  'insert',
  'transpose',
  'determinant',
  'inverse',
  'rank',
  'echelon',
  'reduced',
  'solve',
  'sum',
  'product',
  'power',
  'eigenvalues',
  'lu',
] as const
export type Operation = (typeof OPERATIONS)[number]

/** Operations that work with letters too */
export const allowsSymbols = (operation: Operation) =>
  ['insert', 'transpose', 'sum', 'product'].includes(operation)
export const needsSecondMatrix = (operation: Operation) =>
  operation === 'sum' || operation === 'product'

export type Problem =
  | { kind: 'empty' }
  | { kind: 'square' | 'sum' | 'product' }
  /** An entry that can't be used; `matrix` is A, B or b */
  | {
      kind: 'entry' | 'number' | 'ambiguous' | 'unsupported'
      matrix: 'A' | 'B' | 'b'
      row: number
      column: number
      text: string
    }

/** Something to say in the dialog about the result */
export type Finding =
  | 'singular'
  | 'no_solution'
  | 'one_solution'
  | 'many_solutions'
  | 'already_echelon'
  | 'row_swaps'
  | 'eigen_rest'
  | 'eigen_vectors_rational'
  | 'decimals'

export type Task = {
  operation: Operation
  /** What is in the grid, as typed */
  a: string[][]
  b: string[][]
  /** The right side of Ax = b */
  side: string[]
  brackets: Brackets
  /** After which column the upright line goes; for `insert` only */
  bar?: number
  power: number
  steps: boolean
  /** Inside math already: only for `insert` */
  bare?: boolean
}

export type Result =
  | { problem: Problem }
  | { problem: null; display: Display; findings: Finding[] }

class ProblemError extends Error {
  constructor(readonly problem: Problem) {
    super(problem.kind)
  }
}

const isEmpty = (cells: string[][]) =>
  cells.every(row => row.every(cell => cell.trim() === ''))

function readCells<T>(
  cells: string[][],
  matrix: 'A' | 'B' | 'b',
  read: (math: string) => T | null,
  kind: 'entry' | 'number'
): T[][] {
  return cells.map((values, row) =>
    values.map((cell, column) => {
      const math = tidyEntry(cell)
      const at = { matrix, row, column, text: cell.trim() }
      if (isInvalidEntry(math)) throw new ProblemError({ kind: 'entry', ...at })
      try {
        const value = read(math)
        if (value !== null) return value
      } catch (error) {
        if (!(error instanceof EntryError)) throw error
        throw new ProblemError({
          kind: error.kind,
          ...at,
          text: error.text || at.text,
        })
      }
      throw new ProblemError({ kind, ...at })
    })
  )
}

const readNumbers = (cells: string[][], matrix: 'A' | 'B' | 'b') =>
  readCells(cells, matrix, math => parseRational(math || '0'), 'number')
const readPolys = (cells: string[][], matrix: 'A' | 'B' | 'b') =>
  readCells<Poly>(cells, matrix, math => parsePoly(math || '0'), 'entry')

const numbers = (matrix: Matrix) => matrix.map(row => row.map(rationalLatex))
const column = (values: Rational[]) => values.map(value => [value])

/** The matrix in the grid as LaTeX, or why it can't be written */
function insertMatrix({ a, brackets, bar, bare }: Task): Result {
  const cells = readCells(a, 'A', math => math, 'entry')
  const latex = matrixLatex(cells, brackets, bar)
  const display = displayLatex([{ left: '', right: latex }])
  return {
    problem: null,
    display: bare ? { ...display, code: latex } : display,
    findings: [],
  }
}

const inBrackets = (latex: string) => `\\left(${latex}\\right)`

/** For a factor after a sign or a dot: (-3) */
const factor = (value: Rational) =>
  value.n < 0n
    ? value.d === 1n
      ? `(${rationalLatex(value)})`
      : inBrackets(rationalLatex(value))
    : rationalLatex(value)

function polyFactor(poly: Poly) {
  const value = constantValue(poly)
  if (value) return factor(value)
  const latex = polyLatex(poly)
  if (poly.length === 1 && !latex.startsWith('-')) return latex
  return latex.includes('\\frac') ? inBrackets(latex) : `(${latex})`
}

// ---- determinant ----

function smallDeterminant(m: Matrix): string[] {
  const minor = (skip: number) =>
    [1, 2].map(r => m[r].filter((_, c) => c !== skip))
  const crossed = ([[a, b], [c, d]]: Matrix) =>
    `${factor(a)} \\cdot ${factor(d)} - ${factor(b)} \\cdot ${factor(c)}`
  if (m.length === 1) return []
  if (m.length === 2) return [crossed(m).replace(/^\((-\d+)\)/, '$1')]
  const used = [0, 1, 2].filter(c => !isZero(m[0][c]))
  const sum = (part: (c: number) => string, dot = '') =>
    used
      .map((c, i) => {
        const value = c % 2 ? neg(m[0][c]) : m[0][c]
        const isUnit = isOne(value) || isOne(neg(value))
        const text = signedLatex(value, `${isUnit ? '' : dot}${part(c)}`)
        if (i > 0) return ` ${text}`
        return text.startsWith('-') ? `-${text.slice(2)}` : text.slice(2)
      })
      .join('')
  if (used.length === 0) return []
  return [
    sum(c => matrixLatex(numbers(minor(c)), 'bars').replace(/\n\s*/g, ' ')),
    sum(c => `(${crossed(minor(c))})`),
    sum(c => factor(determinant(minor(c)).value), ' \\cdot '),
  ]
}

// ---- eigenvalues ----

function polynomialLatex(polynomial: Polynomial, x = '\\lambda') {
  let text = ''
  for (let i = polynomial.length - 1; i >= 0; i--) {
    if (isZero(polynomial[i])) continue
    const power = i === 0 ? '' : i === 1 ? x : `${x}^{${i}}`
    const term = signedLatex(polynomial[i], power)
    if (text) text += ` ${term}`
    else text = term.startsWith('-') ? `-${term.slice(2)}` : term.slice(2)
  }
  return text || '0'
}

const power = (base: string, exponent: number) =>
  exponent === 1 ? base : `${base}^{${exponent}}`

function factoredLatex(
  roots: { value: Rational; times: number }[],
  rest: Polynomial
) {
  const factors = roots.map(({ value, times }) => {
    if (isZero(value)) return power('\\lambda', times)
    const inner = `\\lambda ${signedLatex(neg(value))}`
    return power(value.d === 1n ? `(${inner})` : inBrackets(inner), times)
  })
  if (rest.length > 1) {
    const inner = polynomialLatex(rest)
    factors.push(
      factors.length === 0
        ? inner
        : inner.includes('\\frac')
          ? inBrackets(inner)
          : `(${inner})`
    )
  }
  return joinLatex(factors)
}

export function quadraticRootsLatex({
  middle,
  factor: outside,
  radicand,
  imaginary,
}: QuadraticRoots) {
  // both over one denominator
  const bottom = rational(middle.d * outside.d, 1n)
  const sum = { p: middle.n * outside.d, s: outside.n * middle.d, q: bottom.n }
  const common = [sum.p, sum.s].reduce(gcdOf, sum.q)
  const p = sum.p / common
  const s = sum.s / common
  const q = sum.q / common
  const root = radicand === 1n ? '' : `\\sqrt{${radicand}}`
  const size = s === 1n && (root || imaginary) ? '' : String(s)
  const right = `${size}${root}${imaginary ? (root ? '\\, i' : 'i') : ''}`
  const top = p === 0n ? right : `${p} \\pm ${right}`
  if (p === 0n) return `\\pm ${q === 1n ? right : `\\frac{${right}}{${q}}`}`
  return q === 1n ? top : `\\frac{${top}}{${q}}`
}

function gcdOf(a: bigint, b: bigint): bigint {
  a = a < 0n ? -a : a
  b = b < 0n ? -b : b
  return b === 0n ? a : gcdOf(b, a % b)
}

// ---- the operations ----

export function calculate(task: Task): Result {
  try {
    return calculateOrThrow(task)
  } catch (error) {
    if (error instanceof ProblemError) return { problem: error.problem }
    if (error instanceof EntryError) {
      const { kind, text } = error
      return {
        problem: { kind, text, matrix: 'A', row: -1, column: -1 },
      }
    }
    throw error
  }
}

function calculateOrThrow(task: Task): Result {
  const { operation, steps } = task
  if (isEmpty(task.a) || (needsSecondMatrix(operation) && isEmpty(task.b))) {
    return { problem: { kind: 'empty' } }
  }
  if (operation === 'insert') return insertMatrix(task)

  const brackets = task.brackets === 'square' ? 'square' : 'parentheses'
  const write = (cells: string[][], bar?: number) =>
    matrixLatex(cells, brackets, bar)
  const show = (matrix: Matrix, bar?: number) => write(numbers(matrix), bar)
  const vector = (values: Rational[]) => show(column(values))
  const rows: Row[] = []
  const findings: Finding[] = []

  const add = (left: string, ...parts: string[]) =>
    rows.push(...chain(left, parts))
  const reduction = (left: string, start: Matrix, all: Step[], bar?: number) =>
    add(
      left,
      `${left ? '= ' : ''}${show(start, bar)}`,
      ...all.map(
        ({ operations, matrix }) =>
          `${arrowLatex(operations)} ${show(matrix, bar)}`
      )
    )
  const done = (): Result => {
    const texts = [
      ...task.a,
      ...(needsSecondMatrix(operation) ? task.b : []),
      ...(operation === 'solve' ? [task.side] : []),
    ]
    if (
      texts.some(row => row.some(cell => /\d*\.\d/.test(cell))) &&
      operation !== 'transpose'
    ) {
      findings.push('decimals')
    }
    return { problem: null, display: displayLatex(rows), findings }
  }

  // with letters

  if (operation === 'transpose') {
    const cells = readCells(task.a, 'A', math => math, 'entry')
    if (steps) {
      add('A', `= ${write(cells)}`)
      add('A^{T}', `= ${write(transpose(cells))}`)
    } else {
      add('', `${write(cells)}^{T}`, `= ${write(transpose(cells))}`)
    }
    return done()
  }

  if (operation === 'sum' || operation === 'product') {
    const a = readPolys(task.a, 'A')
    const b = readPolys(task.b, 'B')
    const isSum = operation === 'sum'
    if (
      isSum
        ? a.length !== b.length || a[0].length !== b[0].length
        : a[0].length !== b.length
    ) {
      return { problem: { kind: operation } }
    }
    const worked = (r: number, c: number) =>
      isSum
        ? `${polyLatex(a[r][c])} + ${polyFactor(b[r][c])}`
        : a[r]
            .map(
              (value, k) => `${polyFactor(value)} \\cdot ${polyFactor(b[k][c])}`
            )
            .join(' + ')
    const entry = (r: number, c: number) =>
      isSum
        ? addPoly(a[r][c], b[r][c])
        : a[r].reduce<Poly>(
            (sum, value, k) => addPoly(sum, mulPoly(value, b[k][c])),
            constant(rational(0))
          )
    const each = <T>(of: (r: number, c: number) => T) =>
      a.map((_, r) => b[0].map((_, c) => of(r, c)))
    const result = write(each((r, c) => polyLatex(entry(r, c))))
    const latexA = write(a.map(row => row.map(polyLatex)))
    const latexB = write(b.map(row => row.map(polyLatex)))
    if (!steps) {
      add('', latexA, `${isSum ? '+ ' : ''}${latexB}`, `= ${result}`)
      return done()
    }
    const name = isSum ? 'A + B' : 'AB'
    const middle = write(each(worked))
    add('A', `= ${latexA}`, `\\qquad B = ${latexB}`)
    if (mathWidth(middle) <= 27) {
      add(name, `= ${middle}`, `= ${result}`)
    } else {
      const c = (row: number, col: number) => `c_{${row + 1}${col + 1}}`
      each((row, col) =>
        add(
          c(row, col),
          `= ${worked(row, col)}`,
          `= ${polyLatex(entry(row, col))}`
        )
      )
      add('C = AB', `= ${result}`)
    }
    return done()
  }

  // numbers only

  const a = readNumbers(task.a, 'A')
  const size = a.length
  const isSquare = size === a[0].length
  if (
    !isSquare &&
    ['determinant', 'inverse', 'power', 'eigenvalues'].includes(operation)
  ) {
    return { problem: { kind: 'square' } }
  }

  switch (operation) {
    case 'determinant': {
      const { value, swaps, diagonal, echelon } = determinant(a)
      const bars = matrixLatex(numbers(a), 'bars')
      if (!steps || size <= 3) {
        add(
          '',
          bars,
          ...(steps ? smallDeterminant(a) : [])
            .concat(rationalLatex(value))
            .map(text => `= ${text}`)
        )
        break
      }
      reduction('A', a, echelon.steps)
      const product = diagonal.map((d, i) => (i ? factor(d) : rationalLatex(d)))
      add(
        '\\det A',
        `= ${swaps > 0 ? `(-1)^{${swaps}} \\cdot ${factor(diagonal[0])}` : product[0]} \\cdot ${product.slice(1).join(' \\cdot ')}`,
        `= ${rationalLatex(value)}`
      )
      if (swaps > 0) findings.push('row_swaps')
      break
    }

    case 'inverse': {
      const { value, echelon } = inverse(a)
      if (steps) {
        reduction(
          '(A \\mid I)',
          augment(a, identity(size)),
          value ? echelon.steps : [],
          size
        )
        if (!value) {
          rows.length = 0
          reduction('A', a, rowEchelon(a).steps)
        }
      }
      if (value) {
        if (steps) add('A^{-1}', `= ${show(value)}`)
        else add('', `${show(a)}^{-1}`, `= ${show(value)}`)
      } else {
        findings.push('singular')
        const why = ', \\text{ so there is no inverse}'
        if (steps) add('\\det A', `= 0${why}`)
        else add('', matrixLatex(numbers(a), 'bars'), `= 0${why}`)
      }
      break
    }

    case 'rank': {
      const { pivots, steps: all } = rowEchelon(a)
      if (steps) {
        reduction('A', a, all)
        add('\\operatorname{rank} A', `= ${pivots.length}`)
      } else {
        add('', `\\operatorname{rank} ${show(a)}`, `= ${pivots.length}`)
      }
      break
    }

    case 'echelon':
    case 'reduced': {
      const { matrix, steps: all } =
        operation === 'echelon' ? rowEchelon(a) : reducedRowEchelon(a)
      if (all.length === 0) findings.push('already_echelon')
      if (steps) reduction('', a, all)
      else add('', show(a), `\\sim ${show(matrix)}`)
      break
    }

    case 'solve': {
      const side = readNumbers(
        task.side.slice(0, size).map(cell => [cell]),
        'b'
      ).map(([value]) => value)
      const unknowns = a[0].length
      const { solution, echelon } = solve(a, side)
      const names =
        unknowns === 1
          ? ['x']
          : Array.from({ length: unknowns }, (_, i) => `x_{${i + 1}}`)
      const unknown = write(names.map(name => [name]))
      if (steps) {
        reduction(
          '(A \\mid b)',
          augment(a, column(side)),
          echelon.steps,
          unknowns
        )
      } else {
        add('', `${show(a)}\n${unknown}`, `= ${vector(side)}`)
      }
      if (solution.kind === 'none') {
        findings.push('no_solution')
        const value = echelon.matrix[solution.row][unknowns]
        const text = `0 = ${rationalLatex(value)}`
        if (steps) {
          rows.push({
            left: '',
            right: `\\text{Row ${solution.row + 1} says } ${text}, \\text{ so there is no solution}`,
          })
        } else {
          add('', '\\text{has no solution}')
        }
        break
      }
      findings.push(
        solution.kind === 'unique' ? 'one_solution' : 'many_solutions'
      )
      const { particular, directions } = solution
      const parameter = (i: number) =>
        directions.length === 1 ? 't' : `t_{${i + 1}}`
      const parts = directions.map(
        (direction, i) => `${parameter(i)} ${vector(direction)}`
      )
      if (particular.some(value => !isZero(value)) || parts.length === 0) {
        parts.unshift(vector(particular))
      }
      const all = parts.map((part, i) => `${i ? '+' : '='} ${part}`)
      if (directions.length > 0) {
        all.push(
          `\\quad \\text{for all numbers } ${directions.map((_, i) => parameter(i)).join(', ')}`
        )
      }
      if (steps) add(unknown, ...all)
      else add('', `${unknown} ${all[0]}`, ...all.slice(1))
      break
    }

    case 'power': {
      let current = a
      if (task.power === 0) current = identity(size)
      if (steps) add('A', `= ${show(a)}`)
      for (let k = 2; k <= task.power; k++) {
        current = multiply(current, a)
        if (steps) {
          add(
            `A^{${k}}`,
            `= ${k === 2 ? 'A' : `A^{${k - 1}}`} \\cdot A = ${show(current)}`
          )
        }
      }
      if (!steps) {
        add('', `${show(a)}^{${task.power}}`, `= ${show(current)}`)
      } else if (task.power === 0) {
        add('A^{0}', `= I = ${show(current)}`)
      }
      break
    }

    case 'eigenvalues':
      eigenvalues()
      break

    case 'lu': {
      const {
        lower,
        upper,
        permutation,
        swapped,
        steps: all,
      } = luDecomposition(a)
      if (steps) {
        reduction('A', a, all)
        rows[rows.length - 1].right += '\n= U'
        if (swapped) add('P', `= ${show(permutation)}`)
        add('L', `= ${show(lower)}`)
        add(swapped ? 'PA' : 'A', `= LU = ${show(lower)}\n${show(upper)}`)
      } else {
        add(
          '',
          swapped ? `${show(permutation)}\n${show(a)}` : show(a),
          `= ${show(lower)}\n${show(upper)}`
        )
      }
      if (swapped) findings.push('row_swaps')
      break
    }
  }
  return done()

  function eigenvalues() {
    const polynomial = characteristicPolynomial(a)
    const { roots, rest } = rationalRoots(polynomial)
    const name = 'p(\\lambda)'
    add('A', `= ${show(a)}`)
    const expanded = polynomialLatex(polynomial)
    const factored = factoredLatex(roots, rest)
    const equals = ['= \\det(\\lambda I - A)']
    if (steps && size > 1) {
      const entries = a.map((row, r) =>
        row.map((value, c) =>
          r === c
            ? isZero(value)
              ? '\\lambda'
              : `\\lambda ${signedLatex(neg(value))}`
            : rationalLatex(neg(value))
        )
      )
      equals.push(`= ${matrixLatex(entries, 'bars')}`)
    }
    equals.push(`= ${expanded}`)
    if (roots.length > 0 && factored !== expanded) equals.push(`= ${factored}`)
    add(name, ...equals)

    const values: string[] = []
    let index = 1
    for (const { value, times } of roots) {
      const names = Array.from({ length: times }, () => `\\lambda_{${index++}}`)
      values.push(`${names.join(' = ')} = ${rationalLatex(value)}`)
    }
    if (rest.length === 3) {
      values.push(
        `\\lambda_{${index},${index + 1}} = ${quadraticRootsLatex(quadraticRoots(rest))}`
      )
    } else if (rest.length > 3) {
      findings.push('eigen_rest')
    }
    if (values.length > 0) {
      add(
        '',
        ...values.map(
          (value, i) => `${value}${i < values.length - 1 ? ', \\quad' : ''}`
        )
      )
    }
    if (!steps) return
    if (rest.length > 1) findings.push('eigen_vectors_rational')
    for (const { value } of roots) {
      const shifted = a.map((row, r) =>
        row.map((entry, c) =>
          r === c
            ? rational(entry.n * value.d - value.n * entry.d, entry.d * value.d)
            : entry
        )
      )
      const vectors = nullSpace(shifted).map(vector)
      rows.push(
        ...chain('', [
          `\\text{eigenvectors for } \\lambda = ${rationalLatex(value)}\\colon`,
          ...vectors.map(
            (text, i) => `${text}${i < vectors.length - 1 ? ',' : ''}`
          ),
        ])
      )
    }
  }
}
