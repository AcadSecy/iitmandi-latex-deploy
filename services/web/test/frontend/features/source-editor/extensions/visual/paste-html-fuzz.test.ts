import { expect } from 'chai'
import { convertHtmlStringToLatex } from '@/features/source-editor/extensions/visual/paste-html'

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

const TOKENS = [
  '<table>',
  '</table>',
  '<tr>',
  '</tr>',
  '<td>',
  '</td>',
  '<th>',
  '<td colspan="2">',
  '<td colspan="10000000">',
  '<td colspan="abc" rowspan="5000">',
  '<td rowspan="2">',
  '<b>',
  '</b>',
  '<i>',
  '</i>',
  '<p>',
  '</p>',
  '<br>',
  '&amp;',
  '%',
  '\\',
  '{',
  '}',
  '😀',
  'क्ष\u200Dत्र',
  'مرحبا',
  '\u2028',
  '\r\n',
  '\r',
  '\n',
  'text',
]

describe('convertHtmlStringToLatex random HTML and extreme spans', function () {
  this.timeout(3000)

  it('bounds table spans and finishes quickly on malformed HTML', function () {
    const rng = mulberry32(33333)
    for (let i = 0; i < 200; i++) {
      const count = 1 + Math.floor(rng() * 14)
      let html = ''
      for (let j = 0; j < count; j++) {
        html += TOKENS[Math.floor(rng() * TOKENS.length)]
      }
      const out = convertHtmlStringToLatex(html, rng() < 0.1 ? 1 : 0)
      if (out !== null) {
        expect(out.length).to.be.lessThan(20_000)
      }
    }

    const hugeColspan = convertHtmlStringToLatex(
      '<table><tr><td colspan="10000000">a</td></tr></table>',
      0
    )
    expect(hugeColspan).to.include('\\multicolumn{200}{l}{a}')
    expect(hugeColspan!.length).to.be.lessThan(2000)

    const hugeGrid = convertHtmlStringToLatex(
      '<table><tr><td colspan="5000" rowspan="5">a</td></tr><tr><td>b</td></tr><tr><td>c</td></tr><tr><td>d</td></tr><tr><td>e</td></tr></table>',
      0
    )
    expect(hugeGrid).to.include('\\multicolumn{200}{l}{\\multirow{5}{*}{a}}')
  })
})
