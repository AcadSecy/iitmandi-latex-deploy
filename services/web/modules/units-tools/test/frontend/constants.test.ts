import { expect } from 'chai'
import i18n from 'i18next'
import {
  Constant,
  CONSTANTS,
  constantText,
  findConstants,
  roundedText,
} from '../../frontend/js/constants'
import { parseQuantity } from '../../frontend/js/quantity'

const read = (id: string) => {
  const { value } = CONSTANTS.find(constant => constant.id === id)!
  const [, number, digits = '', power = '0'] =
    /^(-?[\d.]+)(?:\((\d+)\))?(?:e(.*))?$/.exec(value)!
  const places = number.split('.')[1]?.length ?? 0
  return {
    value: Number(`${number}e${power}`),
    error: digits ? Number(`${digits}e${Number(power) - places}`) : 0,
    last: Number(`1e${Number(power) - places}`),
  }
}
const of = (id: string) => read(id).value
const relative = (id: string) => read(id).error / Math.abs(of(id))

describe('physical constants', function () {
  const [c, h, e, k, NA] = [
    'light_speed',
    'planck',
    'charge',
    'boltzmann',
    'avogadro',
  ].map(of)
  const { PI, sqrt } = Math
  const hbar = h / (2 * PI)
  const alpha = of('fine_structure')
  const me = of('electron_mass')
  const mp = of('proton_mass')
  const MeV = e * 1e6
  // Wien: the zeros of (x - n) e^x + n
  const wien = (n: number) => {
    let x: number = n
    for (let i = 0; i < 60; i++) x = n * (1 - Math.exp(-x))
    return x
  }

  // The constants hang together. Each is worked out from others, by
  // the relation that defines it, and has to agree in its last digit.
  const relations: Record<string, number> = {
    reduced_planck: hbar,
    gas: NA * k,
    vacuum_permittivity: e ** 2 / (2 * alpha * h * c),
    vacuum_permeability: (2 * alpha * h) / (e ** 2 * c),
    vacuum_impedance: (2 * alpha * h) / e ** 2,
    coulomb_constant: (alpha * hbar * c) / e ** 2,
    inverse_fine_structure: 1 / alpha,
    rydberg: (alpha ** 2 * me * c) / (2 * h),
    rydberg_energy: (of('rydberg') * h * c) / e,
    hartree: 2 * of('rydberg') * h * c,
    bohr_radius: alpha / (4 * PI * of('rydberg')),
    electron_radius: alpha ** 2 * of('bohr_radius'),
    compton: h / (me * c),
    thomson: ((8 * PI) / 3) * of('electron_radius') ** 2,
    stefan_boltzmann: (2 * PI ** 5 * k ** 4) / (15 * h ** 3 * c ** 2),
    wien: (h * c) / (k * wien(5)),
    wien_frequency: (wien(3) * k) / h,
    first_radiation: 2 * PI * h * c ** 2,
    second_radiation: (h * c) / k,
    faraday: NA * e,
    flux_quantum: h / (2 * e),
    conductance_quantum: (2 * e ** 2) / h,
    josephson: (2 * e) / h,
    von_klitzing: h / e ** 2,
    bohr_magneton: (e * hbar) / (2 * me),
    nuclear_magneton: (e * hbar) / (2 * mp),
    electron_moment: (of('electron_g') * of('bohr_magneton')) / 2,
    proton_gyromagnetic: (2 * of('proton_moment')) / hbar,
    electron_charge_mass: -e / me,
    proton_electron_ratio: mp / me,
    electron_energy: (me * c ** 2) / MeV,
    proton_energy: (mp * c ** 2) / MeV,
    neutron_energy: (of('neutron_mass') * c ** 2) / MeV,
    atomic_mass_energy: (of('atomic_mass') * c ** 2) / MeV,
    molar_volume: (NA * k * 273.15) / 101325,
    molar_volume_bar: (NA * k * 273.15) / 1e5,
    loschmidt: 101325 / (k * 273.15),
    planck_length: sqrt((hbar * of('gravitation')) / c ** 3),
    planck_mass: sqrt((hbar * c) / of('gravitation')),
    planck_time: sqrt((hbar * of('gravitation')) / c ** 5),
  }
  for (const [id, expected] of Object.entries(relations)) {
    it(id, function () {
      const { value, error, last } = read(id)
      // the mass of the electron is less well known than what follows from it
      const mass = id === 'rydberg' ? relative('electron_mass') * 2 * value : 0
      expect(Math.abs(value - expected)).to.be.at.most(
        Math.max(last * 1.01, error * 1.01, mass)
      )
    })
  }

  it('has uncertainties that hang together', function () {
    // those of masses of the same kind, and powers of alpha
    const ratio = (id: string, other: string, factor = 1) =>
      expect(relative(id) / relative(other), id).to.be.closeTo(
        factor,
        factor * 0.06
      )
    ratio('vacuum_permittivity', 'fine_structure')
    ratio('vacuum_permeability', 'fine_structure')
    ratio('vacuum_impedance', 'fine_structure')
    ratio('coulomb_constant', 'fine_structure')
    ratio('inverse_fine_structure', 'fine_structure')
    ratio('bohr_radius', 'fine_structure')
    ratio('electron_radius', 'fine_structure', 3)
    ratio('thomson', 'fine_structure', 6)
    ratio('compton', 'electron_mass')
    ratio('bohr_magneton', 'electron_mass')
    ratio('electron_moment', 'electron_mass')
    ratio('electron_energy', 'electron_mass')
    ratio('electron_charge_mass', 'electron_mass')
    ratio('nuclear_magneton', 'proton_mass')
    ratio('proton_energy', 'proton_mass')
    ratio('atomic_mass_energy', 'atomic_mass')
    ratio('planck_length', 'gravitation', 0.5)
    ratio('planck_mass', 'gravitation', 0.5)
    ratio('planck_time', 'gravitation', 0.5)
  })

  it('has the values that do not follow from others', function () {
    // relative atomic masses, which are measured by themselves
    const u = of('atomic_mass')
    for (const [id, mass] of [
      ['proton_mass', 1.0072764665789],
      ['neutron_mass', 1.00866491606],
      ['deuteron_mass', 2.013553212544],
      ['alpha_mass', 4.001506179129],
      ['electron_mass', 5.485799090441e-4],
    ] as const) {
      expect(of(id) / u / mass, id).to.be.closeTo(1, 6e-10)
    }
    expect(of('proton_moment') / of('nuclear_magneton')).to.be.closeTo(
      2.79284734463,
      1e-9
    )
    expect(of('neutron_moment') / of('nuclear_magneton')).to.be.closeTo(
      -1.91304276,
      5e-7
    )
    expect(of('muon_mass') / me).to.be.closeTo(206.7682827, 5e-6)
    expect(u * NA * 1000).to.be.closeTo(1, 2e-9)
  })

  it('can all be read by the field', function () {
    for (const constant of CONSTANTS) {
      for (const text of [constantText(constant), roundedText(constant)]) {
        const reading = parseQuantity(text)
        expect(reading, text).to.have.property('quantity')
        expect('notes' in reading && reading.notes, text).to.deep.equal([])
      }
      const exists = i18n.exists(`units_const_${constant.id}`)
      expect(exists, constant.id).to.equal(true)
    }
    expect(new Set(CONSTANTS.map(({ id }) => id)).size).to.equal(
      CONSTANTS.length
    )
  })

  it('rounds', function () {
    const rounded = (id: string) =>
      roundedText(CONSTANTS.find(constant => constant.id === id)!)
    expect(rounded('light_speed')).to.equal('2.998e8 m s^-1')
    expect(rounded('gravitation')).to.equal('6.674e-11 m^3 kg^-1 s^-2')
    expect(rounded('electron_moment')).to.equal('-9.285e-24 J T^-1')
    expect(rounded('electron_energy')).to.equal('0.5110 MeV')
    expect(rounded('josephson')).to.equal('4.836e14 Hz V^-1')
    expect(rounded('rydberg')).to.equal('1.097e7 m^-1')
    expect(rounded('avogadro')).to.equal('6.022e23 mol^-1')
  })

  it('finds them by name, symbol and value', function () {
    const nameOf = ({ id }: Constant) => i18n.t(`units_const_${id}`) as string
    const first = (query: string) => findConstants(query, nameOf)[0]?.id
    expect(first('speed of light')).to.equal('light_speed')
    expect(first('electron mass')).to.equal('electron_mass')
    expect(first('hbar')).to.equal('reduced_planck')
    expect(first('kB')).to.equal('boltzmann')
    expect(first('6.022')).to.equal('avogadro')
    expect(first('bohr')).to.match(/^bohr/)
    expect(first('G')).to.match(/grav/)
    expect(first('zzz')).to.equal(undefined)
    expect(findConstants('', nameOf)).to.have.length(CONSTANTS.length)
  })
})
