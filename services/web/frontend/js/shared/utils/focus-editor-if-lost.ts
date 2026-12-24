/**
 * Whether focus was lost and may return to the editor: nothing else has focus,
 * no dialog is open, and the user is not on a phone (where focusing would open
 * the keyboard).
 */
export function shouldFocusEditor() {
  if (document.activeElement && document.activeElement !== document.body) {
    return false
  }
  if (
    document.querySelector('[role="dialog"][aria-modal="true"], .modal.show')
  ) {
    return false
  }
  if (window.matchMedia?.('(pointer: coarse)').matches) {
    return false
  }
  return true
}

/**
 * Puts the focus in the text of the editor when nothing has it, so that typing
 * goes on after a dialog that was opened from a menu: the menu is gone by the
 * time the dialog closes. Not on a phone, where it would open the keyboard.
 */
export function focusEditorIfLost() {
  if (!shouldFocusEditor()) {
    return
  }
  document
    .querySelector<HTMLElement>('.cm-content')
    ?.focus({ preventScroll: true })
}
