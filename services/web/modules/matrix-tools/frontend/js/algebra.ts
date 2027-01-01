import { FUNCTIONS, GREEK } from './entries'
import {
  add as addR,
  isZero,
  mul as mulR,
  neg as negR,
  ONE,
  parseRational,
  Rational,
  rational,
  signedLatex,
} from './rational'

// Matrix entries with letters: polynomials whose variables are "atoms", that
// is a letter with its index, a function such as \cos\theta, a root, or a
// fraction with letters below the line.

type Atom = {
  latex: string
  kind: 'letter' | 'function' | 'root' | 'other'
  /** For functions: the parts that a power goes between */
  name?: string
  argument?: string
  /** For square roots: what the square is */
  square?: Poly
}
type Factor = { atom: Atom; power: number }
type Term = { coefficient: Rational; factors: Factor[] }
export type Poly = Term[]

export class EntryError extends Error {
  constructor(
    /** ambiguous: could be read in two ways; unsupported: not known here */
    readonly kind: 'ambiguous' | 'unsupported',
    readonly text: string
  ) {
    super(`${kind}: ${text}`)
  }
}

const abs = (value: bigint) => (value < 0n ? -value : value)

const termKey = (term: Term) =>
  term.factors
    .map(({ atom, power }) => `${atom.latex} ^ ${power}`)
    .sort()
    .join(' * ')

export const constant = (value: Rational): Poly =>
  isZero(value) ? [] : [{ coefficient: value, factors: [] }]

/** The value of a polynomial without letters, or null */
export function constantValue(poly: Poly): Rational | null {
  if (poly.length === 0) return rational(0)
  return poly.length === 1 && poly[0].factors.length === 0
    ? poly[0].coefficient
    : null
}

export function addPoly(a: Poly, b: Poly): Poly {
  const terms = new Map<string, Term>()
  for (const term of [...a, ...b]) {
    const key = termKey(term)
    const known = terms.get(key)
    terms.set(
      key,
      known
        ? {
            ...known,
            coefficient: addR(known.coefficient, term.coefficient),
          }
        : term
    )
  }
  return [...terms.values()].filter(term => !isZero(term.coefficient))
}

const scale = (poly: Poly, by: Rational): Poly =>
  isZero(by)
    ? []
    : poly.map(term => ({ ...term, coefficient: mulR(term.coefficient, by) }))

function mulTerm(a: Term, b: Term): Poly {
  const factors = a.factors.map(factor => ({ ...factor }))
  for (const { atom, power } of b.factors) {
    const same = factors.find(factor => factor.atom.latex === atom.latex)
    if (same) same.power += power
    else factors.push({ atom, power })
  }
  let result: Poly = [
    {
      coefficient: mulR(a.coefficient, b.coefficient),
      factors: factors.filter(({ atom, power }) => !atom.square || power % 2),
    },
  ]
  result[0].factors = result[0].factors.map(factor =>
    factor.atom.square ? { ...factor, power: 1 } : factor
  )
  // \sqrt{2} \sqrt{2} is 2
  for (const { atom, power } of factors) {
    if (!atom.square) continue
    for (let i = 0; i < Math.floor(power / 2); i++) {
      result = mulPoly(result, atom.square)
    }
  }
  return result
}

const MAX_TERMS = 400

export function mulPoly(a: Poly, b: Poly): Poly {
  if (a.length * b.length > MAX_TERMS * 4) {
    throw new EntryError('unsupported', '')
  }
  let sum: Poly = []
  for (const left of a) {
    for (const right of b) sum = addPoly(sum, mulTerm(left, right))
  }
  return sum
}

// \lambda x needs the space, 2x and a_{1}b do not
export const joinLatex = (parts: string[]) =>
  parts.reduce(
    (text, part) =>
      text +
      (/\\[a-zA-Z]+$/.test(text) && /^[a-zA-Z]/.test(part) ? ' ' : '') +
      part,
    ''
  )

function factorLatex({ atom, power }: Factor) {
  if (power === 1) return atom.latex
  if (atom.kind === 'function') {
    return joinLatex([`${atom.name}^{${power}}`, atom.argument!])
  }
  if (atom.kind === 'letter') return `${atom.latex}^{${power}}`
  return `\\left(${atom.latex}\\right)^{${power}}`
}

function factorsLatex(factors: Factor[]) {
  // functions last, so that nothing can be taken for part of their argument
  const last = (factor: Factor) => (factor.atom.kind === 'function' ? 1 : 0)
  return joinLatex(
    [...factors].sort((a, b) => last(a) - last(b)).map(factorLatex)
  )
}

export function polyLatex(poly: Poly) {
  if (poly.length === 0) return '0'
  return poly
    .map(({ coefficient, factors }, index) => {
      const letters = factorsLatex(factors)
      const plain = coefficient.d === 1n && abs(coefficient.n) === 1n
      const text = signedLatex(
        coefficient,
        // 2\frac{1}{a} would look like a mixed number
        !plain && letters.startsWith('\\frac') ? ` \\cdot ${letters}` : letters
      )
      if (index > 0) return ` ${text}`
      return text.startsWith('-') ? `-${text.slice(2)}` : text.slice(2)
    })
    .join('')
}

