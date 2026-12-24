import { extendRequiredParameter } from './apply'
import { Completions } from './types'
import { metadataState } from '../../../extensions/language'
import { CompletionContext } from '@codemirror/autocomplete'
import { syntaxTree } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { Tree } from '@lezer/common'

const labelsInTree = new WeakMap<Tree, { from: number; to: number }[]>()

/**
 * The labels of the open document as it is now. The labels in the metadata come
 * from the server, a few seconds after they were written.
 */
const labelsInDocument = (state: EditorState, pos: number) => {
  const tree = syntaxTree(state)
  let ranges = labelsInTree.get(tree)
  if (!ranges) {
    const found: { from: number; to: number }[] = []
    ranges = found
    tree.iterate({
      enter(nodeRef) {
        if (
          nodeRef.type.is('NewCommand') ||
          nodeRef.type.is('RenewCommand') ||
          nodeRef.type.is('Def') ||
          nodeRef.type.is('NewEnvironment') ||
          nodeRef.type.is('RenewEnvironment')
        ) {
          return false
        }
        if (nodeRef.type.is('LabelArgument')) {
          const argument = nodeRef.node
            .getChild('ShortTextArgument')
            ?.getChild('ShortArg')
          if (argument) {
            found.push({ from: argument.from, to: argument.to })
          }
          return false
        }
      },
    })
    labelsInTree.set(tree, ranges)
  }
  return ranges
    .filter(
      ({ from, to }) => to <= state.doc.length && (pos < from || pos > to)
    )
    .map(({ from, to }) => state.sliceDoc(from, to).trim())
    .filter(Boolean)
}

/**
 * Labels parsed from docs in the project, for cross-referencing
 */
export function buildLabelCompletions(
  completions: Completions,
  context: CompletionContext
) {
  const metadata = context.state.field(metadataState, false)

  if (!metadata) {
    return
  }

  const labels = new Set([
    ...metadata.labels,
    ...labelsInDocument(context.state, context.pos),
  ])

  for (const label of labels) {
    completions.labels.push({
      type: 'label',
      label,
      extend: extendRequiredParameter,
    })
  }
}
