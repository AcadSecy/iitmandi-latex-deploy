/** A logic expression; `not` has one part, every other connective two */
export type Connective =
  | 'not'
  | 'and'
  | 'or'
  | 'implies'
  | 'iff'
  | 'xor'
  | 'nand'
  | 'nor'
export type Expression =
  | { kind: 'variable'; name: string }
  | { kind: 'constant'; value: boolean }
  | { kind: 'not'; of: Expression }
  | {
      kind: Exclude<Connective, 'not'>
      left: Expression
      right: Expression
    }

export const MAX_VARIABLES = 5

export type LogicProblem =
  | { kind: 'empty' }
  /** ^ is "and" for some and "xor" for others */
  | { kind: 'caret' }
  /** p nand q nand r has no usual order */
  | { kind: 'brackets_needed'; text: string }
  | { kind: 'unbalanced' }
  /** A word that is no connective and too long for a variable */
  | { kind: 'word'; text: string }
  | { kind: 'character'; text: string }
  /** Something is missing before or after `text`, or at the end */
  | { kind: 'missing'; text: string }
  | { kind: 'side_by_side'; text: string }

class LogicError extends Error {
  constructor(readonly problem: LogicProblem) {
    super(problem.kind)
  }
}

type Token =
  | { type: 'connective'; is: Connective; text: string }
  | { type: 'variable'; name: string; text: string }
  | { type: 'constant'; value: boolean; text: string }
  | { type: 'open' | 'close'; text: string }
  /** A complement written after its variable: A' */
  | { type: 'prime'; text: string }

const WORDS = new Map<string, Connective | boolean>(
  Object.entries({
    not: 'not',
    non: 'not',
    and: 'and',
    or: 'or',
    implies: 'implies',
    iff: 'iff',
    equiv: 'iff',
    xor: 'xor',
    nand: 'nand',
    nor: 'nor',
    xnor: 'iff',
    true: true,
    false: false,
  })
)

const COMMANDS = new Map<string, Connective | boolean>(
  Object.entries({
    lnot: 'not',
    neg: 'not',
    sim: 'not',
    land: 'and',
    wedge: 'and',
    cdot: 'and',
    lor: 'or',
    vee: 'or',
    to: 'implies',
    rightarrow: 'implies',
    Rightarrow: 'implies',
    longrightarrow: 'implies',
    implies: 'implies',
    supset: 'implies',
    leftrightarrow: 'iff',
    Leftrightarrow: 'iff',
    longleftrightarrow: 'iff',
    iff: 'iff',
    equiv: 'iff',
    odot: 'iff',
    oplus: 'xor',
    veebar: 'xor',
    uparrow: 'nand',
    downarrow: 'nor',
    top: true,
    bot: false,
  })
)

// longer spellings first
const SYMBOLS: [string, Connective | boolean][] = [
  ['<=>', 'iff'],
  ['<->', 'iff'],
  ['===', 'iff'],
  ['==>', 'implies'],
  ['-->', 'implies'],
  ['==', 'iff'],
  ['!=', 'xor'],
  ['=>', 'implies'],
  ['->', 'implies'],
  ['&&', 'and'],
  ['||', 'or'],
  ['/\\', 'and'],
  ['\\/', 'or'],
  ['\\&', 'and'],
  ['&', 'and'],
  ['∧', 'and'],
  ['⋅', 'and'],
  ['·', 'and'],
  ['*', 'and'],
  ['.', 'and'],
  ['∨', 'or'],
  ['+', 'or'],
  ['|', 'or'],
  ['¬', 'not'],
  ['~', 'not'],
  ['!', 'not'],
  ['→', 'implies'],
  ['⇒', 'implies'],
  ['⟹', 'implies'],
  ['⟶', 'implies'],
  ['⊃', 'implies'],
  ['↔', 'iff'],
  ['⇔', 'iff'],
  ['⟺', 'iff'],
  ['⟷', 'iff'],
  ['≡', 'iff'],
  ['⊙', 'iff'],
  ['=', 'iff'],
  ['⊕', 'xor'],
  ['⊻', 'xor'],
  ['≠', 'xor'],
  ['↑', 'nand'],
  ['⊼', 'nand'],
  ['↓', 'nor'],
  ['⊽', 'nor'],
  ['⊤', true],
  ['⊥', false],
]

