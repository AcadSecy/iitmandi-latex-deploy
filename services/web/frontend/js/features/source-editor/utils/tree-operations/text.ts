import { syntaxTree } from '@codemirror/language'
import { Line } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { SyntaxNodeRef } from '@lezer/common'
import OError from '@overleaf/o-error'
import { noSpellCheckProp } from '@/features/source-editor/utils/node-props'
import {
  findProseInSettings,
  isSettingsArgument,
} from '@/features/source-editor/extensions/spelling/latex-settings'

/* A convenient wrapper around 'Normal' tokens */
export class NormalTextSpan {
  public from: number
  public to: number
  public lineNumber: number
  public text: string
  public node: SyntaxNodeRef

  constructor(options: {
    from: number
    to: number
    lineNumber: number
    text: string
    node: SyntaxNodeRef
  }) {
    const { from, to, lineNumber, text, node } = options
    if (
      text == null ||
      from == null ||
      to == null ||
      lineNumber == null ||
      node == null
    ) {
      throw new OError('TreeQuery: invalid NormalTextSpan').withInfo({
        options,
      })
    }
    this.from = from
    this.to = to
    this.text = text
    this.node = node
    this.lineNumber = lineNumber
  }
}

export const getNormalTextSpansFromLine = (
  view: EditorView,
  line: Line
): Array<NormalTextSpan> => {
  const lineNumber = line.number
  const lineStart = line.from
  const lineEnd = line.to
  const tree = syntaxTree(view.state)
  const normalTextSpans: Array<NormalTextSpan> = []
  // where the settings argument around the current node ends
  let settingsEnd = -1
  const addSpan = (from: number, to: number, node: SyntaxNodeRef) => {
    normalTextSpans.push(
      new NormalTextSpan({
        from,
        to,
        text: view.state.doc.sliceString(from, to),
        lineNumber,
        node,
      })
    )
  }
  tree?.iterate({
    from: lineStart,
    to: lineEnd,
    enter: (node: SyntaxNodeRef) => {
      if (
        node.type.prop(noSpellCheckProp)?.some(context => {
          return node.matchContext(context)
        })
      ) {
        return false
      }
      if (node.type.name === 'Normal') {
        if (node.from < settingsEnd) {
          for (const { from, to } of findProseInSettings(view.state, node)) {
            addSpan(from, to, node)
          }
        } else {
          addSpan(node.from, node.to, node)
        }
        return false
      }
      if (node.from >= settingsEnd && isSettingsArgument(view.state, node)) {
        settingsEnd = node.to
      }
      return true
    },
  })
  return normalTextSpans
}
