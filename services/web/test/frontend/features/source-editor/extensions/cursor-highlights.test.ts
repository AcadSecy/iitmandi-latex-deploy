import { expect } from 'chai'
import { EditorState, Transaction } from '@codemirror/state'
import {
  cursorHighlights,
  cursorHighlightPositions,
  setCursorHighlights,
} from '../../../../../frontend/js/features/source-editor/extensions/cursor-highlights'

const cursor = (row: number, column: number) => ({
  cursor: { row, column },
  hue: 100,
  label: 'Asha',
})

describe('CodeMirror collaborator cursors', function () {
  const OLD = 'one\ntwo\nthree\nfour\nfive\nsix'
  const NEW = 'a\nb\nc'

  const start = (highlights: ReturnType<typeof cursor>[]) =>
    EditorState.create({ doc: OLD, extensions: cursorHighlights() }).update(
      setCursorHighlights(highlights)
    ).state

  const remote = (
    state: EditorState,
    from: number,
    to: number,
    insert: string
  ) =>
    state.update({
      changes: { from, to, insert },
      annotations: Transaction.remote.of(true),
    }).state

  const type = (state: EditorState, text: string) =>
    state.update({ changes: { from: 0, insert: text } }).state

  it('accepts typing after a cursor that arrived before a shorter text', function () {
    // someone selected everything and pasted NEW: their cursor is at its end
    let state = start([cursor(2, 1)])
    state = remote(state, 0, OLD.length, '')
    state = remote(state, 0, 0, NEW)
    expect(cursorHighlightPositions(state)).to.deep.equal([NEW.length])
    state = type(state, 'x')
    expect(state.doc.toString()).to.equal(`x${NEW}`)
    expect(cursorHighlightPositions(state)).to.deep.equal([NEW.length + 1])
  })

  it('accepts typing when others delete the text around a cursor', function () {
    let state = start([cursor(5, 3), cursor(0, 1)])
    state = remote(state, 2, OLD.length, '')
    state = type(state, 'x')
    expect(state.doc.toString()).to.equal('xon')
    expect(cursorHighlightPositions(state)).to.deep.equal([2, 3])
  })

  it('leaves cursors inside the document where they are', function () {
    const state = remote(start([cursor(1, 1)]), OLD.length, OLD.length, 'x')
    expect(cursorHighlightPositions(state)).to.deep.equal([5])
  })

  it('ignores malformed cursors when later remote edits add lines', function () {
    let state = start([cursor(10, Number.NaN), cursor(10, -3), cursor(0, 1)])
    state = remote(state, 0, 0, '1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n')
    expect(cursorHighlightPositions(state)).to.deep.equal([1])
    state = type(state, 'x')
    expect(state.doc.toString().startsWith('x1\n')).to.be.true
  })
})
