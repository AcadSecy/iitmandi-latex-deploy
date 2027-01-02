import { expect } from 'chai'
import { startMathJax } from '../../../latex-practice/test/frontend/helpers/mathjax'
import {
  Look,
  parseQuantity,
  quantityLatex,
  quantityPreview,
  shiftedDigits,
} from '../../frontend/js/quantity'
import { commandsFor } from '../../frontend/js/siunitx-style'
import {
  parseUnit,
  typedUnit,
  unitArgument,
  unitText,
} from '../../frontend/js/unit-names'

const LOOK: Look = { commands: 'qty', per: 'power', isCompact: false }

const read = (text: string) => {
  const reading = parseQuantity(text)
  if ('problem' in reading) {
    throw new Error(`${text}: ${JSON.stringify(reading.problem)}`)
  }
  return reading
}
const latex = (text: string, look: Partial<Look> = {}) =>
  quantityLatex(read(text).quantity, { ...LOOK, ...look })
const unit = (text: string) => {
  const reading = parseUnit(text)
  return 'unit' in reading ? typedUnit(reading.unit) : reading.problem.kind
}

const SAMPLES: [string, string][] = [
  ['5.2e3 kg m/s^2', '\\qty{5.2e3}{\\kilo\\gram\\metre\\per\\second\\squared}'],
  ['3.0 10^8 m/s', '\\qty{3.0e8}{\\metre\\per\\second}'],
  ['3.0 x 10^8 m/s', '\\qty{3.0e8}{\\metre\\per\\second}'],
  ['3.0×10⁸ m s⁻¹', '\\qty{3.0e8}{\\metre\\per\\second}'],
  ['3.0 * 10^-8 m', '\\qty{3.0e-8}{\\metre}'],
  ['6.63 x 10-34 J s', '\\qty{6.63e-34}{\\joule\\second}'],
  ['10^8 m', '\\qty{e8}{\\metre}'],
  ['25 degC', '\\qty{25}{\\degreeCelsius}'],
  ['25°C', '\\qty{25}{\\degreeCelsius}'],
  ['25 deg C', '\\qty{25}{\\degreeCelsius}'],
  ['30 deg', '\\qty{30}{\\degree}'],
  ['45 %', '\\qty{45}{\\percent}'],
  [
    '4.70 +- 0.05 mm',
    '\\qty[separate-uncertainty]{4.70 +- 0.05}{\\milli\\metre}',
  ],
  [
    '4.70 ± 0.05 mm',
    '\\qty[separate-uncertainty]{4.70 +- 0.05}{\\milli\\metre}',
  ],
  [
    '(4.70+/-0.05) mm',
    '\\qty[separate-uncertainty]{4.70 +- 0.05}{\\milli\\metre}',
  ],
  ['4.70(5) mm', '\\qty[separate-uncertainty]{4.70 +- 0.05}{\\milli\\metre}'],
  [
    '(1.60 +- 0.03) x 10^-19 C',
    '\\qty[separate-uncertainty]{1.60 +- 0.03 e-19}{\\coulomb}',
  ],
  ['4.7e3 +- 50 m', '\\qty[separate-uncertainty]{4.7 +- 0.050 e3}{\\metre}'],
  ['5.02 +- 2% V', '\\qty[separate-uncertainty]{5.02 +- 0.10}{\\volt}'],
  ['5.02 ± 2 % V', '\\qty[separate-uncertainty]{5.02 +- 0.10}{\\volt}'],
  ['1.2e3 +- 10% V', '\\qty[separate-uncertainty]{1.2 +- 0.12 e3}{\\volt}'],
  ['50 +- 2 %', '\\qty[separate-uncertainty]{50 +- 2}{\\percent}'],
  ['9.95 +- 10% V', '\\qty[separate-uncertainty]{9.95 +- 1.0}{\\volt}'],
  ['5 +- -2% V', '\\qty[separate-uncertainty]{5 +- -0.10}{\\volt}'],
  [
    '50 +- 2 %/s',
    '\\qty[separate-uncertainty]{50 +- 2}{\\percent\\per\\second}',
  ],
  ['50 +- 2% 1/s', '\\qty[separate-uncertainty]{50 +- 1.0}{\\per\\second}'],
  ['50 +- 2% %', '\\qty[separate-uncertainty]{50 +- 1.0}{\\percent}'],
  ['1e-3 +- 2e-4', '\\num[separate-uncertainty]{1 +- 0.2 e-3}'],
  ['42', '\\num{42}'],
  ['-5.0', '\\num{-5.0}'],
  ['m/s', '\\unit{\\metre\\per\\second}'],
  ['1,5 V', '\\qty{1.5}{\\volt}'],
  ['1,23,456 m', '\\qty{123456}{\\metre}'],
  ['1 000 000 Hz', '\\qty{1000000}{\\hertz}'],
  ['.5 A', '\\qty{0.5}{\\ampere}'],
  ['5 1/s', '\\qty{5}{\\per\\second}'],
  ['10 to 20 cm', '\\qtyrange{10}{20}{\\centi\\metre}'],
  ['10-20', '\\numrange{10}{20}'],
  ["30° 15'", '\\ang{30;15;}'],
  ['30°15\'20"', '\\ang{30;15;20}'],
  ['1.5 atm', '\\qty{1.5}{atm}'],
  ['0.0821 L atm/(mol K)', '\\qty{0.0821}{L.atm.mol^{-1}.K^{-1}}'],
  ['5 eV', '\\qty{5}{\\electronvolt}'],
  ['3 apples', '\\qty{3}{apples}'],
  ['1.2 nV/Hz^(1/2)', '\\qty{1.2}{\\nano\\volt\\per\\hertz\\tothe{0.5}}'],
]

