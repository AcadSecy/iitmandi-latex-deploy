import { expect } from 'chai'
import { EditorState, Transaction } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { history, redo, undo } from '@codemirror/commands'
import { filterCharacters } from '../../../../../frontend/js/features/source-editor/extensions/filter-characters'

describe('filterCharacters', function () {
  let view: EditorView | undefined
  let toasts: CustomEvent[]
  let listener: (event: Event) => void

  beforeEach(function () {
    toasts = []
    listener = event => {
      toasts.push(event as CustomEvent)
    }
    window.addEventListener('ide:show-toast', listener)
  })

  afterEach(function () {
    window.removeEventListener('ide:show-toast', listener)
    view?.destroy()
    view = undefined
  })

  const createView = (doc = '') => {
    view = new EditorView({
      state: EditorState.create({
        doc,
        extensions: [history({ newGroupDelay: 0 }), filterCharacters()],
      }),
      parent: document.body,
    })
    return view
  }

  it('omits typed emoji without inserting U+FFFD and leaves cursor and history intact', function () {
    const v = createView('ab')
    v.dispatch({
      changes: { from: 1, to: 1, insert: '😀' },
      selection: { anchor: 3 },
      userEvent: 'input.type',
    })

    expect(v.state.doc.toString()).to.equal('ab')
    expect(v.state.selection.main.from).to.equal(1)
    expect(v.state.doc.toString()).to.not.include('\uFFFD')
    expect(toasts).to.have.length(1)
    expect(toasts[0].detail.key).to.equal('editor:unsupported-character')

    v.dispatch({
      changes: { from: 1, to: 1, insert: 'x' },
      selection: { anchor: 2 },
      userEvent: 'input.type',
    })
    expect(v.state.doc.toString()).to.equal('axb')

    undo(v)
    expect(v.state.doc.toString()).to.equal('ab')
    redo(v)
    expect(v.state.doc.toString()).to.equal('axb')
  })

  it('keeps cursor in the right place when pasting text containing emoji', function () {
    const v = createView('ab')
    // Cursor placed right after the emoji inside 'x😀y'
    v.dispatch({
      changes: { from: 1, to: 1, insert: 'x😀y' },
      selection: { anchor: 4 },
      userEvent: 'input.paste',
    })

    expect(v.state.doc.toString()).to.equal('axyb')
    expect(v.state.selection.main.from).to.equal(2)
    expect(toasts).to.have.length(1)
  })

  it('handles replacing a selection with an emoji and restores it with one undo', function () {
    const v = createView('hello')
    v.dispatch({
      changes: { from: 0, to: 5, insert: '😀' },
      selection: { anchor: 2 },
      userEvent: 'input.type',
    })

    expect(v.state.doc.toString()).to.equal('')
    expect(v.state.selection.main.from).to.equal(0)
    undo(v)
    expect(v.state.doc.toString()).to.equal('hello')
    expect(toasts).to.have.length(1)
  })

  it('shows the toast only once across multiple characters and transactions', function () {
    const v = createView('')
    v.dispatch({
      changes: { from: 0, insert: '😀🎉🚀' },
      userEvent: 'input.paste',
    })
    v.dispatch({
      changes: { from: 0, insert: '🔥' },
      userEvent: 'input.type',
    })
    v.dispatch({
      changes: { from: 0, insert: '🇮🇳' },
      userEvent: 'input.drop',
    })
    v.dispatch({
      changes: { from: 0, insert: '👍🏽' },
      userEvent: 'input.type.compose',
    })

    expect(v.state.doc.toString()).to.equal('')
    expect(toasts).to.have.length(1)
  })

  it('filters lone surrogates and NUL while preserving Indic text with ZWJ/ZWNJ and BMP symbols', function () {
    const bmpText = 'हिंदी नमस्ते क्\u200dष क्\u200cष اردو → ∑ € ❤'
    const v = createView('')
    v.dispatch({
      changes: { from: 0, insert: `${bmpText}\0\uD83D\uDE00` },
      userEvent: 'input.paste',
    })

    expect(v.state.doc.toString()).to.equal(bmpText)
    expect(toasts).to.have.length(1)
  })

  it('leaves remote transactions untouched and does not emit a toast', function () {
    const v = createView('ab')
    v.dispatch({
      changes: { from: 1, insert: '😀\0' },
      annotations: Transaction.remote.of(true),
    })

    expect(v.state.doc.toString()).to.equal('a😀\0b')
    expect(toasts).to.have.length(0)
  })

  it('does not emit a toast when undoing or redoing a transaction', function () {
    const v = createView('a\uD83D\uDE00b')
    v.dispatch({
      changes: { from: 1, to: 3, insert: '' },
      userEvent: 'delete.backward',
    })
    expect(v.state.doc.toString()).to.equal('ab')
    undo(v)
    expect(toasts).to.have.length(0)
  })
})
