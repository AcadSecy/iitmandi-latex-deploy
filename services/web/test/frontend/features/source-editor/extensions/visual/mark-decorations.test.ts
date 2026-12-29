import { expect } from 'chai'
import sinon from 'sinon'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { ensureSyntaxTree } from '@codemirror/language'
import { LaTeXLanguage } from '../../../../../../frontend/js/features/source-editor/languages/latex/latex-language'
import { markDecorations } from '../../../../../../frontend/js/features/source-editor/extensions/visual/mark-decorations'
import * as theorems from '../../../../../../frontend/js/features/source-editor/utils/tree-operations/theorems'

describe('markDecorations theorem style caching', function () {
  it('reuses parsed theorem styles when the syntax tree has not changed', function () {
    const spy = sinon.spy(theorems, 'parseTheoremStyles')
    const doc = [
      '\\documentclass{article}',
      '\\theoremstyle{definition}',
      '\\newtheorem{defn}{Definition}',
      '\\begin{document}',
      'Line text.\n'.repeat(200),
      '\\begin{defn}',
      'A definition.',
      '\\end{defn}',
      '\\end{document}',
    ].join('\n')
    const view = new EditorView({
      parent: document.body.appendChild(document.createElement('div')),
      state: EditorState.create({
        doc,
        extensions: [LaTeXLanguage, markDecorations],
      }),
    })
    try {
      ensureSyntaxTree(view.state, doc.length, 5000)

      // A geometry or viewport update, without a change of the syntax tree
      const update = () => {
        view.dispatch({ effects: [] })
        view.scrollDOM.dispatchEvent(new Event('scroll'))
        view.plugin(markDecorations)!.update({
          view,
          state: view.state,
          startState: view.state,
          transactions: [],
          changes: view.state.changes(),
          docChanged: false,
          selectionSet: false,
          geometryChanged: false,
          viewportChanged: true,
          focusChanged: false,
          heightChanged: false,
        } as any)
      }

      // The first one can still get the tree that was finished just now
      update()
      const callsAfterInit = spy.callCount
      expect(callsAfterInit).to.be.greaterThan(0)
      update()
      expect(spy.callCount).to.equal(callsAfterInit)

      // Editing the doc changes the syntax tree and recomputes theorem styles
      view.dispatch({ changes: { from: doc.length, insert: '\n' } })
      ensureSyntaxTree(view.state, view.state.doc.length, 5000)
      expect(spy.callCount).to.equal(callsAfterInit + 1)
    } finally {
      spy.restore()
      view.destroy()
    }
  })
})
