import { StateEffect, StateField } from '@codemirror/state'
import { EditorView } from '@codemirror/view'

export type TrackedRange = { from: number; to: number }

export const setTrackedRange = StateEffect.define<TrackedRange | null>()

// The part of the document the open equation editor will change, mapped
// through edits made meanwhile (by collaborators, while the dialog has the
// focus). It becomes null when an edit touches it, so the editor never
// writes over text it did not load.
export const trackedRangeField = StateField.define<TrackedRange | null>({
  create: () => null,
  update(range, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setTrackedRange)) range = effect.value
    }
    if (!range || !tr.docChanged) return range
    let touched = false
    tr.changes.iterChangedRanges((fromA, toA) => {
      // also an insertion strictly inside the range
      if (fromA < range!.to && toA > range!.from) touched = true
    })
    if (touched) return null
    if (range.from === range.to) {
      const pos = tr.changes.mapPos(range.from, -1)
      return { from: pos, to: pos }
    }
    return {
      from: tr.changes.mapPos(range.from, 1),
      to: tr.changes.mapPos(range.to, -1),
    }
  },
})

/**
 * Start tracking a range. The field is added to the view's state when it is
 * missing: opening another file replaces the state and its extensions.
 */
export function trackRange(view: EditorView, range: TrackedRange | null) {
  if (view.state.field(trackedRangeField, false) === undefined) {
    if (!range) return
    view.dispatch({ effects: StateEffect.appendConfig.of(trackedRangeField) })
  }
  view.dispatch({ effects: setTrackedRange.of(range) })
}

/** The tracked range now, or null if it was edited or is not tracked */
export const currentTrackedRange = (view: EditorView) =>
  view.state.field(trackedRangeField, false) ?? null
