// The error of a result that is worked out from measured values: independent
// errors, each times its partial derivative, added in squares

import { derivative } from './derivative'
import { evaluate, Expression, Formula } from './expression'

export type Measured = { value: number; error: number }

export type Share = {
  name: string
  derivative: Expression
  /** The partial derivative at the measured values */
  slope: number
  /** |slope| times the error of this quantity */
  part: number
  /** Its share of the squared error, from 0 to 1 */
  share: number
}

export type Propagated = {
  value: number
  error: number
  shares: Share[]
  /** Set when the rule with derivatives is not good for errors so large */
  curved: { low: number; high: number } | null
}

export type PropagationProblem =
  /** The formula has no value there: a root of a negative number, 1/0 */
  | { kind: 'undefined' }
  /** It has a value, but a slope that is endless, such as sqrt(x) at 0 */
  | { kind: 'steep'; name: string }

const MOST_CHECKED = 7

export function propagate(
  { expression, names }: Formula,
  measured: ReadonlyMap<string, Measured>
): { result: Propagated } | { problem: PropagationProblem } {
  const values = new Map(
    [...measured].map(([name, { value }]) => [name, value] as const)
  )
  const value = evaluate(expression, values)
  if (!Number.isFinite(value)) return { problem: { kind: 'undefined' } }
  const withErrors = names.filter(name => measured.get(name)!.error > 0)
  const parts: Omit<Share, 'share'>[] = []
  for (const name of withErrors) {
    const slopeFormula = derivative(expression, name)
    const slope = evaluate(slopeFormula, values)
    if (!Number.isFinite(slope)) return { problem: { kind: 'steep', name } }
    const part = Math.abs(slope) * measured.get(name)!.error
    parts.push({ name, derivative: slopeFormula, slope, part })
  }
  const error = Math.hypot(...parts.map(({ part }) => part))
  return {
    result: {
      value,
      error,
      shares: parts.map(one => ({
        ...one,
        share: error > 0 ? (one.part / error) ** 2 : 0,
      })),
      curved: findCurve(expression, values, measured, parts, value, error),
    },
  }
}

/**
 * Compares the straight line of the derivatives with the formula itself, one
 * error away in each direction and for each pair of quantities.
 */
function findCurve(
  expression: Expression,
  values: Map<string, number>,
  measured: ReadonlyMap<string, Measured>,
  parts: Omit<Share, 'share'>[],
  value: number,
  error: number
) {
  const tolerance = error * 0.1
  let isCurved = false
  let low = 0
  let high = 0
  const step = (moves: [Omit<Share, 'share'>, number][]) => {
    const moved = new Map(values)
    let line = 0
    for (const [{ name, slope }, sign] of moves) {
      const size = sign * measured.get(name)!.error
      moved.set(name, values.get(name)! + size)
      line += slope * size
    }
    const change = evaluate(expression, moved) - value
    // rounding noise is no curve
    const noise = Math.abs(value) * 1e-12
    if (!(Math.abs(change - line) <= tolerance + noise)) isCurved = true
    return change
  }
  // the few that matter most
  const main = [...parts].sort((a, b) => b.part - a.part).slice(0, MOST_CHECKED)
  for (const part of main) {
    const changes = [step([[part, 1]]), step([[part, -1]])]
    low = Math.hypot(low, Math.min(0, ...changes))
    high = Math.hypot(high, Math.max(0, ...changes))
  }
  for (const [i, a] of main.entries()) {
    for (const b of main.slice(i + 1)) {
      for (const sign of [1, -1]) {
        step([
          [a, 1],
          [b, sign],
        ])
      }
    }
  }
  return isCurved ? { low: value - low, high: value + high } : null
}

export type Readings = {
  count: number
  mean: number
  /** Of one reading */
  deviation: number
  /** Of the mean */
  standardError: number
}

/** The mean of repeated readings; null for fewer than two */
export function meanOf(readings: number[]): Readings | null {
  const count = readings.length
  if (count < 2) return null
  // from the first one, so that close readings keep their digits
  const [first] = readings
  const shift = readings.reduce((sum, x) => sum + (x - first), 0) / count
  const mean = first + shift
  const squares = readings.reduce((sum, x) => sum + (x - first - shift) ** 2, 0)
  const deviation = Math.sqrt(squares / (count - 1))
  return { count, mean, deviation, standardError: deviation / Math.sqrt(count) }
}

/** The numbers in a pasted column, line or list, and what is none */
export function readReadings(text: string): {
  numbers: number[]
  bad: string[]
} {
  const plain = text.replace(/[−–]/g, '-')
  // 2,31 2,35 are decimal commas; 2.31, 2.35 is a list
  const hasDecimalCommas =
    !/\d\.\d/.test(plain) && /\d,\d/.test(plain) && !/\d,\s|,\d+,/.test(plain)
  const words = plain
    .replace(hasDecimalCommas ? /,(?=\d)/g : /$^/g, '.')
    .split(/[\s;,|]+/)
    .filter(Boolean)
  const numbers: number[] = []
  const bad: string[] = []
  for (const word of words) {
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(word)) {
      numbers.push(Number(word))
    } else bad.push(word)
  }
  return { numbers, bad }
}
