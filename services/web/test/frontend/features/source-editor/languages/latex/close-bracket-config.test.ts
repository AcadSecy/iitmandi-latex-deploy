import { expect } from 'chai'
import { EditorSelection, EditorState } from '@codemirror/state'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import { closeBracketConfig } from '@/features/source-editor/languages/latex/close-bracket-config'

const insertAt = (doc: string, pos: number) => {
  const state = EditorState.create({
    doc,
    selection: EditorSelection.cursor(pos),
    extensions: [LaTeXLanguage],
  })
  return closeBracketConfig.buildInsert!(state, state.selection.main, '$', '$')
}

describe('closeBracketConfig', function () {
  it('does not auto-close $ at the very start of the file before a command', function () {
    expect(insertAt('\\nu', 0)).to.equal('$')
  })

  it('does not auto-close $ after a surrogate pair before a command', function () {
    expect(insertAt('😀\\a', 2)).to.equal('$')
  })

  it('still auto-closes $ at the start of the file before a line break', function () {
    expect(insertAt('\\\\', 0)).to.equal('$$')
  })
})
