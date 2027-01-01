// The mathematics of the line fit. Nothing here knows about the dialog or LaTeX.

export type Model = 'line' | 'origin' | 'power' | 'exponential'

export type Reading = {
  x: number
  y: number
  /** The errors, as standard uncertainties; null when there is none */
  ex: number | null
  ey: number | null
}

/** Which errors the fit could use */
export type Weights = 'none' | 'y' | 'x' | 'both'

export type FitProblem =
  | { kind: 'few'; needed: number }
  /** All x are the same: the line would be upright */
  | { kind: 'same_x' }
  /** Every x is 0, so that no line through the origin is the best */
  | { kind: 'zero_x' }
  /** Logarithms need values above 0; the places of those that are not */
  | { kind: 'not_positive'; at: number[] }
  /** With errors in x only, a flat line has no best slope */
  | { kind: 'flat' }
  /** Too large or too small to calculate with */
  | { kind: 'range' }

export type Fit = {
  model: Model
  weights: Weights
  /**
   * y = slope x + intercept; y = slope x; y = factor x^slope;
   * y = factor e^(slope x)
   */
  slope: number
  /** Null when two readings without errors leave nothing to judge by */
  slopeError: number | null
  /** The intercept, or the factor of a power or exponential law */
  intercept: number
  interceptError: number | null
  /** Null when all y are the same */
  rSquared: number | null
  /** Sum of the squares of (distance / error); null without errors */
  chiSquared: number | null
  /** Readings less the numbers that were fitted */
  freedom: number
  /** Distance of each reading from the line, in y */
  residuals: number[]
  /** Places of the readings that lie far from the line */
  far: number[]
  /** All readings are on the line, as far as numbers can tell */
  isExact: boolean
  /** Places of readings whose error is 0 or missing, so that none was used */
  withoutError: number[]
  /** Whether errors are too large for the logarithms to treat them well */
  hasLargeErrors: boolean
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)
const largest = (values: number[]) =>
  values.reduce((most, value) => Math.max(most, Math.abs(value)), 0)

type Point = { x: number; y: number; vx: number; vy: number }
type Straight = {
  a: number
  b: number
  ua: number | null
  ub: number | null
  /** 1 / (error of y and of x, seen in y)^2 */
  w: number[]
  residuals: number[]
  rSquared: number | null
  /** How much each reading pulls the line towards itself, from 0 to 1 */
  pull: number[]
}

