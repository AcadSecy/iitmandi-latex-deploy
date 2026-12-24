import { AnyOperation, DeleteOperation } from '../../../../../types/change'
import { isDeleteOperation, isInsertOperation } from '@/utils/operations'

type TextRange = { from: number; text: string }

// sent: whether the server is being asked to save it, or it still waits here
type RestoredText = TextRange & { sent: boolean }

/**
 * Two people can bring back the same suggested deletion at the same moment, by
 * rejecting it or by undoing it. Each of them inserts the text, so it ends up
 * in the document twice.
 *
 * The server puts the two in order. The person whose insertion comes second
 * receives the first one while their own is not saved yet, which is how exactly
 * one of them can tell. This keeps track of the text that was brought back here
 * and is not saved yet, and finds our copy when somebody else was first.
 */
export class DoubleRestoreTracker {
  private restored: RestoredText[] = []
  private duplicates: TextRange[] = []

  /**
   * @param op a component of an operation that was made here
   * @param restoresDeletion whether it takes the place of a tracked deletion
   */
  applyLocal(op: AnyOperation, restoresDeletion: boolean) {
    this.shift(op)
    if (restoresDeletion && isInsertOperation(op) && op.i.length > 0) {
      this.restored.push({ from: op.p, text: op.i, sent: false })
    }
  }

  /**
   * @param op a component of an operation that somebody else made
   * @param restoresDeletion whether it takes the place of a tracked deletion
   * @returns whether it is text that we brought back too
   */
  applyRemote(op: AnyOperation, restoresDeletion: boolean): boolean {
    this.shift(op)
    // If the deletion was still here, they brought back a different one
    if (!isInsertOperation(op) || !op.u || restoresDeletion) {
      return false
    }
    const start = op.p
    const end = op.p + op.i.length
    const index = this.restored.findIndex(
      ({ from, text }) =>
        text === op.i &&
        (this.meets(end, from) || this.meets(from + text.length, start))
    )
    if (index === -1) {
      return false
    }
    const [{ from, text }] = this.restored.splice(index, 1)
    this.duplicates.push({ from, text })
    return true
  }

  hasDuplicates() {
    return this.duplicates.length > 0
  }

  /**
   * The operation that takes our copies out again. Its components apply one
   * after another, from the end of the document to the start.
   */
  takeDuplicates(): DeleteOperation[] {
    const duplicates = this.duplicates.sort((a, b) => b.from - a.from)
    this.duplicates = []
    return duplicates.map(({ from, text }) => ({ p: from, d: text, u: true }))
  }

  onSent() {
    for (const restored of this.restored) {
      restored.sent = true
    }
  }

  onSaved() {
    this.restored = this.restored.filter(({ sent }) => !sent)
  }

  // Whether only copies that are about to go lie between the two positions
  private meets(end: number, start: number) {
    while (end < start) {
      const next = this.duplicates.find(({ from }) => from === end)
      if (!next) {
        return false
      }
      end += next.text.length
    }
    return end === start
  }

  private shift(op: AnyOperation) {
    this.restored = shiftRanges(this.restored, op)
    this.duplicates = shiftRanges(this.duplicates, op)
  }
}

// Moves the ranges along with an edit, and drops those whose text it changes
function shiftRanges<T extends TextRange>(ranges: T[], op: AnyOperation): T[] {
  const [length, end] = isInsertOperation(op)
    ? [op.i.length, op.p]
    : isDeleteOperation(op)
      ? [-op.d.length, op.p + op.d.length]
      : [0, 0]
  if (length === 0) {
    return ranges
  }
  return ranges
    .filter(({ from, text }) => end <= from || op.p >= from + text.length)
    .map(range =>
      end <= range.from ? { ...range, from: range.from + length } : range
    )
}
