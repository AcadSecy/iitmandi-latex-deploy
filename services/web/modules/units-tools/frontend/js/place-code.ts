import type { EditorState } from '@codemirror/state'
import { LITERAL } from '../../../iitmandi-logo/frontend/js/logo-insertion'
import {
  blockInsertion,
  packageChanges,
  TextChange,
} from '../../../insert-plot/frontend/js/block-insertion'
import {
  afterMath,
  freePlace,
} from '../../../editor-toolbox/frontend/js/free-place'

/** A package to load, with the options that it has to have */
export type Package = {
  name: string
  options?: string
  alternatives?: string[]
}

export type Code = {
  text: string
  packages: Package[]
  /** Whether it goes into the sentence or the formula at the cursor */
  isInline: boolean
}

/** The changes that load the packages in a main file, each in its own line */
export function loadingChanges(doc: string, packages: Package[]): TextChange[] {
  const changes: TextChange[] = []
  for (const { name, options, alternatives } of packages) {
    for (const change of packageChanges(doc, name, alternatives)) {
      const insert = options
        ? change.insert.replace(
            `\\usepackage{${name}}`,
            () => `\\usepackage[${options}]{${name}}`
          )
        : change.insert
      const same = changes.find(
        ({ from, to }) =>
          from === change.from && to === change.to && from === to
      )
      if (same) same.insert = joined(same.insert, insert)
      else changes.push({ ...change, insert })
    }
  }
  return changes
}

// Two insertions at one place, with the line break of one of them between
const joined = (first: string, second: string) =>
  first.endsWith('\n') || second.startsWith('\n')
    ? first + second
    : `${first}\n${second}`

/** Whether text at this place is printed as it stands, or not at all */
export function isLiteral(doc: string, at: number) {
  const pattern =
    /%|\\begin\s*\{([^{}\n]+)\}|\\(?:verb\*?|lstinline(?:\[[^\]\n]*\])?)(?=[^a-zA-Z\s])|\\[^]/g
  for (let match; (match = pattern.exec(doc)) && match.index < at; ) {
    let end = pattern.lastIndex
    if (match[0] === '%') {
      end = doc.indexOf('\n', match.index)
      if (end === -1 || at <= end) return true
    } else if (match[1] && LITERAL.test(match[1])) {
      const close = `\\end{${match[1]}}`
      end = doc.indexOf(close, end)
      if (end === -1 || at < end + close.length) return true
    } else if (/^\\(?:verb|lstinline)/.test(match[0])) {
      end = doc.indexOf(doc[end], end + 1) + 1
      if (end === 0) return false
      if (at < end) return true
    }
    pattern.lastIndex = end
  }
  return false
}

// A part that opens and closes the same math can go without breaking it
const isWholeMath = (text: string) => {
  const plain = text.replace(/\\[^[\]()a-zA-Z]/g, '')
  const count = (pattern: RegExp) => plain.match(pattern)?.length ?? 0
  return (
    count(/\$/g) % 2 === 0 &&
    count(/\\[[(]/g) === count(/\\[\])]/g) &&
    count(/\\begin\s*\{/g) === count(/\\end\s*\{/g)
  )
}

/** Whether the selection, or the cursor, is in a formula */
export function isInFormula(state: EditorState) {
  const { from, to } = state.selection.main
  return (
    afterMath(state, to) !== to ||
    // a $ inside \ce{...} ends the formula too early for the parser
    (afterMath(state, from) !== from && isWholeMath(state.sliceDoc(from, to)))
  )
}

/**
 * The one change that puts the code at the cursor of the state. It takes the
 * place of the selection when that is still the text that the dialog started
 * with.
 */
export function placeCode(
  state: EditorState,
  { text, packages, isInline }: Code,
  started: string
): { changes: TextChange[]; cursor: number } {
  const doc = state.doc.toString()
  const { from, to } = state.selection.main
  const loading = loadingChanges(doc, packages)
  const replaces =
    started !== '' &&
    state.sliceDoc(from, to) === started &&
    isWholeMath(started) &&
    (isInline || !isInFormula(state))
  const inBody = (at: number) =>
    blockInsertion(doc, at, text, [], false, true).changes[0].from === at &&
    !isLiteral(doc, at)

  if (isInline && inBody(to) && (!replaces || inBody(from))) {
    const start = replaces ? from : to
    const shift = loading.reduce(
      (sum, change) =>
        change.to <= start
          ? sum + change.insert.length - (change.to - change.from)
          : sum,
      0
    )
    return {
      changes: [...loading, { from: start, to, insert: text }],
      cursor: start + shift + text.length,
    }
  }
  const at = freePlace(state, to)
  const block = blockInsertion(doc, at, text, loading, true)
  const last = block.changes[block.changes.length - 1]
  if (replaces && last.from === to && inBody(from)) {
    const before = doc.slice(doc.lastIndexOf('\n', from - 1) + 1, from)
    const breaks = before.trim() === '' ? '' : '\n'
    const end = doc.indexOf('\n', to)
    const after = doc.slice(to, end === -1 ? doc.length : end)
    const insert = breaks + text + (after.trim() === '' ? '' : '\n')
    const old = last.insert.indexOf(text)
    return {
      changes: [...block.changes.slice(0, -1), { from, to, insert }],
      cursor: block.cursor - old + breaks.length - (to - from),
    }
  }
  return block
}
