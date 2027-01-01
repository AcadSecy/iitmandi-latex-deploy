import { EditorState } from '@codemirror/state'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import { adviseFor, Choices, measure, WayId } from '../../frontend/js/fit-ways'
import { applyEdits } from '../../frontend/js/latex-tokens'
import { readPageSize } from '../../frontend/js/page-size'
import { findTableAtCursor } from '../../frontend/js/table-target'

export const ARTICLE = '\\documentclass[a4paper]{article}'

export const document = (body: string, preamble = ARTICLE) =>
  `${preamble}\n\\begin{document}\n${body}\n\\end{document}\n`

/** The state of a document with the cursor at the | */
export function stateOf(marked: string) {
  const cursor = marked.indexOf('¦')
  return EditorState.create({
    doc: marked.replace('¦', ''),
    selection: { anchor: Math.max(0, cursor) },
    extensions: [LaTeXLanguage],
  })
}

export const find = (marked: string) => findTableAtCursor(stateOf(marked))

/** What the tool makes of the table at the ¦ of a document */
export function fit(marked: string, choices: Partial<Choices> = {}) {
  const state = stateOf(marked)
  const found = findTableAtCursor(state)
  if (found.kind !== 'table') throw new Error(JSON.stringify(found))
  const doc = state.doc.toString()
  const measured = measure(found.target.table, readPageSize(doc))
  const advice = adviseFor(measured, {
    wrapped: null,
    headRows: null,
    ...choices,
  })
  const way = (id: WayId) => advice.ways.find(way => way.id === id)!
  const code = (id: WayId) => applyEdits(found.target.table.text, way(id).edits)
  return { advice, code, measured, target: found.target, way }
}

export const NUMBERS = String.raw`\begin{table}[htbp]
  \centering
  \caption{Alloys}
  \label{tab:alloys}
  \begin{ta¦bular}{lcccccccc}
    \toprule
    Alloy & Density & Yield strength & Tensile strength & Elongation & Hardness & Modulus & Melting point & Price \\
    \midrule
    Al 6061 & 2.70 & 276 & 310 & 12 & 95 & 68.9 & 582 & 210 \\
    Ti-6Al-4V & 4.43 & 880 & 950 & 14 & 334 & 113.8 & 1604 & 2400 \\
    \bottomrule
  \end{tabular}
\end{table}`

export const SENTENCES = String.raw`\begin{table}[h]
\caption{Methods \& needs}\label{tab:m}
\centering
\begin{tabular}{|l|l|c|}
\hline
Method & Description & Cost \\ \hline
So¦l gel & A wet chemical route in which a sol is turned into a gel, which is then dried & 120 \\ \hline
Milling & Powders are ground for hours\footnote{Up to 2\% iron.} & 40 \\ \hline
CVD & Gases react on a hot surface % slow & costly
and leave a thin film behind & 900 \\ \hline
\end{tabular}
\end{table}`

export const LONG = String.raw`\begin{table}[H]
  \small
  \centering
  \begin{tabular}{rcc}
    \toprule
    No.\footnote{Of the run.} & Voltage & Current \\
    \midrule
${Array.from({ length: 80 }, (_, i) => `    ${i + 1} & ${i}.5 & ${i * 2} \\\\`).join('\n')}
    \bottomrule
  \end{tabular}
  \caption[Short]{All read¦ings}
  \label{tab:long}
  \footnotesize Source: own work.
\end{table}`