const ACCENTS =
  /^\\(?:bar|hat|tilde|dot|ddot|overline|widehat|widetilde|mathrm|mathbf|mathit|mathcal|mathbb|bm|boldsymbol)$/
const SPACES =
  /^(?:\s+|~|\\[,;:! ]|\\q?quad(?![a-zA-Z])|\\(?:left|right|big|Big|bigl|bigr|displaystyle)(?![a-zA-Z]))/
const LETTERS = new Set([...GREEK, 'ell', 'hbar', 'imath', 'jmath'])
const FUNCTION_NAMES = new Set(FUNCTIONS)
const MAX_POWER = 12

class Parser {
  position = 0
  constructor(readonly text: string) {
    this.skip()
  }

  skip() {
    let match
    while ((match = SPACES.exec(this.text.slice(this.position)))) {
      this.position += match[0].length
    }
  }

  // the next token without taking it: a command, a number or one character
  peek() {
    const match = /^(?:\\[a-zA-Z]+|\\.|\d+(?:\.\d*)?|\.\d+|[^])/.exec(
      this.text.slice(this.position)
    )
    return match ? match[0] : ''
  }

  take() {
    const token = this.peek()
    this.position += token.length
    this.skip()
    return token
  }

  fail(kind: 'ambiguous' | 'unsupported', text = this.peek()): never {
    throw new EntryError(kind, text || this.text)
  }

  // the text of a {group}, a (group) or one token
  group(open = '{', close = '}') {
    if (this.peek() !== open) {
      // without braces LaTeX takes one digit: \frac12x is \frac{1}{2}x
      const digit = /^\d/.exec(this.text.slice(this.position))
      if (!digit) return this.take() || this.fail('unsupported')
      this.position++
      this.skip()
      return digit[0]
    }
    const start = this.position + 1
    let depth = 0
    for (let i = this.position; i < this.text.length; i++) {
      const ch = this.text[i]
      if (ch === '\\') i++
      else if (ch === open) depth++
      else if (ch === close && --depth === 0) {
        this.position = i + 1
        this.skip()
        return this.text
          .slice(start, i)
          .replace(/\\(?:left|right)\s*$/, '')
          .trim()
      }
    }
    return this.fail('unsupported', open)
  }

  sum(end = ''): Poly {
    let result: Poly = []
    let first = true
    while (true) {
      const token = this.peek()
      let negative = false
      if (token === '+' || token === '-') {
        this.take()
        negative = token === '-'
      } else if (!first) {
        if (token === end) return result
        this.fail('unsupported')
      }
      const term = this.term()
      result = addPoly(result, negative ? scale(term, rational(-1)) : term)
      first = false
    }
  }

  term(): Poly {
    let result = this.factor()
    // what came last decides whether the next factor may stand beside it
    let last = this.lastFactor
    while (true) {
      const token = this.peek()
      if (token === '*' || token === '\\cdot' || token === '\\times') {
        this.take()
        result = mulPoly(result, this.factor())
        last = this.lastFactor
      } else if (token === '/') {
        this.take()
        const bottom = this.factor()
        result = this.divide(result, bottom)
        // 1/2a is a/2 for some and 1/(2a) for others
        if (this.startsFactor()) this.fail('ambiguous', this.text)
        last = 'other'
      } else if (this.startsFactor()) {
        const isNumber = /^[\d.]/.test(token)
        if (isNumber || (last === 'letter' && token === '(')) {
          this.fail('ambiguous', this.text)
        }
        const next = this.factor()
        if (last === 'number' && constantValue(next) && token !== '(') {
          this.fail('ambiguous', this.text)
        }
        // \cos\theta x
        if (last === 'function' && this.lastFactor !== 'function') {
          this.fail('ambiguous', this.text)
        }
        result = mulPoly(result, next)
        last = this.lastFactor
      } else {
        return result
      }
    }
  }