// The best line for points that have errors in x, in y or in both, by the
// method of York (Am. J. Phys. 72, 367, 2004). Without errors in x it is the
// weighted least squares line, and with equal weights the ordinary one.
function bestLine(
  points: Point[],
  throughOrigin: boolean,
  xOffset = 0
): Straight | null {
  const n = points.length
  const hasErrorsInX = points.some(({ vx }) => vx > 0)
  const average = (w: number[], values: number[]) => {
    const all = sum(w)
    return sum(values.map((value, i) => (w[i] / all) * value))
  }
  const xs = points.map(({ x }) => x)
  const ys = points.map(({ y }) => y)
  const solve = (b: number) => {
    const w = points.map(({ vx, vy }) => 1 / (vy + b * b * vx))
    const mx = throughOrigin ? 0 : average(w, xs)
    const my = throughOrigin ? 0 : average(w, ys)
    const u = xs.map(x => x - mx)
    const v = ys.map(y => y - my)
    // where each reading most likely was, seen from the middle
    const beta = points.map(
      ({ vx, vy }, i) => w[i] * (u[i] * vy + b * v[i] * vx)
    )
    const below = sum(beta.map((value, i) => w[i] * value * u[i]))
    return {
      w,
      mx,
      my,
      u,
      v,
      beta,
      b:
        below === 0
          ? NaN
          : sum(beta.map((value, i) => w[i] * value * v[i])) / below,
    }
  }
  // the line without errors in x to start from
  const plain = points.map(({ vx, vy }) => ({ vx: 0, vy: vy || vx }))
  const start = (() => {
    const w = plain.map(({ vy }) => 1 / vy)
    const mx = throughOrigin ? 0 : average(w, xs)
    const my = throughOrigin ? 0 : average(w, ys)
    return (
      sum(xs.map((x, i) => w[i] * (x - mx) * (ys[i] - my))) /
      sum(xs.map((x, i) => w[i] * (x - mx) ** 2))
    )
  })()
  if (!Number.isFinite(start)) return null
  let b = start
  if (hasErrorsInX) {
    let step = Infinity
    for (let i = 0; i < 500 && step > 1e-14; i++) {
      const found = solve(b).b
      // half the way when the steps go to and fro between two slopes, which
      // they can when some readings have errors in x only and others in y only
      const next = i < 100 ? found : (b + found) / 2
      if (!Number.isFinite(next)) return null
      step = next === b ? 0 : Math.abs((next - b) / next)
      b = next
    }
    if (step > 1e-9) return null
  }
  const { w, mx, my, u, v, beta } = solve(b)
  const a = throughOrigin ? 0 : my - b * mx
  // from the middle, so that large numbers do not cancel
  const residuals = v.map((value, i) => value - b * u[i])
  const all = sum(w)
  const shift = throughOrigin ? 0 : average(w, beta)
  const spread = sum(beta.map((value, i) => w[i] * (value - shift) ** 2))
  const vb = 1 / spread
  const va = throughOrigin ? 0 : 1 / all + (xOffset + mx + shift) ** 2 * vb
  const suu = sum(u.map((value, i) => w[i] * value * value))
  const svv = sum(v.map((value, i) => w[i] * value * value))
  const suv = sum(u.map((value, i) => w[i] * value * v[i]))
  // the average of equal values can be off in the last digit
  const isLevel = ys.every(y => y === (throughOrigin ? 0 : ys[0]))
  return {
    a,
    b,
    ua: n > 0 ? Math.sqrt(va) : null,
    ub: Math.sqrt(vb),
    w,
    residuals,
    rSquared:
      isLevel || svv === 0 || suu === 0
        ? null
        : Math.min(1, (suv / suu) * (suv / svv)),
    pull: u.map(
      (value, i) =>
        (throughOrigin ? 0 : w[i] / all) + (w[i] * value * value) / suu
    ),
  }
}

/** The chance that Student's t is further from 0 than `t`, both sides */
export function studentTail(t: number, freedom: number): number {
  // finite sums for whole numbers, Abramowitz and Stegun 26.7.3 and 26.7.4
  const angle = Math.atan(Math.abs(t) / Math.sqrt(freedom))
  const cos2 = Math.cos(angle) ** 2
  const isOdd = freedom % 2 === 1
  let term = isOdd ? Math.cos(angle) : 1
  let total = isOdd && freedom === 1 ? 0 : term
  for (let k = isOdd ? 3 : 2; k <= freedom - 2; k += 2) {
    term *= ((k - 1) / k) * cos2
    total += term
  }
  const inside = isOdd
    ? (2 / Math.PI) * (angle + Math.sin(angle) * total)
    : Math.sin(angle) * total
  return Math.max(0, 1 - inside)
}

/** More than this many errors away from the line is far */
export const FAR = 3
/** Without errors: the chance that one of the readings lies so far off */
const FAR_CHANCE = 0.05

/** Place of the reading that lies farthest off, or -1 when none is far */
function farthest(
  { residuals, pull, w }: Straight,
  freedom: number,
  hasErrors: boolean,
  tiny: number
) {
  const left = freedom - 1
  // with fewer readings nobody can tell which of them is wrong
  if (left < 1) return -1
  const n = residuals.length
  const squares = sum(residuals.map(r => r * r))
  let place = -1
  let most = 0
  for (const [i, r] of residuals.entries()) {
    const free = 1 - pull[i]
    if (free < 1e-9 || Math.abs(r) <= tiny) continue
    let t
    if (hasErrors) {
      t = Math.abs(r) * Math.sqrt(w[i] / free)
      if (t <= FAR) continue
    } else {
      // against the line and the scatter of all the others, so that a wrong
      // value does not hide behind its own pull
      const others = squares - (r * r) / free
      t =
        others <= tiny * tiny
          ? Infinity
          : Math.abs(r) / Math.sqrt((others / left) * free)
      if (studentTail(t, left) * n >= FAR_CHANCE) continue
    }
    if (t > most) {
      most = t
      place = i
    }
  }
  return place
}

