import { EditorState, Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { ensureSyntaxTree } from '@codemirror/language'
import { expect } from 'chai'
import { LaTeXLanguage } from '../../../../../../frontend/js/features/source-editor/languages/latex/latex-language'
import { atomicDecorations } from '../../../../../../frontend/js/features/source-editor/extensions/visual/atomic-decorations'
import { mouseDownEffect } from '../../../../../../frontend/js/features/source-editor/extensions/visual/selection'

const doc = `\\documentclass{article}
\\begin{document}
Some words above.

See \\cite{knuth} here.

The text below.
\\end{document}
`

describe('atomic ranges of the visual editor', function () {
  let view: EditorView

  const rangeAt = (text: string) => {
    const position = view.state.doc.toString().indexOf(text) + 1
    let found: string | null = null
    for (const getRanges of view.state.facet(EditorView.atomicRanges)) {
      getRanges(view).between(position, position, (from, to) => {
        if (from < position && to > position) {
          found = view.state.sliceDoc(from, to)
        }
      })
    }
    return found
  }

  beforeEach(function () {
    const extensions: Extension = [LaTeXLanguage, atomicDecorations]
    view = new EditorView({
      parent: document.body.appendChild(document.createElement('div')),
      state: EditorState.create({ doc, extensions }),
    })
    ensureSyntaxTree(view.state, doc.length, 5000)
    view.dispatch({ selection: { anchor: doc.indexOf('Some') } })
  })

  afterEach(function () {
    view.destroy()
  })

  it('move with the text while the mouse makes a selection', function () {
    const before = rangeAt('\\cite')
    expect(before).to.match(/^\\cite/)
    view.dispatch({ effects: mouseDownEffect.of(true) })
    const from = doc.indexOf(' words above')
    view.dispatch({ changes: { from, to: from + 12 } })
    expect(rangeAt('\\cite')).to.equal(before)
  })

  it('that were asked for before a change are those after it', function () {
    const asked = view.state
      .facet(EditorView.atomicRanges)
      .map(getRanges => getRanges(view))
    view.dispatch({ effects: mouseDownEffect.of(true) })
    const from = doc.indexOf(' words above')
    view.dispatch({ changes: { from, to: from + 12 } })
    const position = view.state.doc.toString().indexOf('\\cite') + 1
    const found: string[] = []
    for (const ranges of asked) {
      ranges.between(position, position, (from, to) => {
        found.push(view.state.sliceDoc(from, to))
      })
    }
    expect(found.join()).to.match(/^\\cite/)
  })
})
