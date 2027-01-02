// Reads a function as a student writes it, such as 2x sin(x) + e^-x, works it
// out for the preview, and writes it for pgfplots and for the legend.

export type Expression =
  | { kind: 'number'; text: string }
  | { kind: 'name'; name: 'x' | 'pi' | 'e' }
  | { kind: 'minus'; of: Expression }
  | {
      kind: 'binary'
      sign: '+' | '-' | '*' | '/' | '^'
      a: Expression
      b: Expression
    }
  | { kind: 'call'; name: string; args: Expression[] }

export type ExpressionProblem =
  | { kind: 'empty' }
  | { kind: 'character'; text: string }
  | { kind: 'brackets' }
  | { kind: 'name'; text: string }
  /** Something is missing after this part */
  | { kind: 'incomplete'; text: string }

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  sec: x => 1 / Math.cos(x),
  cosec: x => 1 / Math.sin(x),
  cot: x => 1 / Math.tan(x),
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  exp: Math.exp,
  ln: Math.log,
  log10: Math.log10,
  log2: Math.log2,
  sqrt: Math.sqrt,
  abs: Math.abs,
  floor: Math.floor,
  ceil: Math.ceil,
  sign: Math.sign,
  min: Math.min,
  max: Math.max,
}
const ALIASES: Record<string, string> = {
  log: 'log10',
  arcsin: 'asin',
  arccos: 'acos',
  arctan: 'atan',
  csc: 'cosec',
  root: 'sqrt',
  sgn: 'sign',
}
const ANGLES = /^(?:sin|cos|tan|sec|cosec|cot|asin|acos|atan)$/
const NAMES = [
  ...Object.keys(FUNCTIONS),
  ...Object.keys(ALIASES),
  'pi',
  'x',
  'e',
].sort((a, b) => b.length - a.length)

const RAISED = '⁰¹²³⁴⁵⁶⁷⁸⁹'

