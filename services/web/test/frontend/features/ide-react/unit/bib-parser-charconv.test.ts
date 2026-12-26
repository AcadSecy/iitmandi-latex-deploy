import { expect } from 'chai'
import Bib2Json from '@/features/ide-react/references/bib2json'

describe('Bib2Json character conversion', function () {
  const referenceDecode = (raw: string, conv: [RegExp, string][]) => {
    for (let i = 0; i < conv.length && raw.indexOf('\\') !== -1; i++) {
      raw = raw.replace(conv[i][0], conv[i][1])
    }
    return raw
  }

  it('matches sequential CHARCONV_ replacement on accents, duplicates, prefixes and \\textbackslash', function () {
    const parser = new (Bib2Json as any)(() => {})
    const conv: [RegExp, string][] = parser.CHARCONV_
    const samples = [
      '',
      'M\\"{u}ller and Ren\\\'{e}',
      '\\textbackslash pm and \\textbackslash \\"{a}',
      '\\\\textbackslash pm ',
      '\\cyrchar\\CYRYO and \\cyrchar\\C',
      '\\cdot and \\AA and \\ElsevierGlyph{E25E}',
      '\\stackrel{*}{=} and \\stackrel}{=}, \\stackrel{}{=}, \\stackrel{{}{=}',
      '\\not\\preceq ',
      'Plain text with no backslashes and हिंदी',
      'Unknown \\foo command',
      'a'.repeat(20000) + ' M\\"{u}ller',
    ]
    for (const sample of samples) {
      expect(parser.applyCharConv_(sample), sample.slice(0, 60)).to.equal(
        referenceDecode(sample, conv)
      )
    }

    // Check every single rule in CHARCONV_ against sequential replacement.
    for (let i = 0; i < conv.length; i++) {
      const sample = conv[i][0].source.replace(/\\(.)/g, '$1')
      expect(parser.applyCharConv_(sample), `rule ${i}: ${sample}`).to.equal(
        referenceDecode(sample, conv)
      )
    }
  })

  it('runs far fewer regex replace calls than the full CHARCONV_ table', function () {
    const parser = new (Bib2Json as any)(() => {})
    const origReplace = String.prototype.replace
    let calls = 0
    String.prototype.replace = function (
      this: string,
      ...args: Parameters<String['replace']>
    ) {
      calls++
      return origReplace.apply(this, args as any)
    } as typeof String.prototype.replace
    try {
      const decoded = parser.applyCharConv_('M\\"{u}ller and Ren\\\'{e}')
      expect(decoded).to.equal('Müller and René')
    } finally {
      String.prototype.replace = origReplace
    }
    expect(calls).to.equal(11)

    calls = 0
    String.prototype.replace = function (
      this: string,
      ...args: Parameters<String['replace']>
    ) {
      calls++
      return origReplace.apply(this, args as any)
    } as typeof String.prototype.replace
    try {
      parser.applyCharConv_('Plain author name')
    } finally {
      String.prototype.replace = origReplace
    }
    expect(calls).to.equal(0)
  })
})
