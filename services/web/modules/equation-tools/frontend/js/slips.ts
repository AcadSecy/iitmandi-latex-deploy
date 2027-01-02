import type { Edit } from '../../../table-fit/frontend/js/latex-tokens'
import {
  argumentEnd,
  isScript,
  isTrivia,
  MathToken,
  placeTokens,
  readMath,
} from './math-tokens'

export const SLIP_KINDS = [
  'function',
  'word',
  'relation',
  'arrow',
  'times',
  'cross',
  'dots',
  'norm',
  'differential',
  'blank',
] as const
export type SlipKind = (typeof SLIP_KINDS)[number]

export type Slip = {
  kind: SlipKind
  /** What is written now and what it becomes, to show */
  before: string
  after: string
  /** False when it may be meant as it is: then the student chooses */
  sure: boolean
  /** The changes, with positions in the body of the formula */
  edits: Edit[]
}

const FUNCTIONS = new Set(
  (
    'sin cos tan cot sec csc sinh cosh tanh coth arcsin arccos arctan log ln lg exp lim max min ' +
    'sup inf det dim ker gcd arg deg limsup liminf'
  ).split(' ')
)
// Runs like "sinx". Not "cost" and the like, which are words.
const FUNCTION_AND_LETTER =
  /^(arcsin|arccos|arctan|sinh|cosh|tanh|sin|cos|tan|cot|sec|log|ln)([a-zA-Z])$/
const NOT_FUNCTION = new Set([
  'cost',
  'tang',
  'sing',
  'sins',
  'cots',
  'tank',
  'cosy',
  'logo',
  'logs',
  'sect',
  'secs',
  'tans',
  'sine',
  'sink',
  'sech',
  'sinc',
  'arcsinh',
  'arccosh',
  'arctanh',
])

// Words that stand between two parts of a formula
const JOINING = new Set(
  'if and or for all where when with otherwise then such that else since because from while'.split(
    ' '
  )
)
// Two letters may be a product, so these count only beside another word
const BESIDE_WORDS = new Set(
  'is are of the as so in at on to be not by per'.split(' ')
)
// After a number these are units
const UNITS = /^(?:sec|min|deg|max)$/
const NAMES = new Set(
  (
    'speed distance time mass force energy power work heat area volume length width height radius ' +
    'diameter density pressure temperature velocity acceleration momentum charge current voltage ' +
    'resistance frequency wavelength amplitude period angle total average mean initial final ' +
    'input output error rate ratio number count sum product cost price profit loss income gain true false ' +
    'max min avg net eff out ref old new obs exp calc theory measured actual predicted ' +
    'kinetic potential thermal electric magnetic water air gas liquid solid left right top bottom ' +
    'even odd prime otherwise undefined constant const accuracy precision recall train test ' +
    'efficiency stress strain load weight concentration yield'
  ).split(' ')
)
/** Words that may also be the product of letters are only for an index */
const ONLY_IN_INDEX = new Set(
  'max min avg net eff out ref old new obs exp calc air gas top'.split(' ')
)

const isLetter = (token: MathToken | undefined) =>
  token?.type === 'char' && /^[a-zA-Z]$/.test(token.text)
const isDigit = (token: MathToken | undefined) =>
  token?.type === 'char' && /^\d$/.test(token.text)
const isChar = (token: MathToken | undefined, text: string) =>
  token?.type === 'char' && token.text === text

const isWord = (word: string, inIndex: boolean) => {
  const lower = word.toLowerCase()
  if (ONLY_IN_INDEX.has(lower)) return inIndex
  if (JOINING.has(lower) || NAMES.has(lower)) {
    // "as", "so" and "or" in capitals are points or sets
    return word === lower || /^[A-Z]?[a-z]+$/.test(word)
  }
  return false
}

