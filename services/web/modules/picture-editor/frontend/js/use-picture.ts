// Puts the new picture in the text, as one change that one undo takes back
import { isolateHistory } from '@codemirror/commands'
import { EditorView } from '@codemirror/view'
import {
  currentTrackedRange,
  setTrackedRange,
  trackRange,
} from '../../../equation-editor/frontend/js/tracked-range'
import { preambleChanges } from '../../../editor-toolbox/frontend/js/preamble-needs'
import { blockInsertion } from '../../../insert-plot/frontend/js/block-insertion'
import { Change, IncludeTarget, renamedInclude } from './include-target'

/** Follows the command while others type elsewhere in the file */
export const followInclude = (view: EditorView, target: IncludeTarget | null) =>
  trackRange(view, target && { from: target.from, to: target.to })

/**
 * Names the new picture in the command that was there when the dialog opened.
 * Returns false, and writes nothing, when it is no longer there as it was.
 */
export function replaceInclude(
  view: EditorView,
  target: IncludeTarget,
  fileName: string,
  change: Change
) {
  const range = currentTrackedRange(view)
  if (
    !range ||
    view.state.readOnly ||
    view.state.sliceDoc(range.from, range.to) !== target.text
  ) {
    return false
  }
  const { text } = renamedInclude(target, fileName, change)
  view.dispatch({
    changes: { ...range, insert: text },
    selection: { anchor: range.from + text.length },
    effects: setTrackedRange.of(null),
    annotations: isolateHistory.of('full'),
    scrollIntoView: true,
    userEvent: 'input.picture-editor',
  })
  return true
}

/** Writes a new figure at the cursor */
export function insertFigure(view: EditorView, path: string) {
  if (view.state.readOnly) return false
  const doc = view.state.doc.toString()
  const label = path
    .slice(path.lastIndexOf('/') + 1)
    .replace(/\.[^.]*$/, '')
    .replace(/[^A-Za-z0-9-]+/g, '-')
  const code = [
    '\\begin{figure}[htbp]',
    '    \\centering',
    `    \\includegraphics[width=0.8\\linewidth]{${path}}`,
    '    \\caption{}',
    `    \\label{fig:${label}}`,
    '\\end{figure}',
  ].join('\n')
  const { changes, cursor } = blockInsertion(
    doc,
    view.state.selection.main.to,
    code,
    preambleChanges(doc, { packages: [{ name: 'graphicx' }] }),
    true
  )
  const caption = '\\caption{'
  const anchor = cursor - code.length + code.indexOf(caption) + caption.length
  view.dispatch({
    changes,
    selection: { anchor },
    effects: EditorView.scrollIntoView(anchor, { y: 'center' }),
    annotations: isolateHistory.of('full'),
    userEvent: 'input.picture-editor',
  })
  return true
}
