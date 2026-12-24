import { EditorState } from '@codemirror/state'
import { Decoration, EditorView } from '@codemirror/view'
import { ensureSyntaxTree } from '@codemirror/language'
import { expect } from 'chai'
import { LaTeXLanguage } from '../../../../../../frontend/js/features/source-editor/languages/latex/latex-language'
import { atomicDecorations } from '../../../../../../frontend/js/features/source-editor/extensions/visual/atomic-decorations'

const hiddenText = (doc: string) => {
  let state = EditorState.create({ doc, extensions: [LaTeXLanguage] })
  ensureSyntaxTree(state, doc.length, 5000)
  // the tree is complete now, as when a file is opened again
  state = EditorState.create({
    doc,
    extensions: [LaTeXLanguage, atomicDecorations],
  })
  ensureSyntaxTree(state, doc.length, 5000)
  state = state.update({ selection: { anchor: doc.length } }).state
  const hidden: string[] = []
  for (const decorations of state.facet(EditorView.decorations)) {
    if (typeof decorations === 'function') continue
    decorations.between(0, doc.length, (from, to, decoration: Decoration) => {
      if (to > from && decoration.spec.widget) {
        hidden.push(doc.slice(from, to))
      }
    })
  }
  return hidden
}

describe('headings in the visual editor', function () {
  it('hides the command of a heading', function () {
    expect(hiddenText('\\section{One}\ntext')).to.deep.equal([
      '\\section{',
      '}',
    ])
  })

  for (const doc of [
    '\\section{One\\subsection{Two}}\ntext',
    '\\section{One \\section}\ntext',
    '\\section{One\\subsection}\ntext',
    '\\section{See \\paragraph}\ntext',
    '\\subsection{ \\subsubsection{\n}}\ntext',
  ]) {
    it(`shows a file with ${JSON.stringify(doc)}`, function () {
      const hidden = hiddenText(doc)
      expect(hidden[0]).to.match(/^\\(sub)?section\{$/)
      expect(hidden).to.have.length(2)
    })
  }
})
