import { isolateHistory } from '@codemirror/commands'
import { EditorView } from '@codemirror/view'
import {
  currentTrackedRange,
  setTrackedRange,
  trackRange,
} from '../../../equation-editor/frontend/js/tracked-range'
import { preambleChanges } from '../../../editor-toolbox/frontend/js/preamble-needs'
import type { Formula } from './find-formulas'
import { replacementFor, Result, smallEdits } from './tidy'

/** What was read when the dialog opened: the formulas and all between them */
export type Watched = { from: number; to: number; text: string }

export function watch(view: EditorView, formulas: Formula[]): Watched | null {
  if (formulas.length === 0) {
    trackRange(view, null)
    return null
  }
  const from = formulas[0].from
  const to = formulas[formulas.length - 1].to
  trackRange(view, { from, to })
  return { from, to, text: view.state.sliceDoc(from, to) }
}

/**
 * Writes the new formulas and loads the packages, as one change that one undo
 * takes back. Returns false, and writes nothing, when a formula is no longer
 * the one that was shown.
 */
export function applyResults(
  view: EditorView,
  watched: Watched,
  results: { formula: Formula; result: Result }[]
) {
  const range = currentTrackedRange(view)
  const { state } = view
  if (
    !range ||
    state.readOnly ||
    state.sliceDoc(range.from, range.to) !== watched.text
  ) {
    return false
  }
  const shift = range.from - watched.from
  const changes = results.flatMap(({ formula, result }) => {
    const { from, to, insert } = replacementFor(
      formula,
      result,
      state.sliceDoc(
        formula.to + shift,
        Math.min(state.doc.length, formula.to + shift + 200)
      )
    )
    const before = state.sliceDoc(from + shift, to + shift)
    return smallEdits(before, insert).map(edit => ({
      from: from + shift + edit.from,
      to: from + shift + edit.to,
      insert: edit.insert,
    }))
  })
  const packages = [
    ...new Set(results.flatMap(({ result }) => result.packages)),
  ]
  view.dispatch({
    changes: [
      ...preambleChanges(state.doc.toString(), {
        packages: packages.map(name => ({
          name,
          alternatives: LOADED_BY[name],
        })),
      }),
      ...changes,
    ],
    effects: setTrackedRange.of(null),
    annotations: isolateHistory.of('full'),
    scrollIntoView: true,
    userEvent: 'input.equation-tools',
  })
  return true
}

/** Packages that load another one */
export const LOADED_BY: Record<string, string[]> = {
  amsmath: ['mathtools', 'empheq', 'physics'],
}
