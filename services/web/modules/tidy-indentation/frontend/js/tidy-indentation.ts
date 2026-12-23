import { SyntaxNode, Tree } from '@lezer/common'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import {
  maskColumnMaths,
  maskLiteralText,
} from '@/features/source-editor/languages/latex/mask-literal-text'

export type TidyOptions = {
  // one step of indentation, such as four spaces or a tab
  indentUnit?: string
  tabSize?: number
  // only these lines (counted from 1, inclusive) may change
  fromLine?: number
  toLine?: number
  // the syntax tree of `text`, when the editor already has it
  tree?: Tree
}

export type TidyChange = { from: number; to: number; insert: string }
export type TidyLine = { number: number; before: string; after: string }
export type TidyResult = { changes: TidyChange[]; lines: TidyLine[] }

// Thrown, changing nothing, when braces or environments do not match: the
// structure is then unclear and lines could be indented wrongly.
export class TidyError extends Error {
  line: number
  constructor(line: number) {
    super(`braces or environments do not match near line ${line}`)
    this.line = line
  }
}

// Environments whose lines are left exactly as they are, because spaces at
// the start of a line can matter there (verbatim text, code, files written
// out). Matching too many only means leaving more lines alone.
const KEEP_NAMES =
  /verbatim|listing|minted|code|filecontents|alltt|^(comment|asy|asydef|gnuplot|markdown|dot2tex)\*?$|^(py|sage)/i

// Commands that define verbatim-like environments with any name
const DEFINITIONS = [
  /\\(?:lstnewenvironment|DefineVerbatimEnvironment|CustomVerbatimEnvironment|RecustomVerbatimEnvironment|newtcblisting|renewtcblisting|NewTCBListing|RenewTCBListing|DeclareTCBListing|ProvideTCBListing)\s*\*?\s*\{\s*([^{}\s]+)\s*\}/g,
  /\\newminted\s*\[\s*([^\]\s]+)\s*\]/g,
]

const ENVIRONMENT_DEFINITION =
  /\\(?:(?:re)?newenvironment|(?:New|Renew|Provide|Declare)DocumentEnvironment)(?![a-zA-Z])\s*\*?/g
const VERBATIM_IN_DEFINITION =
  /\\(?:VerbatimEnvironment\b|(?:begin|end)\s*\{(?:B|L|S)?(?:verbatim|Verbatim|lstlisting|minted)\*?\})/

// Text read literally by its command, such as the argument of \url or \verb
const LITERAL_NODES = new Set([
  'VerbContent',
  'LstInlineContent',
  'LiteralArgContent',
  'SpaceDelimitedLiteralArgContent',
])

const MATH_CLOSERS = new Set(['Dollar', 'CloseBracketMath', 'CloseParenMath'])

const leadingWhitespace = /^[ \t]*/

type Definition = { name: string; from: number; to: number }

