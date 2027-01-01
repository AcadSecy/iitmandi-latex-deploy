import { shuffled } from './daily'
import type { Difficulty, Formula } from './content/formulas'

export const SPRINT_SECONDS = 180

// The sprint starts easy and then mixes. This part repeats.
const WARM_UP: Difficulty[] = [1, 1, 1, 2]
const MIX: Difficulty[] = [2, 1, 2, 3, 1, 2]

/** Three in a row double the points, six give three times and nine four */
export const multiplier = (combo: number) =>
  Math.min(4, 1 + Math.floor(combo / 3))

/** The points for a formula that is solved with so many before it in a row */
export const sprintPoints = (difficulty: Difficulty, combo: number) =>
  difficulty * 10 * multiplier(combo)

/** All formulas for one sprint, each one once */
export function sprintOrder(
  formulas: readonly Formula[],
  random: () => number
): Formula[] {
  const pools = new Map<Difficulty, Formula[]>()
  const all = shuffled(
    formulas.filter(formula => !formula.needsMhchem),
    random
  )
  for (const formula of all) {
    const pool = pools.get(formula.difficulty) ?? []
    pool.push(formula)
    pools.set(formula.difficulty, pool)
  }
  const order: Formula[] = []
  for (let i = 0; order.length < all.length; i++) {
    const wanted =
      i < WARM_UP.length ? WARM_UP[i] : MIX[(i - WARM_UP.length) % MIX.length]
    const pool = pools.get(wanted)
    if (pool?.length) order.push(pool.pop()!)
  }
  return order
}
