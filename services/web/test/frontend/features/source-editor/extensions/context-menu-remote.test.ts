import { EditorState, Transaction } from '@codemirror/state'
import { expect } from 'chai'
import {
  contextMenuStateField,
  openContextMenuEffect,
} from '../../../../../frontend/js/features/source-editor/extensions/context-menu'

describe('right-click menu when the text changes', function () {
  let state: EditorState

  beforeEach(function () {
    state = EditorState.create({
      doc: 'first line\nsecond line',
      extensions: [contextMenuStateField],
    })
    state = state.update({
      effects: openContextMenuEffect.of({ pos: 11, x: 20, y: 30 }),
    }).state
  })

  it('stays open and moves when somebody else types', function () {
    const { tooltip } = state.field(contextMenuStateField)
    state = state.update({
      changes: { from: 0, insert: 'new ' },
      annotations: Transaction.remote.of(true),
    }).state
    const field = state.field(contextMenuStateField)
    expect(field.tooltip?.pos).to.equal(15)
    // the editor keeps the menu on the screen when this is the same
    expect(field.tooltip?.create).to.equal(tooltip?.create)
    expect(field.mousePosition).to.deep.equal({ x: 20, y: 30 })
  })

  it('closes when I change the text', function () {
    state = state.update({ changes: { from: 0, insert: 'new ' } }).state
    expect(state.field(contextMenuStateField).tooltip).to.equal(null)
  })
})
