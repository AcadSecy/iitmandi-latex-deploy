import { expect } from 'chai'
import sinon from 'sinon'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  codeFolding,
  foldEffect,
  foldedRanges,
  LanguageSupport,
} from '@codemirror/language'
import { getCM, Vim } from '@replit/codemirror-vim'
import {
  keybindings,
  setKeybindings,
} from '@/features/source-editor/extensions/keybindings'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'

describe('source-editor keybindings', function () {
  it('unfolds a folded block with zo in Vim mode', async function () {
    const ext = await setKeybindings('vim')
    const view = new EditorView({
      state: EditorState.create({
        doc: '\\begin{document}\nhello\n\\end{document}',
        selection: { anchor: 0 },
        extensions: [
          new LanguageSupport(LaTeXLanguage),
          codeFolding(),
          keybindings(),
        ],
      }),
    })
    try {
      view.dispatch(ext)
      view.dispatch({
        effects: foldEffect.of({ from: 16, to: 37 }),
      })
      expect(foldedRanges(view.state).size).to.equal(1)

      const cm = getCM(view)
      expect(cm).to.exist
      Vim.handleKey(cm!, 'z', 'mapping')
      Vim.handleKey(cm!, 'o', 'mapping')

      expect(foldedRanges(view.state).size).to.equal(0)
    } finally {
      view.destroy()
    }
  })

  it('stops Ctrl+S propagation in Emacs mode with Caps Lock on, but not Ctrl+Shift+S', async function () {
    const ext = await setKeybindings('emacs')
    const view = new EditorView({
      state: EditorState.create({
        doc: 'hello',
        extensions: [keybindings()],
      }),
      parent: document.body,
    })
    try {
      view.dispatch(ext)
      const parentSpy = sinon.spy()
      document.body.addEventListener('keydown', parentSpy)
      try {
        view.contentDOM.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'S',
            ctrlKey: true,
            shiftKey: false,
            bubbles: true,
            cancelable: true,
          })
        )
        expect(parentSpy.callCount).to.equal(0)

        view.contentDOM.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'S',
            ctrlKey: true,
            shiftKey: true,
            bubbles: true,
            cancelable: true,
          })
        )
        expect(parentSpy.callCount).to.equal(1)
      } finally {
        document.body.removeEventListener('keydown', parentSpy)
      }
    } finally {
      view.destroy()
    }
  })
})
