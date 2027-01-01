/** A piece of a formula. `atom` is a command that is read with its argument. */
export type MathToken = {
  type:
    | 'command'
    | 'atom'
    | 'char'
    | 'open'
    | 'close'
    | 'ampersand'
    | 'row'
    | 'space'
    | 'comment'
    | 'begin'
    | 'end'
  text: string
  /** The command without its backslash, or the name of an environment */
  name: string
  from: number
  to: number
}

export type Unreadable =
  | 'braces'
  | 'left_right'
  | 'environment'
  | 'dollar'
  | 'verbatim'

export class UnreadableFormula extends Error {
  constructor(public reason: Unreadable) {
    super(reason)
  }
}

// Their argument is text, a name or a length, so that it is never changed
const ATOMS =
  /^(?:text(?:rm|bf|it|sf|tt|sc|md|up|normal|color)?|mbox|hbox|fbox|intertext|shortintertext|label|tag|ref|eqref|cref|Cref|autoref|pageref|cite[a-z]*|hspace|vspace|mspace|hskip|color|operatorname|mathrm|mathsf|mathtt|mathbf|mathit|mathcal|mathbb|mathfrak|mathscr|mathds|mathbbm|ce|cee|ch|pu|si|SI|qty|unit|num|SIrange|qtyrange|numrange|ang|href|url|hyperref|footnote|todo|renewcommand|newcommand|setlength|DeclareMathOperator)$/
const TWO_ARGUMENTS =
  /^(?:textcolor|SI|qty|numrange|href|renewcommand|newcommand|setlength|DeclareMathOperator)$/

const WITH_OPTION =
  /^(?:aligned|alignedat|gathered|multlined|array|[pbvBV]?matrix\*|smallmatrix\*)$/

const inBraces = (text: string, at: number) => {
  let depth = 0
  for (let i = at; i < text.length; i++) {
    if (text[i] === '\\') i++
    else if (text[i] === '%') {
      const end = text.indexOf('\n', i)
      if (end === -1) return -1
      i = end
    } else if (text[i] === '{') depth++
    else if (text[i] === '}' && --depth === 0) return i + 1
  }
  return -1
}

const inBrackets = (text: string, at: number) => {
  let depth = 0
  for (let i = at; i < text.length; i++) {
    if (text[i] === '\\') i++
    else if (text[i] === '{') depth++
    else if (text[i] === '}') depth--
    else if (text[i] === ']' && depth === 0) return i + 1
  }
  return -1
}

const blank = (text: string, at: number) =>
  at + /^\s*/.exec(text.slice(at, at + 200))![0].length

/** The pieces of a formula, without what stands around it */
export function readMath(text: string): MathToken[] {
  const tokens: MathToken[] = []
  let at = 0
  const add = (type: MathToken['type'], to: number, name = '') => {
    tokens.push({ type, text: text.slice(at, to), name, from: at, to })
    at = to
  }
  while (at < text.length) {
    const char = text[at]
    if (/\s/.test(char)) {
      add('space', blank(text, at))
    } else if (char === '%') {
      const end = text.indexOf('\n', at)
      add('comment', end === -1 ? text.length : end)
    } else if (char === '{') {
      add('open', at + 1)
    } else if (char === '}') {
      add('close', at + 1)
    } else if (char === '&') {
      add('ampersand', at + 1)
    } else if (char === '$') {
      throw new UnreadableFormula('dollar')
    } else if (char !== '\\') {
      add('char', at + String.fromCodePoint(text.codePointAt(at)!).length)
    } else {
      const word = /^\\([a-zA-Z@]+)\*?/.exec(text.slice(at, at + 80))
      if (!word) {
        if (text[at + 1] === '\\') {
          const rest = /^\*?(?:[^\S\n]*\[[^\][\n]*\])?/.exec(
            text.slice(at + 2, at + 60)
          )
          add('row', at + 2 + rest![0].length)
        } else {
          add('command', Math.min(at + 2, text.length), text[at + 1] ?? '')
        }
        continue
      }
      const name = word[1]
      let end = at + 1 + name.length
      if (name === 'verb') throw new UnreadableFormula('verbatim')
      if (name === 'begin' || name === 'end') {
        const group = /^\s*\{([^{}]*)\}/.exec(text.slice(end, end + 60))
        if (!group) throw new UnreadableFormula('environment')
        end += group[0].length
        const environment = group[1].trim()
        if (/^(?:verbatim|lstlisting|minted|tikz)/.test(environment)) {
          throw new UnreadableFormula('verbatim')
        }
        if (name === 'begin') {
          const option = /^\s*\[[^\][\n]*\]/.exec(text.slice(end, end + 60))
          if (option && WITH_OPTION.test(environment)) {
            end += option[0].length
          }
          if (/^(?:array|alignedat|alignat\*?|subarray)$/.test(environment)) {
            const close = inBraces(text, blank(text, end))
            if (close === -1) throw new UnreadableFormula('environment')
            end = close
          }
        }
        add(name, end, environment)
      } else if (ATOMS.test(name)) {
        if (text[end] === '*') end++
        let groups = TWO_ARGUMENTS.test(name) ? 2 : 1
        for (let found = 0; ; ) {
          const next = blank(text, end)
          if (text[next] === '[') {
            const close = inBrackets(text, next)
            if (close === -1) break
            end = close
          } else if (text[next] === '{' && groups > 0) {
            const close = inBraces(text, next)
            if (close === -1) throw new UnreadableFormula('braces')
            end = close
            groups--
            found++
          } else {
            // one letter needs no braces, as in \mathbf x
            if (found === 0 && /[^\s\\{}%&$]/.test(text[next] ?? '')) {
              end = next + 1
            }
            break
          }
          if (groups === 0) break
        }
        add('atom', end, name)
      } else {
        add('command', end, name)
      }
    }
  }
  return tokens
}

