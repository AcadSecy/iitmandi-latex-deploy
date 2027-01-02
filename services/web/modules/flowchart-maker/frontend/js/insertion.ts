// Where the code of the dialog goes in the document
import { neededPackageChanges } from '@/features/source-editor/utils/needed-packages'
import {
  blockInsertion,
  TextChange,
} from '../../../insert-plot/frontend/js/block-insertion'
import {
  PreambleNeeds,
  preambleChanges,
} from '../../../editor-toolbox/frontend/js/preamble-needs'
import {
  lineChanges,
  narrowChanges,
} from '../../../page-setup/frontend/js/preamble'
import { findFlowchart } from './read-code'

const applied = (doc: string, changes: TextChange[]) =>
  [...changes]
    .sort((a, b) => b.from - a.from)
    .reduce(
      (text, { from, to, insert }) =>
        text.slice(0, from) + insert + text.slice(to),
      doc
    )

/** What the preamble needs for the drawing and for the math in its labels */
function allPreambleChanges(doc: string, code: string, needs: PreambleNeeds) {
  const withTikz = applied(doc, preambleChanges(doc, needs))
  const complete = applied(withTikz, neededPackageChanges(withTikz, code))
  return narrowChanges(doc, lineChanges(doc, complete))
}

/**
 * The changes that put `code` in the document: in place of the flowchart at
 * the selection when that still reads `original`, otherwise on lines of its
 * own at the cursor, or after the picture that the cursor is in.
 */
export function flowchartInsertion(
  doc: string,
  selection: { from: number; to: number },
  code: string,
  original: string | null,
  needs: PreambleNeeds
): { changes: TextChange[]; cursor: number } {
  const preamble = allPreambleChanges(doc, code, needs)
  const found = findFlowchart(doc, selection)
  if (
    original !== null &&
    found?.status === 'chart' &&
    doc.slice(found.from, found.to) === original
  ) {
    const { from, to, indent } = found
    const insert = code.replace(/\n/g, `\n${indent}`)
    const shift = preamble.reduce(
      (total, change) =>
        change.to <= from
          ? total + change.insert.length - (change.to - change.from)
          : total,
      0
    )
    return {
      changes: [...preamble, { from, to, insert }],
      cursor: from + shift + insert.length,
    }
  }
  return blockInsertion(
    doc,
    found ? found.to : selection.to,
    code,
    preamble,
    true
  )
}
