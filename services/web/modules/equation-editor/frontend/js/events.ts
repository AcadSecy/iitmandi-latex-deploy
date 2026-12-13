import type { ModalInsertion } from '../../../slash-insert/frontend/completions/transactions'

// Opens the equation editor. The slash menu passes `insert`, which applies the
// equation in the same undo step as removing the "/query"; the toolbar, the
// Insert menu and the command palette open it without a detail.
export const OPEN_EQUATION_EDITOR_EVENT = 'equation-editor:open'

export type OpenEquationEditorDetail = { insert?: ModalInsertion }

// Dispatched (cancelable) by the slash menu before it offers its "Equation
// editor" entry. The editor calls preventDefault() when it is mounted and may
// insert in the current file, so the entry never opens nothing.
export const EQUATION_EDITOR_AVAILABLE_EVENT = 'equation-editor:available'

export const openEquationEditor = (detail: OpenEquationEditorDetail = {}) => {
  window.dispatchEvent(new CustomEvent(OPEN_EQUATION_EDITOR_EVENT, { detail }))
}
