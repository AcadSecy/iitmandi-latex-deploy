/** Turns a short formula into words; null when it is too long to follow by ear */

const MAX_WORDS = 14

const GREEK =
  /^(?:alpha|beta|gamma|delta|epsilon|zeta|eta|theta|iota|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|upsilon|phi|chi|psi|omega)$/i

const OPERATORS: Record<string, string> = {
  '+': 'plus',
  '-': 'minus',
  '−': 'minus',
  '=': 'equals',
  '<': 'is less than',
  '>': 'is greater than',
  '/': 'over',
  '*': 'times',
  ',': ',',
  ';': ',',
  '!': 'factorial',
  '%': 'percent',
  '\\%': 'percent',
  '\\pm': 'plus or minus',
  '\\times': 'times',
  '\\cdot': 'times',
  '\\div': 'divided by',
  '\\le': 'is at most',
  '\\leq': 'is at most',
  '\\leqslant': 'is at most',
  '\\lt': 'is less than',
  '\\ge': 'is at least',
  '\\geq': 'is at least',
  '\\geqslant': 'is at least',
  '\\gt': 'is greater than',
  '\\ll': 'is much less than',
  '\\gg': 'is much greater than',
  '\\ne': 'is not equal to',
  '\\neq': 'is not equal to',
  '\\approx': 'is approximately',
  '\\sim': 'is about',
  '\\simeq': 'is approximately',
  '\\equiv': 'is equivalent to',
  '\\propto': 'is proportional to',
  '\\to': 'to',
  '\\rightarrow': 'to',
  '\\Rightarrow': 'implies',
  '\\implies': 'implies',
  '\\in': 'in',
  '\\notin': 'not in',
  '\\subset': 'is a subset of',
  '\\subseteq': 'is a subset of',
  '\\cup': 'union',
  '\\cap': 'intersection',
  '\\forall': 'for all',
  '\\exists': 'there exists',
  '\\infty': 'infinity',
  '\\partial': 'partial',
  '\\nabla': 'nabla',
  '\\hbar': 'h bar',
  '\\ell': 'l',
  '\\ldots': 'and so on',
  '\\dots': 'and so on',
  '\\cdots': 'and so on',
  '\\circ': 'degrees',
  '\\degree': 'degrees',
  '\\prime': 'prime',
  '\\checkmark': 'check mark',
}

const FUNCTIONS: Record<string, string> = {
  sin: 'sine',
  cos: 'cosine',
  tan: 'tangent',
  cot: 'cotangent',
  sec: 'secant',
  csc: 'cosecant',
  arcsin: 'arc sine',
  arccos: 'arc cosine',
  arctan: 'arc tangent',
  sinh: 'hyperbolic sine',
  cosh: 'hyperbolic cosine',
  tanh: 'hyperbolic tangent',
  log: 'log',
  ln: 'natural log',
  exp: 'exponential',
  max: 'maximum',
  min: 'minimum',
  det: 'determinant',
  dim: 'dimension',
}

const ACCENTS: Record<string, string> = {
  hat: 'hat',
  widehat: 'hat',
  bar: 'bar',
  overline: 'bar',
  tilde: 'tilde',
  widetilde: 'tilde',
  dot: 'dot',
  ddot: 'double dot',
}

const UPRIGHT =
  /^(?:text|textrm|textbf|textit|textnormal|mbox|mathrm|operatorname)$/
const STYLED =
  /^(?:mathbf|mathit|mathbb|mathcal|mathsf|mathtt|mathscr|mathfrak|boldsymbol|bm|ensuremath)$/
const IGNORED =
  /^(?:displaystyle|textstyle|limits|nolimits|nonumber|notag|quad|qquad|left|right|big|Big|bigl|bigr|Bigl|Bigr)$/

const TOKEN =
  /\\[a-zA-Z]+|\\[^a-zA-Z]|\d+(?:,\d{3})*(?:\.\d+)?|[\p{L}\p{N}]\p{M}*|\S/gu

/** What parts a formula, so that no brackets are missed around one side */
const RELATION = /^(?:,|equals|implies|to|in|not in|is .*)$/
const SUM = /^(?:plus|minus|plus or minus)$/
const isSum = (words: string[]) => words.slice(1).some(word => SUM.test(word))

/** x^{n+1} must not sound like x^n+1 */
const bracketed = (words: string[]) =>
  isSum(words)
    ? [
        `bracket ${words[0]}`,
        ...words.slice(1, -1),
        `${words.at(-1)} bracket closed`,
      ]
    : words

class TooComplex extends Error {}

class MathReader {
  private tokens: string[]
  private at = 0

  constructor(tex: string) {
    this.tokens = (tex.match(TOKEN) ?? []).filter(
      token => !/^\\[,;:!> ]$/.test(token) && token !== '~' && token !== '&'
    )
  }

  get done() {
    return this.at >= this.tokens.length
  }

  read(until?: string): string[] {
    const words: string[] = []
    while (!this.done && this.tokens[this.at] !== until) {
      words.push(...this.term(words.at(-1)))
      if (words.length > 3 * MAX_WORDS) throw new TooComplex()
    }
    if (until) {
      if (this.done) throw new TooComplex()
      this.at++
    }
    return words
  }

  private next() {
    if (this.done) throw new TooComplex()
    return this.tokens[this.at++]
  }

