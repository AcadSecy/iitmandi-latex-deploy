import { EditorView } from '@codemirror/view'

/**
 * Puts the cursor back in the text once the dialog that is closing has gone.
 * Until then the dialog takes the focus back, and it would then be lost: what
 * the dialog gives it to is a menu item that is no longer there.
 */
export function focusAfterDialog(view: EditorView) {
  window.setTimeout(() => view.focus())
}