// The definitions of environments in the text, with where their arguments are
function environmentDefinitions(text: string): Definition[] {
  const definitions: Definition[] = []
  for (const match of text.matchAll(ENVIRONMENT_DEFINITION)) {
    const from = match.index + match[0].length
    const name = /\s*\{\s*([^{}\s]+)\s*\}/y
    name.lastIndex = from
    const found = name.exec(text)
    if (!found) continue
    let to = name.lastIndex
    // the arguments that follow: number of arguments, defaults and code
    for (;;) {
      const next = /(?:\s|%[^\n]*\n)*(?=[[{])/y
      next.lastIndex = to
      if (!next.test(text)) break
      const end = groupEnd(text, next.lastIndex)
      if (end === -1) break
      to = end
    }
    definitions.push({ name: found[1], from, to })
  }
  return definitions
}

// Where the group that opens at `from` ends, or -1 when it is not closed
function groupEnd(text: string, from: number) {
  const close = text[from] === '[' ? ']' : '}'
  const token = /\\[^]|%[^\n]*|[{}\]]/g
  token.lastIndex = from + 1
  let depth = 0
  for (let match = token.exec(text); match; match = token.exec(text)) {
    if (depth === 0 && match[0] === close) return token.lastIndex
    if (match[0] === '{') depth++
    if (match[0] === '}' && --depth < 0) return -1
  }
  return -1
}

/**
 * The text to parse, without the parts that TeX does not read as LaTeX. In
 * the definitions that the parser can't read, \begin and \end become
 * commands of the same length without a meaning, as the two are in different
 * arguments there.
 */
function parsableText(text: string, definitions: Definition[]) {
  let result = maskColumnMaths(maskLiteralText(text))
  for (const { from, to } of definitions) {
    const code = text.slice(from, to)
    if (
      text.slice(0, from).endsWith('newenvironment') &&
      !VERBATIM_IN_DEFINITION.test(code)
    ) {
      continue
    }
    result =
      result.slice(0, from) +
      code.replace(/\\(begin|end)(?![a-zA-Z])/g, (_, name) =>
        '\\'.padEnd(name.length + 1, 'x')
      ) +
      result.slice(to)
  }
  return result
}

export function customVerbatimNames(
  text: string,
  definitions = environmentDefinitions(text)
) {
  const names = new Set<string>()
  for (const { name, from, to } of definitions) {
    if (VERBATIM_IN_DEFINITION.test(text.slice(from, to))) names.add(name)
  }
  for (const pattern of DEFINITIONS) {
    for (const match of text.matchAll(pattern)) names.add(match[1])
  }
  // \newminted{python}{...} defines the environment pythoncode
  for (const match of text.matchAll(/\\newminted\s*\{\s*([^{}\s]+)\s*\}/g)) {
    names.add(`${match[1]}code`)
  }
  return names
}

function envName(text: string, node: SyntaxNode | null) {
  const group = node?.getChild('EnvNameGroup')
  return group ? text.slice(group.from + 1, group.to - 1).trim() : null
}

function columns(lead: string, tabSize: number) {
  let width = 0
  for (const char of lead) {
    width =
      char === '\t' ? (Math.floor(width / tabSize) + 1) * tabSize : width + 1
  }
  return width
}

function whitespace(width: number, unit: string, tabSize: number) {
  if (!unit.startsWith('\t')) return ' '.repeat(width)
  return '\t'.repeat(Math.floor(width / tabSize)) + ' '.repeat(width % tabSize)
}

/**
 * Re-indents a LaTeX file: each line starts with one indent unit for every
 * environment (other than `document`) and every brace or bracket group that
 * is open around it. Only whitespace at the start of lines changes, so what
 * the file compiles to stays the same:
 * - verbatim and code environments, and literal arguments such as URLs,
 *   are left exactly as they are, from the line after \begin up to and
 *   including the line with \end;
 * - lines in math keep their own layout and only move with the line where
 *   the math starts;
 * - comment lines are left as they are, and blank lines lose their spaces.
 */
export function tidyIndentation(
  text: string,
  options: TidyOptions = {}
): TidyResult {
  const unit = options.indentUnit ?? '    '
  const tabSize = options.tabSize ?? 4
  const definitions = environmentDefinitions(text)
  const parsable = parsableText(text, definitions)
  const tree =
    options.tree && parsable === text
      ? options.tree
      : LaTeXLanguage.parser.parse(parsable)

  const starts: number[] = [0]
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) {
    starts.push(i + 1)
  }
  const count = starts.length
  const lineText = (n: number) =>
    text.slice(starts[n], n + 1 < count ? starts[n + 1] - 1 : text.length)
  const lineAt = (pos: number) => {
    let low = 0
    let high = count - 1
    while (low < high) {
      const mid = (low + high + 1) >> 1
      if (starts[mid] <= pos) low = mid
      else high = mid - 1
    }
    return low
  }
  const leads = Array.from(
    { length: count },
    (_, n) => leadingWhitespace.exec(lineText(n))![0]
  )
  // where the first character that is not a space is, or the line's end
  const firstChar = (n: number) => starts[n] + leads[n].length

  const firstLine = Math.max(0, (options.fromLine ?? 1) - 1)
  const lastLine = Math.min(count - 1, (options.toLine ?? count) - 1)
  // problems after the lines being tidied cannot change their indentation
  const checkUpTo = starts[lastLine] + lineText(lastLine).length
  let problem = Infinity
  const report = (pos: number) => {
    if (pos <= checkUpTo) problem = Math.min(problem, pos)
  }

  const keepNames = customVerbatimNames(text, definitions)
  const depthChange = new Int32Array(count + 1)
  const lastLineDepth = new Int32Array(count)
  const kept = new Uint8Array(count)
  const mathOpener = new Int32Array(count).fill(-1)

  // Lines that start after `open` are inside, up to the line where `close`
  // is, unless that line starts with the closing token.
  const addLevel = (open: number, close: number) => {
    const first = lineAt(open) + 1
    const last = lineAt(close)
    if (first > last) return
    depthChange[first]++
    depthChange[last]--
    if (firstChar(last) < close) lastLineDepth[last]++
  }
  // lines that start after `from`, up to and including the one with `to`
  const keep = (from: number, to: number) => {
    for (let n = lineAt(from) + 1; n <= lineAt(to); n++) kept[n] = 1
  }
  // Lines in math move with the line of `opener`. The outermost math wins,
  // as it is seen first.
  const addMath = (opener: number, from: number, to: number, env: boolean) => {
    const openerLine = lineAt(opener)
    for (let n = lineAt(from) + 1; n <= lineAt(to); n++) {
      const inside = env ? firstChar(n) < to : starts[n] < to
      if (inside && mathOpener[n] < 0) mathOpener[n] = openerLine
    }
  }

  tree.iterate({
    enter(ref) {
      const { type } = ref
      if (type.isError) {
        // The parser marks something missing (such as the braces after
        // \setlength\parskip) with an empty error, which does not matter
        // here; a stray closing brace or \end does.
        if (/[{}]|\\(begin|end)\b/.test(text.slice(ref.from, ref.to))) {
          report(ref.from)
        }
        return
      }
      if (type.is('$Environment')) {
        const node = ref.node
        const begin = node.getChild('BeginEnv')
        const end = node.getChild('EndEnv')
        const name = envName(text, begin)
        if (!begin || !end || name !== envName(text, end)) {
          report(node.from)
          return
        }
        if (
          type.is('VerbatimEnvironment') ||
          (name && (keepNames.has(name) || KEEP_NAMES.test(name)))
        ) {
          keep(begin.to, end.from)
          return false
        }
        if (
          type.is('EquationEnvironment') ||
          type.is('EquationArrayEnvironment')
        ) {
          addMath(begin.from, begin.to, end.from, true)
        }
        if (!type.is('DocumentEnvironment')) addLevel(begin.to, end.from)
        return
      }
      if (type.is('$MathContainer')) {
        if (!MATH_CLOSERS.has(ref.node.lastChild?.type.name ?? '')) {
          report(ref.from)
        }
        addMath(ref.from, ref.from, ref.to, false)
        return
      }
      if (LITERAL_NODES.has(type.name)) {
        keep(ref.from, ref.to)
        return false
      }
      if (type.name === 'OpenBrace' || type.name === 'OpenBracket') {
        const closing =
          type.name === 'OpenBrace' ? 'CloseBrace' : 'CloseBracket'
        // the closing token is a later child of the same node
        let close = ref.node.nextSibling
        while (close && close.type.name !== closing && close.type !== type) {
          close = close.nextSibling
        }
        if (close?.type.name === closing) {
          addLevel(ref.to, close.from)
        } else if (closing === 'CloseBrace') {
          // a brace that is never closed
          report(ref.from)
        }
      }
    },
  })

  if (problem !== Infinity) throw new TidyError(lineAt(problem) + 1)

  const changes: TidyChange[] = []
  const lines: TidyLine[] = []
  const newLeads: string[] = []
  let depth = 0
  for (let n = 0; n < count; n++) {
    depth += depthChange[n]
    const lead = leads[n]
    const content = lineText(n)
    const blank = lead.length === content.length
    let after = lead
    if (n >= firstLine && n <= lastLine && !kept[n]) {
      const opener = mathOpener[n]
      if (opener >= 0) {
        const shift =
          columns(newLeads[opener], tabSize) - columns(leads[opener], tabSize)
        if (shift !== 0 && !blank) {
          after = whitespace(
            Math.max(0, columns(lead, tabSize) + shift),
            unit,
            tabSize
          )
        }
      } else if (blank) {
        after = ''
      } else if (content[lead.length] !== '%') {
        after = unit.repeat(depth + lastLineDepth[n])
      }
    }
    newLeads.push(after)
    if (after !== lead) {
      changes.push({
        from: starts[n],
        to: starts[n] + lead.length,
        insert: after,
      })
      lines.push({
        number: n + 1,
        before: content,
        after: after + content.slice(lead.length),
      })
    }
  }
  return { changes, lines }
}

/** Whether `after` differs from `before` only in whitespace at line starts */
export function onlyLeadingWhitespaceChanged(before: string, after: string) {
  const a = before.split('\n')
  const b = after.split('\n')
  return (
    a.length === b.length &&
    a.every(
      (line, i) =>
        line.replace(leadingWhitespace, '') ===
        b[i].replace(leadingWhitespace, '')
    )
  )
}

export function applyChanges(text: string, changes: TidyChange[]) {
  let result = ''
  let pos = 0
  for (const change of changes) {
    result += text.slice(pos, change.from) + change.insert
    pos = change.to
  }
  return result + text.slice(pos)
}
