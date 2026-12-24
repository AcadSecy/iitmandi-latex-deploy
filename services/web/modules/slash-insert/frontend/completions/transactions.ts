import { Completion, pickedCompletion } from '@codemirror/autocomplete'
import { isolateHistory } from '@codemirror/commands'
import {
  ChangeSet,
  EditorState,
  StateEffect,
  Transaction,
  TransactionSpec,
} from '@codemirror/state'
import { EditorView, ViewPlugin, ViewUpdate } from '@codemirror/view'
import { isVisual } from '@/features/source-editor/extensions/visual/visual'

export type InsertionTarget = {
  state: EditorState
  dispatch(
    first: Transaction | TransactionSpec,
    ...rest: TransactionSpec[]
  ): void
}
export type ModalInsertion = {
  (insert: (target: InsertionTarget) => void): void
  cancel(): void
}

// While a modal is open, collects what other people change in the document. Any
// other change, such as an undo, makes the modal stale.
const isOwnEdit = (transaction: Transaction) =>
  transaction.docChanged && !transaction.annotation(Transaction.remote)

class ModalTracker {
  alive = true
  open = new Map<ModalInsertion, ChangeSet>()

  update(update: ViewUpdate) {
    if (!update.docChanged) return
    if (update.transactions.some(isOwnEdit)) {
      this.open.clear()
      return
    }
    for (const [modal, changes] of this.open) {
      this.open.set(modal, changes.compose(update.changes))
    }
  }

  destroy() {
    this.alive = false
  }
}

const modalTracker = ViewPlugin.fromClass(ModalTracker)

// Run an existing command against the state with the query removed, then
// dispatch its composed changes, snippet effects and selection just once.
export function replaceQuery(
  view: EditorView,
  completion: Completion,
  from: number,
  to: number,
  command?: (view: EditorView) => unknown,
  modal = false
) {
  const removal = view.state.update({
    changes: { from, to },
    selection: { anchor: from },
  })
  let insertion = removal.state.update({})
  const target = {
    state: removal.state,
    dispatch(first: Transaction | TransactionSpec, ...rest: TransactionSpec[]) {
      insertion =
        first instanceof Transaction
          ? first
          : removal.state.update(first, ...rest)
    },
  } as EditorView
  command?.(target)
  const transaction = view.state.update({
    changes: removal.changes.compose(insertion.changes),
    selection: insertion.newSelection,
    effects: insertion.effects,
    scrollIntoView: insertion.scrollIntoView,
    annotations: [
      pickedCompletion.of(completion),
      isolateHistory.of(modal ? 'before' : 'full'),
    ],
    userEvent: 'input.complete',
  })
  view.dispatch(transaction)
  return transaction
}

// A modal confirms the same input event even when the user takes longer than
// the normal history delay. Keep its event time and isolate it after confirmation.
// What other people type in the meantime moves the insertion to its new place.
// Reject stale targets so sharing/mode changes cannot apply a modal where it was
// not meant to go, or overwrite a new editor selection.
// Without an `opening` transaction, the insertion is an undo step of its own.
export function modalInsertion(
  view: EditorView,
  opening?: Transaction,
  canApply?: (others: ChangeSet, current: EditorState) => boolean
): ModalInsertion {
  if (!view.plugin(modalTracker)) {
    view.dispatch({ effects: StateEffect.appendConfig.of(modalTracker) })
  }
  const tracker = view.plugin(modalTracker)!
  const snapshot = view.state
  const time = opening?.annotation(Transaction.time)
  let used = false
  const apply: ModalInsertion = insert => {
    const others = tracker.open.get(apply)
    if (
      used ||
      !others ||
      !tracker.alive ||
      view.state.readOnly ||
      (opening && isVisual(view)) ||
      view.composing ||
      view.compositionStarted ||
      !view.state.selection.eq(snapshot.selection.map(others)) ||
      (canApply && !canApply(others, view.state))
    ) {
      return
    }
    used = true
    tracker.open.delete(apply)
    insert({
      state: snapshot,
      dispatch(
        first: Transaction | TransactionSpec,
        ...rest: TransactionSpec[]
      ) {
        const transaction =
          first instanceof Transaction ? first : snapshot.update(first, ...rest)
        const completion = transaction.annotation(pickedCompletion)
        const othersAfter = others.map(transaction.changes, true)
        view.dispatch({
          changes: transaction.changes.map(others),
          selection: transaction.newSelection.map(othersAfter),
          effects: StateEffect.mapEffects(transaction.effects, othersAfter),
          scrollIntoView: transaction.scrollIntoView,
          annotations: [
            ...(completion ? [pickedCompletion.of(completion)] : []),
            ...(time === undefined ? [] : [Transaction.time.of(time)]),
            isolateHistory.of(opening ? 'after' : 'full'),
          ],
        })
      },
    })
  }
  apply.cancel = () => {
    if (used || !tracker.alive) return
    used = true
    tracker.open.delete(apply)
    if (opening) view.dispatch({ annotations: isolateHistory.of('after') })
  }
  tracker.open.set(apply, ChangeSet.empty(snapshot.doc.length))
  return apply
}
