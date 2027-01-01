import { expect } from 'chai'
import {
  dividedBy,
  parseHeading,
  parseUnit,
  unitLatex,
  unitText,
} from '../../frontend/js/units'

const unitOf = (heading: string) => {
  const { name, unit } = parseHeading(heading)
  return [name, unit && unitText(unit)]
}

describe('line fit: units in headings', function () {
  it('finds the unit in the usual ways to write it', function () {
    expect(unitOf('Voltage (mV)')).to.deep.equal(['Voltage', 'mV'])
    expect(unitOf('Voltage [mV]')).to.deep.equal(['Voltage', 'mV'])
    expect(unitOf('Voltage / mV')).to.deep.equal(['Voltage', 'mV'])
    expect(unitOf('Time in s')).to.deep.equal(['Time', 's'])
    expect(unitOf('T (°C)')).to.deep.equal(['T', '°C'])
    expect(unitOf('Resistance (kΩ)')).to.deep.equal(['Resistance', 'kΩ'])
    expect(unitOf('a (m/s^2)')).to.deep.equal(['a', 'm/s²'])
    expect(unitOf('a (m s⁻²)')).to.deep.equal(['a', 'm/s²'])
    expect(unitOf('Heat capacity (J/(mol K))')).to.deep.equal([
      'Heat capacity',
      'J mol⁻¹ K⁻¹',
    ])
    expect(unitOf('1/T (1/K)')).to.deep.equal(['1/T', 'K⁻¹'])
    expect(unitOf('T^2 (s^2)')).to.deep.equal(['T^2', 's²'])
  })

  it('takes nothing else for a unit', function () {
    for (const heading of [
      'Voltage',
      'Height (average)',
      'Length (run 2)',
      'x / y',
      'f(x)',
      'Flow in pipe',
      '',
    ]) {
      expect(parseHeading(heading)).to.deep.equal({ name: heading, unit: null })
    }
    // this can mean two things
    expect(parseUnit('J/mol K')).to.equal(null)
  })

  it('divides units', function () {
    const slope = (y: string, x: string) =>
      unitText(dividedBy(parseUnit(y)!, parseUnit(x)!))
    expect(slope('N', 'm')).to.equal('N/m')
    expect(slope('m/s', 's')).to.equal('m/s²')
    expect(slope('cm', 'cm')).to.equal('')
    expect(slope('V', 'm/s')).to.equal('V s/m')
    expect(slope('s^2', 'm')).to.equal('s²/m')
    // mV and V are kept apart, no number is changed
    expect(slope('mV', 'V')).to.equal('mV/V')
    expect(unitText(dividedBy([], parseUnit('s')!))).to.equal('s⁻¹')
  })

  it('writes them upright in LaTeX', function () {
    const latex = (unit: string) => unitLatex(parseUnit(unit)!)
    expect(latex('m/s^2')).to.equal('\\mathrm{m/s^{2}}')
    expect(latex('kΩ')).to.equal('\\mathrm{k\\Omega}')
    expect(latex('µm')).to.equal('\\mathrm{\\mu m}')
    expect(latex('\u03bcm')).to.equal('\\mathrm{\\mu m}')
    expect(latex('°C')).to.equal('\\mathrm{{}^{\\circ}C}')
    expect(latex('%')).to.equal('\\mathrm{\\%}')
    expect(latex('J/(mol K)')).to.equal('\\mathrm{J\\,mol^{-1}\\,K^{-1}}')
    expect(unitLatex([])).to.equal('')
  })

  it('takes no quantity for a unit', function () {
    for (const heading of [
      'N / N0',
      'ln(V)',
      'log10(A)',
      'sqrt(h)',
      'x(t)',
      'Time (t)',
      'Temperature (T)',
      'Distance (d)',
    ]) {
      expect(parseHeading(heading), heading).to.deep.equal({
        name: heading,
        unit: null,
      })
    }
    for (const heading of ['V(V)', 'Time t (s)', 'Time (ms)', 'B (T)']) {
      expect(parseHeading(heading).unit, heading).to.have.length(1)
    }
  })
})