export const isTrivia = ({ type }: MathToken) =>
  type === 'space' || type === 'comment'

/**
 * The tokens with how deep each one is: inside braces, \left and \right or an
 * environment (`depth`), and inside plain brackets (`brackets`). Throws when
 * something is opened and not closed.
 */
export type Placed = MathToken & { depth: number; brackets: number }

export function placeTokens(tokens: MathToken[]): Placed[] {
  const open: { kind: Unreadable; name: string; brackets: number }[] = []
  let brackets = 0
  let delimiter = false
  const placed = tokens.map(token => {
    const { type, name, text } = token
    const closes =
      type === 'close' ||
      type === 'end' ||
      (type === 'command' && name === 'right')
    if (closes) {
      const last = open.pop()
      const kind: Unreadable =
        type === 'close'
          ? 'braces'
          : type === 'end'
            ? 'environment'
            : 'left_right'
      if (!last || last.kind !== kind || (type === 'end' && last.name !== name))
        throw new UnreadableFormula(last?.kind ?? kind)
      brackets = last.brackets
    }
    if (type === 'row' || type === 'ampersand') brackets = 0
    const bracket =
      !delimiter &&
      ((type === 'char' && /[()[\]]/.test(text)) ||
        (type === 'command' && /^[{}]$/.test(name)))
    if (bracket && /^(?:[)\]]|\\\})$/.test(text)) {
      brackets = Math.max(0, brackets - 1)
    }
    const result = { ...token, depth: open.length, brackets }
    if (bracket && /^(?:[([]|\\\{)$/.test(text)) brackets++
    if (!isTrivia(token)) {
      delimiter =
        type === 'command' &&
        /^(?:left|right|middle|[bB]igg?[lrm]?)$/.test(name)
    }
    if (
      type === 'open' ||
      type === 'begin' ||
      (type === 'command' && name === 'left')
    ) {
      open.push({
        kind:
          type === 'open'
            ? 'braces'
            : type === 'begin'
              ? 'environment'
              : 'left_right',
        name,
        brackets,
      })
      brackets = 0
    }
    return result
  })
  if (open.length > 0) {
    throw new UnreadableFormula(open[open.length - 1].kind)
  }
  return placed
}

export const textOf = (tokens: MathToken[]) =>
  tokens.map(({ text }) => text).join('')

/** Without white space at both ends */
export function trimTokens<T extends MathToken>(tokens: T[]): T[] {
  let from = 0
  let to = tokens.length
  while (from < to && tokens[from].type === 'space') from++
  while (to > from && tokens[to - 1].type === 'space') to--
  return tokens.slice(from, to)
}

