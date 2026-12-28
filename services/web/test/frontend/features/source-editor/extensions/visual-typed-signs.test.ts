import { expect } from 'chai'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { history, undo } from '@codemirror/commands'
import { ensureSyntaxTree } from '@codemirror/language'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import { typedSigns } from '@/features/source-editor/extensions/visual/typed-signs'

const open = (marked: string) => {
  const anchor = marked.indexOf('|')
  const view = new EditorView({
    state: EditorState.create({
      doc: marked.replace('|', ''),
      selection: { anchor },
      extensions: [LaTeXLanguage, history(), typedSigns],
    }),
  })
  ensureSyntaxTree(view.state, view.state.doc.length, 5000)
  return view
}

// What typing does: the first handler that answers wins, else the plain text
const type = (view: EditorView, text: string) => {
  for (const sign of text) {
    const { from, to } = view.state.selection.main
    const insert = () =>
      view.state.update({
        changes: { from, to, insert: sign },
        selection: { anchor: from + 1 },
        userEvent: 'input.type',
      })
    const handled = view.state
      .facet(EditorView.inputHandler)
      .some(handler => handler(view, from, to, sign, insert))
    if (!handled) view.dispatch(insert())
  }
}

const show = (view: EditorView) => {
  const { head } = view.state.selection.main
  return `${view.state.sliceDoc(0, head)}|${view.state.sliceDoc(head)}`
}

const typed = (marked: string, text: string) => {
  const view = open(marked)
  type(view, text)
  const result = show(view)
  view.destroy()
  return result
}

const doc = (body: string, preamble = '') =>
  `\\documentclass{article}\n${preamble}\\begin{document}\n${body}\n\\end{document}\n`

describe('Signs typed in the Visual editor', function () {
  it('prints the signs of an ordinary sentence', function () {
    expect(typed(doc('Done: |.'), '50% of Q & A, #1, a_b')).to.equal(
      doc('Done: 50\\% of Q \\& A, \\#1, a\\_b|.')
    )
  })

  it('does so in headings, bold text, lists, quotes and theorems', function () {
    for (const [before, after] of [
      ['\\section{Q |}', '\\section{Q \\&|}'],
      ['\\textbf{Q |}', '\\textbf{Q \\&|}'],
      ['a \\textbf{Q}|', 'a \\textbf{Q}\\&|'],
      ['\\caption{Q |}', '\\caption{Q \\&|}'],
      [
        '\\begin{itemize}\n\\item Q |\n\\end{itemize}',
        '\\begin{itemize}\n\\item Q \\&|\n\\end{itemize}',
      ],
      [
        '\\begin{quote}\nQ |\n\\end{quote}',
        '\\begin{quote}\nQ \\&|\n\\end{quote}',
      ],
      [
        '\\begin{theorem}\nQ |\n\\end{theorem}',
        '\\begin{theorem}\nQ \\&|\n\\end{theorem}',
      ],
    ]) {
      expect(typed(doc(before), '&')).to.equal(doc(after))
    }
  })

  it('works in a chapter that is a file of its own', function () {
    expect(typed('\\chapter{One}\nRose by 5|\n', '%')).to.equal(
      '\\chapter{One}\nRose by 5\\%|\n'
    )
  })

  it('leaves the sign alone where LaTeX needs it', function () {
    for (const [body, sign] of [
      ['$a|$', '_'],
      ['\\[ a| \\]', '_'],
      ['\\begin{align}\na |= b\n\\end{align}', '&'],
      ['\\begin{equation}\na|\n\\end{equation}', '_'],
      ['\\begin{tabular}{ll}\na | b\n\\end{tabular}', '&'],
      ['\\begin{tabularx}{5cm}{ll}\na | b\n\\end{tabularx}', '&'],
      ['\\begin{tblr}{ll}\na | b\n\\end{tblr}', '&'],
      ['\\begin{longtable}{ll}\na | b\n\\end{longtable}', '&'],
      ['\\begin{verbatim}\na |\n\\end{verbatim}', '%'],
      ['\\begin{lstlisting}\na |\n\\end{lstlisting}', '#'],
      ['\\includegraphics{my|}', '_'],
      ['\\label{fig:my|}', '_'],
      ['See \\ref{fig:my|}', '_'],
      ['See \\cite{rao|}', '_'],
      ['\\url{https://a.b/c|}', '%'],
      ['\\url{https://a.b/c|}', '_'],
      ['\\href{https://a.b/c|}{x}', '#'],
      ['\\input{my|}', '_'],
      ['\\mycommand{my|}', '_'],
      ['% a comment |', '%'],
      ['|', '%'],
      ['  |', '%'],
      ['Done 50\\|', '%'],
    ]) {
      expect(typed(doc(body), sign), body).to.equal(
        doc(body.replace('|', `${sign}|`))
      )
    }
    expect(typed(doc('x', '\\newcommand{\\a}[1]{b |}\n'), '#')).to.equal(
      doc('x', '\\newcommand{\\a}[1]{b #|}\n')
    )
    expect(typed(doc('x', '\\usepackage{a}|\n'), '%')).to.equal(
      doc('x', '\\usepackage{a}%|\n')
    )
  })

  it('gives the bare sign back with one Undo', function () {
    const view = open(doc('Text|'))
    type(view, '%')
    expect(show(view)).to.equal(doc('Text\\%|'))
    undo(view)
    expect(show(view)).to.equal(doc('Text%|'))
    view.destroy()
  })
})
