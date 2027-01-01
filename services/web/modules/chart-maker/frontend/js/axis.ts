// The range and the numbers of an axis. All of it goes into the code, so that
// pgfplots draws what the preview shows.

import {
  codeNumber,
  superscript,
} from '../../../line-fit/frontend/js/lab-numbers'

export type Axis = {
  min: number
  max: number
  isLog: boolean
  ticks: number[]
  /** The distance of the numbers; null on a logarithmic axis */
  step: number | null
  /** The power of ten written at the end of the axis, or 0 */
  exponent: number
  /** Other texts at the ticks, such as multiples of π */
  names: { shown: string; latex: string }[] | null
}

const clean = (value: number) => Number(value.toPrecision(12)) || 0

/** A round distance with at most `most` of them in the span */
export function roundStep(span: number, most: number) {
  const least = span / most
  const power = 10 ** Math.floor(Math.log10(least) + 1e-9)
  const factor =
    [1, 2, 5].find(factor => factor * power >= least * (1 - 1e-9)) ?? 10
  return clean(factor * power)
}

function ticksIn(min: number, max: number, step: number) {
  const ticks: number[] = []
  const last = Math.floor(max / step + 1e-6)
  for (let i = Math.ceil(min / step - 1e-6); i <= last; i++) {
    ticks.push(clean(i * step))
    if (ticks.length > 60) break
  }
  return ticks
}

function exponentOf(min: number, max: number) {
  const most = Math.max(Math.abs(min), Math.abs(max))
  const exponent = Math.floor(Math.log10(most) + 1e-9)
  return exponent >= 6 || exponent < -2 ? exponent : 0
}

export function linearAxis(min: number, max: number, step: number): Axis {
  return {
    min: clean(min),
    max: clean(max),
    isLog: false,
    ticks: ticksIn(min, max, step),
    step,
    exponent: exponentOf(min, max),
    names: null,
  }
}

/** From 0 to a round number above the largest value */
export function axisFromZero(values: number[], most = 6, room = 0): Axis {
  const low = Math.min(0, ...values)
  const high = Math.max(0, ...values)
  const span = (high - low || 1) * (1 + room)
  const step = roundStep(span, most)
  const max = high === 0 && low < 0 ? 0 : high + room * (high - low)
  const min = low === 0 ? 0 : low - room * (high - low)
  return linearAxis(
    Math.floor(min / step + 1e-9) * step,
    Math.ceil((max || (low < 0 ? 0 : 1)) / step - 1e-9) * step,
    step
  )
}

/** Around the values, to the next half of a step */
export function axisAround(values: number[], most = 7): Axis {
  const low = Math.min(...values)
  const high = Math.max(...values)
  const span = high - low || Math.abs(high) || 1
  const step = roundStep(span * 1.06, most)
  const half = step / 2
  const min = Math.floor((low - span * 0.02) / half) * half
  return linearAxis(
    // nothing below zero where there is nothing to show
    low >= 0 && min < 0 ? 0 : min,
    Math.ceil((high + span * 0.02) / half) * half,
    step
  )
}

/** Whole powers of ten around the values, which are all above 0 */
export function logAxis(values: number[]): Axis {
  const from = Math.floor(Math.log10(Math.min(...values)) + 1e-9)
  const to = Math.max(
    from + 1,
    Math.ceil(Math.log10(Math.max(...values)) - 1e-9)
  )
  const every = Math.ceil((to - from) / 8)
  const ticks: number[] = []
  for (let e = from; e <= to; e += every) ticks.push(Number(`1e${e}`))
  return {
    min: Number(`1e${from}`),
    max: Number(`1e${to}`),
    isLog: true,
    ticks,
    step: null,
    exponent: 0,
    names: null,
  }
}

