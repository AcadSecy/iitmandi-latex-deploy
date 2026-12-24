import { EditorState } from '@codemirror/state'
import { expect } from 'chai'
import { cursorAtEntry } from '@/features/review-panel/utils/cursor-at-entry'

describe('cursorAtEntry', function () {
  const state = EditorState.create({ doc: 'Some words' })

  it('gives the position of the entry', function () {
    expect(cursorAtEntry(state, 4).head).to.equal(4)
    expect(cursorAtEntry(state, 10).head).to.equal(10)
  })

  it('stays inside a text that became shorter', function () {
    const selection = cursorAtEntry(state, 1500)
    expect(selection.head).to.equal(10)
    expect(state.update({ selection }).state.selection.main.head).to.equal(10)
  })
})
