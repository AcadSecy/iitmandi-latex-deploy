import {
  Compartment,
  EditorSelection,
  EditorState,
  Extension,
} from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { ensureSyntaxTree } from '@codemirror/language'
import { expect } from 'chai'
import { LaTeXLanguage } from '../../../../../../frontend/js/features/source-editor/languages/latex/latex-language'
import { atomicDecorations } from '../../../../../../frontend/js/features/source-editor/extensions/visual/atomic-decorations'
import {
  filePreview,
  setFilePreview,
} from '../../../../../../frontend/js/features/source-editor/extensions/file-preview'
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

  it('reuses the atomic decoration set when the cursor moves inside plain prose', function () {
    const getDecorations = () => view.state.facet(EditorView.decorations)[0]
    const before = getDecorations()
    const prose = doc.indexOf('words above')
    view.dispatch({ selection: { anchor: prose } })
    const afterProse = getDecorations()
    expect(afterProse).to.equal(before)

    view.dispatch({ selection: { anchor: doc.indexOf('knuth') } })
    const insideCite = getDecorations()
    expect(insideCite).to.not.equal(before)
  })

  it('rebuilds decorations when readOnly, filePreview, or a second cursor crosses a node, and handles empty or Hindi text', function () {
    const readOnlyConf = new Compartment()
    const localView = new EditorView({
      parent: document.body.appendChild(document.createElement('div')),
      state: EditorState.create({
        doc: '\\documentclass{article}\n\\begin{document}\nहिन्दी पाठ \\cite{knuth} और अंत.\n\\end{document}\n',
        extensions: [
          LaTeXLanguage,
          atomicDecorations,
          EditorState.allowMultipleSelections.of(true),
          filePreview(() => null),
          readOnlyConf.of(EditorState.readOnly.of(false)),
        ],
      }),
    })
    try {
      const fullDoc = localView.state.doc.toString()
      ensureSyntaxTree(localView.state, fullDoc.length, 5000)
      localView.dispatch({ selection: { anchor: fullDoc.indexOf('हिन्दी') } })
      const getDeco = () => localView.state.facet(EditorView.decorations)[0]
      const base = getDeco()

      // Moving two cursors within prose reuses decorations
      localView.dispatch({
        selection: EditorSelection.create([
          EditorSelection.cursor(fullDoc.indexOf('पाठ')),
          EditorSelection.cursor(fullDoc.indexOf('अंत')),
        ]),
      })
      expect(getDeco()).to.equal(base)

      // Toggling readOnly must rebuild on the next selection move
      localView.dispatch({
        effects: readOnlyConf.reconfigure(EditorState.readOnly.of(true)),
        selection: EditorSelection.cursor(fullDoc.indexOf('पाठ')),
      })
      expect(getDeco()).to.not.equal(base)

      // Changing previewByPath resolver must rebuild on the next selection move
      const afterReadOnly = getDeco()
      localView.dispatch({
        ...setFilePreview(() => null),
        selection: EditorSelection.cursor(fullDoc.indexOf('पाठ')),
      })
      expect(getDeco()).to.not.equal(afterReadOnly)

      // Switching readOnly back to false, then moving second cursor into \cite must rebuild
      localView.dispatch({
        effects: readOnlyConf.reconfigure(EditorState.readOnly.of(false)),
        selection: EditorSelection.cursor(fullDoc.indexOf('पाठ')),
      })
      const afterPreview = getDeco()
      localView.dispatch({
        selection: EditorSelection.create([
          EditorSelection.cursor(fullDoc.indexOf('पाठ')),
          EditorSelection.cursor(fullDoc.indexOf('knuth')),
        ]),
      })
      expect(getDeco()).to.not.equal(afterPreview)
    } finally {
      localView.destroy()
    }

    const emptyView = new EditorView({
      state: EditorState.create({
        doc: '',
        extensions: [LaTeXLanguage, atomicDecorations],
      }),
    })
    try {
      ensureSyntaxTree(emptyView.state, 0, 5000)
      expect(() =>
        emptyView.dispatch({ selection: { anchor: 0 } })
      ).to.not.throw()
    } finally {
      emptyView.destroy()
    }
  })
})
