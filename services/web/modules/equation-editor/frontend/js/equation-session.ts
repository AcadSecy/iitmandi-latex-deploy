import { isolateHistory } from '@codemirror/commands'
import { EditorView } from '@codemirror/view'
import { neededPackageChanges } from '@/features/source-editor/utils/needed-packages'
import type { ModalInsertion } from '../../../slash-insert/frontend/completions/transactions'
import {
  equationChange,
  EquationTarget,
  findEquationTarget,
  MathStyle,
} from './equation-target'
import {
  currentTrackedRange,
  setTrackedRange,
  trackRange,
} from './tracked-range'

export type EquationSession = {
  target: EquationTarget
  /** From the slash menu: applies the result in the query's undo step */
  insert?: ModalInsertion
}

/** Start editing at the main selection; null when the file is read-only */
export function startEquationSession(
  view: EditorView,
  insert?: ModalInsertion
): EquationSession | null {
  if (view.state.readOnly) {
    insert?.cancel()
    return null
  }
  const target = findEquationTarget(view.state)
  // The slash menu's insertion checks by itself that nothing changed
  if (!insert) trackRange(view, { from: target.from, to: target.to })
  return { target, insert }
}

/**
 * Write the equation and load the packages it needs, undone in one step.
 * Returns false, writing nothing, when the file became read-only or the target
 * was edited while the dialog was open.
 */
export function applyEquation(
  view: EditorView,
  session: EquationSession,
  latex: string,
  style: MathStyle
) {
  const change = equationChange(session.target, latex, style)
  if (session.insert) {
    let applied = false
    session.insert(target => {
      applied = true
      target.dispatch(
        {
          changes: { from: change.from, to: change.to, insert: change.insert },
          selection: { anchor: change.cursor },
          scrollIntoView: true,
        },
        {
          changes: neededPackageChanges(
            target.state.doc.toString(),
            latex,
            view.state.doc.toString()
          ),
        }
      )
    })
    return applied
  }
  const range = currentTrackedRange(view)
  if (!range || view.state.readOnly) return false
  // Edits elsewhere moved the target as a whole
  const shift = range.from - session.target.from
  view.dispatch(
    {
      changes: {
        from: change.from + shift,
        to: change.to + shift,
        insert: change.insert,
      },
      selection: { anchor: change.cursor + shift },
      effects: setTrackedRange.of(null),
      annotations: isolateHistory.of('full'),
      scrollIntoView: true,
      userEvent: 'input.equation-editor',
    },
    { changes: neededPackageChanges(view.state.doc.toString(), latex) }
  )
  return true
}

/** Close without writing */
export function endEquationSession(view: EditorView, session: EquationSession) {
  if (session.insert) {
    session.insert.cancel()
  } else {
    trackRange(view, null)
  }
}
