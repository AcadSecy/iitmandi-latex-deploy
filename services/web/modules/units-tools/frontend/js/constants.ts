// Values that CODATA recommends (adjustment of 2022), in SI units

export type Constant = {
  /** The translation key of its name is units_const_ and this */
  id: string
  /** In math */
  symbol: string
  /** The digits; those in brackets are the standard uncertainty of the last ones */
  value: string
  /** As typed in the field, or '' */
  unit: string
  /** Exact by definition; 'more' when the digits go on */
  exact?: 'all' | 'more'
  /** More words to find it by */
  words?: string
}

const c = (
  id: string,
  symbol: string,
  value: string,
  unit: string,
  words = ''
): Constant => ({ id, symbol, value, unit, words })
const exact = (...args: Parameters<typeof c>): Constant => ({
  ...c(...args),
  exact: 'all',
})
const more = (...args: Parameters<typeof c>): Constant => ({
  ...c(...args),
  exact: 'more',
})

export const CONSTANTS: Constant[] = [
  exact('light_speed', 'c', '299792458', 'm s^-1', 'c'),
  exact('planck', 'h', '6.62607015e-34', 'J s', 'h'),
  more('reduced_planck', '\\hbar', '1.054571817e-34', 'J s', 'hbar dirac'),
  exact('charge', 'e', '1.602176634e-19', 'C', 'e electron'),
  exact('boltzmann', 'k_{\\mathrm{B}}', '1.380649e-23', 'J K^-1', 'k kb'),
  exact('avogadro', 'N_{\\mathrm{A}}', '6.02214076e23', 'mol^-1', 'na'),
  more('gas', 'R', '8.314462618', 'J mol^-1 K^-1', 'r'),
  c('gravitation', 'G', '6.67430(15)e-11', 'm^3 kg^-1 s^-2', 'g newton'),
  exact('gravity', 'g', '9.80665', 'm s^-2', 'g earth'),
  c('electron_mass', 'm_{\\mathrm{e}}', '9.1093837139(28)e-31', 'kg', 'me'),
  c('proton_mass', 'm_{\\mathrm{p}}', '1.67262192595(52)e-27', 'kg', 'mp'),
  c('neutron_mass', 'm_{\\mathrm{n}}', '1.67492750056(85)e-27', 'kg', 'mn'),
  c(
    'atomic_mass',
    'm_{\\mathrm{u}}',
    '1.66053906892(52)e-27',
    'kg',
    'u amu dalton'
  ),
  c(
    'vacuum_permittivity',
    '\\varepsilon_0',
    '8.8541878188(14)e-12',
    'F m^-1',
    'epsilon electric constant'
  ),
  c(
    'vacuum_permeability',
    '\\mu_0',
    '1.25663706127(20)e-6',
    'N A^-2',
    'mu magnetic constant'
  ),
  c('vacuum_impedance', 'Z_0', '376.730313412(59)', 'Ω', 'z0'),
  c(
    'coulomb_constant',
    'k_{\\mathrm{e}}',
    '8.9875517862(14)e9',
    'N m^2 C^-2',
    'ke 1/(4 pi epsilon)'
  ),
  c('fine_structure', '\\alpha', '7.2973525643(11)e-3', '', 'alpha'),
  c(
    'inverse_fine_structure',
    '\\alpha^{-1}',
    '137.035999177(21)',
    '',
    'alpha 137'
  ),
  c('rydberg', 'R_\\infty', '10973731.568157(12)', 'm^-1', 'rinf'),
  c(
    'rydberg_energy',
    'R_\\infty hc',
    '13.605693122990(15)',
    'eV',
    'hydrogen ionisation ionization'
  ),
  c('hartree', 'E_{\\mathrm{h}}', '4.3597447222060(48)e-18', 'J', 'eh'),
  c('bohr_radius', 'a_0', '5.29177210544(82)e-11', 'm', 'a0'),
  c('electron_radius', 'r_{\\mathrm{e}}', '2.8179403205(13)e-15', 'm', 're'),
  c(
    'compton',
    '\\lambda_{\\mathrm{C}}',
    '2.42631023538(76)e-12',
    'm',
    'lambda'
  ),
  c(
    'thomson',
    '\\sigma_{\\mathrm{e}}',
    '6.6524587051(62)e-29',
    'm^2',
    'sigma scattering'
  ),
  more(
    'stefan_boltzmann',
    '\\sigma',
    '5.670374419e-8',
    'W m^-2 K^-4',
    'sigma radiation'
  ),
  more('wien', 'b', '2.897771955e-3', 'm K', 'displacement'),
  more('wien_frequency', "b'", '5.878925757e10', 'Hz K^-1', 'displacement'),
  more('first_radiation', 'c_1', '3.741771852e-16', 'W m^2', 'planck'),
  more('second_radiation', 'c_2', '1.438776877e-2', 'm K', 'planck'),
  more('faraday', 'F', '96485.33212', 'C mol^-1', 'f'),
  more(
    'flux_quantum',
    '\\Phi_0',
    '2.067833848e-15',
    'Wb',
    'phi superconductor'
  ),
  more('conductance_quantum', 'G_0', '7.748091729e-5', 'S', 'g0'),
  more('josephson', 'K_{\\mathrm{J}}', '483597.8484e9', 'Hz V^-1', 'kj'),
  more('von_klitzing', 'R_{\\mathrm{K}}', '25812.80745', 'Ω', 'rk hall'),
  c(
    'bohr_magneton',
    '\\mu_{\\mathrm{B}}',
    '9.2740100657(29)e-24',
    'J T^-1',
    'mu'
  ),
  c(
    'nuclear_magneton',
    '\\mu_{\\mathrm{N}}',
    '5.0507837393(16)e-27',
    'J T^-1',
    'mu'
  ),
  c(
    'electron_moment',
    '\\mu_{\\mathrm{e}}',
    '-9.2847646917(29)e-24',
    'J T^-1',
    'mu'
  ),
  c(
    'proton_moment',
    '\\mu_{\\mathrm{p}}',
    '1.41060679545(60)e-26',
    'J T^-1',
    'mu'
  ),
  c(
    'neutron_moment',
    '\\mu_{\\mathrm{n}}',
    '-9.6623653(23)e-27',
    'J T^-1',
    'mu'
  ),
  c('electron_g', 'g_{\\mathrm{e}}', '-2.00231930436092(36)', '', 'lande'),
  c(
    'proton_gyromagnetic',
    '\\gamma_{\\mathrm{p}}',
    '2.6752218708(11)e8',
    's^-1 T^-1',
    'gamma nmr'
  ),
  c(
    'electron_charge_mass',
    '-e/m_{\\mathrm{e}}',
    '-1.75882000838(55)e11',
    'C kg^-1',
    'specific charge ratio'
  ),
  c(
    'proton_electron_ratio',
    'm_{\\mathrm{p}}/m_{\\mathrm{e}}',
    '1836.152673426(32)',
    '',
    ''
  ),
  c(
    'electron_energy',
    'm_{\\mathrm{e}}c^2',
    '0.51099895069(16)',
    'MeV',
    'rest'
  ),
  c('proton_energy', 'm_{\\mathrm{p}}c^2', '938.27208943(29)', 'MeV', 'rest'),
  c('neutron_energy', 'm_{\\mathrm{n}}c^2', '939.56542194(48)', 'MeV', 'rest'),
  c(
    'atomic_mass_energy',
    'm_{\\mathrm{u}}c^2',
    '931.49410372(29)',
    'MeV',
    'rest u'
  ),
  c('muon_mass', 'm_{\\mu}', '1.883531627(42)e-28', 'kg', 'mu'),
  c('deuteron_mass', 'm_{\\mathrm{d}}', '3.3435837768(10)e-27', 'kg', 'md'),
  c('alpha_mass', 'm_{\\alpha}', '6.6446573450(21)e-27', 'kg', 'helium'),
  c('proton_radius', 'r_{\\mathrm{p}}', '8.4075(64)e-16', 'm', 'rp'),
  more(
    'molar_volume',
    'V_{\\mathrm{m}}',
    '22.41396954e-3',
    'm^3 mol^-1',
    'stp vm 22.4'
  ),
  more(
    'molar_volume_bar',
    'V_{\\mathrm{m}}',
    '22.71095464e-3',
    'm^3 mol^-1',
    'stp vm 22.7'
  ),
  more('loschmidt', 'n_0', '2.686780111e25', 'm^-3', 'stp'),
  exact('atmosphere', 'p_0', '101325', 'Pa', 'atm pressure'),
  c('planck_length', 'l_{\\mathrm{P}}', '1.616255(18)e-35', 'm', 'lp'),
  c('planck_mass', 'm_{\\mathrm{P}}', '2.176434(24)e-8', 'kg', ''),
  c('planck_time', 't_{\\mathrm{P}}', '5.391247(60)e-44', 's', 'tp'),
]

