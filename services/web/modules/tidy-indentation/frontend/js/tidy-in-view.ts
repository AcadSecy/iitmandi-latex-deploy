import { EditorState, Text } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { isolateHistory } from '@codemirror/commands'
import { ensureSyntaxTree, indentUnit } from '@codemirror/language'
import {
  TidyError,
  TidyResult,
  onlyLeadingWhitespaceChanged,
  applyChanges,
  tidyIndentation,
} from './tidy-indentation'

export const TIDY_INDENTATION_COMMAND_ID = 'tidy-indentation'

export type TidyPreview = {
  doc: Text
  // the selected lines (counted from 1), or null for the whole file
  range: { fromLine: number; toLine: number } | null
} & (
  | { result: TidyResult; error?: never }
  | { error: TidyError; result?: never }
)

// The selected lines, if text is selected. A selection that ends at the start
// of a line does not take in that line.
export function selectedLines(state: EditorState) {
  const { from, to, empty } = state.selection.main
  if (empty) return null
  const first = state.doc.lineAt(from)
  let last = state.doc.lineAt(to)
  if (last.from === to && last.number > first.number) {
    last = state.doc.line(last.number - 1)
  }
  return { fromLine: first.number, toLine: last.number }
}

/** What tidying would change in the selected lines, or in the whole file */
export function previewTidy(state: EditorState): TidyPreview {
  const range = selectedLines(state)
  const text = state.doc.toString()
  try {
    const result = tidyIndentation(text, {
      ...(range ?? {}),
      indentUnit: state.facet(indentUnit),
      tabSize: state.tabSize,
      tree: ensureSyntaxTree(state, state.doc.length, 2000) ?? undefined,
    })
    // never change anything but the whitespace at the start of lines
    if (
      !onlyLeadingWhitespaceChanged(text, applyChanges(text, result.changes))
    ) {
      throw new Error('tidying would change more than indentation')
    }
    return { doc: state.doc, range, result }
  } catch (error) {
    if (error instanceof TidyError) return { doc: state.doc, range, error }
    throw error
  }
}

/**
 * Applies the previewed changes as one transaction, which a single Undo
 * reverts. If the file changed in the meantime (a collaborator typed), the
 * same lines are worked out again for the file as it is now. Returns false,
 * changing nothing, if that is no longer possible.
 */
export function applyTidy(view: EditorView, preview: TidyPreview) {
  let result = preview.result
  if (!view.state.doc.eq(preview.doc)) {
    const again = previewTidy(view.state)
    if (again.error) return false
    result = again.result
  }
  if (!result || view.state.readOnly) return false
  if (result.changes.length > 0) {
    view.dispatch({
      changes: result.changes,
      userEvent: 'input.tidy-indentation',
      // its own undo step: not joined to the typing before or after it
      annotations: isolateHistory.of('full'),
    })
  }
  return true
}
