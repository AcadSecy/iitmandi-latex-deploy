import { SelectionRange } from '@codemirror/state'
import { Ranges } from '@/features/review-panel/context/ranges-context'
import { isDeleteChange, isInsertChange } from '@/utils/operations'
import { canAggregate } from './can-aggregate'
import { Change, EditOperation } from '../../../../../types/change'

export function numberOfChangesInSelection(
  ranges: Ranges | undefined,
  selection: SelectionRange
) {
  if (!ranges) {
    return 0
  }

  let count = 0
  let precedingChange: Change<EditOperation> | null = null
  let precedingChangeCounted = false

  for (const change of ranges.changes) {
    if (
      precedingChangeCounted &&
      precedingChange &&
      isInsertChange(precedingChange) &&
      isDeleteChange(change) &&
      canAggregate(change, precedingChange)
    ) {
      // only count once for the aggregated change
      continue
    }
    precedingChangeCounted = false
    if (
      isInsertChange(change) &&
      change.op.p >= selection.from &&
      change.op.p + change.op.i.length <= selection.to
    ) {
      count++
      precedingChangeCounted = true
    } else if (
      isDeleteChange(change) &&
      selection.from <= change.op.p &&
      change.op.p <= selection.to
    ) {
      count++
      precedingChangeCounted = true
    }
    precedingChange = change
  }

  return count
}