  startsFactor() {
    const token = this.peek()
    return (
      /^(?:[a-zA-Z\d({]|\.\d)/.test(token) ||
      (/^\\[a-zA-Z]/.test(token) && !/^\\(?:cdot|times)$/.test(token))
    )
  }

  divide(top: Poly, bottom: Poly): Poly {
    const value = constantValue(bottom)
    if (value) {
      if (isZero(value)) this.fail('unsupported', this.text)
      return scale(top, rational(value.d, value.n))
    }
    const latex = `\\frac{1}{${polyLatex(bottom)}}`
    const topValue = constantValue(top)
    if (topValue && isZero(topValue)) return []
    if (topValue) {
      return [
        {
          coefficient: topValue,
          factors: [{ atom: { latex, kind: 'other' }, power: 1 }],
        },
      ]
    }
    const whole = `\\frac{${polyLatex(top)}}{${polyLatex(bottom)}}`
    return atomPoly({ latex: whole, kind: 'other' })
  }

  lastFactor: 'number' | 'letter' | 'function' | 'other' = 'other'

  factor(): Poly {
    const token = this.peek()
    if (/^[\d.]/.test(token)) {
      this.take()
      const value = parseRational(token)
      if (!value) this.fail('unsupported', token)
      const result = this.power(constant(value))
      this.lastFactor = 'number'
      return result
    }
    if (token === '(' || token === '{') {
      this.take()
      const inner = this.sum(token === '(' ? ')' : '}')
      this.take()
      const result = this.power(inner)
      this.lastFactor = 'other'
      return result
    }
    if (/^[a-zA-Z]$/.test(token) || LETTERS.has(token.slice(1))) {
      this.take()
      return this.letter(token)
    }
    const name = token.slice(1)
    if (token.startsWith('\\') && FUNCTION_NAMES.has(name)) {
      this.take()
      return this.functionCall(token)
    }
    if (ACCENTS.test(token)) {
      this.take()
      return this.letter(`${token}{${this.group()}}`)
    }
    if (/^\\[dt]?frac$/.test(token)) {
      this.take()
      const top = parsePoly(this.group())
      const bottom = parsePoly(this.group())
      const result = this.power(this.divide(top, bottom))
      this.lastFactor = 'other'
      return result
    }
    if (token === '\\sqrt') {
      this.take()
      if (this.peek() === '[') this.fail('unsupported', '\\sqrt[]')
      const square = parsePoly(this.group())
      const latex = `\\sqrt{${polyLatex(square)}}`
      const result = this.power(atomPoly({ latex, kind: 'root', square }))
      this.lastFactor = 'other'
      return result
    }
    return this.fail('unsupported')
  }

  // a letter with its index, primes and power
  letter(base: string): Poly {
    let latex = base
    let kind: Atom['kind'] = 'letter'
    let power = 1
    if (this.peek() === '_') {
      this.take()
      latex += `_{${this.group()}}`
    }
    while (this.peek() === "'") {
      this.take()
      latex += "'"
      kind = 'other'
    }
    if (this.peek() === '_') {
      this.take()
      latex += `_{${this.group()}}`
    }
    if (this.peek() === '^') {
      this.take()
      const exponent = this.group()
      if (/^\d+$/.test(exponent) && kind === 'letter') {
        power = this.checkPower(exponent)
        if (this.peek() === '_') {
          this.take()
          latex += `_{${this.group()}}`
        }
      } else {
        latex += `^{${exponent}}`
        kind = 'other'
      }
    }
    if (/[_^']/.test(this.peek())) this.fail('unsupported')
    this.lastFactor = 'letter'
    if (power === 0) return constant(ONE)
    return [{ coefficient: ONE, factors: [{ atom: { latex, kind }, power }] }]
  }

  functionCall(command: string): Poly {
    let name = command
    let power = 1
    for (let i = 0; i < 2; i++) {
      if (this.peek() === '_') {
        this.take()
        name += `_{${this.group()}}`
      } else if (this.peek() === '^') {
        this.take()
        const exponent = this.group()
        if (!/^\d+$/.test(exponent)) this.fail('unsupported', `^{${exponent}}`)
        power = this.checkPower(exponent)
      }
    }
    let argument = ''
    if (this.peek() === '(') {
      argument = `(${this.group('(', ')')})`
    } else if (this.peek() === '{') {
      argument = `{${this.group()}}`
    } else {
      if (/^[\d.]/.test(this.peek())) argument = this.take()
      const start = this.position
      const token = this.peek()
      if (/^[a-zA-Z]$/.test(token) || LETTERS.has(token.slice(1))) {
        this.take()
        this.letter(token)
        argument += this.text.slice(start, this.position).trim()
      }
      if (!argument) this.fail('unsupported', command)
      if (this.peek() === '(' || this.peek() === '/') {
        this.fail('ambiguous', this.text)
      }
    }
    this.lastFactor = 'function'
    if (power === 0) return constant(ONE)
    const latex = joinLatex([name, argument])
    return [
      {
        coefficient: ONE,
        factors: [{ atom: { latex, kind: 'function', name, argument }, power }],
      },
    ]
  }

  checkPower(exponent: string) {
    const power = Number(exponent)
    if (power > MAX_POWER) this.fail('unsupported', `^{${exponent}}`)
    return power
  }

  // (a + b)^2, 2^3
  power(base: Poly): Poly {
    if (this.peek() !== '^') return base
    this.take()
    const exponent = this.group()
    if (!/^\d+$/.test(exponent)) this.fail('unsupported', `^{${exponent}}`)
    let result = constant(ONE)
    for (let i = 0; i < this.checkPower(exponent); i++) {
      result = mulPoly(result, base)
    }
    return result
  }
}

const atomPoly = (atom: Atom): Poly => [
  { coefficient: ONE, factors: [{ atom, power: 1 }] },
]

/** Reads an entry to calculate with; throws an EntryError when it can't */
export function parsePoly(math: string): Poly {
  const value = parseRational(math)
  if (value) return constant(value)
  const parser = new Parser(math)
  const result = parser.sum()
  if (parser.position < math.length) parser.fail('unsupported')
  return result
}

export const negPoly = (poly: Poly) =>
  poly.map(term => ({ ...term, coefficient: negR(term.coefficient) }))
