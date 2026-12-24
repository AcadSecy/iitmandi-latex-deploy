/**
 * Puts the focus in the text of the editor when nothing has it, so that typing
 * goes on after a dialog that was opened from a menu: the menu is gone by the
 * time the dialog closes. Not on a phone, where it would open the keyboard.
 */
export function focusEditorIfLost() {
  if (document.activeElement && document.activeElement !== document.body) {
    return
  }
  if (window.matchMedia?.('(pointer: coarse)').matches) {
    return
  }
  document
    .querySelector<HTMLElement>('.cm-content')
    ?.focus({ preventScroll: true })
}