/** The slips in the body of a formula, in their order */
export function findSlips(body: string): Slip[] {
  const tokens = placeTokens(readMath(body))
  const slips: Slip[] = []
  // with another factorial in the formula, n!= is most likely one too
  const hasFactorial = tokens.some(
    (token, index) => isChar(token, '!') && !isChar(tokens[index + 1], '=')
  )
  const before = (at: number) => {
    let index = at - 1
    while (index >= 0 && isTrivia(tokens[index])) index--
    return index
  }
  const after = (at: number) => {
    let index = at
    while (index < tokens.length && isTrivia(tokens[index])) index++
    return index
  }
  const add = (
    kind: SlipKind,
    from: number,
    to: number,
    insert: string,
    sure = true
  ) => {
    const text = body.slice(from, to)
    slips.push({
      kind,
      before: text.trim(),
      after: insert.trim(),
      sure,
      edits: [{ from, to, insert }],
    })
  }
  /** Whether a token stands in an exponent or an index */
  const inIndex = (index: number) => {
    const { depth } = tokens[index]
    for (let i = index - 1; i >= 0; i--) {
      if (tokens[i].depth < depth && tokens[i].type === 'open') {
        return isScript(tokens[before(i)])
      }
      if (tokens[i].depth < depth) return false
    }
    return isScript(tokens[before(index)])
  }
  const isOperand = (token: MathToken | undefined, side: 'left' | 'right') => {
    if (!token) return false
    if (token.type === 'char') {
      return side === 'left'
        ? /[\p{L}\d)\]'!]/u.test(token.text)
        : /[\p{L}\d([]/u.test(token.text)
    }
    if (token.type === 'command') {
      return !/^(?:left|right|cdot|times|pm|mp|div|quad|qquad|frac12|[,;:! ]|le|leq|ge|geq|ne|neq|to|in|not|big|Big|bigl|Bigl|bigr|Bigr)$/.test(
        token.name
      )
        ? true
        : side === 'left'
          ? token.name === 'right'
          : token.name === 'left'
    }
    return token.type === 'atom'
      ? !/^(?:label|tag|hspace|color)$/.test(token.name)
      : token.type === (side === 'left' ? 'close' : 'open')
  }

  const words: { from: number; to: number; word: string; index: boolean }[] = []
  /** Where a norm ends whose start was read */
  const closed = new Set<number>()
  let integralAt: { depth: number; end: number }[] = []

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    const previous = tokens[i - 1]
    if (token.type === 'space' && /\n[^\S\n]*\n/.test(token.text)) {
      add(
        'blank',
        token.from,
        token.to,
        token.text.slice(token.text.lastIndexOf('\n'))
      )
      slips[slips.length - 1].before = ''
      continue
    }
    integralAt = integralAt.filter(({ depth }) => depth <= token.depth)
    if (token.type === 'row' || token.type === 'ampersand') {
      if (token.type === 'row') {
        integralAt = integralAt.filter(({ depth }) => depth !== token.depth)
      }
      continue
    }
    if (
      token.type === 'command' &&
      /^(?:i{0,3}int|oiint|oint|idotsint)$/.test(token.name)
    ) {
      integralAt.push({ depth: token.depth, end: i })
      continue
    }
    const inIntegral = integralAt.some(({ depth }) => depth === token.depth)

    if (isLetter(token) && isScript(previous)) {
      // one letter after ^ or _ is all that belongs to it
      continue
    }
    if (isLetter(token)) {
      let end = i
      while (isLetter(tokens[end])) end++
      const run = body.slice(token.from, tokens[end - 1].to)
      const last = tokens[end - 1]
      // a letter with an index of its own is not a part of a word
      const scripted = isScript(tokens[after(end)])
      const index = inIndex(i)
      const joined = FUNCTION_AND_LETTER.exec(run)
      if (UNITS.test(run) && isDigit(tokens[before(i)])) {
        // 5 min is a time
      } else if (FUNCTIONS.has(run) && !(index && ONLY_IN_INDEX.has(run))) {
        add('function', token.from, last.to, `\\${run}`)
      } else if (FUNCTIONS.has(run) && /^(?:max|min)$/.test(run)) {
        add('function', token.from, last.to, `\\${run}`)
      } else if (joined && !NOT_FUNCTION.has(run)) {
        add('function', token.from, last.to, `\\${joined[1]} ${joined[2]}`)
      } else if (run.length > 1 && !scripted && isWord(run, index)) {
        words.push({ from: i, to: end, word: run, index })
      } else if (run.length > 1 && !scripted && BESIDE_WORDS.has(run)) {
        words.push({ from: i, to: end, word: run, index })
      } else if (inIntegral && !index) {
        const parts = /^([a-zA-Z]*?)((?:d[a-zA-Z])+)$/.exec(run)
        if (parts) differential(i, end, parts[1].length, parts[2])
        else if (/d$/.test(run) && tokens[end]?.type === 'command') {
          greek(i, end, run.length - 1)
        }
      }
      i = end - 1
      continue
    }
    if (
      inIntegral &&
      token.type === 'atom' &&
      /^\\mathrm\s*(?:\{\s*d\s*\}|\s+d)$/.test(token.text) &&
      needsSpace(i)
    ) {
      spaceBefore(i, `${token.text}`)
      continue
    }
    if (token.type !== 'char') continue

    // three full stops, or more signs that are one
    if (token.text === '.' && isChar(tokens[i + 1], '.')) {
      let end = i
      while (isChar(tokens[end], '.')) end++
      if (end - i === 3) {
        add(
          'dots',
          token.from,
          tokens[end - 1].to,
          `\\dots${isLetter(tokens[end]) ? ' ' : ''}`
        )
      }
      i = end - 1
      continue
    }
    if (/[<>=!-]/.test(token.text)) {
      let end = i
      while (tokens[end]?.type === 'char' && /[<>=!-]/.test(tokens[end].text)) {
        end++
      }
      const all = body.slice(token.from, tokens[end - 1].to)
      // with a factorial before it or a minus after it
      const [, first = '', sign = ''] =
        /^(!?)(<=>|<=|>=|<<|>>|->|=>)-?$/.exec(all) ??
        /^()(!=)-?$/.exec(all) ??
        []
      const start = token.from + first.length
      const replace = (kind: SlipKind, command: string, sure = true) =>
        add(
          kind,
          start,
          start + sign.length,
          spaced(start, start + sign.length, command),
          sure
        )
      if (sign === '<=') replace('relation', '\\leq')
      else if (sign === '>=') replace('relation', '\\geq')
      // n!=6 may be a factorial
      else if (sign === '!=') {
        replace(
          'relation',
          '\\neq',
          !hasFactorial && !/^[nmkrN\d)]$/.test(previous?.text ?? '')
        )
      } else if (sign === '<<') replace('relation', '\\ll')
      else if (sign === '>>') replace('relation', '\\gg')
      else if (sign === '->') replace('arrow', '\\to')
      else if (sign === '=>') replace('arrow', '\\Rightarrow')
      else if (sign === '<=>') replace('arrow', '\\Leftrightarrow')
      i = end - 1
      continue
    }
    if (token.text === '*') {
      const left = tokens[before(i)]
      const right = tokens[after(i + 1)]
      if (
        !isChar(tokens[i + 1], '*') &&
        !isChar(previous, '*') &&
        isOperand(left, 'left') &&
        isOperand(right, 'right')
      ) {
        const numbers = isDigit(left) && isDigit(right)
        const command = numbers ? '\\times' : '\\cdot'
        // f * g may be a convolution
        const second = body.slice(right.from, right.from + 2)
        const sure = !(
          (/^[fx]$/.test(left.text) && /^[gh]$/.test(right.text)) ||
          (factorAt(left) === 'f' && /^[fghkux]$/i.test(right.text)) ||
          (/^[ghkux]$/i.test(factorAt(left)) && right.text === 'f') ||
          (/^[)\]]$/.test(left.text) && /^[a-zA-Z][([]$/.test(second))
        )
        add(
          'times',
          token.from,
          token.to,
          spaced(token.from, token.to, command),
          sure
        )
      }
      continue
    }
    if (
      token.text === '|' &&
      isChar(tokens[i + 1], '|') &&
      !isChar(tokens[i + 2], '|')
    ) {
      const close = closingNorm(i)
      if (close !== -1) {
        slips.push({
          kind: 'norm',
          before: body.slice(token.from, tokens[close + 1].to),
          after: `\\|${body.slice(tokens[i + 1].to, tokens[close].from)}\\|`,
          sure: true,
          edits: [
            { from: token.from, to: tokens[i + 1].to, insert: '\\|' },
            {
              from: tokens[close].from,
              to: tokens[close + 1].to,
              insert: '\\|',
            },
          ],
        })
        closed.add(close)
      }
      i++
    }
  }

  // x between two numbers, such as 3 x 4
  for (let i = 0; i < tokens.length; i++) {
    if (!isChar(tokens[i], 'x') && !isChar(tokens[i], 'X')) continue
    const left = before(i)
    const right = after(i + 1)
    // 0x1F is a number in the hexadecimal system
    if (
      left === i - 1 &&
      right === i + 1 &&
      isChar(tokens[left], '0') &&
      !isDigit(tokens[left - 1]) &&
      !isChar(tokens[left - 1], '.')
    ) {
      continue
    }
    if (
      isDigit(tokens[left]) &&
      isDigit(tokens[right]) &&
      tokens[left].depth === tokens[i].depth &&
      // in x_1x2 the 1 is an index
      !isScript(tokens[left - 1])
    ) {
      add(
        'cross',
        tokens[i].from,
        tokens[i].to,
        spaced(tokens[i].from, tokens[i].to, '\\times')
      )
    }
  }

  // words that follow each other become one text
  for (let w = 0; w < words.length; w++) {
    const first = words[w]
    let last = first
    while (
      words[w + 1] &&
      words[w + 1].index === first.index &&
      tokens.slice(last.to, words[w + 1].from).every(t => t.type === 'space')
    ) {
      last = words[++w]
    }
    if (BESIDE_WORDS.has(first.word) && first === last) continue
    const from = tokens[first.from].from
    const to = tokens[last.to - 1].to
    const text = body.slice(from, to).replace(/\s+/g, ' ')
    const joins = ({ word, index }: (typeof words)[number]) =>
      !index && (JOINING.has(word.toLowerCase()) || BESIDE_WORDS.has(word))
    const left = joins(first)
    const right = joins(last)
    const edge = (index: number) =>
      index < 0 ||
      index >= tokens.length ||
      /^(?:ampersand|row|begin|end)$/.test(tokens[index].type)
    const startsText = left && !edge(before(first.from))
    const endsText = right && !edge(after(last.to))
    add(
      'word',
      from,
      to,
      `\\text{${startsText ? ' ' : ''}${text}${endsText ? ' ' : ''}}`
    )
  }

  return slips.sort((a, b) => a.edits[0].from - b.edits[0].from)

  /** The letter that a factor ends with, also with an index, as in f_1 */
  function factorAt(token: MathToken) {
    const index = tokens.findIndex(({ from }) => from === token.from)
    return (isScript(tokens[index - 1]) ? tokens[index - 2] : token)?.text ?? ''
  }

  function spaced(from: number, to: number, command: string) {
    const left = from > 0 && /\S/.test(body[from - 1]) ? ' ' : ''
    return `${left}${command}${/\s/.test(body[to] ?? ' ') ? '' : ' '}`
  }

  function needsSpace(index: number) {
    const left = before(index)
    const token = tokens[left]
    if (left < 0 || token.depth < tokens[index].depth) return false
    if (!isOperand(token, 'left')) return false
    // right after the sign and its limits
    if (token.type === 'command' && /int$/.test(token.name)) return false
    if (integralAt.some(({ end }) => limitsEnd(end) > left)) return false
    // d^2x and dy/dx are not at the end of an integral
    return !isChar(token, '/')
  }

  function limitsEnd(index: number) {
    let end = index + 1
    if (
      tokens[after(end)]?.type === 'command' &&
      /^(?:no)?limits$/.test(tokens[after(end)].name)
    ) {
      end = after(end) + 1
    }
    while (isScript(tokens[after(end)]))
      end = argumentEnd(tokens, after(end) + 1)
    return end
  }

  function spaceBefore(index: number, shown: string) {
    const space = tokens[index - 1]?.type === 'space' ? tokens[index - 1] : null
    const from = space ? space.from : tokens[index].from
    slips.push({
      kind: 'differential',
      before: shown,
      after: `\\, ${shown}`,
      sure: true,
      edits: [{ from, to: tokens[index].from, insert: '\\, ' }],
    })
  }

  function differential(from: number, to: number, skip: number, text: string) {
    const next = tokens[to]
    // dx/dt is a fraction
    if (isChar(next, '/') || isScript(next)) return
    const edits: Edit[] = []
    for (let at = from + skip; at < to; at += 2) {
      if (at === from && !needsSpace(from)) continue
      const space = at === from && tokens[at - 1]?.type === 'space'
      edits.push({
        from: space ? tokens[at - 1].from : tokens[at].from,
        to: tokens[at].from,
        insert: '\\, ',
      })
    }
    if (edits.length === 0) return
    slips.push({
      kind: 'differential',
      before: text,
      after: text.replace(/d[a-zA-Z]/g, '\\, $&'),
      sure: true,
      edits,
    })
  }

  // d\theta
  function greek(from: number, to: number, skip: number) {
    const name = tokens[to].name
    if (
      !/^(?:alpha|beta|gamma|theta|phi|varphi|tau|omega|Omega|rho|sigma|lambda|mu|xi|eta|psi|epsilon|varepsilon|nu|zeta|chi|mathbf|vec)$/.test(
        name
      )
    ) {
      return
    }
    const at = from + skip
    if (skip === 0 && !needsSpace(from)) return
    if (skip === 0) return spaceBefore(from, `d\\${name}`)
    slips.push({
      kind: 'differential',
      before: `d\\${name}`,
      after: `\\, d\\${name}`,
      sure: true,
      edits: [{ from: tokens[at].from, to: tokens[at].from, insert: '\\, ' }],
    })
  }

  /** How many bars there are before a place that stand alone */
  function singleBars(from: number) {
    let count = 0
    for (let i = from - 1; i >= 0; i--) {
      if (tokens[i].depth < tokens[from].depth) break
      if (/^(?:row|ampersand)$/.test(tokens[i].type)) break
      if (tokens[i].depth > tokens[from].depth || !isChar(tokens[i], '|')) {
        continue
      }
      if (isChar(tokens[i - 1], '|')) i--
      else count++
    }
    return count
  }

  function closingNorm(from: number): number {
    if (closed.has(from)) return -1
    const { depth } = tokens[from]
    if (!isOperand(tokens[after(from + 2)], 'right')) {
      if (!/^[-+]$/.test(tokens[after(from + 2)]?.text ?? '')) return -1
    }
    const left = tokens[before(from)]
    // in |a||b| one bar ends and the next one starts
    if (isOperand(left, 'left') && singleBars(from) % 2 === 1) return -1
    // a || b is no norm
    if (isOperand(left, 'left') && tokens[from - 1]?.type === 'space') {
      if (!/^(?:\d|[a-zA-Z])$/.test(left.text)) return -1
    }
    for (let i = from + 2; i < tokens.length - 1; i++) {
      if (tokens[i].depth < depth) return -1
      // D(p||q) + D(q||p)
      if (tokens[i].brackets < tokens[from].brackets) return -1
      if (/^(?:row|ampersand)$/.test(tokens[i].type)) return -1
      if (tokens[i].depth > depth) continue
      if (isChar(tokens[i], '|') && isChar(tokens[i + 1], '|')) {
        return isOperand(tokens[before(i)], 'left') ? i : -1
      }
    }
    return -1
  }
}
