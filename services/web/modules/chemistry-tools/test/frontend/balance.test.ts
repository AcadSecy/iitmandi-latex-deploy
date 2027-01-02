import { expect } from 'chai'
import { Balance, balance, countSides } from '../../frontend/js/balance'
import { findHints } from '../../frontend/js/hints'
import { isSubstance, withCoefficients } from '../../frontend/js/reaction'
import { read } from './reaction.test'

const numbers = (text: string) => {
  const result = balance(read(text))
  return result.kind === 'found' ? result.coefficients.join(' ') : result.kind
}

describe('balancing', function () {
  // from textbooks
  for (const [text, expected] of [
    ['Fe + O2 -> Fe2O3', '4 3 2'],
    ['MnO4- + Fe2+ + H+ -> Mn2+ + Fe3+ + H2O', '1 5 8 1 5 4'],
    ['Cr2O72- + Fe2+ + H+ -> Cr3+ + Fe3+ + H2O', '1 6 14 2 6 7'],
    ['Cr2O72- + I- + H+ -> Cr3+ + I2 + H2O', '1 6 14 2 3 7'],
    ['MnO4- + C2O42- + H+ -> Mn2+ + CO2 + H2O', '2 5 16 2 10 8'],
    ['KMnO4 + HCl -> KCl + MnCl2 + H2O + Cl2', '2 16 2 2 8 5'],
    [
      'K2Cr2O7 + FeSO4 + H2SO4 -> K2SO4 + Cr2(SO4)3 + Fe2(SO4)3 + H2O',
      '1 6 7 1 1 3 7',
    ],
    ['Cu + HNO3 -> Cu(NO3)2 + NO + H2O', '3 8 3 2 4'],
    ['Cu + HNO3 -> Cu(NO3)2 + NO2 + H2O', '1 4 1 2 2'],
    ['C6H12O6 + O2 -> CO2 + H2O', '1 6 6 6'],
    ['C3H8 + O2 -> CO2 + H2O', '1 5 3 4'],
    ['C8H18 + O2 -> CO2 + H2O', '2 25 16 18'],
    ['FeS2 + O2 -> Fe2O3 + SO2', '4 11 2 8'],
    ['NH3 + O2 -> NO + H2O', '4 5 4 6'],
    ['Al + HCl -> AlCl3 + H2', '2 6 2 3'],
    ['Ca(OH)2 + H3PO4 -> Ca3(PO4)2 + H2O', '3 2 1 6'],
    ['P4 + OH- + H2O -> PH3 + H2PO2-', '1 3 3 1 3'],
    ['Cl2 + OH- -> Cl- + ClO3- + H2O', '3 6 5 1 3'],
    ['S2O32- + I2 -> S4O62- + I-', '2 1 1 2'],
    ['CuSO4.5H2O -> CuSO4 + H2O', '1 1 5'],
    ['CaSO4.1/2H2O + H2O -> CaSO4.2H2O', '2 3 2'],
    ['CaSO4.0.5H2O + H2O -> CaSO4.2H2O', '2 3 2'],
    ['CuSO4.1/7H2O + H2O -> CuSO4.H2O', '7 6 7'],
    ['CuSO4.1/9H2O + H2O -> CuSO4.H2O', '9 8 9'],
    ['CuSO4.1/12H2O + H2O -> CuSO4.H2O', '12 11 12'],
    ['Cu2+ + NH3 -> [Cu(NH3)4]2+', '1 4 1'],
    ['MnO4- + H+ + e- -> Mn2+ + H2O', '1 8 5 1 4'],
    ['Zn -> Zn2+ + e-', '1 1 2'],
    [
      'K4[Fe(CN)6] + H2SO4 + H2O -> K2SO4 + FeSO4 + (NH4)2SO4 + CO',
      '1 6 6 2 1 3 6',
    ],
    [
      '[Cr(N2H4CO)6]4[Cr(CN)6]3 + KMnO4 + H2SO4 -> K2Cr2O7 + MnSO4 + CO2 + KNO3 + K2SO4 + H2O',
      '10 1176 1399 35 1176 420 660 223 1879',
    ],
    ['CH4 + O2 -> CO2 + H2O + heat', '1 2 1 2'],
    ['N2 + H2 <=>[Fe][450 °C] NH3', '1 3 2'],
  ]) {
    it(text, function () {
      expect(numbers(text)).to.equal(expected)
      const reaction = read(text)
      const result = balance(reaction) as Extract<Balance, { kind: 'found' }>
      const balanced = withCoefficients(reaction, result.coefficients)
      expect(countSides(balanced)!.every(row => row.isBalanced)).to.equal(true)
      // counted by hand, without the fractions
      const total = new Map<string, number>()
      balanced.sides.forEach((side, i) =>
        side.filter(isSubstance).forEach(({ atoms, charge, coefficient }) => {
          const counts = [...atoms].map(
            ([name, { n, d }]) => [name, Number(n) / Number(d)] as const
          )
          for (const [name, n] of [...counts, ['charge', charge] as const]) {
            total.set(
              name,
              (total.get(name) ?? 0) + Number(coefficient.n) * n * (i ? -1 : 1)
            )
          }
        })
      )
      expect([...total.values()].every(sum => sum === 0)).to.equal(true)
    })
  }

  it('does not mind the numbers that are there', function () {
    expect(numbers('7 H2 + 3 O2 -> 1/2 H2O')).to.equal('2 1 2')
  })

  it('balances hydrate fractions without rounding their atom counts', function () {
    expect(numbers('CuSO4.1/101H2O -> CuSO4 + H2O')).to.equal('101 101 1')
    expect(numbers('CuSO4.0.001H2O -> CuSO4 + H2O')).to.equal('1000 1000 1')
  })

  it('says when there is no way or more than one', function () {
    expect(balance(read('H2 + O2 -> NaCl'))).to.deep.equal({
      kind: 'one_side',
      elements: ['H', 'O', 'Na', 'Cl'],
    })
    expect(numbers('CO2 -> CO')).to.equal('none')
    expect(numbers('MnO4 + Fe2+ + H+ -> Mn2+ + Fe3+ + H2O')).to.equal(
      '1 6 8 1 6 4'
    )
    expect(numbers('Fe2+ -> Fe3+')).to.equal('charge')
    expect(
      balance(read('KMnO4 + H2O2 + H2SO4 -> K2SO4 + MnSO4 + H2O + O2'))
    ).to.deep.equal({ kind: 'many', ways: 2 })
    expect(numbers('CO + CO2 + H2 -> CH4 + H2O')).to.equal('many')
    expect(balance(read('H2 + O2 + H2O -> H2O2 + H2'))).to.have.property('kind')
    expect(balance(read('CO2 + O2 -> CO'))).to.deep.equal({
      kind: 'wrong_side',
      formulas: ['O2'],
    })
    expect(balance(read('Fe + O2 + O3 -> Fe2O3 + O2')).kind).to.equal('many')
    expect(numbers('H2 -> O2 -> H2O')).to.equal('not_one_arrow')
    expect(numbers('H2 + O2')).to.equal('not_one_arrow')
  })

  it('counts both sides', function () {
    const rows = countSides(read('2MnO4- + Fe2+ + 1/2O2 -> Mn2+ + Fe3+'))!
    const written = rows.map(({ element, left, right, isBalanced }) => [
      element,
      Number(left.n) / Number(left.d),
      Number(right.n) / Number(right.d),
      isBalanced,
    ])
    expect(written).to.deep.equal([
      ['Mn', 2, 1, false],
      ['O', 9, 0, false],
      ['Fe', 1, 1, true],
      [null, 0, 5, false],
    ])
    expect(
      countSides(read('H2O -> H2 + O2'))!.map(r => r.element)
    ).to.deep.equal(['H', 'O'])
  })
})

describe('hints', function () {
  it('finds ions without a charge', function () {
    const [hint] = findHints(read('MnO4 + Fe2+ + H+ -> Mn2+ + Fe3+ + H2O'))
    expect(hint).to.deep.equal({
      kind: 'charge',
      formula: 'MnO4',
      better: 'MnO4^-',
      text: 'MnO4^- + Fe2+ + H+ -> Mn2+ + Fe3+ + H2O',
    })
    expect(findHints(read('SO3 + H2O -> H2SO4'))).to.deep.equal([])
  })

  it('finds Co that was meant as CO', function () {
    const [hint] = findHints(read('Co + O2 -> CO2'))
    expect(hint).to.include({ kind: 'capitals', formula: 'Co', better: 'CO' })
    expect(numbers(hint.text)).to.equal('2 1 2')
    expect(findHints(read('CO + Cl2 -> CoCl2'))[0]).to.include({
      better: 'Co',
      text: 'Co + Cl2 -> CoCl2',
    })
  })
})
