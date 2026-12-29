import { expect } from 'chai'
import { writeOutUnits } from '@/features/mathjax/siunitx'

describe('commands of siunitx in a formula', function () {
  for (const [tex, result] of [
    ['\\SI{5}{\\metre}', '{5\\,\\mathrm{m}}'],
    ['v = \\SI{5}{\\metre\\per\\second} t', 'v = {5\\,\\mathrm{m\\,s^{-1}}} t'],
    [
      '\\qty{9.81}{\\metre\\per\\second\\squared}',
      '{9.81\\,\\mathrm{m\\,s^{-2}}}',
    ],
    ['\\qty[per-mode = symbol]{3e8}{m/s}', '{3\\times10^{8}\\,\\mathrm{m/s}}'],
    ['\\SI{1.6e-19}{\\coulomb}', '{1.6\\times10^{-19}\\,\\mathrm{C}}'],
    ['\\SI{25}{\\degreeCelsius}', '{25\\,\\mathrm{{^{\\circ}C}}}'],
    ['\\SI{90}{\\degree}', '{90\\mathrm{{^{\\circ}}}}'],
    ['\\SI{5}{\\kg\\per\\cubic\\metre}', '{5\\,\\mathrm{kg\\,m^{-3}}}'],
    ['\\si{\\square\\centi\\metre}', '{\\mathrm{cm^{2}}}'],
    ['\\unit{\\micro\\metre\\tothe{4}}', '{\\mathrm{µm^{4}}}'],
    ['\\unit{kg.m^2}', '{\\mathrm{kg\\,m^2}}'],
    ['\\si{\\uA}', '{\\mathrm{µA}}'],
    ['\\num{e-3} + \\num{1,5 +- 0,2}', '{10^{-3}} + {1.5 \\pm  0.2}'],
    ['\\ang{12;30;}', "{{12}^{\\circ}{30}'}"],
    [
      '\\frac{\\SI{1}{\\V}}{\\SI{2}{\\A}}',
      '\\frac{{1\\,\\mathrm{V}}}{{2\\,\\mathrm{A}}}',
    ],
    ['x \\\\num{1} \\\\\\num{2}', 'x \\\\num{1} \\\\{2}'],
    [
      '\\unit{\\text{counts}\\per\\second}',
      '{\\mathrm{\\text{counts}\\,s^{-1}}}',
    ],
    ['\\unit{\\frac{mol}{L}}', '{\\mathrm{\\frac{mol}{L}}}'],
    ['\\unit{m\\,s^{-1}}', '{\\mathrm{m\\,s^{-1}}}'],
    ['\\unit{\\per m^2}', '{\\mathrm{{m^2}^{-1}}}'],
    ['\\unit{\\per\\second\\tothe{-2}}', '{\\mathrm{s^{2}}}'],
    ['\\SI{5}{\\molar}', '{5\\,\\mathrm{\\molar}}'],
    ['\\numrange{1}{e3}', '{1\\text{ to }10^{3}}'],
    [
      '\\SIrange[range-units = repeat]{10}{20}{\\metre\\per\\second}',
      '{10\\,\\mathrm{m\\,s^{-1}}\\text{ to }20\\,\\mathrm{m\\,s^{-1}}}',
    ],
    [
      '\\qtyrange{0}{90}{\\degree}',
      '{0\\mathrm{{^{\\circ}}}\\text{ to }90\\mathrm{{^{\\circ}}}}',
    ],
    ['\\numlist{1;2;3}', '{1\\text{, }2\\text{ and }3}'],
    ['\\numlist{1;2}', '{1\\text{ and }2}'],
    ['\\numlist{1}', '{1}'],
    [
      '\\qtylist{1;2,5}{\\kg}',
      '{1\\,\\mathrm{kg}\\text{ and }2.5\\,\\mathrm{kg}}',
    ],
    ['\\SIlist{5}{\\metre}', '{5\\,\\mathrm{m}}'],
  ]) {
    it(`writes out ${tex}`, function () {
      expect(writeOutUnits(tex)).to.equal(result)
    })
  }

  it('leaves other commands and unfinished ones alone', function () {
    for (const tex of [
      '\\qty(\\frac{a}{b})',
      '\\qty{\\frac{a}{b}} + c',
      '\\SI{5}',
      '\\SI{5}{\\metre',
      '\\SIrange{5}{6}',
      '\\number\\sigma\\numproduct{1 x 2}',
      '\\num',
    ]) {
      expect(writeOutUnits(tex)).to.equal(tex)
    }
  })

  it('leaves a command that the document defines itself', function () {
    const definitions =
      '\\newcommand{\\unit}[1]{\\,\\mathrm{#1}}\n\\def\\num{N}\n\\newcommand{\\speed}{\\SI{5}{\\metre}}\n'
    const tex = '5\\unit{kg} \\num{x}'
    expect(writeOutUnits(tex, definitions)).to.equal(tex)
    expect(writeOutUnits('\\SI{5}{\\metre}', definitions)).to.equal(
      '{5\\,\\mathrm{m}}'
    )
  })

  it('writes out the commands inside a definition', function () {
    expect(
      writeOutUnits('\\newcommand{\\speed}[1]{\\SI{#1}{\\km\\per\\hour}}')
    ).to.equal('\\newcommand{\\speed}[1]{{#1\\,\\mathrm{km\\,h^{-1}}}}')
  })
})
