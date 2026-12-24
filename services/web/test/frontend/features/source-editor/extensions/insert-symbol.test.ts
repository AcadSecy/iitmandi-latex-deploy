import { expect } from 'chai'
import { EditorState } from '@codemirror/state'
import { LanguageSupport } from '@codemirror/language'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import { insertSymbol } from '@/features/source-editor/utils/insert-symbol'

// "¦" is the cursor
function insert(source: string, command = '\\alpha') {
  const cursor = source.indexOf('¦')
  const state = EditorState.create({
    doc: source.replace('¦', ''),
    selection: { anchor: cursor },
    extensions: [new LanguageSupport(LaTeXLanguage)],
  })
  const { range, changes } = insertSymbol(state, state.selection.main, command)
  const result = state.update({ changes, selection: range }).state
  const { head } = result.selection.main
  return result.sliceDoc(0, head) + '¦' + result.sliceDoc(head)
}

const inDocument = (body: string) =>
  `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`

describe('insertSymbol', function () {
  it('makes a formula of a symbol in normal text', function () {
    for (const [before, after] of [
      ['The angle ¦ is small', 'The angle \\(\\alpha\\)¦ is small'],
      ['Let $x$¦', 'Let $x$\\(\\alpha\\)¦'],
      ['\\textbf{Angle ¦}', '\\textbf{Angle \\(\\alpha\\)¦}'],
      ['\\section{Angle ¦}', '\\section{Angle \\(\\alpha\\)¦}'],
      ['$x \\text{ if ¦}$', '$x \\text{ if \\(\\alpha\\)¦}$'],
      [
        '\\begin{quote}¦\\end{quote}',
        '\\begin{quote}\\(\\alpha\\)¦\\end{quote}',
      ],
    ]) {
      expect(insert(inDocument(before))).to.equal(inDocument(after))
      expect(insert(before)).to.equal(after)
    }
  })

  it('inserts only the symbol in a formula', function () {
    for (const [before, after] of [
      ['$x+¦$', '$x+\\alpha¦$'],
      ['$x+¦', '$x+\\alpha¦'],
      ['\\[ ¦ \\]', '\\[ \\alpha¦ \\]'],
      ['$\\text{if}¦$', '$\\text{if}\\alpha¦$'],
      ['$\\text{if}¦b$', '$\\text{if}\\alpha ¦b$'],
      ['$\\text¦{if}$', '$\\text\\alpha¦{if}$'],
      [
        '\\begin{align}a&=¦\\end{align}',
        '\\begin{align}a&=\\alpha¦\\end{align}',
      ],
    ]) {
      expect(insert(inDocument(before))).to.equal(inDocument(after))
    }
  })

  it('keeps a letter that follows out of the name of the symbol', function () {
    expect(insert('$¦b$')).to.equal('$\\alpha ¦b$')
    expect(insert('$¦2$')).to.equal('$\\alpha¦2$')
  })

  it('inserts only the symbol where nothing is printed as it stands', function () {
    for (const before of [
      '% ¦',
      '\\verb|¦|',
      '\\lstinline|¦|',
      '\\input foo¦',
      '\\bibliography{¦}',
      '\\bibliographystyle{¦}',
      '\\newcommand{\\a}{¦}',
    ]) {
      expect(insert(inDocument(before))).to.equal(
        inDocument(before.replace('¦', '\\alpha¦'))
      )
    }
    expect(insert('¦\n' + inDocument('Text'))).to.equal(
      '\\alpha¦\n' + inDocument('Text')
    )
  })
})
