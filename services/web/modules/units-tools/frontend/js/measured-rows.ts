// The table of measured values, and the unit that comes out of the formula

import { evaluate, Expression } from './expression'
import { numberArgument, parseQuantity, Value } from './quantity'
import type { Measured } from './propagation'
import { inBaseUnits } from './base-units'
import { parseUnit, sameUnit, Unit } from './unit-names'

/** The cells as typed */
export type Row = { value: string; error: string; unit: string }
export const EMPTY_ROW: Row = { value: '', error: '', unit: '' }

export type ReadRow = Measured & {
  /** For siunitx: 1.000 +- 0.001 */
  number: Value
  unit: Unit
  isAngle: boolean
}
export type RowProblem = 'empty' | 'value' | 'error' | 'unit'

const asNumber = ({ value, exponent }: Value) =>
  Number(`${value ?? 1}e${exponent ?? 0}`)

/** 4.70 +- 0.05 mm in the first cell goes into all three */
export function spreadRow(row: Row): Row {
  // 5.02 +- 2 % V, where the percentage is one of the value
  const percent =
    /^([^±%]*?)\s*(?:±|\+\s?-|\+\s?\/\s?-)\s*([\d.,]+\s*%)\s*(.*)$/.exec(
      row.value.trim()
    )
  if (percent) {
    const [, value, error, unit] = percent
    return { value, error, unit: unit || row.unit }
  }
  const reading = parseQuantity(row.value)
  if ('problem' in reading || reading.quantity.kind !== 'single') return row
  const { number, unit } = reading.quantity
  if (!number || (number.error === null && unit.length === 0)) return row
  const typedUnit = /[^\d\s).]\D*$/.exec(row.value.trim())
  const power = number.exponent === null ? '' : `e${number.exponent}`
  return {
    value: `${number.value ?? 1}${power}`,
    error: number.error === null ? row.error : `${number.error}${power}`,
    unit: unit.length === 0 ? row.unit : unitPart(row.value, typedUnit?.[0]),
  }
}

