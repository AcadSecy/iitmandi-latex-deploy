import {
  documentBodyStart,
  ensurePackage,
  lineChanges,
  narrowChanges,
  readPageSetup,
  TextChange,
} from '../../../page-setup/frontend/js/preamble'
import {
  documentEnd,
  firstBodyPlace,
  LITERAL,
  outsideBlocks,
} from '../../../iitmandi-logo/frontend/js/logo-insertion'

export type { TextChange }

const LISTS = /^(?:itemize|enumerate|description)$/
const LISTS_AND_FIGURES =
  /^(?:itemize|enumerate|description|(?:wrap|sub)?(?:figure|table)\*?)$/
const MATH =
  /^(?:math|displaymath|equation|eqnarray|align|alignat|flalign|gather|multline)\*?$/
const HOLDS_BLOCK = {
  test: (name: string) => !LITERAL.test(name) && !MATH.test(name),
}

/** Whether the text is a main file, with a preamble that packages can go in */
export function hasPreamble(doc: string) {
  return readPageSetup(doc) !== null
}

/**
 * The changes that load `pkg` in the preamble of a main file, followed by
 * `extraLines`, unless the preamble already loads it or one of
 * `alternatives` outside comments. None when the text is not a main file.
 */
export function packageChanges(
  doc: string,
  pkg: string,
  alternatives: string[] = [],
  extraLines: string[] = []
): TextChange[] {
  const changes = lineChanges(doc, ensurePackage(doc, pkg, alternatives))
  const line = `\\usepackage{${pkg}}`
  const withExtra =
    extraLines.length === 0
      ? changes
      : changes.map(change => ({
          ...change,
          insert: change.insert.replace(line, [line, ...extraLines].join('\n')),
        }))
  return narrowChanges(doc, withExtra)
}

/** Whether a real `%` comment (not `\%` or inside `\verb`/`\lstinline`) opens before `at` on its line */
export function inLineComment(doc: string, lineStart: number, at: number) {
  const pattern =
    /%|\\(?:verb\*?|lstinline(?:\[[^\]]*\])?(?![[{]))(?=[^a-zA-Z\s])|\\[^]/g
  pattern.lastIndex = lineStart
  for (let match; (match = pattern.exec(doc)) && match.index < at; ) {
    if (match[0] === '%') return true
    if (match[0].length > 2) {
      const delim = doc[pattern.lastIndex]
      if (delim === undefined) return false
      const end = doc.indexOf(delim, pattern.lastIndex + 1)
      const newline = doc.indexOf('\n', pattern.lastIndex)
      if (end === -1 || (newline !== -1 && end >= newline)) return false
      pattern.lastIndex = end + 1
    }
  }
  return false
}

/**
 * The changes that insert `block` at the cursor on lines of its own, after
 * the `preamble` changes, and where the cursor goes afterwards (the end of
 * the block, in the changed text). In a main file a cursor in the preamble
 * or inside \begin{document} moves to the start of the document body, and a
 * cursor after \end{document} moves to just before it. In a comment it moves to
 * the end of the line, so that the rest of the comment does not become text.
 * A cursor in a listing moves outside it. `avoidBlocks` also moves the
 * cursor out of a figure when the block brings its own.
 */
export function blockInsertion(
  doc: string,
  cursor: number,
  block: string,
  preamble: TextChange[] = [],
  avoidBlocks = false,
  isInline = false
): { changes: TextChange[]; cursor: number } {
  let at = cursor
  const bodyStart = documentBodyStart(doc)
  if (bodyStart !== -1 && cursor <= doc.indexOf('}', bodyStart)) {
    at = firstBodyPlace(doc, doc.indexOf('}', bodyStart) + 1)
  }
  const end = bodyStart === -1 ? -1 : documentEnd(doc, bodyStart)
  if (end !== -1 && at > end) {
    at = end
  }
  if (!isInline) {
    const holds = avoidBlocks
      ? block.includes('\\begin{figure}')
        ? LISTS
        : LISTS_AND_FIGURES
      : HOLDS_BLOCK
    at = outsideBlocks(
      end === -1 ? doc : doc.slice(0, end),
      bodyStart === -1 ? 0 : doc.indexOf('}', bodyStart) + 1,
      at,
      holds
    )
  }
  const lineStart = doc.lastIndexOf('\n', at - 1) + 1
  const newline = doc.indexOf('\n', at)
  const lineEnd = newline === -1 ? doc.length : newline
  if (inLineComment(doc, lineStart, at)) {
    at = end === -1 ? lineEnd : Math.min(lineEnd, end)
  }
  const textBefore = doc.slice(lineStart, at).trim() !== ''
  const textAfter = doc.slice(at, lineEnd).trim() !== ''
  const insert =
    (textBefore ? '\n' : '') +
    block +
    (textAfter || at === lineStart ? '\n' : '')

  // how far the preamble changes before the block move it
  const shift = preamble.reduce(
    (total, change) =>
      change.to <= at
        ? total + change.insert.length - (change.to - change.from)
        : total,
    0
  )
  return {
    changes: [...preamble, { from: at, to: at, insert }],
    cursor: at + shift + (textBefore ? 1 : 0) + block.length,
  }
}
