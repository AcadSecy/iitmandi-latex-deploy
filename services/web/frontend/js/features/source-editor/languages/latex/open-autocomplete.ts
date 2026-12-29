import { Command, EditorView } from '@codemirror/view'
import { CompletionContext, startCompletion } from '@codemirror/autocomplete'
import { Transaction } from '@codemirror/state'
import { isInEmptyArgumentNodeForAutocomplete } from '../../utils/tree-query'
import { openContextMenuAnnotation } from '../../extensions/context-menu'

// The views where the suggestions were last started below, and not by the person
const startedInBraces = new WeakSet<EditorView>()

/** Start autocompletion because the person asked for it, as with Ctrl-Space */
export const startCompletionOnRequest: Command = view => {
  startedInBraces.delete(view)
  return startCompletion(view)
}

/**
 * Whether a query was asked for by the person. A start in an empty pair of braces
 * counts as explicit too, and somebody who types on quickly has left the braces
 * by the time the query is made.
 */
export const isRequestedByUser = (context: CompletionContext) =>
  context.explicit && !(context.view && startedInBraces.has(context.view))

// start autocompletion when the cursor enters an empty pair of braces
// but skip updates caused by context menu open or remote transactions
export const openAutocomplete = () => {
  return EditorView.updateListener.of(update => {
    if (update.selectionSet || update.docChanged) {
      if (
        !update.transactions.some(
          tr =>
            tr.annotation(Transaction.remote) ||
            tr.annotation(openContextMenuAnnotation)
        )
      ) {
        if (isInEmptyArgumentNodeForAutocomplete(update.state)) {
          startedInBraces.add(update.view)
          startCompletion(update.view)
        }
      }
    }
  })
}
