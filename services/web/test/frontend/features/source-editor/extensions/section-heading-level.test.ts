import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { ensureSyntaxTree } from '@codemirror/language'
import { expect } from 'chai'
import { LaTeXLanguage } from '../../../../../frontend/js/features/source-editor/languages/latex/latex-language'
import { setSectionHeadingLevel } from '../../../../../frontend/js/features/source-editor/extensions/toolbar/sections'

describe('making a heading normal text', function () {
  // | is the cursor
  const change = (text: string) => {
    const anchor = text.indexOf('|')
    const doc = text.replace('|', '')
    const view = new EditorView({
      state: EditorState.create({
        doc,
        selection: { anchor },
        extensions: [LaTeXLanguage],
      }),
    })
    ensureSyntaxTree(view.state, doc.length, 5000)
    setSectionHeadingLevel(view, 'text')
    const { head } = view.state.selection.main
    const result = view.state.doc.toString()
    view.destroy()
    return `${result.slice(0, head)}|${result.slice(head)}`
  }

  it('keeps the cursor in the title', function () {
    expect(change('\\section{A ti|tle}\nText')).to.equal('A ti|tle\nText')
  })

  it('works with the cursor after a heading at the end of the file', function () {
    expect(change('\\section{A title}|')).to.equal('A title|')
  })

  it('keeps the cursor on the line of the heading', function () {
    expect(change('\\section{A title}|\nText')).to.equal('A title|\nText')
  })

  it('works with the cursor before the heading', function () {
    expect(change('|\\section{A title}\nText')).to.equal('|A title\nText')
  })

  it('keeps the full title of an unclosed heading', function () {
    expect(change('\\section{A title|')).to.equal('A title|')
  })
})
