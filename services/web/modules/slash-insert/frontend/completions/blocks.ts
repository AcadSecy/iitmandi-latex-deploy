import { snippet } from '@codemirror/autocomplete'
import { EditorView } from '@codemirror/view'

// Snippet templates for the blank line left after removing a slash query.
// Fields are visited with Tab in order (numbered fields first); the trailing
// `${}` leaves the cursor after the block. Leading tabs become the indent unit.
// None of these needs a package: lists, equation, footnote and verbatim are
// all defined by the LaTeX kernel and the standard classes.
export const blockTemplates = {
  section: '\\section{${}}${}',
  subsection: '\\subsection{${}}${}',
  itemize: '\\begin{itemize}\n\t\\item ${}\n\\end{itemize}${}',
  enumerate: '\\begin{enumerate}\n\t\\item ${}\n\\end{enumerate}${}',
  equation:
    '\\begin{equation}\n\t${1}\n\t\\label{${2:eq:placeholder}}\n\\end{equation}${}',
  // Verbatim content is literal, so it is not indented.
  verbatim: '\\begin{verbatim}\n${}\n\\end{verbatim}${}',
  footnote: '\\footnote{${}}${}',
}

export const insertSnippet =
  (template: string, from?: (view: EditorView) => number) =>
  (view: EditorView) => {
    const pos = view.state.selection.main.head
    snippet(template)(view, { label: template }, from?.(view) ?? pos, pos)
  }

// An unescaped % starts a comment (\% is a literal percent sign).
const commentPattern = /(?:^|[^\\])(?:\\\\)*%/

// A line holding nothing but one command and its arguments, such as
// \begin{itemize}, \section{Introduction} or \label{sec:intro}
const commandOnlyPattern = /^\\[a-zA-Z@]+\*?(?:\[[^\]]*\])?(?:\{[^{}]*\})*$/

// A footnote on its own line would follow the newline, which TeX reads as a
// space before the footnote mark. Attach it to the end of a preceding text
// line instead, unless that line is blank, ends in a comment, or is a
// command alone (a footnote after \begin{itemize} would not compile).
export const insertFootnote = insertSnippet(blockTemplates.footnote, view => {
  const { doc, selection } = view.state
  const pos = selection.main.head
  const line = doc.lineAt(pos)
  if (line.number === 1 || line.length > 0) return pos
  const previous = doc.line(line.number - 1)
  const text = previous.text.trimEnd()
  if (
    !text.trim() ||
    commentPattern.test(text) ||
    commandOnlyPattern.test(text.trim())
  ) {
    return pos
  }
  return previous.from + text.length
})

export const insertText = (text: string) => (view: EditorView) => {
  const pos = view.state.selection.main.head
  view.dispatch({
    changes: { from: pos, insert: text },
    selection: { anchor: pos + text.length },
  })
}
