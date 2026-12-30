import { expect } from 'chai'
import { EditorSelection, EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { history, undo } from '@codemirror/commands'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import {
  toggleBold,
  toggleItalic,
} from '@/features/source-editor/extensions/toolbar/commands'

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const FRAGMENTS = [
  'hello',
  ' ',
  '\t',
  '\n',
  '\\',
  '\\\\',
  '%',
  '\\%',
  '% comment\n',
  '{',
  '}',
  '[',
  ']',
  '😀',
  'क्ष\u200Dत्र',
  'नमस्ते\u200Cदुनिया',
  'مرحبا',
  '\u2028',
  '\\textbf{bold}',
  '\\textit{ital}',
  '\\textbf{a \\textit{b} c}',
  '\\item one\n',
]

describe('toggleBold/toggleItalic random selections', function () {
  this.timeout(3000)

  it('keeps selections in bounds, undoes in one step, and handles trailing backslashes', function () {
    const rng = mulberry32(12345)
    for (let i = 0; i < 400; i++) {
      const count = 1 + Math.floor(rng() * 8)
      let doc = ''
      for (let j = 0; j < count; j++) {
        doc += FRAGMENTS[Math.floor(rng() * FRAGMENTS.length)]
      }
      if (rng() < 0.35) doc += '\\'
      const p1 = Math.floor(rng() * (doc.length + 1))
      const p2 = Math.floor(rng() * (doc.length + 1))
      const from = Math.min(p1, p2)
      const to = Math.max(p1, p2)
      const cmd = rng() < 0.5 ? toggleBold : toggleItalic
      const view = new EditorView({
        state: EditorState.create({
          doc,
          selection:
            rng() < 0.3
              ? EditorSelection.range(to, from)
              : EditorSelection.range(from, to),
          extensions: [LaTeXLanguage, history()],
        }),
      })
      try {
        cmd(view)
        expect(view.state.selection.main.anchor).to.be.within(
          0,
          view.state.doc.length
        )
        expect(view.state.selection.main.head).to.be.within(
          0,
          view.state.doc.length
        )
        const after1 = view.state.doc.toString()
        if (after1 !== doc) {
          undo(view)
          expect(view.state.doc.toString()).to.equal(doc)
          cmd(view)
        }
        cmd(view)
        expect(view.state.selection.main.anchor).to.be.within(
          0,
          view.state.doc.length
        )
        expect(view.state.selection.main.head).to.be.within(
          0,
          view.state.doc.length
        )
      } finally {
        view.destroy()
      }
    }

    for (const [doc, from, to, cmd] of [
      ['\n\\', 1, 2, toggleBold],
      ['😀\\', 2, 3, toggleItalic],
      ['\\item two\n\\item three\\', 21, 22, toggleBold],
      ['\\textit{ital}\\%\\textbf{bold}\\\\مرحبا\u2028}', 5, 7, toggleItalic],
    ] as const) {
      const view = new EditorView({
        state: EditorState.create({
          doc,
          selection: EditorSelection.range(from, to),
          extensions: [LaTeXLanguage],
        }),
      })
      try {
        cmd(view)
        cmd(view)
        expect(view.state.selection.main.to).to.be.at.most(
          view.state.doc.length
        )
      } finally {
        view.destroy()
      }
    }
  })
})
