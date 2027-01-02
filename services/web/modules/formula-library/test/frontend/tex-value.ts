// Works out the value of a formula from its LaTeX, so that the tests check
// what is inserted and not a copy of it. Knows real numbers, sums, products
// and integrals between limits.

export type Value = number | ((...args: number[]) => number)
export type Values = Record<string, Value>
type Node = (values: Values) => number

const GREEK_NAMES =
  /^\\(?:alpha|beta|gamma|delta|varepsilon|epsilon|zeta|eta|theta|kappa|lambda|mu|nu|xi|rho|sigma|tau|phi|varphi|chi|psi|omega|Omega|Phi|Gamma|Lambda|Pi|hbar|ell)$/
const FUNCTIONS: Record<string, (x: number) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  sec: x => 1 / Math.cos(x),
  arcsin: Math.asin,
  arctan: Math.atan,
  sinh: Math.sinh,
  cosh: Math.cosh,
  ln: Math.log,
  exp: Math.exp,
}
const NOTHING =
  /^\\(?:left|right|[bB]igg?[lr]?|[,;:! ]|limits|displaystyle|qquad|quad)$/

export function factorial(n: number): number {
  return n <= 1 ? 1 : n * factorial(n - 1)
}

// Gauss-Legendre with five points on each part
const NODES = [
  [0, 128 / 225],
  [Math.sqrt(5 - 2 * Math.sqrt(10 / 7)) / 3, (322 + 13 * Math.sqrt(70)) / 900],
  [Math.sqrt(5 + 2 * Math.sqrt(10 / 7)) / 3, (322 - 13 * Math.sqrt(70)) / 900],
]
export function integral(
  f: (x: number) => number,
  a: number,
  b: number,
  parts = 400
): number {
  if (!Number.isFinite(a) || !Number.isFinite(b)) {
    // x = t / (1 - t^2) brings infinity to 1
    const from = Number.isFinite(a)
      ? (2 * a) / (1 + Math.sqrt(1 + 4 * a * a))
      : -1
    const to = Number.isFinite(b) ? (2 * b) / (1 + Math.sqrt(1 + 4 * b * b)) : 1
    return integral(
      t => {
        const value = (f(t / (1 - t * t)) * (1 + t * t)) / (1 - t * t) ** 2
        return Number.isFinite(value) ? value : 0
      },
      from,
      to,
      4000
    )
  }
  const half = (b - a) / parts / 2
  let sum = 0
  for (let i = 0; i < parts; i++) {
    const middle = a + (2 * i + 1) * half
    for (const [x, weight] of NODES) {
      sum += weight * f(middle + x * half)
      if (x) sum += weight * f(middle - x * half)
    }
  }
  return sum * half
}

const quotient =
  (above: Node, below: Node): Node =>
  values =>
    above(values) / below(values)
const product =
  (first: Node, second: Node): Node =>
  values =>
    first(values) * second(values)

const tokensOf = (tex: string) =>
  (tex.match(/\\[a-zA-Z]+|\\[^a-zA-Z]|\d+(?:\.\d+)?|\S/g) ?? []).filter(
    token => !NOTHING.test(token)
  )

class Reader {
  at = 0
  /** Letters that an integral runs over: their d ends the integrand */
  integrals = 0
  constructor(
    readonly tokens: string[],
    readonly sign: 1 | -1
  ) {}

  get next() {
    return this.tokens[this.at]
  }

  take(expected?: string) {
    const token = this.tokens[this.at++]
    if (token === undefined || (expected && token !== expected)) {
      throw new Error(`${expected ?? 'more'} expected, not ${token}`)
    }
    return token
  }

  skip(token: string) {
    if (this.next !== token) return false
    this.at++
    return true
  }

  /** The text of a {...} or of one token */
  raw(): string {
    if (!this.skip('{')) return this.take()
    let depth = 1
    let text = ''
    for (;;) {
      const token = this.take()
      if (token === '{') depth++
      if (token === '}' && --depth === 0) return text
      if (token !== '{' && token !== '}') text += token
    }
  }

  group(): Node {
    if (this.next !== '{') {
      const reader = new Reader([this.take()], this.sign)
      return reader.sum()
    }
    this.take('{')
    const value = this.sum()
    this.take('}')
    return value
  }

