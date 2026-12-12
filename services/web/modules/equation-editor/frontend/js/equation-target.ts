import { EditorState } from '@codemirror/state'
import { syntaxTree } from '@codemirror/language'
import { SyntaxNode } from '@lezer/common'
import { descendantsOfNodeWithType } from '@/features/source-editor/utils/tree-operations/ancestors'
import { nodeHasError } from '@/features/source-editor/utils/tree-operations/common'
import { getEnvironmentName } from '@/features/source-editor/utils/tree-operations/environments'

export type MathStyle = 'inline' | 'display'

/**
 * Where the equation editor writes its result:
 * - new: no math at the cursor. The selection (usually empty) is replaced by
 *   new math in \( \) or \[ \].
 * - container: the cursor is in $..$, $$..$$, \(..\) or \[..\]. Its content
 *   is replaced in place, or the whole expression is rewritten with the
 *   other delimiters when the style changes.
 * - environment: the cursor is in an equation, equation*, displaymath or
 *   math environment. Its body is replaced; \label commands are kept.
 * - math: the cursor is in other math (align, gather, multline, a matrix, or
 *   math that does not parse). The selection is replaced by bare LaTeX.
 */
export type EquationTarget = {
  kind: 'new' | 'container' | 'environment' | 'math'
  /** The part of the document the editor may change */
  from: number
  to: number
  /** The LaTeX loaded into the editor, and where it is */
  contentFrom: number
  contentTo: number
  latex: string
  style: MathStyle
  /** Whether there is text before/after on the line (display math then starts/ends a line) */
  textBefore: boolean
  textAfter: boolean
  environment?: string
}

export type EquationChange = {
  from: number
  to: number
  insert: string
  /** Where the cursor goes afterwards, in the new document */
  cursor: number
}

// Environments whose body is one expression that the editor can load
const editableEnvironments = new Map<string, MathStyle>([
  ['equation', 'display'],
  ['equation*', 'display'],
  ['displaymath', 'display'],
  ['math', 'inline'],
])

const mathNodeTypes = [
  '$MathContainer',
  'EquationEnvironment',
  'EquationArrayEnvironment',
]

// The innermost math around pos. A cursor just before or just after an
// expression is outside it, so that new math can be added next to it.
function mathNodeAt(state: EditorState, pos: number) {
  for (
    let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, 0);
    node;
    node = node.parent
  ) {
    if (
      node.from < pos &&
      pos < node.to &&
      mathNodeTypes.some(type => node!.type.is(type))
    ) {
      return node
    }
  }
  return null
}

const sameNode = (a: SyntaxNode, b: SyntaxNode) =>
  a.type === b.type && a.from === b.from && a.to === b.to

function lineContext(state: EditorState, from: number, to: number) {
  const startLine = state.doc.lineAt(from)
  const endLine = state.doc.lineAt(to)
  return {
    textBefore: state.sliceDoc(startLine.from, from).trim() !== '',
    textAfter: state.sliceDoc(to, endLine.to).trim() !== '',
  }
}

function trimmedRange(
  state: EditorState,
  from: number,
  to: number
): [number, number] {
  const text = state.sliceDoc(from, to)
  const start = text.length - text.trimStart().length
  const end = text.trimEnd().length
  return start < end ? [from + start, from + end] : [to, to]
}

function newTarget(
  state: EditorState,
  from: number,
  to: number
): EquationTarget {
  const context = lineContext(state, from, to)
  return {
    kind: 'new',
    from,
    to,
    contentFrom: from,
    contentTo: to,
    latex: state.sliceDoc(from, to),
    // on a line of its own an equation is displayed, within text it is inline
    style: context.textBefore || context.textAfter ? 'inline' : 'display',
    ...context,
  }
}

function bareTarget(
  state: EditorState,
  from: number,
  to: number
): EquationTarget {
  return {
    kind: 'math',
    from,
    to,
    contentFrom: from,
    contentTo: to,
    latex: state.sliceDoc(from, to),
    style: 'inline',
    textBefore: false,
    textAfter: false,
  }
}

function containerTarget(
  state: EditorState,
  node: SyntaxNode
): EquationTarget | null {
  if (nodeHasError(node)) return null
  let open: string
  let close: string
  let style: MathStyle
  if (node.type.is('DollarMath')) {
    const display = node.getChild('DisplayMath') !== null
    open = close = display ? '$$' : '$'
    style = display ? 'display' : 'inline'
  } else if (node.type.is('ParenMath')) {
    open = '\\('
    close = '\\)'
    style = 'inline'
  } else if (node.type.is('BracketMath')) {
    open = '\\['
    close = '\\]'
    style = 'display'
  } else {
    return null
  }
  const text = state.sliceDoc(node.from, node.to)
  if (
    text.length < open.length + close.length ||
    !text.startsWith(open) ||
    !text.endsWith(close)
  ) {
    return null
  }
  const [contentFrom, contentTo] = trimmedRange(
    state,
    node.from + open.length,
    node.to - close.length
  )
  return {
    kind: 'container',
    from: node.from,
    to: node.to,
    contentFrom,
    contentTo,
    latex: state.sliceDoc(contentFrom, contentTo),
    style,
    ...lineContext(state, node.from, node.to),
  }
}

