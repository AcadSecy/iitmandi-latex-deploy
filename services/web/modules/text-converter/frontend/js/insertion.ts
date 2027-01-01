import {
  documentBodyStart,
  ensurePackage,
  hasPackage,
  lineChanges,
  maskComments,
  narrowChanges,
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
  const bodyStart = documentBodyStart(text)
  const preamble =
    bodyStart === -1 ? '' : maskComments(text.slice(0, bodyStart))
  const line = hasPackage(text, ['cleveref'])
    ? /^[^\S\n]*\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\])?\s*\{[^{}]*\bcleveref\b[^{}]*\}/m.exec(
        preamble
      )
    : null
  if (line) {
    const libraries = needs.tikzLibraries ?? []
    const packages = [...(needs.packages ?? [])]
    if (libraries.length > 0 && !packages.some(({ name }) => name === 'tikz')) {
      packages.push({
        name: 'tikz',
        alternatives: ['pgfplots', 'tikz-cd', 'circuitikz', 'pgfgantt'],
      })
    }
    const missing = packages.filter(
      ({ name, alternatives }) =>
        ensurePackage(text, name, alternatives) !== text
    )
    text =
      text.slice(0, line.index) +
      missing.map(({ name }) => `\\usepackage{${name}}\n`).join('') +
      text.slice(line.index)
    if (libraries.length > 0) {
      text = apply(text, preambleChanges(text, { tikzLibraries: libraries }))
    }
  } else {
    text = apply(text, preambleChanges(text, needs))
  }
  if (withHindi) text = apply(text, hindiSetupChanges(text))
  return narrowChanges(doc, lineChanges(doc, text))
}

/** The packages that a preamble does not load yet */
export const missingPackages = (preamble: string, needs: PreambleNeeds) =>
  (needs.packages ?? [])
    .filter(
      ({ name, alternatives = [] }) =>
        !hasPackage(`${preamble}\n\\begin{document}`, [name, ...alternatives])
    )
    .map(({ name }) => name)

const blank = (line: string) => line.trim() === ''

/** The whole change that puts the result at the cursor */
export function resultInsertion(
  doc: string,
  cursor: number,
  latex: string,
  needs: PreambleNeeds,
  withHindi: boolean
) {
  const result = blockInsertion(
    doc,
    cursor,
    latex,
    preambleFor(doc, needs, withHindi),
    true
  )
  if (!latex.includes('\n\n')) return result
  // several paragraphs do not run into the ones before and behind them
  const change = result.changes[result.changes.length - 1]
  const lineBefore = doc.slice(0, change.from).split('\n')
  const isInLine = !blank(lineBefore[lineBefore.length - 1])
  const before = lineBefore[lineBefore.length - (isInLine ? 1 : 2)] ?? ''
  const after = doc
    .slice(change.from)
    .replace(/^[^\S\n]*\n/, text => (change.insert.endsWith('\n') ? text : ''))
    .split('\n')[0]
  const isText = (line: string) =>
    !blank(line) &&
    !/^\s*(?:%|\\(?:begin|end|item|chapter|(?:sub)*section)\b)/.test(line)
  const gapBefore = isText(before) && isText(latex) ? '\n' : ''
  const gapAfter = isText(after) ? '\n' : ''
  return {
    changes: [
      ...result.changes.slice(0, -1),
      { ...change, insert: gapBefore + change.insert + gapAfter },
    ],
    cursor: result.cursor + gapBefore.length,
  }
}
