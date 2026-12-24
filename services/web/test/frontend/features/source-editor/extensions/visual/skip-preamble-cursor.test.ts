import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { expect } from 'chai'
import sinon from 'sinon'
import { LaTeXLanguage } from '../../../../../../frontend/js/features/source-editor/languages/latex/latex-language'
import { atomicDecorations } from '../../../../../../frontend/js/features/source-editor/extensions/visual/atomic-decorations'
import { collapsePreambleEffect } from '../../../../../../frontend/js/features/source-editor/extensions/visual/visual-widgets/preamble'

const doc = `\\documentclass{article}
\\title{A title}
\\begin{document}
First line.
\\end{document}
`

describe('the cursor when the preamble is closed', function () {
  let view: EditorView
  let clock: sinon.SinonFakeTimers

  beforeEach(function () {
    // doesn't exist in jsdom
    window.Range.prototype.getClientRects = () => [] as unknown as DOMRectList

    clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    view = new EditorView({
      parent: document.body.appendChild(document.createElement('div')),
      state: EditorState.create({
        doc,
        selection: { anchor: 5 },
        extensions: [LaTeXLanguage, atomicDecorations],
      }),
    })
    // the first check when a file is opened
    view.dispatch({})
    clock.tick(10)
    view.dispatch({ effects: collapsePreambleEffect.of(true) })
  })

  afterEach(function () {
    view.destroy()
    clock.restore()
  })

  const lineOfCursor = () => {
    clock.tick(10)
    return view.state.doc.lineAt(view.state.selection.main.head).text
  }

  it('goes to the first line of the text', function () {
    expect(lineOfCursor()).to.equal('First line.')
  })

  it('goes there when text is added before it', function () {
    view.dispatch({
      changes: { from: 0, insert: '% a new line, and some more\n' },
    })
    expect(lineOfCursor()).to.equal('First line.')
  })

  it('goes there when text is deleted before it', function () {
    const from = doc.indexOf('\\title')
    view.dispatch({ changes: { from, to: from + 16 } })
    expect(lineOfCursor()).to.equal('First line.')
  })

  it('stays in the text when all of it is deleted', function () {
    view.dispatch({ changes: { from: 0, to: doc.length } })
    expect(lineOfCursor()).to.equal('')
  })
})
