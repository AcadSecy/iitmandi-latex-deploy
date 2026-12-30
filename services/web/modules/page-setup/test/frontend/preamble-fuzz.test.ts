import { expect } from 'chai'
import {
  applyPageSetup,
  lineChanges,
  maskComments,
  readPageSetup,
} from '../../frontend/js/preamble'
import { logoInsertion } from '../../../iitmandi-logo/frontend/js/logo-insertion'

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const EXTRAS = [
  '\\usepackage{amsmath}',
  '\\usepackage{geometry}',
  '\\usepackage{setspace}',
  '\\doublespacing',
  '\\newcommand{\\hindi}{क्ष\u200Dत्र}',
  '% comment with \\begin{document} 😀 مرحبا \\',
  '\\title{Title \u2028 line}',
]

describe('preamble random line endings and comments', function () {
  this.timeout(3000)

  it('stops % comments at CR, CRLF, and LF and preserves unrelated lines', function () {
    const rng = mulberry32(44444)
    const endings = ['\n', '\r\n', '\r']
    const marker = '% KEEP-ME 😀 क्ष\u200Dत्र مرحبا \\'

    for (let i = 0; i < 300; i++) {
      const nl = endings[Math.floor(rng() * endings.length)]
      const count = Math.floor(rng() * 5)
      const lines = ['\\documentclass{article}', marker]
      for (let j = 0; j < count; j++) {
        lines.push(EXTRAS[Math.floor(rng() * EXTRAS.length)])
      }
      const doc =
        lines.join(nl) +
        `${nl}\\begin{document}${nl}Hello${nl}\\end{document}${nl}`
      const masked = maskComments(doc)
      expect(masked).to.have.length(doc.length)
      expect(masked).to.include('\\begin{document}')

      const info = readPageSetup(doc)
      expect(info?.documentClass).to.equal('article')

      const updated = applyPageSetup(doc, {
        fontSize: rng() < 0.5 ? '11pt' : '12pt',
        margin: rng() < 0.5 ? '2cm' : undefined,
      })
      expect(updated).to.include(marker)
      const changes = lineChanges(doc, updated)
      let recon = doc
      for (const ch of [...changes].sort((a, b) => b.from - a.from)) {
        recon = recon.slice(0, ch.from) + ch.insert + recon.slice(ch.to)
      }
      expect(recon).to.equal(updated)
    }

    const crDoc =
      '\\documentclass{article}\r% comment\r\\begin{document}\rhello\r\\end{document}\r'
    expect(readPageSetup(crDoc)?.documentClass).to.equal('article')
    expect(
      logoInsertion(crDoc, 50, 'logo.jpg').some(c =>
        c.insert.includes('graphicx')
      )
    ).to.equal(true)
  })
})
