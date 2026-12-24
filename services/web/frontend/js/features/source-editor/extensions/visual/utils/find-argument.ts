import { EditorView } from '@codemirror/view'
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import { SyntaxNode, SyntaxNodeRef } from '@lezer/common'
import { getEnvironmentArguments } from '../../../utils/tree-operations/environments'

/*
 * The editor keeps the element of a widget while its content is the same, also
 * when the text above it changes. So a position from the time when the element
 * was made may be the wrong one when somebody clicks on it. These functions find
 * the argument in the current document.
 */

// The nth argument of the frame that is displayed by the element
export const findFrameArgument = (
  view: EditorView,
  element: HTMLElement,
  index: number
): SyntaxNode | null => {
  const position = view.posAtDOM(element)
  const tree =
    ensureSyntaxTree(view.state, view.state.doc.lineAt(position).to, 100) ??
    syntaxTree(view.state)

  let node: SyntaxNode | null = tree.resolveInner(position, 1)
  while (node && !node.type.is('BeginEnv')) {
    node = node.parent
  }
  const environment = node?.parent
  if (!environment?.type.is('Environment')) {
    return null
  }
  return getEnvironmentArguments(environment)?.[index] ?? null
}

// The arguments of all \title or \author commands
export const findCommandArguments = (
  view: EditorView,
  type: 'Title' | 'Author'
): SyntaxNode[] => {
  const tree =
    ensureSyntaxTree(view.state, view.state.doc.length, 100) ??
    syntaxTree(view.state)

  const found: SyntaxNode[] = []
  tree.iterate({
    enter(nodeRef: SyntaxNodeRef) {
      if (nodeRef.type.is(type)) {
        const node = nodeRef.node.getChild('TextArgument')
        if (node) {
          found.push(node)
        }
      }
    },
  })
  return found
}
