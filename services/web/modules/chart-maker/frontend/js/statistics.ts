// The numbers behind a histogram and a box plot. The figure and its preview
// both show what is worked out here.

const byValue = (a: number, b: number) => a - b

/** A multiple of a step without the noise of the multiplication */
const clean = (value: number) => Number(value.toPrecision(12)) || 0

export function summary(values: number[]) {
  const count = values.length
  const mean = values.reduce((sum, value) => sum + value, 0) / count
  const spread =
    count > 1
      ? Math.sqrt(
          values.reduce((sum, value) => sum + (value - mean) ** 2, 0) /
            (count - 1)
        )
      : null
  return { count, mean, spread }
}

/**
 * inclusive: QUARTILE.INC of Excel, also the usual way of Python and R.
 * halves: the medians of the lower and the upper half, without the middle
 * reading, as it is often done by hand.
 */
export type QuartileMethod = 'inclusive' | 'halves'

/** The value at a part of the way through sorted values */
export function quantile(sorted: number[], part: number) {
  const at = (sorted.length - 1) * part
  const low = Math.floor(at)
  const high = Math.min(low + 1, sorted.length - 1)
  return clean(sorted[low] + (at - low) * (sorted[high] - sorted[low]))
}

export function quartiles(
  sorted: number[],
  method: QuartileMethod
): [number, number, number] {
  const median = quantile(sorted, 0.5)
  if (method === 'inclusive' || sorted.length < 2) {
    return [quantile(sorted, 0.25), median, quantile(sorted, 0.75)]
  }
  const half = Math.floor(sorted.length / 2)
  return [
    quantile(sorted.slice(0, half), 0.5),
    median,
    quantile(sorted.slice(-half), 0.5),
  ]
}

export type Box = {
  count: number
  low: number
  q1: number
  median: number
  q3: number
  high: number
  /** Readings beyond the whiskers, each value once */
  far: number[]
}

/**
 * The whiskers reach to the last reading within 1.5 times the height of the
 * box, or to the smallest and the largest one.
 */
export function boxOf(
  values: number[],
  method: QuartileMethod,
  toEnds: boolean
): Box {
  const sorted = [...values].sort(byValue)
  const [q1, median, q3] = quartiles(sorted, method)
  const reach = toEnds ? Infinity : 1.5 * (q3 - q1)
  const noise = 1e-11 * Math.max(Math.abs(q1), Math.abs(q3))
  const near = sorted.filter(
    value => value >= q1 - reach - noise && value <= q3 + reach + noise
  )
  return {
    count: sorted.length,
    // a whisker never ends inside the box
    low: Math.min(q1, near[0] ?? q1),
    q1,
    median,
    q3,
    high: Math.max(q3, near[near.length - 1] ?? q3),
    far: [...new Set(sorted.filter(value => !near.includes(value)))],
  }
}

export type Classes = {
  start: number
  width: number
  counts: number[]
}

export const MAX_CLASSES = 40

/** Widths that are easy to read, times a power of ten */
const EASY = [1, 2, 2.5, 5]
const ALSO = [1, 1.2, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 7.5, 8]

function widthsFrom(least: number, factors: number[]) {
  const power = Math.floor(Math.log10(least) - 1e-9)
  return [0, 1, 2].flatMap(more =>
    factors.map(factor => Number(`${factor}e${power + more}`))
  )
}

const decimalsOf = (value: number) => {
  const [digits, exponent = '0'] = String(value).split('e')
  return Math.max(0, (digits.split('.')[1]?.length ?? 0) - Number(exponent))
}

const isMultiple = (value: number, of: number) =>
  Math.abs(value / of - Math.round(value / of)) < 1e-6

/** A reading on an edge belongs to the class above it */
const classIndex = (value: number, start: number, width: number) =>
  Math.floor((value - start) / width + 1e-9)

function countIn(values: number[], start: number, width: number, n: number) {
  const counts = Array<number>(n).fill(0)
  for (const value of values) {
    const at = classIndex(value, start, width)
    counts[Math.min(n - 1, Math.max(0, at))]++
  }
  return counts
}

