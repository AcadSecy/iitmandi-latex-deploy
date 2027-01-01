import { expect } from 'chai'
import { ELEMENTS } from '../../frontend/js/elements'
import { amounts, molarMass, shortNumber } from '../../frontend/js/masses'
import { Substance } from '../../frontend/js/reaction'
import { read } from './reaction.test'

const massOf = (text: string) => molarMass(read(text).sides[0][0] as Substance)!

describe('molar masses', function () {
  it('knows all the elements', function () {
    expect(ELEMENTS.size).to.equal(119)
    for (const [symbol, { value }] of ELEMENTS) {
      expect(value, symbol).to.be.within(1, 295)
    }
  })

  // values of data sheets, in g/mol
  for (const [formula, known] of [
    ['H2O', 18.015],
    ['CO2', 44.009],
    ['NaCl', 58.44],
    ['H2SO4', 98.08],
    ['HNO3', 63.01],
    ['HCl', 36.46],
    ['NaOH', 39.997],
    ['KMnO4', 158.03],
    ['K2Cr2O7', 294.18],
    ['C6H12O6', 180.16],
    ['CaCO3', 100.09],
    ['CuSO4.5H2O', 249.68],
    ['Na2S2O3.5H2O', 248.18],
    ['(NH4)2Fe(SO4)2.6H2O', 392.13],
    ['AgNO3', 169.87],
    ['BaCl2.2H2O', 244.26],
    ['Pb(NO3)2', 331.2],
    ['C10H16N2O8', 292.24],
    ['C2H5OH', 46.07],
    ['C9H8O4', 180.16],
    ['KI', 166.0],
    ['I2', 253.81],
    ['Fe2O3', 159.69],
    ['Al2O3', 101.96],
    ['HgCl2', 271.5],
    ['UO2', 270.03],
    ['H2PtCl6', 409.81],
    ['D2O', 20.03],
  ] as const) {
    it(formula, function () {
      expect(massOf(formula).value).to.be.closeTo(known, known * 1.5e-4)
    })
  }

  it('writes the digits that are known', function () {
    expect(massOf('H2O').text).to.equal('18.015')
    expect(massOf('NaCl').text).to.equal('58.44')
    expect(massOf('Pb').text).to.equal('207.2')
    expect(massOf('TcO2')).to.deep.include({ text: '130', oneIsotope: ['Tc'] })
  })

  it('has no mass for an electron', function () {
    expect(molarMass(read('e-').sides[0][0] as Substance)).to.equal(null)
  })

  it('works out how much goes together', function () {
    const shares = amounts(read('4 Fe + 3 O2 -> 2 Fe2O3'), 0, 10, 'g')!
    const [fe, o2, oxide] = shares
    expect(fe.gram).to.be.closeTo(10, 1e-9)
    // 10 / 55.845 = 0.17907 mol of Fe
    expect(o2.mol).to.be.closeTo(0.1343, 1e-5)
    expect(oxide.gram).to.be.closeTo(14.2973, 1e-3)
    expect(fe.gram! + o2.gram!).to.be.closeTo(oxide.gram!, 1e-9)
    const back = amounts(read('4 Fe + 3 O2 -> 2 Fe2O3'), 2, 500, 'mmol')!
    expect(back.map(({ mol }) => mol)).to.deep.equal([1, 0.75, 0.5])
    expect(amounts(read('H2 -> H2'), 0, 0, 'g')).to.equal(null)
    expect(amounts(read('H2 -> H2'), 5, 1, 'g')).to.equal(null)
  })

  it('writes short numbers', function () {
    expect(shortNumber(12.34567)).to.equal('12.35')
    expect(shortNumber(0.0125)).to.equal('0.01250')
    expect(shortNumber(9.99996)).to.equal('10.00')
    expect(shortNumber(0.0000125)).to.equal('1.250 × 10⁻⁵')
    expect(shortNumber(123456)).to.equal('123500')
  })
})
