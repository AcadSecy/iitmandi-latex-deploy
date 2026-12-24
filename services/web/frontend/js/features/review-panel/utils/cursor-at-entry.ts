import { EditorSelection, EditorState } from '@codemirror/state'

/**
 * The cursor at the position of a review panel entry. The panel is updated a
 * moment after the text changes, so the text can be shorter than the position
 * of the entry.
 */
export const cursorAtEntry = (state: EditorState, position: number) =>
  EditorSelection.cursor(Math.min(position, state.doc.length))
