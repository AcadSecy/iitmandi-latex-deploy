import { EditorState } from '@codemirror/state'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import { findLooksTable } from '../../frontend/js/find-table'
import {
  applyLook,
  Choices,
  choicesFor,
  LookId,
  readLooks,
  reasonFor,
} from '../../frontend/js/looks'
import { packageChanges } from '../../frontend/js/packages'

export const inDocument = (body: string, preamble = '') =>
  `\\documentclass{article}\n${preamble}\\begin{document}\n${body}\n\\end{document}\n`

/** The state of a document with the cursor at the ¦ */
export function stateOf(marked: string, extensions: any[] = []) {
  return EditorState.create({
    doc: marked.replace('¦', ''),
    selection: { anchor: Math.max(0, marked.indexOf('¦')) },
    extensions: [LaTeXLanguage, ...extensions],
  })
}

/** What the dialog writes for the table at the ¦ */
export function look(
  marked: string,
  id: LookId,
  wanted: Partial<Choices> = {}
) {
  const state = stateOf(marked)
  const found = findLooksTable(state)
  if (found.kind !== 'table') throw new Error(JSON.stringify(found))
  const { target } = found
  const reading = readLooks(target)
  const choices = { ...choicesFor(reading, id, wanted), ...wanted }
  const result = applyLook(reading, choices)
  const doc = state.doc.toString()
  let text = doc
  if (result) {
    text = doc.slice(0, target.from) + result.text + doc.slice(target.to)
    const changes = packageChanges(doc, result.packages, result.colours)
    for (const { from, to, insert } of [...changes].reverse()) {
      text = text.slice(0, from) + insert + text.slice(to)
    }
  }
  return {
    reading,
    choices,
    result,
    reason: reasonFor(reading, id, choices.headRows),
    /** The whole document afterwards */
    text,
    table: result?.text ?? '',
  }
}

export const RESULTS = String.raw`\begin{table}[htbp]
  \centering
  \caption{Alloys}
  \label{tab:alloys}
  \begin{ta¦bular}{|l|c|c|}
    \hline
    Alloy & Density & Strength \\ \hline
    Al 6061 & 2.70 & 276 \\ \hline
    Ti-6Al-4V & 4.43 & 880 \\ \hline
    Steel & 7.9 & 1250 \\ \hline
  \end{tabular}
\end{table}`
