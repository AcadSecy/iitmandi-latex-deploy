import { isolateHistory } from '@codemirror/commands'
import { EditorView } from '@codemirror/view'
import {
  currentTrackedRange,
  setTrackedRange,
  trackRange,
} from '../../../equation-editor/frontend/js/tracked-range'
import { preambleChanges } from '../../../editor-toolbox/frontend/js/preamble-needs'
import type { Way } from './fit-ways'
import { mergeEdits } from './latex-tokens'
import { findTable, type TableTarget } from './table-target'

/** Follows the table while others type elsewhere in the file */
export const followTable = (view: EditorView, target: TableTarget | null) =>
  trackRange(view, target && { from: target.from, to: target.to })

/**
 * Changes the table and loads the packages, as one change that one undo takes
 * back. Returns false, and writes nothing, when the table is no longer the one
 * that was shown.
 */
export function applyWay(view: EditorView, target: TableTarget, way: Way) {
  const range = currentTrackedRange(view)
  const { text } = target.table
  if (
    !range ||
    view.state.readOnly ||
    view.state.sliceDoc(range.from, range.to) !== text
  ) {
    return false
  }
  const now = findTable(view.state, range.from + target.table.tabular.from)
  if (
    now.kind !== 'table' ||
    now.target.from !== range.from ||
    now.target.to !== range.to
  ) {
    return false
  }
  view.dispatch({
    changes: [
      ...preambleChanges(view.state.doc.toString(), way.needs),
      ...mergeEdits(text, way.edits).map(({ from, to, insert }) => ({
        from: range.from + from,
        to: range.from + to,
        insert,
      })),
    ],
    effects: setTrackedRange.of(null),
    annotations: isolateHistory.of('full'),
    scrollIntoView: true,
    userEvent: 'input.table-fit',
  })
  return true
}
