import { EditorState } from '@codemirror/state'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import { findFormulas } from '../../frontend/js/find-formulas'
import { analyse, layoutsFor, stylesFor } from '../../frontend/js/layouts'
import {
  bestLayout,
  Choices,
  correct,
  firstChoices,
  inlineSigns,
  lookAt,
  replacementFor,
  tidy,
} from '../../frontend/js/tidy'

/** The state of a document with the cursor at ¦, or what is between two of them selected */
export function stateOf(marked: string, extensions: any[] = []) {
  const [first, second, third] = marked.split('¦')
  return EditorState.create({
    doc: marked.replaceAll('¦', ''),
    selection:
      third === undefined
        ? { anchor: second === undefined ? 0 : first.length }
        : { anchor: first.length, head: first.length + second.length },
    extensions: [LaTeXLanguage, ...extensions],
  })
}

export const find = (marked: string) => findFormulas(stateOf(marked))
export const inDocument = (body: string, preamble = '') =>
  `\\documentclass{article}\n${preamble}\\begin{document}\n${body}\n\\end{document}\n`

/** About as wide as in the PDF, without MathJax: six points for each sign */
export const roughWidth = (latex: string) =>
  latex.replace(/\\[a-zA-Z]+/g, 'M').replace(/[{}\s^_]/g, '').length * 6

/** The result of the dialog for the formula at the ¦, and the new document */
export function tidyAt(
  marked: string,
  wanted: Partial<Choices> = {},
  line = 345
) {
  const doc = marked.replaceAll('¦', '')
  const [formula] = find(marked)
  const found = lookAt(formula)
  const sure = found.slips.flatMap(({ sure }, index) => (sure ? [index] : []))
  const analysis = analyse(formula, correct(found, wanted.slips ?? sure), {
    line,
    size: 10,
  })
  const choices: Choices = {
    ...firstChoices(found, analysis),
    layout: bestLayout(analysis, roughWidth),
    ...wanted,
  }
  const result = tidy(found, analysis, choices, roughWidth, inlineSigns(doc))
  const change =
    result && replacementFor(formula, result, doc.slice(formula.to))
  return {
    found,
    analysis,
    choices,
    result,
    layouts: Object.fromEntries(
      layoutsFor(analysis, roughWidth).map(({ id, reason }) => [id, reason])
    ),
    styles: Object.fromEntries(
      stylesFor(analysis).map(({ id, reason }) => [id, reason])
    ),
    text: change
      ? doc.slice(0, change.from) + change.insert + doc.slice(change.to)
      : doc,
  }
}
