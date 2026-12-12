import { EditorView } from '@codemirror/view'
import { isolateHistory } from '@codemirror/commands'
import { TidyOptions, TidyResult, tidyBib } from './bib-format'

export const TIDY_BIB_COMMAND_ID = 'tidy-bib-file'

export function isBibFile(name: string | null | undefined) {
  return typeof name === 'string' && /\.bib$/i.test(name)
}

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff

/**
 * The single change that turns `before` into `after`, leaving the common
 * start and end alone so that the cursor, comments and tracked changes
 * outside it stay where they are. Never splits a surrogate pair.
 */
export function minimalChange(before: string, after: string) {
  if (before === after) return null
  const shorter = Math.min(before.length, after.length)
  let from = 0
  while (from < shorter && before.charCodeAt(from) === after.charCodeAt(from)) {
    from++
  }
  if (from > 0 && isHighSurrogate(before.charCodeAt(from - 1))) from--

  let toBefore = before.length
  let toAfter = after.length
  while (
    toBefore > from &&
    toAfter > from &&
    before.charCodeAt(toBefore - 1) === after.charCodeAt(toAfter - 1)
  ) {
    toBefore--
    toAfter--
  }
  if (toBefore < before.length && isLowSurrogate(before.charCodeAt(toBefore))) {
    toBefore++
    toAfter++
  }
  return { from, to: toBefore, insert: after.slice(from, toAfter) }
}

/**
 * Tidies the .bib file open in the editor, as one transaction that a single
 * Undo reverts. Throws a BibParseError, changing nothing, if the file cannot
 * be read.
 */
export function tidyBibInView(
  view: EditorView,
  options?: TidyOptions
): TidyResult {
  const before = view.state.doc.toString()
  const result = tidyBib(before, options)
  const change = minimalChange(before, result.text)
  if (change) {
    view.dispatch({
      changes: change,
      userEvent: 'input.bib-tidy',
      // its own undo step: not joined to the typing before or after it
      annotations: isolateHistory.of('full'),
    })
  }
  return result
}
