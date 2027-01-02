import { EditorState } from '@codemirror/state'
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import { SyntaxNode } from '@lezer/common'

/** Where a formula stands: in the line, or on a line of its own */
export type Place = 'inline' | 'display'

export type Formula = {
  from: number
  to: number
  text: string
  /** What is before and after the formula itself, such as \[ and \] */
  open: string
  body: string
  close: string
  /** The environment, or null for $ $, \( \), $$ $$ and \[ \] */
  environment: string | null
  place: Place
  /** Whether there is text on its line before and after it */
  textBefore: boolean
  /** How many spaces are right before it, when there is text before them */
  spaceBefore: number
  /** A full stop or comma right after a formula in the line */
  punctuation: string
  /** Inside a title, a caption or a cell, where only a formula in the line can be */
  onlyInline: boolean
  /** What its first line starts with */
  indent: string
  line: number
}

const PARSE_MS = 500
/** More than these at once can't be looked through in one dialog */
export const MOST_FORMULAS = 40

const MATH = [
  '$MathContainer',
  'EquationEnvironment',
  'EquationArrayEnvironment',
]
const isMath = (node: SyntaxNode) => MATH.some(type => node.type.is(type))
// A command whose argument can't hold a formula on a line of its own
const ARGUMENT = /Argument$|^OptionalArg|^ShortOptionalArg$/

/** The math that is not itself inside other math */
function outermost(node: SyntaxNode | null) {
  let found: SyntaxNode | null = null
  for (; node; node = node.parent) if (isMath(node)) found = node
  return found
}

const DELIMITERS: [string, string, Place][] = [
  ['$$', '$$', 'display'],
  ['$', '$', 'inline'],
  ['\\(', '\\)', 'inline'],
  ['\\[', '\\]', 'display'],
]

function readFormula(state: EditorState, node: SyntaxNode): Formula | null {
  const raw = state.sliceDoc(node.from, node.to)
  // the white space after an environment may belong to its node
  const text = raw.trimEnd()
  const from = node.from
  const to = from + text.length
  const begin = /^\\begin\s*\{([^{}]*)\}/.exec(text)
  let environment: string | null = null
  let open: string
  let close: string
  let place: Place
  if (begin) {
    environment = begin[1].trim()
    const end = /\\end\s*\{([^{}]*)\}$/.exec(text)
    if (!end || end[1].trim() !== environment) return null
    // with the columns, as in \begin{alignat}{2}
    open = /^(?:alignat|IEEEeqnarray|array)\*?$/.test(environment)
      ? (/^\\begin\s*\{[^{}]*\}\s*(?:\[[^\][\n]*\])?\s*\{(?:[^{}]|\{[^{}]*\})*\}/.exec(
          text
        )?.[0] ?? begin[0])
      : begin[0]
    close = end[0]
    place = environment === 'math' ? 'inline' : 'display'
  } else {
    const found = DELIMITERS.find(
      ([start, end]) =>
        text.startsWith(start) &&
        text.endsWith(end) &&
        text.length >= start.length + end.length
    )
    if (!found) return null
    ;[open, close, place] = found
  }
  const startLine = state.doc.lineAt(from)
  const endLine = state.doc.lineAt(to)
  const before = state.sliceDoc(startLine.from, from)
  const after = state.sliceDoc(to, endLine.to)
  let onlyInline = false
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (ARGUMENT.test(parent.type.name) || /Tabular/.test(parent.type.name)) {
      onlyInline = true
    }
  }
  return {
    from,
    to,
    text,
    open,
    body: text.slice(open.length, text.length - close.length),
    close,
    environment,
    place,
    textBefore: before.trim() !== '',
    spaceBefore:
      before.trim() === '' ? 0 : before.length - before.trimEnd().length,
    punctuation: /^[.,;:](?![^\s])/.exec(after)?.[0] ?? '',
    onlyInline,
    indent: /^[^\S\n]*/.exec(startLine.text)![0],
    line: startLine.number,
  }
}

/** The formula at the cursor, or every one that the selection touches */
export function findFormulas(state: EditorState): Formula[] {
  const { from, to, head, empty } = state.selection.main
  if (!empty) return formulasBetween(state, from, to)
  const tree = ensureSyntaxTree(state, head, PARSE_MS) ?? syntaxTree(state)
  // also right before or right after it
  for (const side of [0, -1, 1] as const) {
    const node = outermost(tree.resolveInner(head, side))
    const formula = node && readFormula(state, node)
    if (formula) return [formula]
  }
  return []
}

/** The formulas in a part of the file, as far as they are `wanted` */
export function formulasBetween(
  state: EditorState,
  from = 0,
  to = state.doc.length,
  wanted: (formula: Formula) => boolean = () => true
): Formula[] {
  const tree = ensureSyntaxTree(state, to, PARSE_MS) ?? syntaxTree(state)
  const formulas: Formula[] = []
  const add = (node: SyntaxNode | null) => {
    if (!node || formulas.some(formula => formula.from === node.from)) return
    const formula = readFormula(state, node)
    if (formula && wanted(formula)) formulas.push(formula)
  }
  add(outermost(tree.resolveInner(from, 1)))
  tree.iterate({
    from,
    to,
    enter(node) {
      if (formulas.length >= MOST_FORMULAS) return false
      if (!MATH.some(type => node.type.is(type))) return
      if (node.from < to && node.to > from) add(outermost(node.node))
      return false
    },
  })
  return formulas.sort((a, b) => a.from - b.from)
}
