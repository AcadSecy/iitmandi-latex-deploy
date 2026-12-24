import { EditorSelection, EditorState } from '@codemirror/state'
import { ensureSyntaxTree } from '@codemirror/language'
import { expect } from 'chai'
import { LaTeXLanguage } from '../../../../../frontend/js/features/source-editor/languages/latex/latex-language'
import {
  commandTooltipState,
  commandTooltipStateField,
} from '../../../../../frontend/js/features/source-editor/extensions/command-tooltip'

describe('command tooltip', function () {
  const doc = 'Some text before it.\nSee \\ref{sec:one}'

  const createState = () => {
    let state = EditorState.create({
      doc,
      extensions: [LaTeXLanguage, commandTooltipStateField],
    })
    ensureSyntaxTree(state, state.doc.length, 5000)
    state = state.update({
      selection: EditorSelection.cursor(doc.length - 3),
    }).state
    const from = doc.indexOf('\\ref')
    expect(commandTooltipState(state)?.range.from).to.equal(from)
    return state
  }

  it('moves with the text before it', function () {
    const state = createState()
    const { range } = commandTooltipState(state)!
    const { state: next } = state.update({
      changes: { from: 0, insert: '123' },
    })
    expect(commandTooltipState(next)?.range.from).to.equal(range.from + 3)
  })

  it('leaves the state before a change as it was', function () {
    const state = createState()
    const { from, to } = commandTooltipState(state)!.range
    // a change that is worked out, but replaced by another one
    expect(
      state.update({ changes: { from: 0, insert: 'x'.repeat(50) } }).state.doc
        .length
    ).to.equal(doc.length + 50)
    expect(commandTooltipState(state)!.range.from).to.equal(from)
    expect(commandTooltipState(state)!.range.to).to.equal(to)
    const next = state.update({ changes: { from: 0, insert: '123' } }).state
    expect(commandTooltipState(next)!.range.from).to.equal(from + 3)
  })
})
