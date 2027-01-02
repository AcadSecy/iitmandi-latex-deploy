// Works out how a chart is laid out. The code for LaTeX and the preview are
// both made from this plan, so that they show the same.

import {
  Axis,
  axisAround,
  axisFromZero,
  linearAxis,
  logAxis,
  piAxis,
  roundStep,
} from './axis'
import type { Group, NamedData } from './chart-data'
import { Colour, Fill, fillOf, MAX_FILLS, Palette } from './colours'
import { Expression, valueOf } from './expression'
import {
  Box,
  boxOf,
  Classes,
  classesOf,
  QuartileMethod,
  sharesOf,
  summary,
} from './statistics'
import { textWidth, wrapped } from './text-size'

export type Size = 'small' | 'normal' | 'wide'
/** Width and height between the axes, in centimetres */
const SIZES: Record<Size, [number, number]> = {
  small: [5.6, 4],
  normal: [8.6, 5.4],
  wide: [11, 6],
}

export type LegendPlace =
  | 'above'
  | 'north west'
  | 'north east'
  | 'south west'
  | 'south east'
  | 'none'

export type Style = {
  size: Size
  palette: Palette
  patterns: boolean
  grid: boolean
  legend: LegendPlace
}

/** The names below or beside the bars or boxes */
export type Names = {
  /** Each name in its lines */
  lines: string[][]
  turned: boolean
}

export type LegendPlan = {
  place: Exclude<LegendPlace, 'none'>
  entries: string[]
  columns: number
}

type Frame = {
  width: number
  height: number
  grid: boolean
  legend: LegendPlan | null
}

export type BarPlan = Frame & {
  kind: 'bar'
  names: Names
  axis: Axis
  horizontal: boolean
  stacked: boolean
  /** The width of one bar, in millimetres */
  barWidth: number
  series: { name: string; values: (string | null)[]; fill: Fill }[]
  /** The decimals of the values written on the bars; null for none */
  decimals: number | null
  /** Whether these values are written with powers of ten */
  inPowers: boolean
}

export type HistogramPlan = Frame & {
  kind: 'histogram'
  x: Axis
  y: Axis
  classes: Classes
  /** The heights of the bars: numbers of readings, or percent */
  heights: number[]
  fill: Fill
  curve: { top: number; mean: number; spread: number } | null
  readings: { count: number; mean: number; spread: number | null }
}

export type BoxPlan = Frame & {
  kind: 'box'
  names: Names
  axis: Axis
  method: QuartileMethod
  toEnds: boolean
  boxes: (Box & { fill: Fill })[]
}

export type PiePlan = {
  kind: 'pie'
  radius: number
  slices: { name: string; share: number; fill: Fill }[]
  decimals: number
  /** Whether the shares stand in the legend, as small slices have no room */
  sharesInLegend: boolean
  legend: boolean
}

export type Line = 'solid' | 'dashed' | 'dotted' | 'dash dot' | 'none'
export type Mark =
  | 'none'
  | '*'
  | 'square*'
  | 'triangle*'
  | 'diamond*'
  | 'o'
  | 'square'
  | 'x'

export type CurveLook = {
  name: string
  colour: Colour
  line: Line
  mark: Mark
}
export type CurveInput = CurveLook &
  (
    | {
        kind: 'function'
        expression: Expression
        from: number
        to: number
        /** The ends as they go into the code */
        ends: [string, string]
      }
    | { kind: 'data'; points: [string, string][] }
  )

export type CurvePlan = CurveInput & { drawn: [number, number][] }

export type CurvesPlan = Frame & {
  kind: 'curves'
  x: Axis
  y: Axis
  curves: CurvePlan[]
  samples: number
  /** Parts of a function outside these are left out, such as at a pole */
  cut: [number, number] | null
}

export type Plan = BarPlan | HistogramPlan | BoxPlan | PiePlan | CurvesPlan

