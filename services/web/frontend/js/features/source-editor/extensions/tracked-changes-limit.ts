import { EditorState, Extension, Transaction } from '@codemirror/state'
import RangesTracker from '@overleaf/ranges-tracker'
import type { DocumentContainer } from '@/features/ide-react/editor/document-container'
import {
  hasTooManyTrackedChanges,
  TextOperation,
  TOO_MANY_RANGES,
} from '../utils/tracked-changes-limit'
import { trackChangesAnnotation } from './realtime'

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
      currentDoc.doc?.getType() === 'history-ot' ||
      !currentDoc.ranges ||
      !currentDoc.getTrackingChanges()
    ) {
      return tr
    }

    const undo =
      tr.annotation(Transaction.userEvent) === 'undo' ||
      tr.annotation(trackChangesAnnotation) === 'reject'
        ? { u: true }
        : {}
    const ops: TextOperation[] = []
    tr.changes.iterChanges((fromA, toA, fromB, toB, inserted) => {
      if (toA > fromA) {
        ops.push({ p: fromB, d: tr.startState.sliceDoc(fromA, toA), ...undo })
      }
      if (inserted.length > 0) {
        ops.push({ p: fromB, i: inserted.toString(), ...undo })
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
      currentDoc.trigger('error', TOO_MANY_RANGES)
    })
    return []
  })
