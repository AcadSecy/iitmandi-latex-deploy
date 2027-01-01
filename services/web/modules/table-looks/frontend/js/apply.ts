import { isolateHistory } from '@codemirror/commands'
import { EditorView } from '@codemirror/view'
import {
  currentTrackedRange,
  setTrackedRange,
  trackRange,
} from '../../../equation-editor/frontend/js/tracked-range'
import type { LooksTarget } from './find-table'
import type { Result } from './looks'
import { packageChanges } from './packages'

/** Follows the table while others type elsewhere in the file */
export const followTable = (view: EditorView, target: LooksTarget | null) =>
  trackRange(view, target && { from: target.from, to: target.to })

/**
 * Changes the table and loads the packages, as one change that one undo takes
 * back. Returns false, and writes nothing, when the table is no longer the one
 * that was shown.
 */
export function applyResult(
  view: EditorView,
  target: LooksTarget,
  result: Result
) {
  const range = currentTrackedRange(view)
  const { state } = view
  if (
    !range ||
    state.readOnly ||
    state.sliceDoc(range.from, range.to) !== target.table.text
  ) {
    return false
  }
  view.dispatch({
    changes: [
      ...packageChanges(state.doc.toString(), result.packages, result.colours),
      ...result.edits.map(({ from, to, insert }) => ({
        from: range.from + from,
        to: range.from + to,
        insert,
      })),
    ],
    effects: setTrackedRange.of(null),
    annotations: isolateHistory.of('full'),
    scrollIntoView: true,
    userEvent: 'input.table-looks',
  })
  return true
}