// An empty body, as the "Numbered equation" snippet leaves it, is written on
// its blank line (after the indentation) rather than before the label.
function bodyRange(
  state: EditorState,
  from: number,
  to: number
): [number, number] {
  const text = state.sliceDoc(from, to)
  if (text.trim()) return trimmedRange(state, from, to)
  const first = text.indexOf('\n')
  const second = first === -1 ? -1 : text.indexOf('\n', first + 1)
  const pos = second === -1 ? to : from + second
  return [pos, pos]
}

function environmentTarget(
  state: EditorState,
  node: SyntaxNode
): EquationTarget | null {
  const environment = getEnvironmentName(node, state)
  const style = environment ? editableEnvironments.get(environment) : undefined
  const begin = node.getChild('BeginEnv')
  const end = node.getChild('EndEnv')
  if (!environment || !style || !begin || !end || nodeHasError(node)) {
    return null
  }
  let from = begin.to
  let to = end.from
  // Labels stay where they are: the expression is the body before them (or
  // after them). Labels in the middle of the body are not supported.
  const content = node.getChild('Content')
  const labels = content ? descendantsOfNodeWithType(content, 'Label') : []
  if (labels.length) {
    for (let i = 1; i < labels.length; i++) {
      if (state.sliceDoc(labels[i - 1].to, labels[i].from).trim()) return null
    }
    const first = labels[0]
    const last = labels[labels.length - 1]
    if (!state.sliceDoc(last.to, to).trim()) {
      to = first.from
    } else if (!state.sliceDoc(from, first.from).trim()) {
      from = last.to
    } else {
      return null
    }
  }
  const [contentFrom, contentTo] = bodyRange(state, from, to)
  return {
    kind: 'environment',
    from,
    to,
    contentFrom,
    contentTo,
    latex: state.sliceDoc(contentFrom, contentTo),
    style,
    textBefore: false,
    textAfter: false,
    environment,
  }
}

function mathTarget(
  state: EditorState,
  node: SyntaxNode,
  from: number,
  to: number
) {
  const target = node.type.is('$MathContainer')
    ? containerTarget(state, node)
    : node.type.is('EquationEnvironment')
      ? environmentTarget(state, node)
      : null
  return target ?? bareTarget(state, from, to)
}

/** What the equation editor edits for the main selection of `state` */
export function findEquationTarget(state: EditorState): EquationTarget {
  const { from, to, head } = state.selection.main
  const atFrom = mathNodeAt(state, from)
  if (from === to) {
    return atFrom
      ? mathTarget(state, atFrom, from, to)
      : newTarget(state, from, to)
  }
  const atTo = mathNodeAt(state, to)
  if (!atFrom && !atTo) return newTarget(state, from, to)
  if (atFrom && atTo && sameNode(atFrom, atTo)) {
    return mathTarget(state, atFrom, from, to)
  }
  // The selection crosses the edge of an expression: use the cursor only.
  const atHead = mathNodeAt(state, head)
  return atHead
    ? mathTarget(state, atHead, head, head)
    : newTarget(state, head, head)
}

/** Wrap LaTeX in inline \( \) or display \[ \] delimiters */
export function wrapMath(latex: string, style: MathStyle) {
  // A trailing lone backslash would turn the closing delimiter into "\\"
  const body = /(^|[^\\])(\\\\)*\\$/.test(latex) ? `${latex} ` : latex
  return style === 'display' ? `\\[${body}\\]` : `\\(${body}\\)`
}

/** The edit that writes `latex` (in `style`) for `target` */
export function equationChange(
  target: EquationTarget,
  latex: string,
  style: MathStyle
): EquationChange {
  const inPlace =
    target.kind === 'environment' ||
    target.kind === 'math' ||
    (target.kind === 'container' && style === target.style)
  if (inPlace) {
    const shift = latex.length - (target.contentTo - target.contentFrom)
    return {
      from: target.contentFrom,
      to: target.contentTo,
      insert: latex,
      cursor:
        target.kind === 'container'
          ? target.to + shift
          : target.contentFrom + latex.length,
    }
  }
  const display = style === 'display'
  const before = display && target.textBefore ? '\n' : ''
  const after = display && target.textAfter ? '\n' : ''
  const insert = before + wrapMath(latex, style) + after
  return {
    from: target.from,
    to: target.to,
    insert,
    cursor: target.from + insert.length - after.length,
  }
}

/**
 * MathLive marks the empty slots of a fraction, root, etc. with
 * \placeholder{}, which is not LaTeX. Drop them; after ^ or _ an empty group
 * keeps the LaTeX valid. Pairs of backslashes (line breaks) are skipped so
 * that only real commands match.
 */
export function withoutPlaceholders(latex: string) {
  return latex.replace(
    /\\\\|([\^_]?)\\placeholder\{\}/g,
    (match, script: string | undefined) =>
      match === '\\\\' ? match : script ? `${script}{}` : ''
  )
}
