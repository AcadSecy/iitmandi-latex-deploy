// Reads a formula such as 4*pi^2*L/T^2 or g = 2 h / t^2, and works it out

export type FunctionName =
  | 'sin'
  | 'cos'
  | 'tan'
  | 'asin'
  | 'acos'
  | 'atan'
  | 'sinh'
  | 'cosh'
  | 'tanh'
  | 'exp'
  | 'ln'
  | 'log10'
  | 'sqrt'
  | 'abs'

export type Expression =
  | { type: 'number'; text: string; value: number }
  | { type: 'constant'; name: 'pi' | 'e' }
  | { type: 'name'; name: string }
  | { type: 'minus'; of: Expression }
  | {
      type: 'sum' | 'difference' | 'product' | 'quotient' | 'power'
      a: Expression
      b: Expression
    }
  | { type: 'function'; name: FunctionName; of: Expression }

export type FormulaProblem =
  | { kind: 'empty' | 'end' | 'long' }
  | { kind: 'sign' | 'brackets' | 'function' | 'left' | 'number'; text: string }

export class FormulaError extends Error {
  constructor(public problem: FormulaProblem) {
    super(problem.kind)
  }
}

const FUNCTIONS: Record<string, FunctionName> = {
  sin: 'sin',
  cos: 'cos',
  tan: 'tan',
  asin: 'asin',
  acos: 'acos',
  atan: 'atan',
  arcsin: 'asin',
  arccos: 'acos',
  arctan: 'atan',
  sinh: 'sinh',
  cosh: 'cosh',
  tanh: 'tanh',
  exp: 'exp',
  ln: 'ln',
  // as on a calculator
  log: 'log10',
  log10: 'log10',
  log_10: 'log10',
  lg: 'log10',
  sqrt: 'sqrt',
  abs: 'abs',
}

// sin⁻¹(x) is the angle, and not 1/sin(x)
const INVERSE: Partial<Record<FunctionName, FunctionName>> = {
  sin: 'asin',
  cos: 'acos',
  tan: 'atan',
}

const RAISED = '⁰¹²³⁴⁵⁶⁷⁸⁹⁻'

