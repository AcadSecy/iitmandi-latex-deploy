import { ELEMENTS } from './elements'
import { isSubstance, Reaction, Substance } from './reaction'

export type MolarMass = {
  /** In g/mol */
  value: number
  /** As it is written, with the digits that the weights allow */
  text: string
  /** Elements counted with the mass number of one isotope */
  oneIsotope: string[]
}

/** The mass of one mole; null for an electron */
export function molarMass({
  atoms,
}: Pick<Substance, 'atoms'>): MolarMass | null {
  if (atoms.size === 0) return null
  let value = 0
  let decimals = 3
  const oneIsotope: string[] = []
  for (const [symbol, { n, d }] of atoms) {
    const weight = ELEMENTS.get(symbol)!
    value += weight.value * (Number(n) / Number(d))
    decimals = Math.min(decimals, weight.decimals)
    if (weight.isOneIsotope) oneIsotope.push(symbol)
  }
  // without the noise of adding: 2 × 1.008 + 15.999 is 18.015
  value = Number(value.toPrecision(12))
  return { value, text: value.toFixed(decimals), oneIsotope }
}

export type AmountUnit = 'g' | 'mg' | 'kg' | 'mol' | 'mmol'
const SIZE: Record<AmountUnit, number> = {
  g: 1,
  mg: 1e-3,
  kg: 1e3,
  mol: 1,
  mmol: 1e-3,
}

export type Share = {
  substance: Substance
  side: number
  mol: number
  gram: number | null
}

/**
 * How much of each substance goes with an amount of one of them, when the
 * reaction runs to the end. `given` counts the substances from the left.
 */
export function amounts(
  reaction: Reaction,
  given: number,
  amount: number,
  unit: AmountUnit
): Share[] | null {
  const all = reaction.sides.flatMap((side, i) =>
    side.filter(isSubstance).map(substance => ({ substance, side: i }))
  )
  const start = all[given]?.substance
  if (!start || !(amount > 0) || !Number.isFinite(amount)) return null
  const size = amount * SIZE[unit]
  const mass = molarMass(start)
  const isMol = unit === 'mol' || unit === 'mmol'
  if (!isMol && !mass) return null
  const times = ({ coefficient }: Substance) =>
    Number(coefficient.n) / Number(coefficient.d)
  const extent = (isMol ? size : size / mass!.value) / times(start)
  return all.map(({ substance, side }) => {
    const mol = extent * times(substance)
    const mass = molarMass(substance)
    return { substance, side, mol, gram: mass && mass.value * mol }
  })
}

const SUPERSCRIPTS = '⁰¹²³⁴⁵⁶⁷⁸⁹'

/** Four digits that count, such as 0.01250 and 1.250 × 10⁻⁵ */
export function shortNumber(value: number, digits = 4) {
  const [front, power] = value.toExponential(digits - 1).split('e')
  const exponent = Number(power)
  if (exponent >= -3 && exponent < 6) {
    return Number(value.toPrecision(digits)).toFixed(
      Math.max(0, digits - 1 - exponent)
    )
  }
  const raised = String(exponent)
    .replace('-', '⁻')
    .replace(/\d/g, digit => SUPERSCRIPTS[Number(digit)])
  return `${front} × 10${raised}`
}
