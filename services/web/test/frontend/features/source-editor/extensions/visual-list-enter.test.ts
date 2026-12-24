import { expect } from 'chai'
import { EditorState } from '@codemirror/state'
import { EditorView, runScopeHandlers } from '@codemirror/view'
import { ensureSyntaxTree } from '@codemirror/language'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import { visualKeymap } from '@/features/source-editor/extensions/visual/visual-keymap'

const enterInEmptyItem = (doc: string) => {
  const view = new EditorView({
    state: EditorState.create({
      doc,
      selection: { anchor: doc.lastIndexOf('\\item ') + '\\item '.length },
      extensions: [LaTeXLanguage, visualKeymap],
    }),
  })
  ensureSyntaxTree(view.state, doc.length, 5000)
  const event = new window.KeyboardEvent('keydown', { key: 'Enter' })
  expect(runScopeHandlers(view, event, 'editor')).to.equal(true)
  const { state } = view
  view.destroy()
  const { head } = state.selection.main
  return `${state.sliceDoc(0, head)}|${state.sliceDoc(head)}`
}

const list = '\\begin{itemize}\n  \\item one\n  \\item \n\\end{itemize}'
const closed = '\\begin{itemize}\n  \\item one\n\\end{itemize}'

describe('Enter in an empty last list item', function () {
  it('ends the list and goes to the next line', function () {
    expect(enterInEmptyItem(`${list}\nafter\n`)).to.equal(`${closed}\n|after\n`)
  })

  it('makes that line when the list ends the file', function () {
    expect(enterInEmptyItem(list)).to.equal(`${closed}\n|`)
  })

  it('goes past a comment behind the end of the list', function () {
    expect(enterInEmptyItem(`${list} % note\nafter`)).to.equal(
      `${closed} % note\n|after`
    )
  })

  it('adds a parent item when a nested list ends the file', function () {
    const nestedAtEnd = [
      '\\begin{itemize}',
      '  \\item one',
      '  \\begin{itemize}',
      '    \\item two',
      '    \\item ',
      '  \\end{itemize}',
    ].join('\n')
    expect(enterInEmptyItem(nestedAtEnd)).to.equal(
      [
        '\\begin{itemize}',
        '  \\item one',
        '  \\begin{itemize}',
        '    \\item two',
        '  \\end{itemize}',
        '  \\item |',
      ].join('\n') + '\n'
    )
  })
})