/** The text for the field, such as 6.67430(15)e-11 m^3 kg^-1 s^-2 */
export const constantText = ({ value, unit }: Constant) =>
  `${value}${unit && ` ${unit}`}`

/** The same with fewer digits and no uncertainty, such as 6.674e-11 */
export function roundedText({ value, unit }: Constant, digits = 4) {
  const [, number, power = ''] = /^(-?[\d.]+)(?:\(\d+\))?(e.*)?$/.exec(value)!
  const all = number.replace(/[-.]/g, '').replace(/^0+/, '')
  if (all.length <= digits) return `${number}${power}${unit && ` ${unit}`}`
  const size = Math.floor(Math.log10(Math.abs(Number(number))))
  const exponent = Number(power.slice(1))
  // a long whole number would get zeros that are not known: 2.998e8
  const short =
    size >= digits
      ? Number(number)
          .toExponential(digits - 1)
          .replace('e+', 'e')
      : Number(number).toPrecision(digits)
  const [front, own = '0'] = short.split('e')
  const total = Number(own) + exponent
  return `${front}${total ? `e${total}` : ''}${unit && ` ${unit}`}`
}

const simple = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f\\{}_$^]|mathrm/g, '')

/** The constants that have all the words, those whose name starts so first */
export function findConstants(
  query: string,
  nameOf: (constant: Constant) => string
) {
  const words = simple(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return CONSTANTS
  return CONSTANTS.map(constant => {
    const name = simple(nameOf(constant))
    const all = `${name} ${simple(constant.symbol)} ${constant.words} ${constant.value}`
    const starts = words.every(word =>
      all.split(/[\s(]+/).some(part => part.startsWith(word))
    )
    const isSymbol = [
      simple(constant.symbol),
      constant.words?.split(' ')[0],
    ].includes(words.join(' '))
    return {
      constant,
      rank: !words.every(word => all.includes(word))
        ? 0
        : (starts ? 2 : 1) +
          (isSymbol ? 2 : 0) +
          (name.startsWith(words[0]) ? 2 : 0),
    }
  })
    .filter(({ rank }) => rank > 0)
    .sort((a, b) => b.rank - a.rank)
    .map(({ constant }) => constant)
}
