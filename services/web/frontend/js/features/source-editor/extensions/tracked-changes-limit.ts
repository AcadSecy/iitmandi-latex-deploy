import { EditorState, Extension, Transaction } from '@codemirror/state'
import RangesTracker from '@overleaf/ranges-tracker'
import type { DocumentContainer } from '@/features/ide-react/editor/document-container'
import { hasTooManyTrackedChanges } from '../utils/tracked-changes-limit'

/**
 * Leaves out a local edit that would give the file more tracked changes than
 * the server takes, such as "Replace All" of 1,500 words while suggesting, and
 * tells the user.
 */
export const trackedChangesLimit = ({
  currentDoc,
}: {
  currentDoc: DocumentContainer
}): Extension =>
  EditorState.transactionFilter.of(tr => {
    if (
      !tr.docChanged ||
      tr.annotation(Transaction.remote) ||
      !currentDoc.ranges ||
      !currentDoc.getTrackingChanges()
    ) {
      return tr
    }

    const ops: { p: number; i?: string; d?: string }[] = []
    tr.changes.iterChanges((fromA, toA, fromB, toB, inserted) => {
      if (toA > fromA) {
        ops.push({ p: fromB, d: tr.startState.sliceDoc(fromA, toA) })
      }
      if (inserted.length > 0) {
        ops.push({ p: fromB, i: inserted.toString() })
      }
    })

    if (
      !hasTooManyTrackedChanges(
        currentDoc.ranges.changes as RangesTracker['changes'],
        ops,
        currentDoc.track_changes_as
      )
    ) {
      return tr
    }

    // not from within the filter, which must not change anything itself
    window.setTimeout(() => {
      currentDoc.trigger('error', 'too many comments or tracked changes')
    })
    return []
  })
