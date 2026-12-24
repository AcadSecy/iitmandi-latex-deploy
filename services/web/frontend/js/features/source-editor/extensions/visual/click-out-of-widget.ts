import { EditorView } from '@codemirror/view'

/**
 * The input of an open table cell writes its text to the document when it
 * loses the focus. A click elsewhere in the text takes the focus away while the
 * editor is already working out what was clicked, so the document changes in
 * the middle of it. The editor then selected everything from the click to some
 * other place, and the next letter typed replaced all of it.
 *
 * This lets the cell write its text before the editor looks at the click.
 */
export const clickOutOfWidget = EditorView.domEventObservers({
  mousedown(event, view) {
    const focused = view.root.activeElement
    if (
      focused instanceof HTMLElement &&
      focused !== view.contentDOM &&
      view.contentDOM.contains(focused)
    ) {
      focused.blur()
    }
  },
})
