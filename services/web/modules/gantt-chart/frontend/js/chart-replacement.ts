import {
  PreambleNeeds,
  preambleChanges,
} from '../../../editor-toolbox/frontend/js/preamble-needs'
import type { TextChange } from '../../../page-setup/frontend/js/preamble'

/**
 * The changes that write `code` in place of a block, with its indentation,
 * and where the cursor goes: to the end of the new block.
 */
export function chartReplacement(
  doc: string,
  block: { from: number; to: number },
  code: string,
  needs: PreambleNeeds
): { changes: TextChange[]; cursor: number } {
  const before = preambleChanges(doc, needs)
  const shift = before.reduce(
    (total, { from, to, insert }) =>
      to <= block.from ? total + insert.length - (to - from) : total,
    0
  )
  const lineStart = doc.lastIndexOf('\n', block.from - 1) + 1
  const indent = /^[ \t]*$/.exec(doc.slice(lineStart, block.from))?.[0] ?? ''
  const insert = code.replace(/\n/g, `\n${indent}`)
  return {
    changes: [...before, { from: block.from, to: block.to, insert }],
    cursor: block.from + shift + insert.length,
  }
}