export type PlanProblem =
  | { kind: 'no_data' }
  | { kind: 'no_numbers_beside_names' }
  | { kind: 'negative' }
  | { kind: 'zero' }
  | {
      kind: 'too_many'
      what: 'bars' | 'series' | 'slices' | 'groups'
      most: number
    }
  | { kind: 'all_equal' }
  | { kind: 'few_readings' }
  | { kind: 'not_positive'; axis: 'x' | 'y' }
  | { kind: 'range' }
  | { kind: 'nothing_to_see' }
  | { kind: 'too_fast' }
  | { kind: 'close_values'; axis: 'x' | 'y' }

export type Planned<P extends Plan> = { plan: P } | { problem: PlanProblem }

/** Thousand bars are a histogram, and no name could be read */
export const MAX_BARS = 40
export const MAX_SLICES = 12
/** With more slices nobody can compare them */
export const GOOD_SLICES = 7
export const MAX_BOXES = 12

/** Names in lines below their place, or turned when they have no room there */
function namesFor(names: string[], room: number, beside: boolean): Names {
  if (beside) {
    return { lines: names.map(name => wrapped(name, 3.6)), turned: false }
  }
  const lines = names.map(name => wrapped(name, room))
  const fits = lines.every(
    lines => lines.length <= 3 && lines.every(line => textWidth(line) <= room)
  )
  return fits
    ? { lines, turned: false }
    : { lines: names.map(name => [name]), turned: true }
}

function legendFor(
  entries: string[],
  place: LegendPlace,
  width: number
): LegendPlan | null {
  if (place === 'none' || entries.every(entry => entry.trim() === '')) {
    return null
  }
  if (place !== 'above') return { place, entries, columns: 1 }
  const widest = Math.max(...entries.map(entry => textWidth(entry))) + 1.1
  const columns = Math.min(
    entries.length,
    Math.max(1, Math.floor((width + 1) / widest))
  )
  return { place, entries, columns }
}

const decimalsOf = (text: string) => {
  const [digits, exponent = '0'] = text.split('e')
  return Math.max(0, (digits.split('.')[1]?.length ?? 0) - Number(exponent))
}

const numbersOf = (values: (string | null)[]) =>
  values.flatMap(value => (value === null ? [] : [Number(value)]))

const roundTo = (value: number, decimals: number) =>
  Number(value.toFixed(decimals))

export function planBars(
  { names, series }: NamedData,
  {
    stacked,
    horizontal,
    hasValues,
  }: { stacked: boolean; horizontal: boolean; hasValues: boolean },
  style: Style
): Planned<BarPlan> {
  if (series.length === 0) {
    return { problem: { kind: 'no_numbers_beside_names' } }
  }
  if (series.length > MAX_FILLS) {
    return { problem: { kind: 'too_many', what: 'series', most: MAX_FILLS } }
  }
  if (names.length > MAX_BARS) {
    return { problem: { kind: 'too_many', what: 'bars', most: MAX_BARS } }
  }
  const isStacked = stacked && series.length > 1
  const all = series.flatMap(({ values }) => numbersOf(values))
  if (isStacked && all.some(value => value < 0)) {
    return { problem: { kind: 'negative' } }
  }
  const [width, usual] = SIZES[style.size]
  const perName = isStacked ? 1 : series.length
  // bars that lie on their side need as much height as there are of them
  const height = horizontal
    ? Math.min(16, Math.max(usual, names.length * (0.25 + 0.35 * perName)))
    : usual
  const room = (horizontal ? height : width) / names.length
  const share = perName === 1 ? 0.62 : 0.8
  const barWidth = roundTo(
    Math.min((room * share * 10) / perName, perName === 1 ? 14 : 10),
    1
  )
  const heights = isStacked
    ? names.map((_, i) =>
        series.reduce((sum, { values }) => sum + Number(values[i] ?? 0), 0)
      )
    : all
  // three digits that count, also of a value such as 0.00025
  const sizes = all.map(Math.abs).filter(size => size > 0)
  const enough = Math.max(4, 2 - Math.floor(Math.log10(Math.min(1, ...sizes))))
  const decimals = hasValues
    ? Math.min(
        enough,
        Math.max(
          ...series.flatMap(({ values }) =>
            values.map(v => decimalsOf(v ?? ''))
          )
        )
      )
    : null
  const inPowers = decimals !== null && decimals > 7
  return {
    plan: {
      kind: 'bar',
      width,
      height,
      grid: style.grid,
      names: namesFor(names, room - 0.2, horizontal),
      axis: axisFromZero(
        heights,
        horizontal && style.size === 'small' ? 4 : 6,
        // room for the numbers at the ends of the bars
        hasValues && !isStacked ? (horizontal ? 0.1 : 0.05) : 0
      ),
      horizontal,
      stacked: isStacked,
      barWidth,
      series: series.map((one, i) => ({
        ...one,
        fill: fillOf(i, style.palette, style.patterns, isStacked && hasValues),
      })),
      decimals: inPowers ? 2 : decimals,
      inPowers,
      legend:
        series.length > 1
          ? legendFor(
              series.map(({ name }) => name),
              // inside it would hide some of the bars
              style.legend === 'none' ? 'none' : 'above',
              width
            )
          : null,
    },
  }
}