// The unit as it was typed: the longest end of the text that is a unit alone
function unitPart(text: string, fallback = '') {
  for (let at = 0; at < text.length; at++) {
    if (!/[\p{L}°%(1]/u.test(text[at])) continue
    const rest = text.slice(at).trim()
    if (/^1(?!\s*\/)/.test(rest)) continue
    const reading = parseQuantity(rest)
    if (
      'quantity' in reading &&
      reading.quantity.kind === 'single' &&
      (reading.quantity.number === null || rest.startsWith('1')) &&
      !/^e[+-]?\d/i.test(rest)
    ) {
      return rest
    }
  }
  return fallback
}

export function readRow(typed: Row): ReadRow | { problem: RowProblem } {
  const row = spreadRow(typed)
  if (!row.value.trim()) return { problem: 'empty' }
  const reading = parseQuantity(row.value)
  if (
    'problem' in reading ||
    reading.quantity.kind !== 'single' ||
    !reading.quantity.number ||
    reading.quantity.unit.length > 0
  ) {
    return { problem: 'value' }
  }
  const { number } = reading.quantity
  const value = asNumber(number)
  let error = 0
  let written: string | null = null
  const text = row.error.trim().replace(/^(?:\+\s?-|±|\+\/-)\s*/, '')
  if (text) {
    const percent = /^(.*\d)\s*%$/.exec(text)
    const errorReading = parseQuantity(percent ? percent[1] : text)
    if (
      'problem' in errorReading ||
      errorReading.quantity.kind !== 'single' ||
      !errorReading.quantity.number ||
      errorReading.quantity.number.error !== null ||
      errorReading.quantity.unit.length > 0
    ) {
      return { problem: 'error' }
    }
    error = Math.abs(asNumber(errorReading.quantity.number))
    if (percent) error = (error / 100) * Math.abs(value)
    if (error > 0) {
      const size = error / 10 ** (number.exponent ?? 0)
      const own = errorReading.quantity.number
      // as it was typed, when that is in the same power of ten
      written =
        !percent && (own.exponent ?? 0) === (number.exponent ?? 0)
          ? (own.value ?? '1').replace('-', '')
          : decimal(size)
    }
  }
  if (!Number.isFinite(value) || !Number.isFinite(error)) {
    return { problem: 'value' }
  }
  const unitReading = parseUnit(row.unit)
  if ('problem' in unitReading) return { problem: 'unit' }
  const { unit } = unitReading
  const isAngle =
    unit.length === 1 && unit[0].power === 1 && unit[0].symbol in ANGLES
  const turn = isAngle ? ANGLES[unit[0].symbol] : 1
  return {
    value: value * turn,
    error: error * turn,
    number: { ...number, error: written },
    unit,
    isAngle,
  }
}

const ANGLES: Record<string, number> = {
  '°': Math.PI / 180,
  '′': Math.PI / 180 / 60,
  '″': Math.PI / 180 / 3600,
}

/** Two digits that count, without an exponent */
const decimal = (value: number) => {
  const short = Number(value.toPrecision(2))
  const places = Math.max(0, 1 - Math.floor(Math.log10(short)))
  return short.toFixed(Math.min(20, places))
}

/** The value alone, for the line with the numbers put in */
export const valueText = ({ number }: ReadRow) =>
  numberArgument({ ...number, error: null })

export type ResultUnit =
  | { unit: Unit }
  /** These two are added, and are not the same */
  | { clash: [Unit, Unit] }
  /** A function such as exp was given something with a unit */
  | { inFunction: string }

function combined(a: Unit, b: Unit, sign: number): Unit {
  const unit = a.map(factor => ({ ...factor }))
  for (const factor of b) {
    const same = unit.find(one => sameUnit(one, factor))
    if (same) same.power += sign * factor.power
    else unit.push({ ...factor, power: sign * factor.power })
  }
  return unit.filter(({ power }) => Math.abs(power) > 1e-9)
}

// s/(Ω F) is a plain number, and V/A the same as Ω; mm/m is neither
const isNone = (unit: Unit) => {
  const { scale, powers } = inBaseUnits(unit)
  return (
    Math.abs(scale - 1) < 1e-9 && powers.every(power => Math.abs(power) < 1e-9)
  )
}
/** How many of the second unit one of the first is; null when they differ in kind */
export function unitRatio(from: Unit, to: Unit): number | null {
  const { scale, powers } = inBaseUnits(combined(from, to, -1))
  if (powers.some(power => Math.abs(power) > 1e-9)) return null
  // m/m is exactly 1
  return Math.abs(scale - 1) < 1e-9 ? 1 : Number(scale.toPrecision(14))
}
const isSame = (a: Unit, b: Unit) => {
  const left = combined(a, b, -1)
  return left.length === 0 || isNone(left)
}

class UnitTrouble extends Error {
  constructor(public result: Exclude<ResultUnit, { unit: Unit }>) {
    super('unit')
  }
}

/** The unit of the result, from those of the measured values */
export function unitOfResult(
  expression: Expression,
  units: ReadonlyMap<string, Unit>
): ResultUnit {
  const unitOf = (one: Expression): Unit => {
    switch (one.type) {
      case 'number':
      case 'constant':
        return []
      case 'name':
        return units.get(one.name) ?? []
      case 'minus':
        return unitOf(one.of)
      case 'sum':
      case 'difference': {
        const [a, b] = [unitOf(one.a), unitOf(one.b)]
        // a bare number that is added may stand for anything
        if (!isSame(a, b)) throw new UnitTrouble({ clash: [a, b] })
        return a
      }
      case 'product':
        return combined(unitOf(one.a), unitOf(one.b), 1)
      case 'quotient':
        return combined(unitOf(one.a), unitOf(one.b), -1)
      case 'power': {
        const a = unitOf(one.a)
        if (!isNone(unitOf(one.b))) throw new UnitTrouble({ inFunction: '^' })
        if (a.length === 0) return []
        const power = evaluate(one.b, new Map())
        if (!Number.isFinite(power)) throw new UnitTrouble({ inFunction: '^' })
        return a.map(factor => ({
          ...factor,
          power: Number((factor.power * power).toPrecision(8)),
        }))
      }
      case 'function': {
        const inner = unitOf(one.of)
        if (one.name === 'abs') return inner
        if (one.name === 'sqrt') {
          return inner.map(factor => ({ ...factor, power: factor.power / 2 }))
        }
        if (!isNone(inner)) throw new UnitTrouble({ inFunction: one.name })
        return []
      }
    }
  }
  try {
    return { unit: unitOf(expression).filter(({ power }) => power !== 0) }
  } catch (error) {
    if (error instanceof UnitTrouble) return error.result
    throw error
  }
}

const some = (one: Expression, test: (one: Expression) => boolean): boolean =>
  test(one) ||
  ('of' in one
    ? some(one.of, test)
    : 'a' in one && (some(one.a, test) || some(one.b, test)))

const multipliesBy100 = (one: Expression): boolean => {
  if (one.type === 'product') {
    const is100 = (term: Expression) =>
      term.type === 'number' && term.value === 100
    return (
      is100(one.a) ||
      is100(one.b) ||
      multipliesBy100(one.a) ||
      multipliesBy100(one.b)
    )
  }
  return one.type === 'quotient' && multipliesBy100(one.a)
}

/**
 * The factor from the unit that the formula gives to the one that was typed.
 * Null when nothing can be said: the two differ in kind, or the values have
 * no units that it could follow from.
 */
export function resultRatio(
  { expression }: { expression: Expression },
  rows: ReadonlyMap<string, ReadRow>,
  own: Unit,
  typed: Unit
): number | null {
  const ratio = unitRatio(own, typed)
  if (ratio === null || ratio === 1 || own.length > 0) return ratio
  const isAngle = typed.length === 1 && typed[0].symbol in ANGLES
  if (!isAngle) {
    // Units can cancel, but bare numbers may already be in the requested unit.
    if (
      typed.length === 1 &&
      typed[0].symbol === '%' &&
      multipliesBy100(expression)
    ) {
      return 1
    }
    return [...rows.values()].some(row => !row.isAngle && row.unit.length > 0)
      ? ratio
      : 1
  }
  // an angle comes out in radians, unless the formula itself changes that
  const gives =
    [...rows.values()].some(row => row.isAngle) ||
    some(
      expression,
      one => one.type === 'function' && /^a(?:sin|cos|tan)$/.test(one.name)
    )
  const has180 = some(
    expression,
    one => one.type === 'number' && (one.value === 180 || one.value === 360)
  )
  return gives && !has180 ? ratio : 1
}

/** The quantity in a sine that looks like degrees, but has no unit */
export function bareDegrees(
  { expression }: { expression: Expression },
  rows: ReadonlyMap<string, ReadRow>
): string | null {
  const values = new Map([...rows].map(([name, { value }]) => [name, value]))
  let found: string | null = null
  some(expression, one => {
    if (one.type !== 'function' || !/^(?:sin|cos|tan)$/.test(one.name)) {
      return false
    }
    const names: string[] = []
    const isOther = some(one.of, part => {
      if (part.type === 'name') names.push(part.name)
      return (
        part.type === 'constant' ||
        (part.type === 'name' && rows.get(part.name)?.unit.length !== 0)
      )
    })
    if (isOther || !names[0]) return false
    if (Math.abs(evaluate(one.of, values)) <= 2 * Math.PI) return false
    found = names[0]
    return true
  })
  return found
}

/** Metres beside centimetres: right as numbers, but seldom meant */
export function mixedSizes(units: Unit[]): [string, string] | null {
  const seen = new Map<string, string>()
  for (const { prefix, symbol } of units.flat()) {
    const other = seen.get(symbol)
    if (other !== undefined && other !== prefix + symbol) {
      return [other, prefix + symbol]
    }
    seen.set(symbol, prefix + symbol)
  }
  return null
}
