import { snippet } from '@codemirror/autocomplete'
import { EditorView } from '@codemirror/view'

export type UserSnippet = { id: string; name: string; body: string }

// Tab stops: ${1}, ${1:placeholder} or ${} (where the cursor ends)
const TAB_STOP = /\$\{(?:(\d+)(?::([^{}\\]*))?)?\}/g

// A name that is offered as a command while typing and in the slash menu
export const isCommandName = (name: string) => /^\\[A-Za-z]+$/.test(name)

/**
 * Turns a snippet body into a template for CodeMirror's snippet helper. Tab
 * stops stay tab stops; every other character, including LaTeX's own braces
 * and \{ \}, is inserted as it is written.
 */
export function toSnippetTemplate(body: string) {
  // the helper reads \{ and \} as literal braces and drops the backslash
  const literal = (text: string) => text.replace(/[{}]/g, '\\$&')
  let template = ''
  let last = 0
  let stops = 0
  for (const match of body.matchAll(TAB_STOP)) {
    template += literal(body.slice(last, match.index!))
    // a placeholder has no braces or backslashes, so it needs no escaping
    template += match[1]
      ? `\${${match[1]}${match[2] ? `:${match[2]}` : ''}}`
      : '${}'
    last = match.index! + match[0].length
    stops++
  }
  template += literal(body.slice(last))
  // after the last tab stop, Tab moves on to the end of the snippet
  return stops > 0 && !body.endsWith('${}') ? `${template}\${}` : template
}

/** Inserts a snippet in place of from–to, with its tab stops */
export function insertUserSnippet(
  view: EditorView,
  body: string,
  from = view.state.selection.main.from,
  to = view.state.selection.main.to
) {
  snippet(toSnippetTemplate(body))(view, { label: body }, from, to)
}