export function planHistogram(
  values: string[],
  {
    classes: wanted,
    inPercent,
    hasCurve,
  }: { classes: number | null; inPercent: boolean; hasCurve: boolean },
  style: Style
): Planned<HistogramPlan> {
  const numbers = values.map(Number)
  if (numbers.length < 2) return { problem: { kind: 'few_readings' } }
  const classes = classesOf(numbers, wanted)
  if (!classes) return { problem: { kind: 'all_equal' } }
  const { start, width: step, counts } = classes
  const end = start + step * counts.length
  if (Math.max(Math.abs(start), Math.abs(end)) > 5000 * (end - start)) {
    return { problem: { kind: 'close_values', axis: 'x' } }
  }
  const [width, height] = SIZES[style.size]
  const readings = summary(numbers)
  const total = inPercent ? 100 : numbers.length
  const heights = counts.map(count =>
    Number(((count / numbers.length) * total).toPrecision(4))
  )
  const curve =
    hasCurve && readings.spread
      ? {
          top: (total * step) / (readings.spread * Math.sqrt(2 * Math.PI)),
          mean: readings.mean,
          spread: readings.spread,
        }
      : null
  // the edges themselves where they have room
  const widest = Math.max(
    ...counts.map((_, i) => textWidth(String(roundTo(start + i * step, 10))))
  )
  const every = [1, 2, 4, 5, 10, 20].find(
    every => (width / counts.length) * every > widest + 0.15
  )
  const x = linearAxis(start, end, step)
  x.ticks = counts
    .map((_, i) => Number((start + i * step).toPrecision(12)))
    .concat(Number(end.toPrecision(12)))
    .filter((_, i) => i % (every ?? 20) === 0)
  return {
    plan: {
      kind: 'histogram',
      width,
      height,
      grid: style.grid,
      x,
      y: inPercent
        ? axisFromZero([...heights, curve?.top ?? 0])
        : wholeSteps(axisFromZero([...heights, curve?.top ?? 0])),
      classes,
      heights,
      fill: fillOf(0, style.palette, style.patterns, true),
      curve,
      readings,
      legend: null,
    },
  }
}

/** There are no half readings */
const wholeSteps = (axis: Axis) =>
  axis.step !== null && axis.step < 1
    ? linearAxis(0, Math.ceil(axis.max), 1)
    : axis

