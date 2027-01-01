import { describe, expect, it } from 'vitest'
import LatexHelper from '../../../../app/src/Features/Helpers/LatexHelper.mjs'

const { escapeLatexText, hasDevanagari, printedName } = LatexHelper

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

  it('puts the Hindi of a name in its own font', function () {
    expect(printedName('प्रयोगशाला रिपोर्ट 3')).to.equal(
      '\\texthindi{प्रयोगशाला रिपोर्ट} 3'
    )
    expect(printedName('Notes & नोट्स')).to.equal(
      'Notes \\& \\texthindi{नोट्स}'
    )
    expect(hasDevanagari('Notes नोट्स')).to.equal(true)
    expect(hasDevanagari('Über 3')).to.equal(false)
    expect(hasDevanagari(undefined)).to.equal(false)
  })

  it('leaves emoji out of a name, and nothing else', function () {
    expect(printedName('Plan 🚀 2027 👩🏽‍🔬 🇮🇳 #1*')).to.equal('Plan 2027 \\#1*')
    expect(printedName('🎉')).to.equal('')
    const flag =
      '\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}'
    expect(printedName(flag)).to.equal('')
    expect(printedName('☀\uFE0E')).to.equal('')
    expect(printedName('Lab™ ©')).to.equal('Lab™ ©')
  })

  it('uses the same Hindi characters to choose the font and write the name', function () {
    expect(hasDevanagari('। ॥')).to.equal(true)
    expect(printedName('। ॥')).to.equal('\\texthindi{। ॥}')
    expect(printedName('नोट्स १२% & \\ क।')).to.equal(
      '\\texthindi{नोट्स १२}\\% \\& \\textbackslash{} \\texthindi{क।}'
    )
    expect(printedName('Lab\u200d')).to.equal('Lab\u200d')
  })
})
