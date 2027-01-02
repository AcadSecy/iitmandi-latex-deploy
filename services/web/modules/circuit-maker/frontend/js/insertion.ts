// Where the code of a finished circuit goes in the document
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
import { neededPackageChanges } from '@/features/source-editor/utils/needed-packages'
import {
  findAgain,
  findCircuit,
  FoundCircuit,
  indentLike,
} from './circuit-code'

const NEEDS: PreambleNeeds = { packages: [{ name: 'circuitikz' }] }

/**
 * The changes that put `code` in the document: instead of the circuit that was
 * opened, when it is still there as it was, or else on lines of its own at the
 * cursor. A new circuit never goes inside another picture.
 */
export function circuitInsertion(
  doc: string,
  cursor: number,
  code: string,
  opened: FoundCircuit | null
): { changes: TextChange[]; cursor: number } {
  // one after the other: both may change the same line
  const apply = (text: string, changes: TextChange[]) =>
    [...changes]
      .sort((a, b) => b.from - a.from)
      .reduce(
        (text, { from, to, insert }) =>
          text.slice(0, from) + insert + text.slice(to),
        text
      )
  const withTikz = apply(doc, preambleChanges(doc, NEEDS))
  const preamble = narrowChanges(
    doc,
    lineChanges(doc, apply(withTikz, neededPackageChanges(withTikz, code)))
  )
  const place = opened?.circuit ? findAgain(doc, opened) : null
  if (place) {
    const insert = indentLike(doc, place.from, code)
    const shift = preamble.reduce(
      (total, { from, to, insert }) =>
        to <= place.from ? total + insert.length - (to - from) : total,
      0
    )
    return {
      changes: [...preamble, { ...place, insert }],
      cursor: place.from + shift + insert.length,
    }
  }
  const around = findCircuit(doc, cursor)
  return blockInsertion(doc, around ? around.to : cursor, code, preamble, true)
}
