import { describe, expect, it } from 'vitest'
import LatexHelper from '../../../../app/src/Features/Helpers/LatexHelper.mjs'

const { escapeLatexText } = LatexHelper

describe('LatexHelper', function () {
  it('keeps ordinary names, in every script', function () {
    for (const name of ['Lab report 3', "Asha's notes (v2)", 'प्रयोगशाला']) {
      expect(escapeLatexText(name)).to.equal(name)
    }
  })

  it('writes the signs that LaTeX reads as commands', function () {
    expect(escapeLatexText('R&D: 100% a_b #2 $5 {x}')).to.equal(
      'R\\&D: 100\\% a\\_b \\#2 \\$5 \\{x\\}'
    )
    expect(escapeLatexText('C:\\x ~ x^2 <b> a|b')).to.equal(
      'C:\\textbackslash{}x \\textasciitilde{} x\\textasciicircum{}2 ' +
        '\\textless{}b\\textgreater{} a\\textbar{}b'
    )
  })

  it('stays on one line, and is empty for no name', function () {
    expect(escapeLatexText('a\n\nb')).to.equal('a b')
    expect(escapeLatexText(undefined)).to.equal('')
  })
})
