// Where the code of a finished picture goes in the document
import {
  blockInsertion,
  TextChange,
} from '../../../insert-plot/frontend/js/block-insertion'
import { preambleChanges } from '../../../editor-toolbox/frontend/js/preamble-needs'
import {
  lineChanges,
  narrowChanges,
} from '../../../page-setup/frontend/js/preamble'
import { indentLike } from '../../../circuit-maker/frontend/js/circuit-code'
import { neededPackageChanges } from '@/features/source-editor/utils/needed-packages'
import { neededLibraries } from './tikz-code'
import { findAgain, findPicture, FoundPicture } from './read-code'

// packages that load TikZ
const TIKZ = ['pgfplots', 'tikz-cd', 'circuitikz', 'pgfgantt']

/**
 * The changes that put `code` in the document: instead of the picture that was
 * opened, when it is still there as it was, or else on lines of its own at the
 * cursor. A new picture never goes inside another one.
 */
export function pictureInsertion(
  doc: string,
  cursor: number,
  code: string,
  opened: FoundPicture | null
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
  const withTikz = apply(
    doc,
    preambleChanges(doc, {
      packages: [{ name: 'tikz', alternatives: TIKZ }],
      tikzLibraries: neededLibraries(code),
    })
  )
  const preamble = narrowChanges(
    doc,
    lineChanges(doc, apply(withTikz, neededPackageChanges(withTikz, code)))
  )
  const place = opened?.items ? findAgain(doc, opened) : null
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
  const around = findPicture(doc, cursor)
  return blockInsertion(doc, around ? around.to : cursor, code, preamble, true)
}