  sum(): Node {
    let value: Node | null = null
    for (;;) {
      let factor = 1
      let signed = false
      for (;;) {
        if (this.skip('+')) signed = true
        else if (this.skip('-')) {
          factor = -factor
          signed = true
        } else if (this.skip('\\pm')) {
          factor *= this.sign
          signed = true
        } else if (this.skip('\\mp')) {
          factor *= -this.sign
          signed = true
        } else break
      }
      if (value && !signed) return value
      const before: Node | null = value
      const term = this.product()
      value = (values: Values): number =>
        (before ? before(values) : 0) + factor * term(values)
    }
  }

  product(inFunction = false): Node {
    let value: Node | null = null
    for (;;) {
      const token = this.next
      if (token === '\\cdot' || token === '\\times') {
        this.at++
        continue
      }
      if (token === '/') {
        this.at++
        const below = this.power()
        value = quotient(value!, below)
        continue
      }
      if (!this.startsFactor(inFunction)) break
      const factor = this.power()
      value = value ? product(value, factor) : factor
    }
    if (!value) throw new Error(`no value before ${this.next}`)
    return value
  }

  startsFactor(inFunction: boolean) {
    const token = this.next
    if (token === undefined) return false
    if (/^[\d(a-zA-Z{]/.test(token) || token === '[') {
      const isD =
        token === 'd' &&
        this.integrals > 0 &&
        /^(?:[a-zA-Z]|\\[a-zA-Z]+)$/.test(this.tokens[this.at + 1] ?? '')
      return !isD && !(inFunction && token === '(')
    }
    if (token === '|') return this.bars === 0
    if (GREEK_NAMES.test(token)) return true
    const isFunction =
      token.slice(1) in FUNCTIONS || /^\\(?:log|sum|int)$/.test(token)
    if (isFunction) return !inFunction
    return /^\\(?:[td]?frac|sqrt|binom|pi|infty|Delta|bar|hat|dot|mathrm|text|tau)$/.test(
      token
    )
  }

  bars = 0

  power(): Node {
    let value = this.atom()
    for (;;) {
      if (this.skip('!')) {
        const before = value
        value = values => factorial(before(values))
      } else if (this.skip('^')) {
        const before = value
        const exponent = this.group()
        value = values => before(values) ** exponent(values)
      } else return value
    }
  }

  function(f: (x: number) => number): Node {
    let exponent: Node | null = null
    if (this.skip('^')) exponent = this.group()
    const isGroup = this.next === '(' || this.next === '|' || this.next === '['
    const inside = isGroup ? this.power() : this.product(true)
    return values => {
      const result = f(inside(values))
      return exponent ? result ** exponent(values) : result
    }
  }

  atom(): Node {
    const token = this.take()
    if (/^\d/.test(token)) return () => Number(token)
    if (token === '(') {
      const value = this.inside(() => this.sum())
      this.take(')')
      return value
    }
    if (token === '{') {
      const value = this.sum()
      this.take('}')
      return value
    }
    if (token === '[') {
      if (this.next === '\\mathrm') {
        this.take()
        const name = this.raw()
        this.take(']')
        return this.variable(`[${name}]`)
      }
      const value = this.sum()
      this.take(']')
      return value
    }
    if (token === '|') {
      this.bars++
      const value = this.sum()
      this.bars--
      this.take('|')
      return values => Math.abs(value(values))
    }
    const name = token.slice(1)
    if (/^\\[td]?frac$/.test(token)) {
      const above = this.group()
      const below = this.group()
      return values => above(values) / below(values)
    }
    if (token === '\\sqrt') {
      let root: Node = () => 2
      if (this.skip('[')) {
        root = this.sum()
        this.take(']')
      }
      const value = this.group()
      return values => value(values) ** (1 / root(values))
    }
    if (token === '\\binom') {
      const n = this.group()
      const k = this.group()
      return values =>
        factorial(n(values)) /
        factorial(k(values)) /
        factorial(n(values) - k(values))
    }
    if (token === '\\pi') return () => Math.PI
    if (token === '\\infty') return () => Infinity
    if (token === '\\log') {
      let base: Node = () => Math.E
      if (this.skip('_')) base = this.group()
      const x = this.function(x => Math.log(x))
      return values => x(values) / Math.log(base(values))
    }
    if (name in FUNCTIONS) return this.function(FUNCTIONS[name])
    if (token === '\\sum') return this.bigSum()
    if (token === '\\int') return this.bigIntegral()
    if (token === '\\Delta') {
      const inner = this.take()
      return this.variable(`Delta ${inner.replace('\\', '')}`)
    }
    if (/^\\(?:bar|hat|dot)$/.test(token)) {
      return this.variable(`${name} ${this.raw().replace('\\', '')}`)
    }
    if (token === '\\mathrm' || token === '\\text') {
      return this.variable(this.raw())
    }
    return this.variable(token.replace('\\', ''))
  }

  inside(read: () => Node) {
    const { integrals, bars } = this
    this.integrals = 0
    this.bars = 0
    const value = read()
    this.integrals = integrals
    this.bars = bars
    return value
  }

  variable(name: string): Node {
    while (this.next === "'" || this.next === '_' || this.next === '*') {
      if (this.skip("'")) name += "'"
      else if (this.skip('_')) {
        name += `_${this.raw().replace(/\\(?:text|mathrm)|\\/g, '')}`
      } else break
    }
    const args: Node[] = []
    const mayCall = this.next === '('
    const start = this.at
    if (mayCall) {
      // a product such as a(b + c) looks the same: decided by the value
      this.take('(')
      try {
        args.push(this.inside(() => this.sum()))
        while (this.skip(',')) args.push(this.inside(() => this.sum()))
        this.take(')')
      } catch {
        args.length = 0
      }
    }
    const end = this.at
    this.at = start
    if (args.length > 0 && this.isFunction(name)) {
      this.at = end
      return values => {
        const f = values[name]
        if (typeof f !== 'function') throw new Error(`${name} is no function`)
        return f(...args.map(arg => arg(values)))
      }
    }
    return values => {
      if (name in values) {
        const value = values[name]
        if (typeof value === 'number') return value
      }
      if (name === 'e') return Math.E
      throw new Error(`no value for ${name}`)
    }
  }

  isFunction: (name: string) => boolean = () => false

  limits() {
    let from = ''
    let low: Node = () => 0
    let high: Node = () => 0
    for (let i = 0; i < 2; i++) {
      if (this.skip('_')) {
        if (this.next === '{' && this.tokens[this.at + 2] === '=') {
          this.take('{')
          from = this.take().replace('\\', '')
          this.take('=')
          low = this.sum()
          this.take('}')
        } else low = this.group()
      } else if (this.skip('^')) high = this.group()
    }
    return { from, low, high }
  }

  bigSum(): Node {
    const { from, low, high } = this.limits()
    const term = this.product()
    return values => {
      const start = low(values)
      const end = Math.min(high(values), start + 150)
      let sum = 0
      for (let k = start; k <= end; k++) {
        const value = term({ ...values, [from]: k })
        if (Number.isFinite(value)) sum += value
      }
      return sum
    }
  }

  bigIntegral(): Node {
    const { low, high } = this.limits()
    this.integrals++
    const body = this.sum()
    this.integrals--
    this.take('d')
    const over = this.take().replace('\\', '')
    return values =>
      integral(x => body({ ...values, [over]: x }), low(values), high(values))
  }
}

const RELATION = /^(?:=|\\approx|\\le|\\ge|<|>|\\neq)$/

/** The parts of a line of formulas, split where a comma and a gap are */
export const parts = (tex: string) =>
  tex.split(/,\s*\\q?quad\s*/).map(part => part.trim())

/** The values on the sides of each relation in one formula */
export function sides(tex: string, values: Values, sign: 1 | -1 = 1) {
  const reader = new Reader(tokensOf(tex), sign)
  const isFunction = (name: string) => typeof values[name] === 'function'
  reader.isFunction = isFunction
  const result: { relation: string; value: number }[] = []
  let relation = ''
  while (reader.next !== undefined) {
    const value = reader.sum()
    result.push({ relation, value: value(values) })
    if (reader.next === undefined) break
    relation = reader.take()
    if (!RELATION.test(relation)) throw new Error(`what is ${relation}?`)
  }
  return result
}
