import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { fireEvent } from '@testing-library/react'
import { expect } from 'chai'
import { LaTeXLanguage } from '../../../../../../frontend/js/features/source-editor/languages/latex/latex-language'
import { atomicDecorations } from '../../../../../../frontend/js/features/source-editor/extensions/visual/atomic-decorations'

const doc = `\\title{Big title}
\\author{Asha}
\\author{Meera}
\\begin{document}
\\maketitle
First line.

\\begin{frame}{Slide one}{Sub one}
Words here.
\\end{frame}

\\begin{frame}{Slide two}
More words.
\\end{frame}
\\end{document}
`

const targets = [
  ['.ol-cm-title', 'Big title'],
  ['.ol-cm-author', 'Asha'],
  ['.ol-cm-author', 'Meera'],
  ['.ol-cm-frame-title', 'Slide one'],
  ['.ol-cm-frame-subtitle', 'Sub one'],
  ['.ol-cm-frame-title', 'Slide two'],
]

describe('a click on a title in the visual editor', function () {
  let view: EditorView

  beforeEach(function () {
    // doesn't exist in jsdom
    window.Range.prototype.getClientRects = () => [] as unknown as DOMRectList
    view = new EditorView({
      parent: document.body.appendChild(document.createElement('div')),
      state: EditorState.create({
        doc,
        selection: { anchor: doc.indexOf('First line.') },
        extensions: [LaTeXLanguage, atomicDecorations],
      }),
    })
  })

  afterEach(function () {
    view.destroy()
  })

  const click = (selector: string, text: string) => {
    const element = [...view.dom.querySelectorAll(selector)].find(
      element => element.textContent === text
    )
    fireEvent.mouseUp(element!)
    const { from, to } = view.state.selection.main
    return view.state.sliceDoc(from, to)
  }

  for (const [selector, text] of targets) {
    it(`selects "${text}"`, function () {
      expect(click(selector, text)).to.equal(text)
    })

    it(`selects "${text}" after text was added at the start`, function () {
      view.dispatch({ changes: { from: 0, insert: '% a note\n' } })
      expect(click(selector, text)).to.equal(text)
    })

    it(`selects "${text}" after text was deleted above it`, function () {
      const from = view.state.doc.toString().indexOf('First')
      view.dispatch({ changes: { from, to: from + 6 } })
      expect(click(selector, text)).to.equal(text)
    })
  }
})
