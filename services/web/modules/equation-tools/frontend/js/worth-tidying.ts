import type { Formula } from './find-formulas'
import { UnreadableFormula } from './math-tokens'
import { lookAt } from './tidy'

/** Whether a formula has a slip that is surely one */
export function isWorthTidying(formula: Formula) {
  try {
    const { slips, outer } = lookAt(formula)
    return outer !== null || slips.some(({ sure }) => sure)
  } catch (error) {
    if (error instanceof UnreadableFormula) return false
    throw error
  }
}
