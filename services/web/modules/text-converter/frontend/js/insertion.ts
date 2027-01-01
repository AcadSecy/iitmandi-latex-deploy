import {
  ensurePackage,
  hasPackage,
  lineChanges,
  maskComments,
  TextChange,
} from '../../../page-setup/frontend/js/preamble'
import {
  PreambleNeeds,
  preambleChanges,
} from '../../../editor-toolbox/frontend/js/preamble-needs'
import { hindiSetupChanges } from '../../../hindi-typing/frontend/js/hindi-setup'
import { blockInsertion } from '../../../insert-plot/frontend/js/block-insertion'

const apply = (text: string, changes: TextChange[]) =>
  [...changes]
    .sort((a, b) => b.from - a.from)
    .reduce(
      (result, { from, to, insert }) =>
        result.slice(0, from) + insert + result.slice(to),
      text
    )

/** Loads the packages, and a Hindi font on request, in a main file */
export function preambleFor(
  doc: string,
  needs: PreambleNeeds,
  withHindi: boolean
): TextChange[] {
  let text = doc
  // cleveref stops when hyperref or amsmath come after it
  const line = hasPackage(text, ['cleveref'])
    ? /^[^\S\n]*\\usepackage\s*(?:\[[^\]]*\])?\s*\{[^{}]*\bcleveref\b[^{}]*\}/m.exec(
        maskComments(text)
      )
    : null
  if (line) {
    const missing = (needs.packages ?? []).filter(
      ({ name, alternatives }) =>
        ensurePackage(text, name, alternatives) !== text
    )
    text =
      text.slice(0, line.index) +
      missing.map(({ name }) => `\\usepackage{${name}}\n`).join('') +
      text.slice(line.index)
  } else {
    text = apply(text, preambleChanges(text, needs))
  }
  if (withHindi) text = apply(text, hindiSetupChanges(text))
  return lineChanges(doc, text)
}

/** The packages that a preamble does not load yet */
export const missingPackages = (preamble: string, needs: PreambleNeeds) =>
  (needs.packages ?? [])
    .filter(
      ({ name, alternatives = [] }) =>
        !hasPackage(`${preamble}\n\\begin{document}`, [name, ...alternatives])
    )
    .map(({ name }) => name)

/** The whole change that puts the result at the cursor */
export function resultInsertion(
  doc: string,
  cursor: number,
  latex: string,
  needs: PreambleNeeds,
  withHindi: boolean
) {
  return blockInsertion(
    doc,
    cursor,
    latex,
    preambleFor(doc, needs, withHindi),
    true
  )
}
