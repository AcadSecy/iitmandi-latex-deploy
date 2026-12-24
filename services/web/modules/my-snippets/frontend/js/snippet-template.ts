import { pickedCompletion, snippet } from '@codemirror/autocomplete'
import { ChangeSpec, Text, Transaction } from '@codemirror/state'
import { EditorView } from '@codemirror/view'

export type UserSnippet = { id: string; name: string; body: string }

// Tab stops: ${1}, ${1:placeholder} or ${} (where the cursor ends)
const TAB_STOP = /\$\{(?:(\d+)(?::([^{}\\]*))?)?\}/g

// A name that is offered as a command while typing and in the slash menu
export const isCommandName = (name: string) => /^\\[A-Za-z]+$/.test(name)

// Stand in for LaTeX's own braces while CodeMirror's snippet helper reads the
// template. Its way to write a brace, \\{, moves the tab stops that follow by a
// letter when there is more than one before them. Unicode reserves these two
// for use inside a program, so no text holds them.
const OPEN = '\ufdd0'
const CLOSE = '\ufdd1'

const hideBraces = (text: string) =>
  text.replaceAll('{', OPEN).replaceAll('}', CLOSE)

const showBraces = (text: string) =>
  text.replaceAll(OPEN, '{').replaceAll(CLOSE, '}')

/**
 * Turns a snippet body into a template for CodeMirror's snippet helper. Tab
 * stops stay tab stops; LaTeX's own braces are hidden from the helper.
 */
export function toSnippetTemplate(body: string) {
  let template = ''
  let last = 0
  let stops = 0
  for (const match of body.matchAll(TAB_STOP)) {
    template += hideBraces(body.slice(last, match.index!))
    // a placeholder has no braces or backslashes, so it needs no escaping
    template += match[1]
      ? `\${${match[1]}${match[2] ? `:${match[2]}` : ''}}`
      : '${}'
    last = match.index! + match[0].length
    stops++
  }
  template += hideBraces(body.slice(last))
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
  const completion = { label: body }
  const target = {
    state: view.state,
    dispatch(transaction: Transaction) {
      const changes: ChangeSpec[] = []
      transaction.changes.iterChanges((from, to, _fromB, _toB, inserted) => {
        const lines = showBraces(inserted.toString()).split('\n')
        changes.push({ from, to, insert: Text.of(lines) })
      })
      view.dispatch(
        view.state.update({
          changes,
          selection: transaction.newSelection,
          effects: transaction.effects,
          annotations: pickedCompletion.of(completion),
          userEvent: 'input.complete',
          scrollIntoView: true,
        })
      )
    },
  }
  snippet(toSnippetTemplate(body))(target, completion, from, to)
}
