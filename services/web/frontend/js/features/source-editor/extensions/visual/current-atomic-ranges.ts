import { DecorationSet, EditorView } from '@codemirror/view'

/**
 * Atomic ranges that are always those of the current document.
 *
 * The editor asks for the atomic ranges once when the mouse button goes down,
 * and uses the answer until it goes up. When the document changes in between
 * (somebody else deletes a line, or an open table cell writes its text), those
 * ranges are at the wrong places: a selection next to one of them was moved to
 * its end, or grew over a whole table. So look them up each time they are used.
 */
export const currentAtomicRanges = (
  getRanges: (view: EditorView) => DecorationSet
) =>
  EditorView.atomicRanges.of(view => {
    const ranges: Pick<DecorationSet, 'between'> = {
      between: (from, to, f) => getRanges(view).between(from, to, f),
    }
    return ranges as DecorationSet
  })