const normal = (text: string) =>
  text
    .replace(
      /[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+/g,
      digits =>
        `^(${[...digits].map(d => '0123456789-'[RAISED.indexOf(d)]).join('')})`
    )
    .replace(/[₀-₉]/g, digit => String(digit.charCodeAt(0) - 0x2080))
    .replace(/[−–]/g, '-')
    .replace(/[×·⋅✕]/g, '*')
    .replace(/÷/g, '/')
    .replace(/\*\*/g, '^')
    // with spaces: 2π√L is no name pisqrtL
    .replace(/√/g, ' sqrt ')
    .replace(/π/g, ' pi ')
    .replace(/[[{]/g, '(')
    .replace(/[\]}]/g, ')')

type Token = { kind: 'number' | 'name' | 'sign'; text: string }

function tokensOf(text: string): Token[] {
  const pattern =
    /\s*(?:((?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+(?![\d.]*\p{L}))?)|(\p{L}[\p{L}\p{M}\d]*(?:_[\p{L}\p{M}\d]+)*'*)|([-+*/^()=]))/uy
  const tokens: Token[] = []
  const end = text.trimEnd().length
  while (pattern.lastIndex < end) {
    const at = pattern.lastIndex
    const match = pattern.exec(text)
    if (!match) {
      throw new FormulaError({ kind: 'sign', text: text.slice(at).trim()[0] })
    }
    const [, number, name, sign] = match
    tokens.push(
      number
        ? { kind: 'number', text: number }
        : name
          ? { kind: 'name', text: name }
          : { kind: 'sign', text: sign }
    )
  }
  return tokens
}

const MOST = 400

export type Formula = {
  /** What stands before the equals sign, or null */
  result: string | null
  expression: Expression
  /** The quantities in it, in the order in which they come */
  names: string[]
}

export function parseFormula(typed: string): Formula {
  if (typed.length > MOST) throw new FormulaError({ kind: 'long' })
  const tokens = tokensOf(normal(typed))
  if (tokens.length === 0) throw new FormulaError({ kind: 'empty' })
  let result: string | null = null
  const equals = tokens.findIndex(({ text }) => text === '=')
  if (equals !== -1) {
    if (equals !== 1 || tokens[0].kind !== 'name') {
      const text = tokens.slice(0, equals).map(token => token.text)
      throw new FormulaError({ kind: 'left', text: text.join(' ') })
    }
    result = tokens[0].text
    tokens.splice(0, 2)
  }

  let at = 0
  const names: string[] = []
  const isSign = (text: string) =>
    tokens[at]?.kind === 'sign' && tokens[at].text === text
  const startsFactor = () =>
    tokens[at] !== undefined && (tokens[at].kind !== 'sign' || isSign('('))

  const sum = (): Expression => {
    let left = product()
    while (isSign('+') || isSign('-')) {
      const type = tokens[at++].text === '+' ? 'sum' : 'difference'
      left = { type, a: left, b: product() }
    }
    return left
  }
  const product = (): Expression => {
    let left = signed()
    for (;;) {
      if (isSign('*') || isSign('/')) {
        const type = tokens[at++].text === '*' ? 'product' : 'quotient'
        left = { type, a: left, b: signed() }
      } else if (startsFactor()) {
        // 3.2.1 and 1 000 are slips, and no products
        if (tokens[at].kind === 'number' && tokens[at - 1].kind === 'number') {
          throw new FormulaError({
            kind: 'number',
            text: `${tokens[at - 1].text} ${tokens[at].text}`,
          })
        }
        // 2 L, 4 pi and 2(a + b)
        left = { type: 'product', a: left, b: power() }
      } else return left
    }
  }
  const signed = (): Expression => {
    if (isSign('-')) {
      at++
      return { type: 'minus', of: signed() }
    }
    if (isSign('+')) {
      at++
      return signed()
    }
    return power()
  }
  const power = (): Expression => {
    const base = atom()
    if (!isSign('^')) return base
    at++
    // 2^3^2 is 2^(3^2), and a^-1 needs no brackets
    return { type: 'power', a: base, b: signed() }
  }
  const inBrackets = (): Expression => {
    at++
    const inner = sum()
    if (!isSign(')')) {
      throw new FormulaError(
        tokens[at]
          ? { kind: 'sign', text: tokens[at].text }
          : { kind: 'brackets', text: '(' }
      )
    }
    at++
    return inner
  }
  const atom = (): Expression => {
    const token = tokens[at]
    if (!token) throw new FormulaError({ kind: 'end' })
    if (token.kind === 'number') {
      at++
      const value = Number(token.text)
      if (!Number.isFinite(value)) {
        throw new FormulaError({ kind: 'number', text: token.text })
      }
      return { type: 'number', text: token.text, value }
    }
    if (token.kind === 'name') {
      at++
      const name = Object.hasOwn(FUNCTIONS, token.text)
        ? FUNCTIONS[token.text]
        : undefined
      if (name) {
        // sin^2(x) is the square of sin(x)
        let raised: Expression | null = null
        if (isSign('^')) {
          at++
          if (isSign('-')) {
            at++
            raised = { type: 'minus', of: atom() }
          } else raised = isSign('(') ? inBrackets() : atom()
        }
        if (!isSign('(')) {
          throw new FormulaError({ kind: 'function', text: token.text })
        }
        if (raised?.type === 'minus') {
          const { of } = raised
          const inverse = INVERSE[name]
          if (!inverse || of.type !== 'number' || of.value !== 1) {
            throw new FormulaError({ kind: 'sign', text: '^-' })
          }
          return { type: 'function', name: inverse, of: inBrackets() }
        }
        const call: Expression = { type: 'function', name, of: inBrackets() }
        return raised ? { type: 'power', a: call, b: raised } : call
      }
      if (token.text === 'pi' || token.text === 'e') {
        return { type: 'constant', name: token.text }
      }
      if (!names.includes(token.text)) names.push(token.text)
      return { type: 'name', name: token.text }
    }
    if (token.text === '(') return inBrackets()
    throw new FormulaError(
      token.text === ')'
        ? { kind: 'brackets', text: ')' }
        : { kind: 'sign', text: token.text }
    )
  }

  const expression = sum()
  if (at < tokens.length) {
    const { text } = tokens[at]
    throw new FormulaError({ kind: text === ')' ? 'brackets' : 'sign', text })
  }
  return { result, expression, names }
}

const CALL: Record<FunctionName, (x: number) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  exp: Math.exp,
  ln: Math.log,
  log10: Math.log10,
  sqrt: Math.sqrt,
  abs: Math.abs,
}

export type Values = ReadonlyMap<string, number>

export function evaluate(expression: Expression, values: Values): number {
  switch (expression.type) {
    case 'number':
      return expression.value
    case 'constant':
      return expression.name === 'pi' ? Math.PI : Math.E
    case 'name':
      return values.get(expression.name) ?? NaN
    case 'minus':
      return -evaluate(expression.of, values)
    case 'function':
      return CALL[expression.name](evaluate(expression.of, values))
  }
  const a = evaluate(expression.a, values)
  const b = evaluate(expression.b, values)
  switch (expression.type) {
    case 'sum':
      return a + b
    case 'difference':
      return a - b
    case 'product':
      return a * b
    case 'quotient':
      return a / b
    case 'power':
      return a ** b
  }
}
