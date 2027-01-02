// Finds slips that leave a reaction readable but wrong

import { balance } from './balance'
import { isElement } from './elements'
import {
  isSubstance,
  readReaction,
  Reaction,
  Substance,
  typedReaction,
} from './reaction'

export type Hint =
  /** An ion without its charge: MnO4 */
  | { kind: 'charge'; formula: string; better: string; text: string }
  /** CO in place of Co, or the other way round */
  | { kind: 'capitals'; formula: string; better: string; text: string }

const IONS: Record<string, string> = Object.fromEntries(
  (
    'MnO4^- SO4^2- NO3^- NH4^+ OH^- CO3^2- PO4^3- ClO4^- ClO3^- Cr2O7^2- ' +
    'CrO4^2- HCO3^- HSO4^- H3O^+ CN^- SCN^- C2O4^2- S2O3^2- S4O6^2- HPO4^2- ' +
    'H2PO4^- CH3COO^- MnO4^2- [Fe(CN)6]^3- [Cu(NH3)4]^2+ IO3^- BrO3^-'
  )
    .split(' ')
    .map(ion => [ion.split('^')[0], ion] as const)
    .reverse()
)

const replaced = (
  { sides, arrows }: Reaction,
  old: Substance,
  formula: string
): string =>
  typedReaction({
    arrows,
    sides: sides.map(side =>
      side.map(member => (member === old ? { ...old, formula } : member))
    ),
  })

/** The formula with each pair of letters read the other way: CO2 and Co2 */
function otherCapitals(formula: string) {
  const others: string[] = []
  for (const match of formula.matchAll(/[A-Z][a-zA-Z]/g)) {
    const pair = match[0]
    const other = /[a-z]/.test(pair[1])
      ? pair.toUpperCase()
      : pair[0] + pair[1].toLowerCase()
    const isKnown = /[a-z]/.test(other[1])
      ? isElement(other)
      : isElement(other[0]) && isElement(other[1])
    if (!isKnown) continue
    others.push(
      formula.slice(0, match.index) + other + formula.slice(match.index + 2)
    )
  }
  return others
}

export function findHints(reaction: Reaction): Hint[] {
  const hints: Hint[] = []
  const substances = reaction.sides.flat().filter(isSubstance)
  for (const one of substances) {
    const better = one.charge === 0 ? IONS[one.core] : undefined
    if (!better || hints.some(hint => hint.formula === one.formula)) continue
    const text = replaced(reaction, one, better)
    hints.push({ kind: 'charge', formula: one.formula, better, text })
  }
  if (balance(reaction).kind !== 'one_side') return hints
  for (const one of substances) {
    for (const better of otherCapitals(one.formula)) {
      const text = replaced(reaction, one, better)
      const reading = readReaction(text)
      if ('reaction' in reading && balance(reading.reaction).kind === 'found') {
        hints.push({ kind: 'capitals', formula: one.formula, better, text })
      }
    }
  }
  return hints.slice(0, 3)
}
