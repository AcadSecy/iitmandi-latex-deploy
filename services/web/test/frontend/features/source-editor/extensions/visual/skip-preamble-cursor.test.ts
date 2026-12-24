import { EditorState, Transaction } from '@codemirror/state'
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
  let parent: HTMLDivElement
  let view: EditorView
  let clock: sinon.SinonFakeTimers

  beforeEach(function () {
    // doesn't exist in jsdom
    window.Range.prototype.getClientRects = () => [] as unknown as DOMRectList

    clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    parent = document.body.appendChild(document.createElement('div'))
    view = new EditorView({
      parent,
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
    parent.remove()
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

  it('goes there when Hindi text is added before it by a co-author', function () {
    view.dispatch({
      changes: { from: 0, insert: '% हिंदी टिप्पणी\n' },
      annotations: Transaction.remote.of(true),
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

  it('stays where the user moves it before the timeout runs', function () {
    const endPos = doc.indexOf('\\end{document}')
    view.dispatch({ selection: { anchor: endPos } })
    clock.tick(10)
    expect(view.state.selection.main.head).to.equal(endPos)
  })

  it('does not move the cursor off 0 when there is no preamble', function () {
    const hindiParent = document.body.appendChild(document.createElement('div'))
    const hindiView = new EditorView({
      parent: hindiParent,
      state: EditorState.create({
        doc: 'हिंदी पाठ',
        selection: { anchor: 0 },
        extensions: [LaTeXLanguage, atomicDecorations],
      }),
    })
    try {
      hindiView.dispatch({})
      clock.tick(10)
      expect(hindiView.state.selection.main.head).to.equal(0)
    } finally {
      hindiView.destroy()
      hindiParent.remove()
    }
  })

  it('works for a read-only viewer and when there is no newline after begin document', function () {
    const roParent = document.body.appendChild(document.createElement('div'))
    const roView = new EditorView({
      parent: roParent,
      state: EditorState.create({
        doc,
        selection: { anchor: 0 },
        extensions: [
          EditorState.readOnly.of(true),
          LaTeXLanguage,
          atomicDecorations,
        ],
      }),
    })
    try {
      roView.dispatch({})
      clock.tick(10)
      expect(
        roView.state.doc.lineAt(roView.state.selection.main.head).text
      ).to.equal('First line.')
    } finally {
      roView.destroy()
      roParent.remove()
    }

    const bareParent = document.body.appendChild(document.createElement('div'))
    const bareDoc =
      '\\documentclass{article}\n\\begin{document}\n\\end{document}'
    const bareView = new EditorView({
      parent: bareParent,
      state: EditorState.create({
        doc: bareDoc,
        selection: { anchor: 0 },
        extensions: [LaTeXLanguage, atomicDecorations],
      }),
    })
    try {
      bareView.dispatch({})
      clock.tick(10)
      expect(bareView.state.selection.main.head).to.be.at.most(bareDoc.length)
      expect(bareView.state.selection.main.head).to.equal(bareDoc.length)
    } finally {
      bareView.destroy()
      bareParent.remove()
    }
  })

  it('cancels the pending timeout when destroyed', function () {
    expect(clock.countTimers()).to.equal(1)
    view.destroy()
    expect(clock.countTimers()).to.equal(0)
  })
})
