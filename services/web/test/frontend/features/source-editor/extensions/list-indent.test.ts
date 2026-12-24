import { expect } from 'chai'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { ensureSyntaxTree, indentUnit } from '@codemirror/language'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import {
  indentDecrease,
  indentIncrease,
} from '@/features/source-editor/extensions/toolbar/commands'

const run = (
  doc: string,
  command: typeof indentIncrease,
  from: string,
  to = from
) => {
  const view = new EditorView({
    state: EditorState.create({
      doc,
      selection: {
        anchor: doc.indexOf(from),
        head: from === to ? doc.indexOf(from) : doc.indexOf(to) + to.length,
      },
      extensions: [LaTeXLanguage, indentUnit.of('  ')],
    }),
  })
  ensureSyntaxTree(view.state, doc.length, 5000)
  expect(command(view)).to.equal(true)
  const { state } = view
  view.destroy()
  return {
    doc: state.doc.toString(),
    textAfterCursor: state.sliceDoc(state.selection.main.from).split('\n')[0],
  }
}

const flat = `\\begin{enumerate}
  \\item one
  \\item two
  \\item three
\\end{enumerate}
`

const nested = `\\begin{enumerate}
  \\item one
  \\begin{enumerate}
    \\item two
  \\end{enumerate}
  \\item three
\\end{enumerate}
`

const nestedTwice = `\\begin{enumerate}
  \\item one
  \\begin{enumerate}
    \\item two
    \\item three
  \\end{enumerate}
\\end{enumerate}
`

describe('indenting list items', function () {
  it('puts an item in a nested list, and takes it out again', function () {
    const indented = run(flat, indentIncrease, 'two')
    expect(indented.doc).to.equal(nested)
    expect(indented.textAfterCursor).to.equal('two')
    expect(run(nested, indentDecrease, 'two').doc).to.equal(flat)
  })

  it('goes on with the nested list above, so that its numbers go on', function () {
    expect(run(nested, indentIncrease, 'three').doc).to.equal(nestedTwice)
  })

  it('puts an item in front of its own nested items', function () {
    const doc = `\\begin{enumerate}
  \\item one
  \\item two
  \\begin{enumerate}[label=(\\alph*)]
    \\item three
  \\end{enumerate}
\\end{enumerate}
`
    expect(run(doc, indentIncrease, 'two').doc).to.equal(`\\begin{enumerate}
  \\item one
  \\begin{enumerate}[label=(\\alph*)]
    \\item two
    \\item three
  \\end{enumerate}
\\end{enumerate}
`)
  })

  it('leaves the first item, as a list can not start with a list', function () {
    expect(run(flat, indentIncrease, 'one').doc).to.equal(flat)
    expect(run(flat, indentIncrease, 'one', 'three').doc).to.equal(flat)
  })

  it('moves all selected items', function () {
    const indented = run(flat, indentIncrease, 'two', 'three').doc
    expect(indented).to.equal(nestedTwice)
    expect(run(indented, indentDecrease, 'two', 'three').doc).to.equal(flat)
  })

  it('moves all lines of an item', function () {
    const doc = `\\begin{itemize}
  \\item one
  \\item two
  goes on

  and on
  \\item three
\\end{itemize}
`
    const moved = `\\begin{itemize}
  \\item one
  \\begin{itemize}
    \\item two
    goes on

    and on
  \\end{itemize}
  \\item three
\\end{itemize}
`
    expect(run(doc, indentIncrease, 'two').doc).to.equal(moved)
    expect(run(doc, indentIncrease, 'goes').doc).to.equal(moved)
    expect(run(moved, indentDecrease, 'and on').doc).to.equal(doc)
  })

  it('splits a nested list and keeps its options', function () {
    const doc = `\\begin{itemize}
  \\item one
  \\begin{enumerate}[label=(\\alph*)]
    \\item two
    \\item three
    \\item four
  \\end{enumerate}
\\end{itemize}
`
    expect(run(doc, indentDecrease, 'three').doc).to.equal(`\\begin{itemize}
  \\item one
  \\begin{enumerate}[label=(\\alph*)]
    \\item two
  \\end{enumerate}
  \\item three
  \\begin{enumerate}[label=(\\alph*)]
    \\item four
  \\end{enumerate}
\\end{itemize}
`)
  })

  it('takes the nested items of an item with it', function () {
    const doc = `\\begin{itemize}
  \\item one
  \\begin{itemize}
    \\item two
    \\begin{itemize}
      \\item three
    \\end{itemize}
  \\end{itemize}
\\end{itemize}
`
    expect(run(doc, indentDecrease, 'two').doc).to.equal(`\\begin{itemize}
  \\item one
  \\item two
  \\begin{itemize}
    \\item three
  \\end{itemize}
\\end{itemize}
`)
  })

  it('uses the list environment name when text with braces precedes \\begin', function () {
    const doc = `\\textbf{List:} \\begin{enumerate}
  \\item one
  \\item two
\\end{enumerate}
`
    expect(run(doc, indentIncrease, 'two').doc).to
      .equal(`\\textbf{List:} \\begin{enumerate}
  \\item one
  \\begin{enumerate}
    \\item two
  \\end{enumerate}
\\end{enumerate}
`)
  })
})
