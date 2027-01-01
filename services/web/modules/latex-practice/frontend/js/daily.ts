import type { Difficulty, Formula } from './content/formulas'

/** The five formulas of a day go from easy to hard */
const DAILY_DIFFICULTIES: Difficulty[] = [1, 1, 2, 2, 3]
export const DAILY_COUNT = DAILY_DIFFICULTIES.length
/** For one formula: without help, with a hint, after seeing the answer */
export const MAX_MARKS = 3

/** The date where the player is, as 2027-01-31 */
export function dateKey(date: Date) {
  const two = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

/** Days since the first day of the game, which has the number 1 */
export function dayNumber(key: string) {
  return (Date.parse(`${key}T00:00:00Z`) - Date.UTC(2027, 0, 1)) / 864e5 + 1
}

/** Seconds until the next day begins where the player is */
export function secondsToNextDay(now: Date) {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  return Math.max(0, Math.ceil((next.getTime() - now.getTime()) / 1000))
}

/** Numbers from 0 to 1 that are the same for everybody with the same seed */
export function seededRandom(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = Math.imul(state ^ (state >>> 15), state | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

export function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

/**
 * The formulas of a day, the same for everybody. All formulas of a difficulty
 * have their turn before one comes again. Chemistry is left out, as not every
 * student knows the notation of mhchem.
 */
export function dailyFormulas(
  key: string,
  formulas: readonly Formula[]
): Formula[] {
  const day = dayNumber(key)
  const used = new Map<Difficulty, number>()
  return DAILY_DIFFICULTIES.map(difficulty => {
    const pool = formulas.filter(
      formula => formula.difficulty === difficulty && !formula.needsMhchem
    )
    const perDay = DAILY_DIFFICULTIES.filter(d => d === difficulty).length
    const daysPerRound = Math.floor(pool.length / perDay)
    const round = Math.floor((day - 1) / daysPerRound)
    const dayInRound = day - 1 - round * daysPerRound
    const nth = used.get(difficulty) ?? 0
    used.set(difficulty, nth + 1)
    const order = shuffled(pool, seededRandom(round * 31 + difficulty * 7919))
    return order[dayInRound * perDay + nth]
  })
}

export function clock(seconds: number) {
  const whole = Math.max(0, Math.round(seconds))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

/** One row of squares for each formula, to share */
export function dailyGrid(marks: readonly number[]) {
  return marks
    .map(mark =>
      mark === 0
        ? '⬛⬛⬛'
        : (mark === MAX_MARKS ? '🟩' : '🟨').repeat(mark) +
          '⬜'.repeat(MAX_MARKS - mark)
    )
    .join('\n')
}
