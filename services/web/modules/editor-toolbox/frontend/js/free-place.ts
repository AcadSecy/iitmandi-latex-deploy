import { EditorState } from '@codemirror/state'
import { mathAncestorNode } from '@/features/source-editor/utils/tree-operations/math'

/** The position, or the end of the math that it is in */
export function afterMath(state: EditorState, position: number) {
  let node = mathAncestorNode(state, position)
  while (node && node.to > position) {
    position = node.to
    node = mathAncestorNode(state, position)
  }
  return position
}

/** Whether the position is between braces that open and close on its line */
function inBraces(line: string, position: number) {
  const text = line.replace(/\\[^]/g, '  ')
  const open: number[] = []
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{') {
      open.push(i)
    } else if (text[i] === '}') {
      const start = open.pop()
      if (start !== undefined && start < position && position <= i) return true
    }
  }
  return false
}

/**
 * Where a drawing can go: after the math that the position is in, and not in
 * the middle of a heading, a caption or another argument on one line.
 */
export function freePlace(state: EditorState, position: number) {
  const place = afterMath(state, position)
  const line = state.doc.lineAt(place)
  return inBraces(line.text, place - line.from) ? line.to : place
}