export function planBoxes(
  groups: Group[],
  { method, toEnds }: { method: QuartileMethod; toEnds: boolean },
  style: Style
): Planned<BoxPlan> {
  if (groups.length === 0) return { problem: { kind: 'no_data' } }
  if (groups.length > MAX_BOXES) {
    return { problem: { kind: 'too_many', what: 'groups', most: MAX_BOXES } }
  }
  if (groups.some(({ values }) => values.length < 2)) {
    return { problem: { kind: 'few_readings' } }
  }
  const boxes = groups.map(({ values }, i) => ({
    ...boxOf(values.map(Number), method, toEnds),
    fill: fillOf(i, style.palette, style.patterns, true),
  }))
  const all = boxes.flatMap(({ low, high, far }) => [low, high, ...far])
  const span = Math.max(...all) - Math.min(...all)
  if (span === 0) return { problem: { kind: 'all_equal' } }
  if (Math.max(...all.map(Math.abs)) > 5000 * span) {
    return { problem: { kind: 'close_values', axis: 'y' } }
  }
  const [width, height] = SIZES[style.size]
  return {
    plan: {
      kind: 'box',
      width,
      height,
      grid: style.grid,
      names: namesFor(
        groups.map(({ name }) => name),
        width / groups.length - 0.2,
        false
      ),
      axis: axisAround(all, 6),
      method,
      toEnds,
      boxes,
      legend: null,
    },
  }
}

export function planPie(
  { names, series }: NamedData,
  { joinSmall, other }: { joinSmall: boolean; other: string },
  style: Style
): Planned<PiePlan> {
  if (series.length === 0) {
    return { problem: { kind: 'no_numbers_beside_names' } }
  }
  const all = names.flatMap((name, i) => {
    const text = series[0].values[i]
    return text === null ? [] : [{ name, value: Number(text), text }]
  })
  if (all.some(({ value }) => value < 0)) {
    return { problem: { kind: 'negative' } }
  }
  let parts = all.filter(({ value }) => value > 0)
  if (parts.length === 0) return { problem: { kind: 'zero' } }
  if (joinSmall && parts.length > GOOD_SLICES) {
    const least = [...parts]
      .sort((a, b) => b.value - a.value)
      .slice(GOOD_SLICES - 1)
    const rest = least.reduce((sum, { value }) => sum + value, 0)
    parts = parts.filter(part => !least.includes(part))
    parts.push({ name: other, value: rest, text: String(rest) })
  }
  if (parts.length > MAX_SLICES) {
    return { problem: { kind: 'too_many', what: 'slices', most: MAX_SLICES } }
  }
  const values = parts.map(({ value }) => value)
  const total = values.reduce((sum, value) => sum + value, 0)
  const isWhole = values.every(
    value =>
      Math.abs((value / total) * 100 - Math.round((value / total) * 100)) < 1e-9
  )
  const decimals = isWhole ? 0 : 1
  const shares = sharesOf(values, decimals)
  return {
    plan: {
      kind: 'pie',
      radius: { small: 1.7, normal: 2.3, wide: 2.9 }[style.size],
      slices: parts.map(({ name }, i) => {
        const fill = fillOf(i, style.palette, style.patterns, true)
        return {
          name,
          share: shares[i],
          // the colours begin again, in a lighter kind
          fill:
            i < MAX_FILLS
              ? fill
              : { ...fill, strength: Math.round(fill.strength / 2) },
        }
      }),
      decimals,
      sharesInLegend:
        style.legend !== 'none' && shares.some(share => share < 6),
      legend: style.legend !== 'none',
    },
  }
}

/** The middle of sorted values, without the ends that shoot up or down */
function usualRange(values: number[]): [number, number] {
  const sorted = [...values].sort((a, b) => a - b)
  const at = (part: number) => sorted[Math.round(part * (sorted.length - 1))]
  return [at(0.06), at(0.94)]
}

const SAMPLES = 101
const MORE_SAMPLES = 301

/**
 * How many points show every wave of a function; null when there are more
 * waves than can be seen. With too few points, sin(100πx) is a flat line.
 */
