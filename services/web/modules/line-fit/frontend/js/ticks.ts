// Where the marks of an axis go, for the preview and for logarithmic axes

const clean = (value: number) => Number(value.toPrecision(15))

const exponentOf = (value: number) =>
  Math.floor(Math.log10(Math.abs(value)) + 1e-9)

/** The range of an axis, with some space at both ends */
export function roomyRange(values: number[]): [number, number] {
  const from = Math.min(...values)
  const to = Math.max(...values)
  const space = (to - from || Math.abs(to) || 1) * 0.08
  return [from - space, to + space]
}

/** The same in steps of a factor */
export function roomyLogRange(values: number[]): [number, number] {
  const [from, to] = roomyRange(values.map(Math.log10))
  return [10 ** from, 10 ** to]
}

/** Round numbers in the range, at most `most` */
export function linearTicks([from, to]: [number, number], most: number) {
  const least = (to - from) / most
  const power = 10 ** exponentOf(least)
  const step =
    [1, 2, 5, 10].map(n => n * power).find(n => n >= least * (1 - 1e-9)) ??
    10 * power
  const ticks: number[] = []
  const last = Math.floor(to / step + 1e-9)
  for (let i = Math.ceil(from / step - 1e-9); i <= last; i++) {
    ticks.push(clean(i * step) || 0)
    if (ticks.length > 50) break
  }
  return ticks
}

/** From this many powers of ten on, the powers alone are enough */
const MANY_DECADES = 3

/** 1, 2 and 5 times the powers of ten in the range */
export function logTicks([from, to]: [number, number]) {
  const inRange = (factors: number[]) => {
    const ticks: number[] = []
    for (let e = Math.floor(Math.log10(from)); e <= Math.log10(to); e++) {
      for (const factor of factors) {
        const tick = Number(`${factor}e${e}`)
        if (tick >= from && tick <= to) ticks.push(tick)
      }
    }
    return ticks
  }
  if (Math.log10(to / from) >= MANY_DECADES) {
    const powers = inRange([1])
    const step = Math.ceil(powers.length / 8)
    return powers.filter((_, i) => i % step === 0)
  }
  const ticks = inRange([1, 2, 5])
  return ticks.length >= 3 ? ticks : inRange([1, 1.5, 2, 3, 4, 5, 6, 7, 8, 9])
}

/** The power of ten that is written at the end of an axis, or 0 */
export function commonExponent(ticks: number[]) {
  const most = Math.max(0, ...ticks.map(Math.abs))
  if (most === 0) return 0
  const exponent = exponentOf(most)
  return exponent < -1 || exponent > 3 ? exponent : 0
}

/** Whether the power of ten leaves the same number beside every mark */
export const isHidden = (ticks: number[]) => {
  const exponent = commonExponent(ticks)
  return exponent !== 0 && ticks[1] - ticks[0] < 10 ** exponent / 100
}

/** Few marks for long numbers side by side, but two at least */
export const fewTicks = (range: [number, number]) =>
  [3, 4, 5, 6]
    .map(most => linearTicks(range, most))
    .find(ticks => ticks.length > 1) ?? []

/** value / 10^exponent, as it stands beside the axis */
export const tickText = (value: number, exponent: number) =>
  String(clean(value / 10 ** exponent) || 0).replace('-', '−')