// A wrong reading pulls the line away from the good ones. So the farthest is
// put aside, only for this search, before the next one is looked for.
function farReadings(
  points: Point[],
  throughOrigin: boolean,
  hasErrors: boolean,
  tiny: number
) {
  let places = points.map((_, i) => i)
  const far: number[] = []
  while (far.length <= points.length / 3) {
    const straight = bestLine(
      places.map(i => points[i]),
      throughOrigin
    )
    const freedom = places.length - (throughOrigin ? 1 : 2)
    const next = straight ? farthest(straight, freedom, hasErrors, tiny) : -1
    if (next === -1) return far.sort((a, b) => a - b)
    far.push(places[next])
    places = places.filter((_, i) => i !== next)
  }
  // so many are not mistakes: the readings do not follow this law
  return []
}

/** Errors above this part of the value are too large for logarithms */
const LARGE = 0.25

/** The best line, or why there is none */
export function fitLine(
  readings: Reading[],
  model: Model
): { fit: Fit } | { problem: FitProblem } {
  const n = readings.length
  if (n < 2) return { problem: { kind: 'few', needed: 2 } }
  const logX = model === 'power'
  const logY = model === 'power' || model === 'exponential'
  const throughOrigin = model === 'origin'
  if (logY) {
    const at = readings.flatMap(({ x, y }, i) =>
      y <= 0 || (logX && x <= 0) ? [i] : []
    )
    if (at.length > 0) return { problem: { kind: 'not_positive', at } }
  }
  if (throughOrigin && readings.every(({ x }) => x === 0)) {
    return { problem: { kind: 'zero_x' } }
  }
  if (!throughOrigin && readings.every(({ x }) => x === readings[0].x)) {
    return { problem: { kind: 'same_x' } }
  }

  // an error of 0 would be a reading that is never wrong
  const has = (error: number | null): error is number =>
    error !== null && error > 0
  const hasAny = readings.some(({ ex, ey }) => has(ex) || has(ey))
  const withoutError = hasAny
    ? readings.flatMap(({ ex, ey }, i) => (has(ex) || has(ey) ? [] : [i]))
    : []
  const isWeighted = hasAny && withoutError.length === 0
  const inX = isWeighted && readings.some(({ ex }) => has(ex))
  const inY = isWeighted && readings.some(({ ey }) => has(ey))

  const values = readings.map(({ x, y, ex, ey }) => ({
    x: logX ? Math.log(x) : x,
    y: logY ? Math.log(y) : y,
    ex: isWeighted && has(ex) ? (logX ? ex / x : ex) : 0,
    ey: isWeighted && has(ey) ? (logY ? ey / y : ey) : 0,
  }))
  // near 1, so that the squares of huge and tiny values stay in range
  const sx = largest(values.map(({ x }) => x)) || 1
  const sy = largest(values.map(({ y }) => y)) || 1
  const xStart = throughOrigin ? 0 : values[0].x
  const yStart = throughOrigin ? 0 : values[0].y
  // Subtract the offset before scaling so close readings keep their distance.
  const centred = (value: number, start: number, scale: number) => {
    const difference = value - start
    return Number.isFinite(difference)
      ? difference / scale
      : value / scale - start / scale
  }
  const points = values.map(({ x, y, ex, ey }) => ({
    x: centred(x, xStart, sx),
    y: centred(y, yStart, sy),
    vx: (ex / sx) ** 2,
    vy: isWeighted ? (ey / sy) ** 2 : 1,
  }))
  const xOffset = xStart / sx
  const straight = bestLine(points, throughOrigin, xOffset)
  if (!straight) return { problem: { kind: inX ? 'flat' : 'range' } }

  const freedom = n - (throughOrigin ? 1 : 2)
  // what rounding in the last digits can do
  const tiny = 1e-12
  const xs = points.map(({ x }) => x)
  const ys = points.map(({ y }) => y)
  const xSpread = throughOrigin ? 1 : Math.max(...xs) - Math.min(...xs)
  const ySpread = throughOrigin ? 1 : Math.max(...ys) - Math.min(...ys)
  const scaleTiny = tiny * (ySpread || 1)
  const rounding =
    4 *
    Number.EPSILON *
    Math.max(largest(ys), Math.abs(straight.b) * largest(xs))
  const agreesWithoutScaling = () => {
    // Check the readings before scaling changes the last digit of a residual.
    const end =
      values[
        xs.reduce((end, x, i) => (Math.abs(x) > Math.abs(xs[end]) ? i : end), 0)
      ]
    const slope = (end.y - yStart) / (end.x - xStart)
    return values.every(({ x, y }) => y === yStart + slope * (x - xStart))
  }
  const isExact = isWeighted
    ? straight.residuals.every(
        (r, i) => Math.abs(r) * Math.sqrt(straight.w[i]) <= tiny
      ) ||
      (largest(straight.residuals) <= rounding && agreesWithoutScaling())
    : ySpread === 0 || largest(straight.residuals) <= scaleTiny
  const squares = isExact
    ? 0
    : sum(straight.residuals.map((r, i) => straight.w[i] * r * r))
  // Without errors the scatter about the line tells how good a reading is
  const scatter = isWeighted
    ? 1
    : freedom > 0
      ? Math.sqrt(squares / freedom)
      : null
  const ub = scatter === null ? null : straight.ub! * scatter
  const ua = scatter === null ? null : straight.ua! * scatter

  const slope =
    ((isExact && Math.abs(straight.b) * xSpread <= scaleTiny ? 0 : straight.b) *
      sy) /
    sx
  const slopeError = ub === null ? null : (ub * sy) / sx
  const interceptAtZero = straight.a + yStart / sy - straight.b * xOffset
  const a =
    (isExact && Math.abs(interceptAtZero) <= scaleTiny ? 0 : interceptAtZero) *
    sy
  const aError = ua === null ? null : ua * sy
  const intercept = logY ? Math.exp(a) : a
  const interceptError =
    aError === null ? null : logY ? intercept * aError : aError
  if (
    ![slope, slopeError ?? 0, intercept, interceptError ?? 0].every(
      Number.isFinite
    ) ||
    (logY && intercept === 0)
  ) {
    return { problem: { kind: 'range' } }
  }

  const far = isExact
    ? []
    : farReadings(points, throughOrigin, isWeighted, isWeighted ? 0 : scaleTiny)

  return {
    fit: {
      model,
      weights: inX ? (inY ? 'both' : 'x') : inY ? 'y' : 'none',
      slope,
      slopeError,
      intercept: throughOrigin ? 0 : intercept,
      interceptError: throughOrigin ? null : interceptError,
      rSquared: isExact && straight.rSquared !== null ? 1 : straight.rSquared,
      chiSquared: isWeighted ? squares : null,
      freedom,
      residuals: logY
        ? // y - a e^(b x), written so that only the distance counts
          straight.residuals.map((r, i) => readings[i].y * -Math.expm1(-r * sy))
        : straight.residuals.map(r => r * sy),
      far,
      isExact,
      withoutError,
      hasLargeErrors:
        isWeighted &&
        logY &&
        values.some(({ ex, ey }) => ex > LARGE || ey > LARGE),
    },
  }
}

/** The y of the fitted line at x */
export function valueAt(
  { model, slope, intercept }: Pick<Fit, 'model' | 'slope' | 'intercept'>,
  x: number
) {
  switch (model) {
    case 'line':
      return slope * x + intercept
    case 'origin':
      return slope * x
    case 'power':
      return intercept * x ** slope
    case 'exponential':
      // the factor alone may be tiny where the whole is not
      return Math.exp(Math.log(intercept) + slope * x)
  }
}

export type Judgement = 'high' | 'low' | 'good'

/**
 * Whether chi squared per degree of freedom fits the errors. 'high' and 'low'
 * mean that chance alone gives such a value about once in a hundred times.
 */
export function judge(chiSquared: number, freedom: number): Judgement | null {
  if (freedom < 1) return null
  // Wilson and Hilferty: the cube root is nearly a normal distribution
  const spread = 2 / (9 * freedom)
  const z = (Math.cbrt(chiSquared / freedom) - (1 - spread)) / Math.sqrt(spread)
  return z > 2.33 ? 'high' : z < -2.33 ? 'low' : 'good'
}