const plain = (text: string) =>
  text
    .normalize('NFC')
    .replace(/^\s*(?:y|[fgh]\s*\(\s*x\s*\))\s*=/i, '')
    .replace(/[−–]/g, '-')
    .replace(/[×·⋅∙]/g, '*')
    .replace(/÷/g, '/')
    .replace(/\*\*/g, '^')
    .replace(/π/g, ' pi ')
    .replace(/√/g, ' sqrt ')
    .replace(
      /[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g,
      digits => `^${[...digits].map(digit => RAISED.indexOf(digit)).join('')}`
    )
    .replace(/[[{]/g, '(')
    .replace(/[\]}]/g, ')')
    .trim()

type Token = { type: 'number' | 'name' | 'sign'; text: string }

class Problem extends Error {
  constructor(readonly problem: ExpressionProblem) {
    super(problem.kind)
  }
}

function tokensOf(text: string): Token[] {
  const tokens: Token[] = []
  const pattern =
    /((?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)|([A-Za-z][A-Za-z]*(?:10|2(?=\())?)|([-+*/^(),|])|(\s+)|([^])/giu
  for (const [, number, word, sign, space, other] of text.matchAll(pattern)) {
    if (number) tokens.push({ type: 'number', text: number.toLowerCase() })
    else if (sign) tokens.push({ type: 'sign', text: sign })
    else if (word) tokens.push(...namesIn(word))
    else if (!space) throw new Problem({ kind: 'character', text: other })
  }
  return tokens
}

/** The names in letters that stand together, such as x and sin in xsin */
function namesIn(word: string): Token[] {
  const names: Token[] = []
  let rest = word.toLowerCase()
  while (rest !== '') {
    const name = NAMES.find(name => rest.startsWith(name))
    if (!name) {
      const digits = /^\d+$/.exec(rest)
      if (!digits || names.length === 0) {
        throw new Problem({ kind: 'name', text: word })
      }
      names.push({ type: 'number', text: rest })
      break
    }
    names.push({ type: 'name', text: ALIASES[name] ?? name })
    rest = rest.slice(name.length)
  }
  return names
}

class Parser {
  private at = 0

  constructor(private tokens: Token[]) {}

  private get next(): Token | undefined {
    return this.tokens[this.at]
  }

  private take(...signs: string[]) {
    const { next } = this
    if (next?.type === 'sign' && signs.includes(next.text)) {
      this.at++
      return next.text
    }
    return null
  }

  private missing(): never {
    const before = this.tokens.slice(Math.max(0, this.at - 2), this.at)
    throw new Problem({
      kind: 'incomplete',
      text: before.map(({ text }) => text).join('') || (this.next?.text ?? ''),
    })
  }

  private close(sign: string) {
    if (!this.take(sign)) throw new Problem({ kind: 'brackets' })
  }

  parse() {
    const result = this.sum()
    if (this.next) {
      if (this.next.text === ')' || this.next.text === '|') {
        throw new Problem({ kind: 'brackets' })
      }
      this.at++
      this.missing()
    }
    return result
  }

  private sum(): Expression {
    let result: Expression = this.take('-')
      ? { kind: 'minus', of: this.product() }
      : this.product()
    for (;;) {
      const sign = this.take('+', '-') as '+' | '-' | null
      if (!sign) return result
      result = { kind: 'binary', sign, a: result, b: this.product() }
    }
  }

  private product(): Expression {
    let result = this.signed()
    for (;;) {
      const sign = this.take('*', '/') as '*' | '/' | null
      if (sign) {
        result = { kind: 'binary', sign, a: result, b: this.signed() }
      } else if (this.startsValue()) {
        result = { kind: 'binary', sign: '*', a: result, b: this.power() }
      } else return result
    }
  }

  private bars = 0
  private startsValue() {
    const { next } = this
    return (
      next !== undefined &&
      (next.type !== 'sign' ||
        next.text === '(' ||
        (next.text === '|' && this.bars === 0))
    )
  }

  private signed(): Expression {
    if (this.take('-')) return { kind: 'minus', of: this.signed() }
    if (this.take('+')) return this.signed()
    return this.power()
  }

  private power(): Expression {
    const base = this.value()
    if (!this.take('^')) return base
    return { kind: 'binary', sign: '^', a: base, b: this.signed() }
  }

  private value(): Expression {
    const { next } = this
    if (!next) this.missing()
    if (next.type === 'number') {
      this.at++
      return { kind: 'number', text: next.text }
    }
    if (next.type === 'name') {
      this.at++
      return next.text in FUNCTIONS
        ? this.call(next.text)
        : { kind: 'name', name: next.text as 'x' | 'pi' | 'e' }
    }
    if (this.take('(')) {
      const inner = this.inBrackets(() => this.sum())
      this.close(')')
      return inner
    }
    if (this.take('|')) {
      this.bars++
      const inner = this.sum()
      this.bars--
      this.close('|')
      return { kind: 'call', name: 'abs', args: [inner] }
    }
    if (next.text === ')' && this.at === 0) {
      throw new Problem({ kind: 'brackets' })
    }
    this.missing()
  }

  /** Bars inside brackets are a pair of their own */
  private inBrackets<T>(read: () => T): T {
    const { bars } = this
    this.bars = 0
    const result = read()
    this.bars = bars
    return result
  }

  private call(name: string): Expression {
    // sin^2(x) is the square of sin(x), and sin^-1(x) the other function
    let power: Expression | null = null
    if (this.take('^')) {
      power = this.signed()
      if (
        power.kind === 'minus' &&
        power.of.kind === 'number' &&
        power.of.text === '1' &&
        /^(?:sin|cos|tan)$/.test(name)
      ) {
        name = `a${name}`
        power = null
      }
    }
    const args: Expression[] = []
    if (this.take('(')) {
      this.inBrackets(() => {
        do args.push(this.sum())
        while (this.take(','))
      })
      this.close(')')
    } else if (this.bars === 0 && this.next?.text === '|') {
      // ln|x|
      args.push(this.value())
    } else {
      args.push(this.withoutBrackets(name))
    }
    const isList = name === 'min' || name === 'max'
    if (isList ? args.length < 2 : args.length !== 1) {
      throw new Problem({ kind: 'incomplete', text: `${name}(` })
    }
    const call: Expression = { kind: 'call', name, args }
    return power ? { kind: 'binary', sign: '^', a: call, b: power } : call
  }

  /** sin 2x is the sine of 2x, and sin x cos x is a product */
  private withoutBrackets(name: string): Expression {
    const isSimple = () =>
      this.next?.type === 'number' ||
      (this.next?.type === 'name' && !(this.next.text in FUNCTIONS))
    if (!isSimple()) throw new Problem({ kind: 'incomplete', text: name })
    let result = this.power()
    while (isSimple()) {
      result = { kind: 'binary', sign: '*', a: result, b: this.power() }
    }
    return result
  }
}

export function readExpression(
  text: string
): { expression: Expression } | { problem: ExpressionProblem } {
  try {
    const tokens = tokensOf(plain(text))
    if (tokens.length === 0) return { problem: { kind: 'empty' } }
    return { expression: new Parser(tokens).parse() }
  } catch (error) {
    if (error instanceof Problem) return { problem: error.problem }
    throw error
  }
}

/** The value at x; NaN where there is none */
export function valueOf(expression: Expression, x: number): number {
  switch (expression.kind) {
    case 'number':
      return Number(expression.text)
    case 'name':
      return { x, pi: Math.PI, e: Math.E }[expression.name]
    case 'minus':
      return -valueOf(expression.of, x)
    case 'call':
      return FUNCTIONS[expression.name](
        ...expression.args.map(arg => valueOf(arg, x))
      )
    case 'binary': {
      const a = valueOf(expression.a, x)
      const b = valueOf(expression.b, x)
      switch (expression.sign) {
        case '+':
          return a + b
        case '-':
          return a - b
        case '*':
          return a * b
        case '/':
          return a / b
        case '^':
          return a ** b
      }
    }
  }
}

const some = (
  expression: Expression,
  test: (part: Expression) => boolean
): boolean => {
  if (test(expression)) return true
  switch (expression.kind) {
    case 'minus':
      return some(expression.of, test)
    case 'binary':
      return some(expression.a, test) || some(expression.b, test)
    case 'call':
      return expression.args.some(arg => some(arg, test))
    default:
      return false
  }
}

/** Whether it has angles in it, which pgfplots takes as degrees by itself */
export const hasAngles = (expression: Expression) =>
  some(expression, part => part.kind === 'call' && ANGLES.test(part.name))

export const hasPi = (expression: Expression) =>
  some(expression, part => part.kind === 'name' && part.name === 'pi')

/** A number such as 2.5, -3 or 2pi; null when it is none */
export function readNumber(text: string): number | null {
  return readEnd(text)?.value ?? null
}

/** The same with its code for the domain of a function, such as 2*pi */
export function readEnd(text: string) {
  // a decimal comma
  const result = readExpression(text.trim().replace(/^(-?\d+),(\d+)$/, '$1.$2'))
  if ('problem' in result) return null
  const { expression } = result
  if (some(expression, part => part.kind === 'name' && part.name === 'x')) {
    return null
  }
  const value = valueOf(expression, 0)
  return Number.isFinite(value) && Math.abs(value) < 1e12
    ? { value, code: pgfCode(expression), hasPi: hasPi(expression) }
    : null
}

const LEVELS = { '+': 1, '-': 1, '*': 2, '/': 2, '^': 3 }
const levelOf = (expression: Expression) =>
  expression.kind === 'binary'
    ? LEVELS[expression.sign]
    : expression.kind === 'minus'
      ? 1
      : 4

/** Whether a minus before it would be read as part of a power */
const startsWithPower = (expression: Expression): boolean =>
  expression.kind === 'binary' &&
  (expression.sign === '^' ? !isE(expression.a) : startsWithPower(expression.a))

const isE = (expression: Expression) =>
  expression.kind === 'name' && expression.name === 'e'

/** For \addplot, with brackets wherever TeX could read it another way */
export function pgfCode(expression: Expression): string {
  const inside = (part: Expression, least: number) =>
    levelOf(part) < least ? `(${pgfCode(part)})` : pgfCode(part)
  switch (expression.kind) {
    case 'number':
      return expression.text
    case 'name':
      return expression.name
    case 'minus':
      return startsWithPower(expression.of)
        ? `-(${pgfCode(expression.of)})`
        : `-${inside(expression.of, 2)}`
    case 'call':
      return `${expression.name}(${expression.args.map(pgfCode).join(', ')})`
    case 'binary': {
      const { sign, a, b } = expression
      if (sign === '^') {
        return isE(a) ? `exp(${pgfCode(b)})` : `${inside(a, 4)}^${inside(b, 4)}`
      }
      const level = LEVELS[sign]
      // a minus is fine at the start of a sum only
      const first = a.kind === 'minus' && level === 1 ? pgfCode(a) : null
      const space = level === 1 ? ' ' : ''
      return `${first ?? inside(a, level)}${space}${sign}${space}${inside(b, level + 1)}`
    }
  }
}

const TEX_NAMES: Record<string, string> = {
  asin: '\\arcsin',
  acos: '\\arccos',
  atan: '\\arctan',
  cosec: '\\csc',
  log10: '\\log_{10}',
  log2: '\\log_{2}',
}

/** For the legend, in math without the dollar signs */
export function mathCode(expression: Expression): string {
  const inside = (part: Expression, least: number) =>
    levelOf(part) < least ? `(${mathCode(part)})` : mathCode(part)
  switch (expression.kind) {
    case 'number': {
      const [digits, power] = expression.text.split('e')
      return power ? `${digits} \\times 10^{${Number(power)}}` : digits
    }
    case 'name':
      return expression.name === 'pi' ? '\\pi' : expression.name
    case 'minus':
      return `-${inside(expression.of, 2)}`
    case 'call': {
      const { name } = expression
      const args = expression.args.map(mathCode).join(', ')
      if (name === 'sqrt') return `\\sqrt{${args}}`
      if (name === 'abs') return `|${args}|`
      if (name === 'floor') return `\\lfloor ${args} \\rfloor`
      if (name === 'ceil') return `\\lceil ${args} \\rceil`
      if (name === 'sign') return `\\mathrm{sgn}(${args})`
      return `${TEX_NAMES[name] ?? `\\${name}`}(${args})`
    }
    case 'binary': {
      const { sign, a, b } = expression
      if (sign === '^') {
        // sin²(x)
        if (a.kind === 'call' && ANGLES.test(a.name) && b.kind === 'number') {
          return mathCode(a).replace('(', `^{${mathCode(b)}}(`)
        }
        return `${inside(a, 4)}^{${mathCode(b)}}`
      }
      const level = LEVELS[sign]
      const first = a.kind === 'minus' && level === 1 ? mathCode(a) : null
      const left = first ?? inside(a, level)
      const right = inside(b, level + 1)
      if (sign === '*') {
        // 2x and x sin(x), but 2 · 3
        const isClear = !/^[\d.]/.test(right)
        const afterName =
          /(?:[a-z}]|\))$/i.test(left) || /^\\(?!pi)[a-z]/.test(right)
        return `${left}${isClear ? (afterName ? '\\,' : '') : ' \\cdot '}${right}`
      }
      return sign === '/' ? `${left}/${right}` : `${left} ${sign} ${right}`
    }
  }
}