describe('numbers with units', function () {
  for (const [typed, code] of SAMPLES) {
    it(typed, function () {
      expect(latex(typed)).to.equal(code)
    })
  }

  it('reads units in many ways', function () {
    for (const [typed, expected] of [
      ['kg m/s^2', 'kg m s^-2'],
      ['kg·m·s⁻²', 'kg m s^-2'],
      ['kg.m.s-2', 'kg m s^-2'],
      ['kg*m/s**2', 'kg m s^-2'],
      ['N-m', 'N m'],
      ['J/(mol K)', 'J mol^-1 K^-1'],
      ['J/mol/K', 'J mol^-1 K^-1'],
      ['W/(m^2 K^4)', 'W m^-2 K^-4'],
      ['(m/s)^2', 'm^2 s^-2'],
      ['m2', 'm^2'],
      ['um', 'µm'],
      ['μF', 'µF'],
      ['kohm', 'kΩ'],
      ['MΩ', 'MΩ'],
      ['min', 'min'],
      ['mmol', 'mmol'],
      ['mm', 'mm'],
      ['cd', 'cd'],
      ['dB', 'dB'],
      ['ml', 'mL'],
      ['Pa', 'Pa'],
      ['hPa', 'hPa'],
      ['kWh', 'kWh'],
      ['kilometres per hour', 'km h^-1'],
      ['metres per second squared', 'm s^-2'],
      ['Newton', 'N'],
      ['microseconds', 'µs'],
      ['square metre', 'm^2'],
      ['cubic centimetres', 'cm^3'],
      ['kgs', 'kg'],
      ['secs', 's'],
      ['mbar', 'mbar'],
      ['angstrom', 'Å'],
      ['ms', 'ms'],
      ['T', 'T'],
      // two symbols without a space
      ['Nm', 'N m'],
      ['kNm', 'kN m'],
      ['Nm^2/kg^2', 'N m^2 kg^-2'],
      ['J/Nm^2', 'J N^-1 m^-2'],
      ['mAh', 'mA h'],
      ['Js', 'J s'],
      ['Pas', 'Pa s'],
      ['nm', 'nm'],
      ['mV', 'mV'],
      ['Wh', 'Wh'],
      ['mm Hg', 'mmHg'],
      ['cc', 'cm^3'],
      ['rev/min', 'rev min^-1'],
    ]) {
      expect(unit(typed), typed).to.equal(expected)
    }
  })

  it('corrects small and capital letters, and says so', function () {
    for (const [typed, expected] of [
      ['Kg', 'kg'],
      ['KG', 'kg'],
      ['khz', 'kHz'],
      ['Mpa', 'MPa'],
      ['hz', 'Hz'],
      ['Mev', 'MeV'],
      ['KM', 'km'],
    ]) {
      const reading = parseUnit(typed)
      if (!('unit' in reading)) throw new Error(typed)
      expect(typedUnit(reading.unit), typed).to.equal(expected)
      expect(reading.notes[0]).to.deep.equal({
        kind: 'case',
        typed,
        read: expected,
      })
    }
  })

  it('tells what may be meant otherwise', function () {
    expect(read('8.314 J/mol K').notes).to.deep.equal([
      { kind: 'slash', below: 'mol' },
    ])
    expect(read('8.314 J/mol/K').notes).to.deep.equal([])
    expect(read('9.8 ms-2').notes).to.deep.equal([
      { kind: 'milli', typed: 'ms^-2', apart: 'm s^-2' },
    ])
    expect(read('9.8 m s-2').notes).to.deep.equal([])
    expect(read('5 V/ms').notes).to.deep.equal([])
    expect(read('25 C').notes).to.deep.equal([{ kind: 'coulomb' }])
    expect(read('3 apples').notes).to.deep.equal([
      { kind: 'unknown', typed: 'apples' },
    ])
    expect(read('1,234 m').notes).to.deep.equal([
      { kind: 'thousands', typed: '1,234', read: '1234' },
    ])
  })

  it('refuses what it can not read', function () {
    for (const text of [
      '',
      '3.0.5 m',
      '5 7 m',
      '5 m/(s',
      '5 m)',
      '5 m^',
      '5 m^x',
      '5 {',
      '5 \\kilo',
      '5 m/',
      '1,2,3 m',
      '4.7 +- m',
      '&',
      '(((((((',
      '5 m^0',
    ]) {
      expect(parseQuantity(text), text).to.have.property('problem')
    }
  })

  it('keeps every sign that means something to LaTeX out', function () {
    for (const text of ['5 a%b', '5 _', '5 m&s', '5 #', '5 किलो']) {
      const reading = parseQuantity(text)
      if ('quantity' in reading) {
        expect(quantityLatex(reading.quantity, LOOK)).to.match(
          /^\\qty\{5\}\{(?:\\text\{[^%&#_]*\}|[^%&#_]*)\}$/
        )
      }
    }
  })

  it('writes for version 2 and other looks', function () {
    expect(latex('5 m/s', { commands: 'SI' })).to.equal(
      '\\SI{5}{\\metre\\per\\second}'
    )
    expect(latex('m/s', { commands: 'SI', per: 'symbol' })).to.equal(
      '\\si[per-mode=symbol]{\\metre\\per\\second}'
    )
    expect(latex('1 to 2 m', { commands: 'SI' })).to.equal(
      '\\SIrange{1}{2}{\\metre}'
    )
    expect(latex('4.70(5) m/s', { per: 'fraction' })).to.equal(
      '\\qty[separate-uncertainty, per-mode=fraction]{4.70 +- 0.05}{\\metre\\per\\second}'
    )
    expect(latex('4.70(5) m', { isCompact: true })).to.equal(
      '\\qty{4.70(5)}{\\metre}'
    )
  })

  it('moves the point without rounding', function () {
    expect(shiftedDigits('5', -2)).to.equal('0.05')
    expect(shiftedDigits('50', -3)).to.equal('0.050')
    expect(shiftedDigits('0.05', 3)).to.equal('50')
    expect(shiftedDigits('1.234', 2)).to.equal('123.4')
    expect(shiftedDigits('12', 2)).to.equal('1200')
    expect(shiftedDigits('-0.5', -1)).to.equal('-0.05')
  })

  it('shows it as siunitx does', function () {
    const preview = (text: string, look: Partial<Look> = {}) =>
      quantityPreview(read(text).quantity, { ...LOOK, ...look })
    expect(preview('12345.67891 m')).to.equal('12\\,345.678\\,91\\,\\mathrm{m}')
    expect(preview('1234.5678')).to.equal('1234.5678')
    expect(preview('4.70(5) mm')).to.equal('(4.70 \\pm 0.05)\\,\\mathrm{mm}')
    expect(preview('4.70(5)e3', { isCompact: true })).to.equal(
      '4.70(5) \\times 10^{3}'
    )
    expect(preview('4.7 +- 0.05', { isCompact: true })).to.equal('4.70(5)')
    expect(preview('4.7 +- 0.05')).to.equal('4.70 \\pm 0.05')
    expect(preview('4.700 +- 0.05')).to.equal('4.700 \\pm 0.050')
    expect(preview('470 +- 20', { isCompact: true })).to.equal('470(20)')
    expect(preview('30 deg')).to.equal('30\\mathrm{{}^{\\circ}}')
    expect(preview('5 J/(mol K)', { per: 'symbol' })).to.equal(
      '5\\,\\mathrm{J}/(\\mathrm{mol}\\,\\mathrm{K})'
    )
  })

  it('writes units as text', function () {
    const reading = parseUnit('kg m^-3')
    expect('unit' in reading && unitText(reading.unit)).to.equal('kg m⁻³')
    expect('unit' in reading && unitArgument(reading.unit)).to.equal(
      '\\kilo\\gram\\per\\metre\\cubed'
    )
  })

  describe('with MathJax', function () {
    let running: ReturnType<typeof startMathJax>
    before(function () {
      running = startMathJax()
    })
    after(async function () {
      await running.stop()
    })
    it('can be drawn', async function () {
      for (const [typed] of SAMPLES) {
        for (const per of ['power', 'symbol', 'fraction'] as const) {
          const code = quantityPreview(read(typed).quantity, { ...LOOK, per })
          const math = await running.MathJax.tex2svgPromise(code)
          expect(math.querySelector('[data-mjx-error]'), code).to.equal(null)
        }
      }
    })
  })
})

describe('the commands that fit a project', function () {
  const main = (packages: string, body = '') =>
    `\\documentclass{article}\n${packages}\n\\begin{document}\n${body}\n\\end{document}`
  it('follows the project', function () {
    expect(commandsFor([])).to.equal('qty')
    expect(commandsFor([main('', '\\SI{5}{\\metre}')])).to.equal('SI')
    expect(
      commandsFor([main('', '\\SI{5}{\\metre} \\qty{5}{\\metre}')])
    ).to.equal('qty')
    expect(commandsFor([main('', '% \\SI{5}{\\metre}')])).to.equal('qty')
    expect(commandsFor([main(''), '\\si{\\metre}'])).to.equal('SI')
  })
  it('leaves \\qty to the physics package', function () {
    expect(commandsFor([main('\\usepackage{physics}', '\\qty(x)')])).to.equal(
      'SI'
    )
    expect(commandsFor([main('% \\usepackage{physics}')])).to.equal('qty')
    expect(commandsFor([main('', 'The physics of it')])).to.equal('qty')
  })
})