function samplesFor(at: (part: number) => number): number | null {
  const COUNT = 4000
  let most = 0
  const ys: number[] = []
  for (let i = 0; i < COUNT; i++) {
    // uneven steps, which no wave can keep time with
    const y = at((i + 0.8 * ((i * 0.618034) % 1)) / COUNT)
    if (!Number.isFinite(y)) continue
    ys.push(y)
    most = Math.max(most, Math.abs(y))
  }
  let turns = 0
  let way = 0
  let last = ys[0]
  for (const y of ys) {
    // less is the noise of the arithmetic
    if (Math.abs(y - last) <= 1e-9 * most) continue
    const next = Math.sign(y - last)
    if (way !== 0 && next !== way) turns++
    way = next
    last = y
  }
  if (turns > 200) return null
  return (
    [SAMPLES, MORE_SAMPLES, 601].find(samples => samples > 12 * turns) ?? 1001
  )
}

export function planCurves(
  input: CurveInput[],
  options: {
    logX: boolean
    logY: boolean
    xRange: [number | null, number | null]
    yRange: [number | null, number | null]
    /** Numbers as multiples of π */
    inPi: boolean
  },
  style: Style
): Planned<CurvesPlan> {
  const { logX, logY, xRange, yRange } = options
  if (input.length === 0) return { problem: { kind: 'no_data' } }
  if (
    [xRange, yRange].some(
      ([from, to]) => from !== null && to !== null && from >= to
    )
  ) {
    return { problem: { kind: 'range' } }
  }
  const xs = input.flatMap(curve =>
    curve.kind === 'function'
      ? [curve.from, curve.to]
      : curve.points.map(([x]) => Number(x))
  )
  if (xs.length === 0) return { problem: { kind: 'no_data' } }
  const given = (range: [number | null, number | null]) =>
    range.filter(end => end !== null)
  if (logX && [...xs, ...given(xRange)].some(x => x <= 0)) {
    return { problem: { kind: 'not_positive', axis: 'x' } }
  }
  if (logY && given(yRange).some(y => y <= 0)) {
    return { problem: { kind: 'not_positive', axis: 'y' } }
  }

  const [width, height] = SIZES[style.size]
  const most = style.size === 'small' ? 5 : 8
  const hasData = input.some(({ kind }) => kind === 'data')
  const axisFor = (
    values: number[],
    [from, to]: [number | null, number | null],
    isLog: boolean,
    isExact: boolean,
    most: number
  ) => {
    if (isLog) return logAxis([...values, ...given([from, to])])
    const around = isExact
      ? linearAxis(
          Math.min(...values),
          Math.max(...values),
          roundStep(Math.max(...values) - Math.min(...values) || 1, most)
        )
      : axisAround(values, most)
    if (from === null && to === null) return around
    const low = from ?? Math.min(around.min, to! - 1e-9)
    const high = to ?? Math.max(around.max, low + 1e-9)
    return linearAxis(low, high, roundStep(high - low, most))
  }
  const isPlainX = !logX && given(xRange).length === 0 && !hasData
  const x =
    (options.inPi && isPlainX
      ? piAxis(Math.min(...xs), Math.max(...xs))
      : null) ?? axisFor(xs, xRange, logX, isPlainX, most)
  if (
    !logX &&
    Math.max(Math.abs(x.min), Math.abs(x.max)) > 5000 * (x.max - x.min)
  ) {
    return { problem: { kind: 'close_values', axis: 'x' } }
  }

  const placeIn = (from: number, to: number, part: number) =>
    logX ? from * (to / from) ** part : from + (to - from) * part
  const sample = (samples: number) =>
    input.map((curve): CurvePlan => {
      if (curve.kind === 'data') {
        return {
          ...curve,
          drawn: curve.points.map(([x, y]) => [Number(x), Number(y)]),
        }
      }
      const { from, to, expression } = curve
      return {
        ...curve,
        drawn: Array.from({ length: samples }, (_, i) => {
          const at = placeIn(from, to, i / (samples - 1))
          // sin²(x) + cos²(x) is 1, without the noise of the arithmetic
          return [at, Number(valueOf(expression, at).toPrecision(12))]
        }),
      }
    })
  let samples = SAMPLES
  for (const curve of input) {
    if (curve.kind !== 'function') continue
    const { from, to, expression } = curve
    const needed = samplesFor(part =>
      valueOf(expression, placeIn(from, to, part))
    )
    if (needed === null) return { problem: { kind: 'too_fast' } }
    samples = Math.max(samples, needed)
  }
  let curves = sample(samples)
  const inSight = ([at, y]: [number, number]) =>
    at >= x.min && at <= x.max && Number.isFinite(y) && (!logY || y > 0)
  const data = curves.flatMap(({ kind, drawn }) =>
    kind === 'data'
      ? drawn.filter(([at]) => at >= x.min && at <= x.max).map(([, y]) => y)
      : []
  )
  if (logY && data.some(y => y <= 0)) {
    return { problem: { kind: 'not_positive', axis: 'y' } }
  }
  const functions = curves.flatMap(({ kind, drawn }) =>
    kind === 'function' ? [drawn.filter(inSight).map(([, y]) => y)] : []
  )
  const seen = [...data]
  let isCut = false
  for (const ys of functions) {
    if (ys.length === 0) continue
    const [low, high] = usualRange(ys)
    const span = high - low
    if (logY) {
      // near a zero of the function its logarithm goes down without end
      const isDeep = Math.log10(low / Math.min(...ys)) > 3
      const isHigh = Math.log10(Math.max(...ys) / high) > 3
      seen.push(isDeep ? low : Math.min(...ys))
      seen.push(isHigh ? high : Math.max(...ys))
      continue
    }
    const isWild = Math.max(...ys) - Math.min(...ys) > 8 * span && span > 0
    if (isWild) {
      isCut = true
      seen.push(low, high)
    } else seen.push(...ys)
  }
  if (seen.length === 0) return { problem: { kind: 'nothing_to_see' } }
  const y = axisFor(seen, yRange, logY, false, style.size === 'small' ? 5 : 7)
  if (
    !logY &&
    Math.max(Math.abs(y.min), Math.abs(y.max)) > 5000 * (y.max - y.min)
  ) {
    return { problem: { kind: 'close_values', axis: 'y' } }
  }
  let cut: CurvesPlan['cut'] = null
  const reach = y.max - y.min
  if (
    !logY &&
    (isCut ||
      functions.some(ys =>
        ys.some(value => value > y.max + 4 * reach || value < y.min - 4 * reach)
      ))
  ) {
    cut = [y.min - 4 * reach, y.max + 4 * reach].map(end =>
      Number(end.toPrecision(3))
    ) as [number, number]
    samples = Math.max(samples, MORE_SAMPLES)
    curves = sample(samples)
    // no line from the top to the bottom at a pole, as in tan(x)
    for (const { kind, drawn } of curves) {
      if (kind === 'data') continue
      for (let i = 1; i < drawn.length; i++) {
        const high = Math.max(drawn[i - 1][1], drawn[i][1])
        const low = Math.min(drawn[i - 1][1], drawn[i][1])
        if (high > y.max && low < y.min && high < cut[1]) {
          cut[1] = Number((high - 0.01 * reach).toPrecision(4))
        }
      }
    }
  }
  const legend = legendFor(
    curves.map(({ name }) => name),
    style.legend,
    width
  )
  return {
    plan: {
      kind: 'curves',
      width,
      height,
      grid: style.grid,
      x,
      y,
      curves,
      samples,
      cut,
      legend: legend && curves.length > 1 ? legend : null,
    },
  }
}
