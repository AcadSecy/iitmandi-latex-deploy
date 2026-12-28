import { expect } from 'chai'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import { parser } from '@/features/source-editor/lezer-latex/latex.mjs'
import { typesetNodeIntoElement } from '@/features/source-editor/extensions/visual/utils/typeset-content'

describe('Text shown in titles and table cells of the Visual editor', function () {
  // table cells are read with the bare parser, titles with the editor's own
  for (const [name, parse] of [
    ['table cells', (text: string) => parser.parse(text)],
    ['titles', (text: string) => LaTeXLanguage.parser.parse(text)],
  ] as const) {
    it(`shows escaped signs without their backslash in ${name}`, function () {
      for (const [source, shown] of [
        ['R \\& D', 'R &amp; D'],
        ['50\\%', '50%'],
        ['\\#1 a\\_b \\$5', '#1 a_b $5'],
        ['\\textbf{Q \\& A}', '<b>Q &amp; A</b>'],
        ['\\textbackslash', '\\'],
      ]) {
        const element = document.createElement('div')
        typesetNodeIntoElement(
          parse(source).topNode,
          element,
          source.substring.bind(source)
        )
        expect(element.innerHTML, source).to.equal(shown)
      }
    })
  }
})