const BAR = /^\\(?:overline|bar)(?![a-zA-Z])\s*/
const SPACE =
  /^(?:\s+|\\[,;:! ]|\\q?quad(?![a-zA-Z])|\\(?:left|right|big|Big|bigl|bigr)(?![a-zA-Z])|\$)/

const meaning = (is: Connective | boolean, text: string): Token =>
  typeof is === 'boolean'
    ? { type: 'constant', value: is, text }
    : { type: 'connective', is, text }

function tokenize(source: string): Token[] {
  const tokens: Token[] = []
  let rest = source
  const push = (token: Token) => {
    tokens.push(token)
    rest = rest.slice(token.text.length)
  }
  while (rest !== '') {
    const space = SPACE.exec(rest)
    if (space) {
      rest = rest.slice(space[0].length)
      continue
    }
    const bar = BAR.exec(rest)
    if (bar) {
      tokens.push({ type: 'connective', is: 'not', text: bar[0].trim() })
      rest = rest.slice(bar[0].length)
      continue
    }
    const ch = rest[0]
    if ('([{'.includes(ch)) {
      push({ type: 'open', text: ch })
      continue
    }
    if (')]}'.includes(ch)) {
      push({ type: 'close', text: ch })
      continue
    }
    if (ch === "'" || ch === '’' || ch === '′') {
      push({ type: 'prime', text: ch })
      continue
    }
    if (ch === '^') {
      const prime =
        /^\^\s*(?:\{\s*(?:\\prime|c|')\s*\}|\\prime(?![a-zA-Z]))/.exec(rest)
      if (!prime) throw new LogicError({ kind: 'caret' })
      push({ type: 'prime', text: prime[0] })
      continue
    }
    const symbol = SYMBOLS.find(([text]) => rest.startsWith(text))
    if (symbol) {
      push(meaning(symbol[1], symbol[0]))
      continue
    }
    const command = /^\\([a-zA-Z]+)/.exec(rest)
    if (command) {
      const is = COMMANDS.get(command[1])
      if (is === undefined) {
        throw new LogicError({ kind: 'word', text: command[0] })
      }
      push(meaning(is, command[0]))
      continue
    }
    const number = /^\d+/.exec(rest)
    if (number) {
      if (!/^[01]$/.test(number[0])) {
        throw new LogicError({ kind: 'character', text: number[0] })
      }
      push({ type: 'constant', value: number[0] === '1', text: number[0] })
      continue
    }
    const word = /^[a-zA-Z]+/.exec(rest)
    if (!word) {
      throw new LogicError({ kind: 'character', text: Array.from(rest)[0] })
    }
    const text = word[0]
    const known = WORDS.get(text.toLowerCase())
    if (known !== undefined) {
      push(meaning(known, text))
    } else if (text === 'T' || text === 'F') {
      push({ type: 'constant', value: text === 'T', text })
    } else if (text.length === 1) {
      const index = /^[a-zA-Z](?:_?(\d+)|_\{\s*(\w+)\s*\}|_([a-zA-Z]))/.exec(
        rest
      )
      const sub = index && (index[1] ?? index[2] ?? index[3])
      push({
        type: 'variable',
        name: sub ? `${text}_{${sub}}` : text,
        text: index ? index[0] : text,
      })
    } else if (/^[A-Z]+$/.test(text)) {
      // AB is "A and B"; the last letter may have an index
      for (const letter of text.slice(0, -1)) {
        push(
          letter === 'T' || letter === 'F'
            ? { type: 'constant', value: letter === 'T', text: letter }
            : { type: 'variable', name: letter, text: letter }
        )
      }
    } else {
      throw new LogicError({ kind: 'word', text })
    }
  }
  return tokens
}

/**
 * What binds more tightly comes first: not; and, nand; xor; or, nor; implies;
 * iff. "a implies b implies c" is a implies (b implies c); the others go from
 * left to right.
 */
const LEVELS: Exclude<Connective, 'not'>[][] = [
  ['iff'],
  ['implies'],
  ['or', 'nor'],
  ['xor'],
  ['and', 'nand'],
]

class Parser {
  position = 0
  constructor(readonly tokens: Token[]) {}

  peek(): Token | undefined {
    return this.tokens[this.position]
  }

  binary(level: number): Expression {
    if (level === LEVELS.length) return this.juxtaposition()
    let left = this.binary(level + 1)
    let before: Connective | null = null
    while (true) {
      const token = this.peek()
      if (
        token?.type !== 'connective' ||
        token.is === 'not' ||
        !LEVELS[level].includes(token.is)
      ) {
        return left
      }
      const { is, text } = token
      this.position++
      if (is === 'implies') {
        return { kind: is, left, right: this.binary(level) }
      }
      if (before && (is !== before || is === 'nand' || is === 'nor')) {
        throw new LogicError({ kind: 'brackets_needed', text })
      }
      before = is
      left = { kind: is, left, right: this.binary(level + 1) }
    }
  }

  // AB, A(B + C) and A'B; lower case letters need a connective
  juxtaposition(): Expression {
    let left = this.unary()
    while (true) {
      const token = this.peek()
      if (!token || token.type === 'close' || token.type === 'prime')
        return left
      if (token.type === 'connective' && token.is !== 'not') return left
      const before = this.tokens[this.position - 1]
      const digital = (t: Token) =>
        t.type !== 'variable' || /^[A-Z]/.test(t.name)
      if (!digital(before) || !digital(token)) {
        throw new LogicError({
          kind: 'side_by_side',
          text: `${before.text} ${token.text}`,
        })
      }
      left = { kind: 'and', left, right: this.unary() }
    }
  }

  unary(): Expression {
    const token = this.peek()
    if (!token) throw new LogicError({ kind: 'missing', text: '' })
    this.position++
    if (token.type === 'connective') {
      if (token.is !== 'not') {
        throw new LogicError({ kind: 'missing', text: token.text })
      }
      return { kind: 'not', of: this.unary() }
    }
    let result: Expression
    if (token.type === 'variable') {
      result = { kind: 'variable', name: token.name }
    } else if (token.type === 'constant') {
      result = { kind: 'constant', value: token.value }
    } else if (token.type === 'open') {
      if (this.peek()?.type === 'close') {
        throw new LogicError({ kind: 'missing', text: this.peek()!.text })
      }
      result = this.binary(0)
      const close = this.peek()
      const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}' }
      if (close?.type !== 'close' || close.text !== pairs[token.text]) {
        throw new LogicError({ kind: 'unbalanced' })
      }
      this.position++
    } else if (token.type === 'close') {
      throw new LogicError({ kind: 'missing', text: token.text })
    } else {
      throw new LogicError({ kind: 'missing', text: token.text })
    }
    while (this.peek()?.type === 'prime') {
      this.position++
      result = { kind: 'not', of: result }
    }
    return result
  }
}

/** Reads an expression in words, symbols, or LaTeX and program spellings */
export function parseLogic(
  source: string
):
  | { expression: Expression; problem: null }
  | { expression: null; problem: LogicProblem } {
  try {
    const tokens = tokenize(source)
    if (tokens.length === 0) {
      return { expression: null, problem: { kind: 'empty' } }
    }
    const parser = new Parser(tokens)
    const expression = parser.binary(0)
    const left = parser.peek()
    if (left) throw new LogicError({ kind: 'unbalanced' })
    return { expression, problem: null }
  } catch (error) {
    if (error instanceof LogicError) {
      return { expression: null, problem: error.problem }
    }
    throw error
  }
}

const collator = new Intl.Collator('en', { numeric: true })

/** The variables of the expressions, in alphabetical order */
export function variablesOf(expressions: Expression[]): string[] {
  const names = new Set<string>()
  const visit = (e: Expression) => {
    if (e.kind === 'variable') names.add(e.name)
    else if (e.kind === 'not') visit(e.of)
    else if (e.kind !== 'constant') {
      visit(e.left)
      visit(e.right)
    }
  }
  expressions.forEach(visit)
  return [...names].sort(collator.compare)
}

export function evaluateLogic(
  e: Expression,
  values: Record<string, boolean>
): boolean {
  switch (e.kind) {
    case 'variable':
      return values[e.name]
    case 'constant':
      return e.value
    case 'not':
      return !evaluateLogic(e.of, values)
  }
  const left = evaluateLogic(e.left, values)
  const right = evaluateLogic(e.right, values)
  switch (e.kind) {
    case 'and':
      return left && right
    case 'or':
      return left || right
    case 'implies':
      return !left || right
    case 'iff':
      return left === right
    case 'xor':
      return left !== right
    case 'nand':
      return !(left && right)
    case 'nor':
      return !(left || right)
  }
}

/** Every choice of values. Row 0 is all false; the last name changes fastest */
export const allValues = (names: string[]): Record<string, boolean>[] =>
  Array.from({ length: 2 ** names.length }, (_, row) =>
    Object.fromEntries(
      names.map((name, i) => [
        name,
        Boolean((row >> (names.length - 1 - i)) & 1),
      ])
    )
  )

/** The parts of an expression that have a connective, inner ones first */
export function partsOf(expression: Expression): Expression[] {
  const parts: Expression[] = []
  const visit = (e: Expression) => {
    if (e.kind === 'variable' || e.kind === 'constant') return
    if (e.kind === 'not') visit(e.of)
    else {
      visit(e.left)
      visit(e.right)
    }
    if (e !== expression) parts.push(e)
  }
  visit(expression)
  return parts
}

export type Notation = 'logic' | 'digital'

const LOGIC: Record<Exclude<Connective, 'not'>, string> = {
  and: '\\land',
  or: '\\lor',
  implies: '\\to',
  iff: '\\leftrightarrow',
  xor: '\\oplus',
  nand: '\\uparrow',
  nor: '\\downarrow',
}
const DIGITAL = { ...LOGIC, and: '', or: '+' }

// whether an overline is at the start or end of a product
const hasBarAt = (side: 'left' | 'right', e: Expression): boolean =>
  e.kind === 'and'
    ? hasBarAt(side, e[side])
    : e.kind === 'not' || e.kind === 'nand' || e.kind === 'nor'

/**
 * An expression in LaTeX, with brackets wherever two connectives meet:
 * (p \land \lnot q) \to r, or A\overline{B} + C in the digital notation.
 */
export function logicLatex(e: Expression, notation: Notation): string {
  const digital = notation === 'digital'
  const inner = (part: Expression, parent: Connective, isRight = false) => {
    const latex = logicLatex(part, notation)
    if (part.kind === 'variable' || part.kind === 'constant') return latex
    if (part.kind === 'not') return latex
    const same =
      part.kind === parent &&
      !isRight &&
      ['and', 'or', 'xor', 'iff'].includes(parent)
    // digital: a product needs no brackets in a sum
    const product = digital && part.kind === 'and' && parent !== 'not'
    const drawnAsBar = digital && (part.kind === 'nand' || part.kind === 'nor')
    return same || product || drawnAsBar ? latex : `(${latex})`
  }
  switch (e.kind) {
    case 'variable':
      return e.name
    case 'constant':
      return digital ? (e.value ? '1' : '0') : e.value ? '\\top' : '\\bot'
    case 'not':
      return digital
        ? `\\overline{${logicLatex(e.of, notation)}}`
        : `\\lnot ${inner(e.of, 'not')}`
  }
  if (digital && (e.kind === 'nand' || e.kind === 'nor')) {
    const { left, right } = e
    const kind = e.kind === 'nand' ? 'and' : 'or'
    return `\\overline{${logicLatex({ kind, left, right }, notation)}}`
  }
  const left = inner(e.left, e.kind)
  const right = inner(e.right, e.kind, true)
  const sign = (digital ? DIGITAL : LOGIC)[e.kind]
  // 1 and 0 beside a letter would look like a number
  if (sign === '') {
    return e.left.kind === 'constant' || e.right.kind === 'constant'
      ? `${left} \\cdot ${right}`
      : // two overlines side by side would look like one: not A not B is
        // something else than not (AB)
        `${left}${hasBarAt('right', e.left) && hasBarAt('left', e.right) ? '\\,' : ''}${right}`
  }
  return `${left} ${sign} ${right}`
}

/** The columns of a term that is true exactly where the bits agree */
export type Implicant = { value: number; mask: number }

const covers = ({ value, mask }: Implicant, row: number) =>
  (row & mask) === value

const bitCount = (n: number) => n.toString(2).replace(/0/g, '').length

/** All prime implicants of a function given by the rows where it is true */
export function primeImplicants(rows: number[], variables: number) {
  const full = 2 ** variables - 1
  let current = new Map<string, Implicant>(
    rows.map(row => [`${row},${full}`, { value: row, mask: full }])
  )
  const primes: Implicant[] = []
  while (current.size > 0) {
    const next = new Map<string, Implicant>()
    const merged = new Set<string>()
    for (const [key, { value, mask }] of current) {
      for (let bit = 1; bit <= full; bit <<= 1) {
        if (!(mask & bit)) continue
        const partner = `${value ^ bit},${mask}`
        if (!current.has(partner)) continue
        merged.add(key)
        const wider = { value: value & ~bit, mask: mask & ~bit }
        next.set(`${wider.value},${wider.mask}`, wider)
      }
    }
    for (const [key, implicant] of current) {
      if (!merged.has(key)) primes.push(implicant)
    }
    current = next
  }
  return primes
}

/**
 * The shortest sum of products by the method of Quine and McCluskey: as few
 * products as possible, and among those as few letters as possible.
 */
export function simplify(rows: number[], variables: number): Implicant[] {
  const primes = primeImplicants(rows, variables)
  let best: Implicant[] | null = null
  let bestCost = Infinity
  const cost = (terms: Implicant[]) =>
    terms.reduce((sum, { mask }) => sum + 100 + bitCount(mask), 0)

  const search = (chosen: Implicant[], open: number[], spent: number) => {
    if (open.length === 0) {
      if (spent < bestCost) {
        best = chosen
        bestCost = spent
      }
      return
    }
    // no term covers more open rows than the widest one does
    const most = Math.max(
      ...primes.map(prime => open.filter(row => covers(prime, row)).length)
    )
    if (spent + Math.ceil(open.length / most) * 100 >= bestCost) return
    // the row with the fewest choices first
    let options = primes
    for (const row of open) {
      const here = primes.filter(prime => covers(prime, row))
      if (here.length < options.length || options === primes) options = here
      if (options.length === 1) break
    }
    const byGain = options
      .map(prime => ({
        prime,
        gain: open.filter(row => covers(prime, row)).length,
      }))
      .sort(
        (a, b) =>
          b.gain - a.gain || bitCount(a.prime.mask) - bitCount(b.prime.mask)
      )
    for (const { prime } of byGain) {
      search(
        [...chosen, prime],
        open.filter(row => !covers(prime, row)),
        spent + cost([prime])
      )
    }
  }
  search([], rows, 0)
  return (best ?? []).sort(
    (a: Implicant, b: Implicant) =>
      bitCount(a.mask) - bitCount(b.mask) || b.value - a.value
  )
}

/** Terms joined with "or", or the constant they are */
export function sumOfProducts(terms: Implicant[], names: string[]): Expression {
  if (terms.length === 0) return { kind: 'constant', value: false }
  if (terms.some(({ mask }) => mask === 0)) {
    return { kind: 'constant', value: true }
  }
  return terms
    .map(({ value, mask }) =>
      names
        .map((name, i): Expression | null => {
          const bit = 1 << (names.length - 1 - i)
          if (!(mask & bit)) return null
          const variable: Expression = { kind: 'variable', name }
          return value & bit ? variable : { kind: 'not', of: variable }
        })
        .filter(part => part !== null)
        .reduce((left, right) => ({ kind: 'and', left, right }))
    )
    .reduce((left, right) => ({ kind: 'or', left, right }))
}