const RELATIONS = new Set(
  (
    'approx approxeq asymp bowtie cong dashv doteq equiv ge geq geqq geqslant gg ggg gtrsim ' +
    'gtrless in iff implies impliedby le leq leqq leqslant lesssim ll lll mid models ne neq ni notin ' +
    'parallel perp prec preceq propto sim simeq sqsubset sqsubseteq sqsupset sqsupseteq subset ' +
    'subseteq subsetneq succ succeq supset supseteq supsetneq to triangleq vdash Vdash vDash ' +
    'rightarrow leftarrow Rightarrow Leftarrow Leftrightarrow leftrightarrow longrightarrow ' +
    'Longrightarrow Longleftrightarrow mapsto longmapsto hookrightarrow rightleftharpoons coloneqq ' +
    'eqqcolon coloneq vcentcolon xrightarrow'
  ).split(' ')
)
/** What connects two statements, such as an arrow for "so" */
export const CONNECTS =
  /^(?:implies|impliedby|iff|Rightarrow|Leftarrow|Leftrightarrow|Longrightarrow|Longleftrightarrow)$/
// What is the same quantity on both sides, or an order: one step after another
const STEPS =
  /^(?:approx|approxeq|cong|equiv|ge|geq|geqq|geqslant|gg|le|leq|leqq|leqslant|ll|lesssim|gtrsim|ne|neq|sim|simeq|propto|doteq|asymp|triangleq|coloneqq|subset|subseteq|supset|supseteq|prec|preceq|succ|succeq|overset|stackrel|not|underset)$/

const BINARY =
  /^(?:pm|mp|cdot|times|div|ast|star|circ|oplus|ominus|otimes|odot|cup|cap|sqcup|sqcap|vee|wedge|lor|land|setminus|uplus|bullet)$/

/** A relation, with every token that belongs to it, such as := or \not= */
export type Relation = { from: number; to: number; step: boolean }

const nextSolid = (tokens: MathToken[], at: number) => {
  while (at < tokens.length && isTrivia(tokens[at])) at++
  return at
}

/** The index after the group or the single token that starts at `at` */
export function argumentEnd(tokens: MathToken[], at: number) {
  const start = nextSolid(tokens, at)
  if (tokens[start]?.type !== 'open') return start + 1
  let depth = 0
  for (let i = start; i < tokens.length; i++) {
    if (tokens[i].type === 'open') depth++
    if (tokens[i].type === 'close' && --depth === 0) return i + 1
  }
  return tokens.length
}

export const isScript = (token: MathToken | undefined) =>
  token?.type === 'char' && (token.text === '^' || token.text === '_')

export function relationAt(tokens: MathToken[], at: number): Relation | null {
  const token = tokens[at]
  if (token.type === 'char') {
    if (/[=<>≤≥≠≈≡]/.test(token.text)) {
      let to = at + 1
      // <=, >= and the like are one sign
      while (tokens[to]?.type === 'char' && /[=<>]/.test(tokens[to].text)) to++
      return { from: at, to, step: true }
    }
    if (
      token.text === ':' &&
      tokens[at + 1]?.type === 'char' &&
      tokens[at + 1].text === '='
    ) {
      return { from: at, to: at + 2, step: true }
    }
    return null
  }
  if (token.type !== 'command') return null
  const { name } = token
  if (name === 'not') {
    const next = nextSolid(tokens, at + 1)
    return next < tokens.length ? { from: at, to: next + 1, step: true } : null
  }
  if (/^(?:overset|stackrel|underset)$/.test(name)) {
    const first = argumentEnd(tokens, at + 1)
    const to = argumentEnd(tokens, first)
    const inside = tokens.slice(first, to)
    return inside.some(
      token =>
        (token.type === 'char' && /[=<>]/.test(token.text)) ||
        (token.type === 'command' && RELATIONS.has(token.name))
    )
      ? { from: at, to, step: true }
      : null
  }
  if (name === 'xrightarrow' || !RELATIONS.has(name)) return null
  return { from: at, to: at + 1, step: STEPS.test(name) }
}

/** Whether a sign between two parts stands here, such as + but not in -x */
export function isBinaryAt(tokens: MathToken[], at: number) {
  const token = tokens[at]
  const isSign =
    (token.type === 'char' && /[+\-*]/.test(token.text)) ||
    (token.type === 'command' && BINARY.test(token.name))
  if (!isSign) return false
  let before = at - 1
  while (before >= 0 && isTrivia(tokens[before])) before--
  const previous = tokens[before]
  if (!previous || /^(?:ampersand|row|open|begin)$/.test(previous.type)) {
    return false
  }
  if (previous.type === 'char') return !/[=<>+\-*/([,;:^_|]/.test(previous.text)
  if (previous.type === 'command') {
    return !(
      RELATIONS.has(previous.name) ||
      BINARY.test(previous.name) ||
      /^(?:left|[bB]igg?l?|quad|qquad|[,;:!{ ])$/.test(previous.name)
    )
  }
  return true
}