/** Multiples of π beside the axis, for functions drawn from 0 to 2π */
export function piAxis(min: number, max: number): Axis | null {
  const quarters = (max - min) / (Math.PI / 4)
  // quarters of π from one number to the next
  const every = [1, 2, 4, 8, 16].find(every => quarters / every <= 6)
  if (!every || quarters / every < 2) return null
  const unit = Math.PI / 4
  const first = Math.ceil(min / (every * unit) - 1e-6)
  const last = Math.floor(max / (every * unit) + 1e-6)
  const ticks: number[] = []
  const names: Axis['names'] = []
  for (let i = first; i <= last; i++) {
    const count = i * every
    ticks.push(clean(count * unit))
    const divisor = count % 4 === 0 ? 1 : count % 2 === 0 ? 2 : 4
    const over = (Math.abs(count) * divisor) / 4
    const sign = count < 0
    const top = over === 1 ? '' : String(over)
    const below = divisor === 1 ? '' : `/${divisor}`
    names.push(
      count === 0
        ? { shown: '0', latex: '$0$' }
        : {
            shown: `${sign ? '−' : ''}${top}π${below}`,
            latex: `$${sign ? '-' : ''}${top}\\pi${below}$`,
          }
    )
  }
  return {
    min: clean(min),
    max: clean(max),
    isLog: false,
    ticks,
    step: null,
    exponent: 0,
    names,
  }
}

/** Where a value lies along the axis, from 0 to 1 */
export function placeOn({ min, max, isLog }: Axis, value: number) {
  const place = isLog
    ? Math.log(value / min) / Math.log(max / min)
    : (value - min) / (max - min)
  return Number.isFinite(place) ? Math.min(Math.max(place, -20), 20) : -20
}

/** The number at a tick as it is printed */
export function tickText(axis: Axis, value: number) {
  const name = axis.names?.[axis.ticks.indexOf(value)]
  if (name) return name.shown
  if (axis.isLog) return `10${superscript(Math.round(Math.log10(value)))}`
  return String(clean(value / 10 ** axis.exponent)).replace('-', '−')
}

const axisNumber = (value: number) => codeNumber(value, 10)

/** The options of pgfplots for this axis; name is x or y */
export function axisOptions(name: 'x' | 'y', axis: Axis): string[] {
  const range = `${name}min=${axisNumber(axis.min)}, ${name}max=${axisNumber(axis.max)}`
  if (axis.isLog) {
    return [
      `${name}mode=log, ${range}`,
      // without this, some of a long row of powers would be left out
      `${name}tick={${axis.ticks.map(axisNumber).join(', ')}}`,
    ]
  }
  if (axis.names) {
    return [
      `${name}min=${codeNumber(axis.min)}, ${name}max=${codeNumber(axis.max)}`,
      `${name}tick={${axis.ticks.map(tick => codeNumber(tick)).join(', ')}}`,
      `${name}ticklabels={${axis.names.map(({ latex }) => latex).join(', ')}}`,
    ]
  }
  return [`${range}, ${name}tick distance=${axisNumber(axis.step!)}`]
}

/** How pgfplots writes the numbers beside the axes, where it has to be told */
export function numberOptions(axes: [name: 'x' | 'y', axis: Axis][]) {
  const options: string[] = []
  const styles = new Set<string>()
  for (const [name, axis] of axes) {
    if (axis.isLog || axis.names) continue
    const shown = axis.ticks.map(tick => Math.abs(tick / 10 ** axis.exponent))
    const most = Math.max(...shown, 0)
    if (axis.exponent !== 0) {
      options.push(`scaled ${name} ticks=base 10:${-axis.exponent}`)
    } else if (most >= 10000 || most < 0.1) {
      // no power of ten where the plain number is easy to read
      options.push(`scaled ${name} ticks=false`)
    }
    if (shown.some(tick => tick > 0 && tick < 0.1) || most >= 1000) {
      styles.add('fixed').add('precision=4')
    }
    if (most >= 1000) styles.add('1000 sep={}')
  }
  if (styles.size > 0) {
    options.push(
      `tick label style={/pgf/number format/.cd, ${[...styles].join(', ')}, /tikz/.cd}`
    )
  }
  return options
}
