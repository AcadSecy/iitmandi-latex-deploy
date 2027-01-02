import { expect } from 'chai'
import {
  isSubstance,
  plainText,
  readReaction,
  Reaction,
  Substance,
  typedReaction,
  withArrow,
} from '../../frontend/js/reaction'

export const read = (text: string): Reaction => {
  const reading = readReaction(text)
  if ('problem' in reading) {
    throw new Error(`${text}: ${JSON.stringify(reading.problem)}`)
  }
  return reading.reaction
}
const one = (text: string) => {
  const [[member, ...rest]] = read(text).sides
  expect(rest).to.have.length(0)
  return member as Substance
}
const atoms = (text: string) =>
  Object.fromEntries(
    [...one(text).atoms].map(([name, { n, d }]) => [
      name,
      Number(n) / Number(d),
    ])
  )
const sides = (text: string) =>
  read(text).sides.map(side =>
    side.map(member =>
      isSubstance(member)
        ? `${member.core}${member.charge ? `|${member.charge}` : ''}`
        : member.word
    )
  )

describe('reading a reaction', function () {
  it('counts atoms', function () {
    expect(atoms('Fe2O3')).to.deep.equal({ Fe: 2, O: 3 })
    expect(atoms('Ca(OH)2')).to.deep.equal({ Ca: 1, O: 2, H: 2 })
    expect(atoms('(NH4)2Fe(SO4)2.6H2O')).to.deep.equal({
      N: 2,
      H: 20,
      Fe: 1,
      S: 2,
      O: 14,
    })
    expect(atoms('CuSO4.5H2O')).to.deep.equal({ Cu: 1, S: 1, O: 9, H: 10 })
    expect(atoms('CuSO4·5H₂O')).to.deep.equal({ Cu: 1, S: 1, O: 9, H: 10 })
    expect(atoms('CaSO4.1/2H2O')).to.deep.equal({ Ca: 1, S: 1, O: 4.5, H: 1 })
    expect(atoms('CaSO4.0.5H2O')).to.deep.equal({ Ca: 1, S: 1, O: 4.5, H: 1 })
    expect(atoms('K4[Fe(CN)6]')).to.deep.equal({ K: 4, Fe: 1, C: 6, N: 6 })
    expect(atoms('CH3-CH2-OH')).to.deep.equal({ C: 2, H: 6, O: 1 })
  })

  it('reads charges in all the ways they are typed', function () {
    for (const [text, core, charge] of [
      ['Fe3+', 'Fe', 3],
      ['Fe^3+', 'Fe', 3],
      ['Fe^{3+}', 'Fe', 3],
      ['Fe 3+', 'Fe', 3],
      ['Fe+3', 'Fe', 3],
      ['Fe³⁺', 'Fe', 3],
      ['Ca++', 'Ca', 2],
      ['Na+', 'Na', 1],
      ['O2-', 'O', -2],
      ['S2-', 'S', -2],
      ['Hg22+', 'Hg2', 2],
      ['I3-', 'I3', -1],
      ['N3-', 'N3', -1],
      ['C60-', 'C60', -1],
      ['MnO4-', 'MnO4', -1],
      ['NH4+', 'NH4', 1],
      ['H3O+', 'H3O', 1],
      ['OH-', 'OH', -1],
      ['SO42-', 'SO4', -2],
      ['SO4 2-', 'SO4', -2],
      ['SO4^2-', 'SO4', -2],
      ['SO₄²⁻', 'SO4', -2],
      ['SO4-2', 'SO4', -2],
      ['SO4(2-)', 'SO4', -2],
      ['Cr2O72-', 'Cr2O7', -2],
      ['Mo7O246-', 'Mo7O24', -6],
      ['C10H15+', 'C10H15', 1],
      ['[Cu(NH3)4]2+', '[Cu(NH3)4]', 2],
      ['[Fe(CN)6]3-', '[Fe(CN)6]', -3],
      ['Fe(CN)63-', 'Fe(CN)6', -3],
      ['CH3COO-', 'CH3COO', -1],
    ] as const) {
      const { core: c, charge: q } = one(text)
      expect([text, c, q]).to.deep.equal([text, core, charge])
    }
  })

  it('tells of a charge that has two readings', function () {
    expect(one('O2-').unclear).to.deep.equal({ read: 'O^2-', other: 'O2^-' })
    expect(one('I3-').unclear).to.deep.equal({ read: 'I3^-', other: 'I^3-' })
    expect(one('FeSCN2+').unclear).to.deep.equal({
      read: 'FeSCN2^+',
      other: 'FeSCN^2+',
    })
    for (const text of ['Fe3+', 'CH3+', 'NH4+', 'NO3-', 'FeSCN^2+']) {
      expect([text, one(text).unclear]).to.deep.equal([text, null])
    }
    expect(one('O2^-').unclear).to.equal(null)
  })

  it('tells a plus between substances from a charge', function () {
    const redox = [
      ['MnO4|-1', 'Fe|2', 'H|1'],
      ['Mn|2', 'Fe|3', 'H2O'],
    ]
    expect(sides('MnO4- + Fe2+ + H+ -> Mn2+ + Fe3+ + H2O')).to.deep.equal(redox)
    expect(sides('MnO4-+Fe2++H+->Mn2++Fe3++H2O')).to.deep.equal(redox)
    expect(sides('Fe+3O2->Fe2O3')).to.deep.equal([['Fe', 'O2'], ['Fe2O3']])
    expect(sides('Fe+3 + e- -> Fe+2')).to.deep.equal([
      ['Fe|3', 'e|-1'],
      ['Fe|2'],
    ])
    expect(sides('Ag+(aq) + Cl-(aq) -> AgCl(s) v')).to.deep.equal([
      ['Ag|1', 'Cl|-1'],
      ['AgCl'],
    ])
    expect(sides('H^+ (aq) + OH^- (aq) -> H2O (l)')).to.deep.equal([
      ['H|1', 'OH|-1'],
      ['H2O'],
    ])
    expect(sides('H+ (aq) + OH- (aq) -> H2O (l)')).to.deep.equal([
      ['H|1', 'OH|-1'],
      ['H2O'],
    ])
    expect(sides('Cu^2+ (aq) + 2 e^- -> Cu (s)')).to.deep.equal([
      ['Cu|2', 'e|-1'],
      ['Cu'],
    ])
    expect(sides('Ag^+ v -> Ag')).to.deep.equal([['Ag|1'], ['Ag']])
    expect(sides('H+ ^ -> H2')).to.deep.equal([['H|1'], ['H2']])
    for (const arrow of ['-->', '--->', '- -> ', '-=>']) {
      expect(sides(`Na++Cl${arrow}NaCl`), arrow).to.deep.equal([
        ['Na|1', 'Cl|-1'],
        ['NaCl'],
      ])
    }
  })

  it('takes many arrows and the conditions on them', function () {
    for (const [text, kind] of [
      ['A', null],
      ['H2 → H', '->'],
      ['H2 --> H', '->'],
      ['H2 => H', '->'],
      ['H2 = H', '->'],
      ['H2=H', '->'],
      ['H2 ⇌ H', '<=>'],
      ['H2 <==> H', '<=>'],
      ['H2 <=> H', '<=>'],
      ['H2 <-> H', '<->'],
      ['H2 \\rightarrow H', '->'],
    ]) {
      const reading = readReaction(text!)
      if (kind) {
        expect(
          'reaction' in reading && reading.reaction.arrows[0]?.kind,
          text!
        ).to.equal(kind)
      }
    }
    expect(read('CaCO3 ->[heat][900 °C] CaO + CO2').arrows).to.deep.equal([
      { kind: '->', above: 'heat', below: '900 °C' },
    ])
    expect(sides('Cu2+ + NH3 ->[Cu(NH3)4]2+')[1]).to.deep.equal([
      '[Cu(NH3)4]|2',
    ])
    expect(sides('CH2=CH2 + H2 = C2H6')).to.deep.equal([
      ['CH2=CH2', 'H2'],
      ['C2H6'],
    ])
  })

  it('reads numbers, states and heat', function () {
    const { coefficient, state, formula } = one('3/2 O2(g)')
    expect([coefficient.n, coefficient.d]).to.deep.equal([3n, 2n])
    expect([state, formula]).to.deep.equal(['g', 'O2'])
    expect(one('0.5 O2').coefficient.d).to.equal(2n)
    expect(one('2H2O').formula).to.equal('H2O')
    expect(sides('CH4 + 2O2 -> CO2 + 2H2O + heat')[1]).to.deep.equal([
      'CO2',
      'H2O',
      'heat',
    ])
  })

  it('takes LaTeX that is already there', function () {
    expect(plainText('\\ce{SO4^2- + Ba^2+ -> BaSO4 v}')).to.equal(
      'SO4^2- + Ba^2+ -> BaSO4 v'
    )
    expect(plainText('\\ce{H2} + \\ce{O2} -> \\ce{H2O}')).to.equal(
      'H2 + O2 -> H2O'
    )
    expect(
      sides('\\ce{Fe^{2+}} + \\ce{MnO4^-} -> \\ce{Fe^{3+}} + \\ce{Mn^{2+}}')
    ).to.deep.equal([
      ['Fe|2', 'MnO4|-1'],
      ['Fe|3', 'Mn|2'],
    ])
    expect(sides('$H_2O \\rightarrow H^{+} + OH^{-}$')).to.deep.equal([
      ['H2O'],
      ['H|1', 'OH|-1'],
    ])
  })

  it('helps with wrong capitals', function () {
    const offers = (text: string) => {
      const reading = readReaction(text)
      return 'suggestions' in reading
        ? reading.suggestions.map(({ formula }) => formula)
        : null
    }
    expect(offers('co + O2 -> CO2')).to.deep.equal(['Co', 'CO'])
    expect(offers('fe + O2 -> Fe2O3')![0]).to.equal('Fe')
    expect(offers('h2so4 -> SO3 + H2O')![0]).to.equal('H2SO4')
    expect(offers('CaCO3 -> cao + CO2')![0]).to.equal('CaO')
    expect(offers('NaCL')![0]).to.equal('NaCl')
    expect(offers('caco3')![0]).to.equal('CaCO3')
    expect(offers('mno4- -> Mn2+')![0]).to.equal('MnO4-')
    const reading = readReaction('2co(g) + O2 -> 2CO2')
    expect('suggestions' in reading && reading.suggestions[1].text).to.equal(
      '2CO(g) + O2 -> 2CO2'
    )
    expect(offers('Xy2')).to.deep.equal([])
  })

  it('says what is wrong', function () {
    const problem = (text: string) => {
      const reading = readReaction(text)
      return 'problem' in reading ? reading.problem.kind : null
    }
    expect(problem('')).to.equal('empty')
    expect(problem('+ O2 -> O3')).to.equal('gap')
    expect(problem('H2 + O2 ->')).to.equal('gap')
    expect(problem('H2 + ')).to.equal('gap')
    expect(problem('Ca(OH2 -> CaO')).to.equal('brackets')
    expect(problem('Ca(OH]2')).to.equal('brackets')
    expect(problem('Ca()2')).to.equal('brackets')
    expect(problem('H0')).to.equal('number')
    expect(problem('H2O?')).to.equal('sign')
    expect(problem('Qx')).to.equal('unknown')
    expect(problem('e + Fe3+ -> Fe2+')).to.equal('electron')
    expect(problem('पानी -> H2')).to.equal('lower')
    for (const text of [
      '{}',
      '\\',
      '%$&',
      '->->',
      '((((',
      '+++',
      '[',
      '^',
      '.',
      '5',
      'H2O.',
      'CuSO4..5H2O',
      '=',
    ]) {
      expect(problem(text), text).to.be.a('string')
    }
  })

  it('writes what it read', function () {
    const text = '2 KMnO4 ->[heat][] K2MnO4 + MnO2(s) + O2(g) ^'
    expect(typedReaction(read(text))).to.equal(
      '2 KMnO4 ->[heat] K2MnO4 + MnO2(s) + O2(g) ^'
    )
  })

  it('changes the arrow and keeps spaces that are being typed', function () {
    const text = withArrow('H2O2→H2O + O2', { above: 'dry ' })
    expect(text).to.equal('H2O2 ->[dry ] H2O + O2')
    expect(withArrow(text, { below: 'MnO2]' })).to.equal(
      'H2O2 ->[dry ][MnO2] H2O + O2'
    )
    expect(withArrow(text, { above: '', kind: '<=>' })).to.equal(
      'H2O2 <=> H2O + O2'
    )
    expect(withArrow('H2O', { above: 'x' })).to.equal('H2O')
  })
})