/** How many classes suit the readings */
function goodWidth(values: number[], smallest: number, largest: number) {
  const sorted = [...values].sort(byValue)
  const [q1, , q3] = quartiles(sorted, 'inclusive')
  const n = values.length
  // after Freedman and Diaconis, but never fewer classes than after Sturges
  const sturges = (largest - smallest) / Math.ceil(Math.log2(n) + 1)
  const robust = (2 * (q3 - q1)) / Math.cbrt(n)
  const width = robust > 0 ? Math.min(robust, sturges) : sturges
  return Math.max(width, (largest - smallest) / 25)
}

/**
 * Classes of equal width with edges that are easy to read. Without a wanted
 * number, one that suits the readings is chosen. Null when all are equal.
 */
export function classesOf(
  values: number[],
  wanted: number | null
): Classes | null {
  const smallest = Math.min(...values)
  const largest = Math.max(...values)
  const span = largest - smallest
  if (values.length < 2 || span === 0) return null
  // the last place that the readings have: narrower classes would stay empty
  const place = Number(
    `1e-${Math.min(300, Math.max(...values.map(decimalsOf)))}`
  )
  // A rounded sum can put an exact right edge just above the last reading.
  const fits = (width: number, start: number, n: number) => {
    const length = n * width
    const noise = Number.EPSILON * (Math.abs(start) + length)
    return start <= smallest && start + length - largest > noise
  }
  const made = (width: number, start: number) => {
    const n = classIndex(largest, start, width) + 1
    return {
      start: clean(start),
      width,
      counts: countIn(values, start, width, n),
    }
  }

  if (wanted === null) {
    const least = goodWidth(values, smallest, largest)
    const width = Math.max(
      place,
      widthsFrom(least, EASY)
        .filter(width => width >= place && isMultiple(width, place))
        .reduce(
          (best, width) =>
            Math.abs(Math.log(width / least)) < Math.abs(Math.log(best / least))
              ? width
              : best,
          widthsFrom(Math.max(least, place), EASY).find(
            width => width >= Math.max(least, place) - 1e-12
          ) ?? place
        )
    )
    // one value in each class: it stands in the middle
    const start =
      width === place
        ? smallest - place / 2
        : Math.floor(smallest / width + 1e-9) * width
    return made(width, start)
  }

  const least = span / wanted
  for (const width of widthsFrom(least, ALSO)) {
    if (width * wanted <= span || width > 1.6 * least) continue
    for (const part of [1, 2, 4, 5, 10]) {
      const step = width / part
      const edge = Math.floor(smallest / step + 1e-9) * step
      if (largest < edge + (wanted - 1) * width) continue
      const start = clean(edge)
      if (
        fits(width, start, wanted) &&
        classIndex(smallest, start, width) === 0 &&
        classIndex(largest, start, width) === wanted - 1
      ) {
        return { start, width, counts: countIn(values, start, width, wanted) }
      }
    }
  }
  // none is easy to read: just a little more than the span
  const power = 10 ** (Math.floor(Math.log10(least)) - 2)
  const startFor = (width: number) => {
    const start = clean(smallest - (width * wanted - span) / 4)
    return fits(width, start, wanted) ? start : smallest
  }
  let width = clean((Math.floor(least / power) + 1) * power)
  let start = startFor(width)
  if (!fits(width, start, wanted)) {
    width = clean(width + power)
    start = startFor(width)
  }
  return {
    start,
    width,
    counts: countIn(values, start, width, wanted),
  }
}

/** Shares in percent that add up to exactly 100, the largest rests go up */
export function sharesOf(values: number[], decimals: number) {
  const total = values.reduce((sum, value) => sum + value, 0)
  const units = 100 * 10 ** decimals
  const exact = values.map(value => (value / total) * units)
  const shares = exact.map(value => Math.floor(value + 1e-9))
  const left = Math.round(units - shares.reduce((sum, share) => sum + share, 0))
  exact
    .map((value, i) => ({ i, rest: value - shares[i] }))
    .sort((a, b) => b.rest - a.rest)
    .slice(0, left)
    .forEach(({ i }) => shares[i]++)
  return shares.map(share => share / 10 ** decimals)
}
