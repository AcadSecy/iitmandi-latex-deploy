// Balances a reaction with exact fractions: one equation for each element and
// one for the charge, one unknown for each substance

import {
  add,
  equal,
  isZero,
  mul,
  rational,
  Rational,
  sign,
  ZERO,
} from '../../../matrix-tools/frontend/js/rational'
import { nullSpace } from '../../../matrix-tools/frontend/js/linear-algebra'
import { isSubstance, Reaction, Substance } from './reaction'

export type Row = {
  /** An element, or null for the charge */
  element: string | null
  left: Rational
  right: Rational
  isBalanced: boolean
}

export type Balance =
  | { kind: 'found'; coefficients: bigint[] }
  /** These are on one side only */
  | { kind: 'one_side'; elements: string[] }
  /** The atoms could be balanced, the charge can't */
  | { kind: 'charge' }
  | { kind: 'none' }
  /** So many independent ways are there */
  | { kind: 'many'; ways: number }
  /** It works only when these move to the other side, or are left out */
  | { kind: 'wrong_side' | 'unused'; formulas: string[] }
  | { kind: 'not_one_arrow' }

const fraction = (value: number) => {
  // atoms in hydrates such as CaSO4.1/2H2O come in halves and the like
  for (const d of [1, 2, 3, 4, 5, 6, 8, 10]) {
    if (Math.abs(value * d - Math.round(value * d)) < 1e-9) {
      return rational(Math.round(value * d), d)
    }
  }
  return rational(Math.round(value * 1000), 1000)
}

const sidesOf = (reaction: Reaction) =>
  reaction.sides.map(side => side.filter(isSubstance)) as Substance[][]

/** What stands on each side as it is typed; null without exactly one arrow */
export function countSides(reaction: Reaction): Row[] | null {
  if (reaction.sides.length !== 2) return null
  const [left, right] = sidesOf(reaction)
  const all = [...left, ...right]
  const elements = [...new Set(all.flatMap(({ atoms }) => [...atoms.keys()]))]
  const total = (side: Substance[], amount: (one: Substance) => number) =>
    side.reduce(
      (sum, one) => add(sum, mul(one.coefficient, fraction(amount(one)))),
      ZERO
    )
  const row = (
    element: string | null,
    amount: (one: Substance) => number
  ): Row => {
    const sums = [total(left, amount), total(right, amount)]
    return {
      element,
      left: sums[0],
      right: sums[1],
      isBalanced: equal(sums[0], sums[1]),
    }
  }
  const rows = elements.map(element =>
    row(element, one => one.atoms.get(element) ?? 0)
  )
  return all.some(({ charge }) => charge !== 0)
    ? [...rows, row(null, one => one.charge)]
    : rows
}

/** The smallest whole numbers that balance the reaction */
export function balance(reaction: Reaction): Balance {
  if (reaction.sides.length !== 2) return { kind: 'not_one_arrow' }
  const [left, right] = sidesOf(reaction)
  if (left.length === 0 || right.length === 0) return { kind: 'none' }
  const all = [...left, ...right]
  const elements = [...new Set(all.flatMap(({ atoms }) => [...atoms.keys()]))]
  const oneSided = elements.filter(
    element =>
      !left.some(({ atoms }) => atoms.has(element)) ||
      !right.some(({ atoms }) => atoms.has(element))
  )
  if (oneSided.length > 0) return { kind: 'one_side', elements: oneSided }

  const equation = (amount: (one: Substance) => number) =>
    all.map((one, i) => fraction(i < left.length ? amount(one) : -amount(one)))
  const atoms = elements.map(element =>
    equation(one => one.atoms.get(element) ?? 0)
  )
  const charge = equation(one => one.charge)
  const ways = nullSpace([...atoms, charge])
  if (ways.length === 0) {
    return atoms.length > 0 && nullSpace(atoms).length > 0
      ? { kind: 'charge' }
      : { kind: 'none' }
  }
  if (ways.length > 1) return { kind: 'many', ways: ways.length }

  const [way] = ways
  const named = (test: (value: Rational) => boolean) =>
    all.filter((_, i) => test(way[i])).map(({ formula }) => formula)
  const unused = named(isZero)
  const positive = named(value => sign(value) > 0)
  const negative = named(value => sign(value) < 0)
  if (positive.length > 0 && negative.length > 0) {
    return {
      kind: 'wrong_side',
      formulas: positive.length < negative.length ? positive : negative,
    }
  }
  if (unused.length > 0) return { kind: 'unused', formulas: unused }
  // whole numbers without a common divisor already
  return {
    kind: 'found',
    coefficients: way.map(({ n }) => (n < 0n ? -n : n)),
  }
}