  /** One thing with its powers and indices */
  private term(before?: string): string[] {
    const token = this.tokens[this.at]
    if (token === '^' || token === '_') return this.scripts([])
    if (token === '(' || token === '[') {
      this.at++
      const inner = this.read(token === '(' ? ')' : ']')
      if (inner.length > 1 && /^[\^_]$/.test(this.tokens[this.at] ?? '')) {
        throw new TooComplex()
      }
      const called =
        before !== undefined &&
        (/^\p{L}$/u.test(before) ||
          Object.values(FUNCTIONS).includes(before) ||
          before === 'prime' ||
          GREEK.test(before))
      if (!called && inner.length > 1) {
        // without the brackets "2(a+b)" would sound like "2a+b"
        const after = OPERATORS[this.tokens[this.at]]
        if (
          !(before === undefined || RELATION.test(before)) ||
          !(this.done || (after && RELATION.test(after)))
        ) {
          throw new TooComplex()
        }
      }
      return this.scripts(called ? ['of', ...inner] : inner)
    }
    return this.scripts(this.atom())
  }

  private atom(): string[] {
    const token = this.next()
    if (token === '{') return this.read('}')
    if (/^[\p{L}\p{N}]/u.test(token)) return [token]
    if (Object.hasOwn(OPERATORS, token)) return [OPERATORS[token]]
    if (token === '.') {
      if (this.done) return []
      throw new TooComplex()
    }
    const name = token.slice(1)
    if (token[0] !== '\\' || !name) throw new TooComplex()
    if (IGNORED.test(name)) return []
    const plain = name.replace(/^var(?=[a-z])/, '')
    if (GREEK.test(plain)) return [plain.toLowerCase()]
    if (Object.hasOwn(FUNCTIONS, name)) return [FUNCTIONS[name]]
    if (/^[dt]?frac$/.test(name)) {
      const top = this.argument()
      const bottom = this.argument()
      if (top.length > 4 || bottom.length > 4 || isSum(bottom)) {
        throw new TooComplex()
      }
      return [...top, isSum(top) ? 'all over' : 'over', ...bottom]
    }
    if (name === 'sqrt') {
      let root = ['square', 'root']
      if (this.tokens[this.at] === '[') {
        this.at++
        const degree = this.read(']')
        if (degree.length !== 1) throw new TooComplex()
        root = degree[0] === '3' ? ['cube', 'root'] : ['root', ...degree]
      }
      const inner = this.atom()
      return [...root, 'of', ...bracketed(inner)]
    }
    if (name === 'vec') return ['vector', ...this.atom()]
    if (Object.hasOwn(ACCENTS, name)) return [...this.atom(), ACCENTS[name]]
    if (UPRIGHT.test(name)) return this.upright()
    if (STYLED.test(name)) return this.atom()
    if (name === 'label' || name === 'tag') {
      this.upright()
      return []
    }
    throw new TooComplex()
  }

  /** \frac12 is a half: without braces only the first digit belongs to it */
  private argument(): string[] {
    const token = this.tokens[this.at]
    if (token && /^\d\d/.test(token)) {
      this.tokens[this.at] = token.slice(1)
      return [token[0]]
    }
    return this.atom()
  }

  /** The letters of \text{...} are words and not factors */
  private upright(): string[] {
    if (this.next() !== '{') throw new TooComplex()
    let text = ''
    for (let token = this.next(); token !== '}'; token = this.next()) {
      if (token === '{' || token[0] === '\\') throw new TooComplex()
      text += token
    }
    return text ? [text] : []
  }

  private scripts(base: string[]): string[] {
    const words = [...base]
    let power: string[] = []
    while (!this.done) {
      const token = this.tokens[this.at]
      if (token === "'" || token === '’') {
        this.at++
        words.push('prime')
      } else if (token === '_') {
        this.at++
        words.push('sub', ...bracketed(joinLetters(this.script(3))))
      } else if (token === '^') {
        this.at++
        power = this.power()
      } else {
        break
      }
    }
    return [...words, ...power]
  }

  private script(longest: number) {
    const words = this.argument()
    if (words.length === 0 || words.length > longest) throw new TooComplex()
    return words
  }

  private power(): string[] {
    const words = this.script(4)
    if (words.length === 1) {
      const [word] = words
      if (word === '2') return ['squared']
      if (word === '3') return ['cubed']
      if (word === 'times') return ['star']
      if (/^(?:degrees|prime|plus|minus)$/.test(word)) return words
    }
    const ending = words.join('')
    if (/^(?:st|nd|rd|th)$/.test(ending)) return [ending]
    return ['to the power', ...bracketed(words)]
  }
}

/** The index of T_{max} is a word, that of a_{ij} are two letters */
function joinLetters(words: string[]) {
  return words.length >= 3 && words.every(word => /^\p{L}$/u.test(word))
    ? [words.join('')]
    : words
}

export function sayMath(tex: string): string | null {
  const source = tex.replace(/(^|[^\\])%.*$/gm, '$1')
  if (source.length > 160 || /\\\\|\\begin/.test(source)) return null
  try {
    const words = new MathReader(source).read()
    if (words.length > MAX_WORDS) return null
    return words
      .join(' ')
      .replace(/ ,/g, ',')
      .replace(/(\d|\b[a-z]) (st|nd|rd|th)\b/gi, '$1$2')
  } catch (error) {
    if (error instanceof TooComplex) return null
    throw error
  }
}
