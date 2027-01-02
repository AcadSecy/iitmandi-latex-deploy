// Reads a number with its unit as students type it (5.2e3 kg m/s^2,
// 3.0 10^8 m/s, 4.70 +- 0.05 mm, 10 to 20 cm) and writes it for siunitx

import {
  isAngleSign,
  parseUnit,
  PerMode,
  Unit,
  unitArgument,
  UnitNote,
  unitPreview,
} from './unit-names'

export type Value = {
  /** Digits with a point, or null for a bare power of ten */
  value: string | null
  /** In the same power of ten as the value */
  error: string | null
  exponent: number | null
}

export type Quantity =
  | { kind: 'single'; number: Value | null; unit: Unit }
  | { kind: 'range'; from: Value; to: Value; unit: Unit }
  | { kind: 'angle'; degrees: string; minutes: string; seconds: string }

export type QuantityNote =
  | UnitNote
  /** 1,234 was read as a large number */
  | { kind: 'thousands'; typed: string; read: string }
export type QuantityProblem =
  | { kind: 'empty' }
  | { kind: 'number' | 'brackets' | 'sign' | 'power'; text: string }
export type QuantityReading =
  | { quantity: Quantity; notes: QuantityNote[]; isCompact: boolean }
  | { problem: QuantityProblem }

const RAISED = '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻'

const normal = (text: string) =>
  text
    .replace(/\u00a0|\u202f|\u2009|\\,|~/g, ' ')
    .replace(/[−–]/g, '-')
    .replace(/±|\+\s?\/\s?-|\\pm\b/g, '+-')
    .replace(/\\times\b|[×✕·⋅]\s*(?=10)/g, 'x ')
    .replace(
      /10([⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]+)/g,
      (_, digits: string) =>
        `10^${[...digits].map(d => '0123456789+-'[RAISED.indexOf(d)]).join('')}`
    )
    .replace(/\$/g, '')
    .trim()

const DIGITS =
  /^(?:\d{1,3}(?: \d{3})+(?!\d)(?:\.\d+)?|\d[\d,]*(?:\.\d*)?(?: \d{3})*(?![\d^])|\.\d+|\d+)/

/** The value times 10^places, without a rounding error */
export function shiftedDigits(digits: string, places: number) {
  const [, sign, whole, rest = ''] = /^(-?)(\d*)(?:\.(\d*))?$/.exec(digits)!
  const point = whole.length + places
  const all = whole + rest
  const padded =
    point <= 0
      ? '0'.repeat(1 - point) + all
      : all + '0'.repeat(Math.max(0, point - all.length))
  const at = point <= 0 ? 1 : point
  const front = padded.slice(0, at).replace(/^0+(?=\d)/, '')
  const back = padded.slice(at)
  return sign + front + (back ? `.${back}` : '')
}

class Unreadable extends Error {
  constructor(public text: string) {
    super(text)
  }
}

/** An exact decimal product, rounded to two significant digits */
function relativeError(value: string, percent: string, exponent: number) {
  const integer = (text: string) => BigInt(text.replace(/[-.]/g, ''))
  const decimals = (text: string) => text.split('.')[1]?.length ?? 0
  const product = String(integer(value) * integer(percent))
  if (product === '0') return '0'
  const rounded = String(
    Number(product.slice(0, 2).padEnd(2, '0')) +
      (Number(product[2]) >= 5 ? 1 : 0)
  )
  const scale = exponent - 2 - decimals(value) - decimals(percent)
  const places = product.length - 2 + scale
  return (
    (percent.startsWith('-') ? '-' : '') +
    shiftedDigits(rounded.slice(0, 2), places + (rounded.length === 3 ? 1 : 0))
  )
}

export function parseQuantity(typed: string): QuantityReading {
  const text = normal(typed)
  if (!text) return { problem: { kind: 'empty' } }
  const notes: QuantityNote[] = []
  let isCompact = false
  let at = 0
  const take = (pattern: RegExp) => {
    const match = pattern.exec(text.slice(at))
    if (match) at += match[0].length
    return match
  }

  const digits = (): string | null => {
    const start = at
    const sign = take(/^[+-]\s*(?=[\d.])/)?.[0].startsWith('-') ? '-' : ''
    const found = take(DIGITS)?.[0]
    if (!found) {
      at = start
      return null
    }
    let written = found.replace(/ /g, '')
    if (written.includes(',')) {
      const isGrouped = /^\d{1,3}(?:,\d{2,3})*,\d{3}(?:\.\d*)?$/.test(written)
      if (isGrouped) {
        const read = written.replace(/,/g, '')
        notes.push({ kind: 'thousands', typed: written, read })
        written = read
      } else if (/^\d+,\d+$/.test(written)) {
        written = written.replace(',', '.')
      } else throw new Unreadable(found)
    }
    return sign + written.replace(/^\./, '0.').replace(/\.$/, '')
  }
  const exponent = () => {
    const match =
      take(/^\s?[eE]([+-]?\d{1,4})(?![\d.])/) ??
      take(/^\s*(?:[x*.]\s*)?10\s?\^\s?[{(]?\s?([+-]?\d{1,4})\s?[})]?/) ??
      take(/^\s*[x*]\s*10([+-]\d{1,4})/)
    return match ? Number(match[1]) : null
  }
  const plusMinus = () => take(/^\s*\+-\s*/) !== null

  const number = (): Value | null => {
    const start = at
    if (take(/^\(\s*/)) {
      const value = digits()
      const error = value !== null && plusMinus() ? digits() : null
      if (error === null || !take(/^\s*\)/)) {
        at = start
        return null
      }
      return { value, error, exponent: exponent() }
    }
    const power = take(/^([+-]?)\s*10\s?\^\s?[{(]?\s?([+-]?\d{1,4})\s?[})]?/)
    if (power) {
      const value = power[1] === '-' ? '-1' : null
      return { value, error: null, exponent: Number(power[2]) }
    }
    const value = digits()
    if (value === null) return null
    const compact = take(/^\((\d{1,9})\)/)
    if (compact) {
      isCompact = true
      const places = value.split('.')[1]?.length ?? 0
      const error = shiftedDigits(compact[1], -places)
      return { value, error, exponent: exponent() }
    }
    const first = exponent()
    if (!plusMinus()) return { value, error: null, exponent: first }
    const error = digits()
    if (error === null) throw new Unreadable(text.slice(start))
    const second = exponent()
    // 5.02 +- 2% V: percentage before a unit is a relative uncertainty
    if (take(/^\s*%(?=\s*(?:[\p{L}\p{M}(°′″%'"]|1\s*\/))/u)) {
      return {
        value,
        error: relativeError(value, error, second ?? 0),
        exponent: first,
      }
    }
    // 4.7e3 +- 50 and 4.7 +- 0.1 e3
    return {
      value,
      error:
        first === null ? error : shiftedDigits(error, (second ?? 0) - first),
      exponent: first ?? second,
    }
  }

  const angle =
    /^(-?\d+)\s*(?:°|deg)\s*(\d+(?:\.\d+)?)\s*['′](?:\s*(\d+(?:\.\d+)?)\s*(?:["″]|''))?$/.exec(
      text
    )
  if (angle) {
    const [, degrees, minutes, seconds = ''] = angle
    return {
      quantity: { kind: 'angle', degrees, minutes, seconds },
      notes,
      isCompact,
    }
  }

  try {
    const first = number()
    let second: Value | null = null
    if (first && first.error === null) {
      const before = at
      if (take(/^\s*(?:to|-|\.{2,}|…)\s*(?=[\d.])/)) {
        second = number()
        if (!second || second.error !== null) {
          second = null
          at = before
        }
      }
    }
    const rest = text.slice(at).trim()
    // 3.0.5 m and 5 7 m
    if (first && /^[\d,(+]/.test(rest) && !/^(?:1\s*\/|\()/.test(rest)) {
      throw new Unreadable(text)
    }
    const reading = parseUnit(rest)
    if ('problem' in reading) return { problem: reading.problem }
    notes.push(
      // 1.6e-19 C is a charge; 25 C may be meant as a temperature
      ...reading.notes.filter(
        ({ kind }) => kind !== 'coulomb' || (first && first.exponent === null)
      )
    )
    const { unit } = reading
    return {
      notes,
      isCompact,
      quantity:
        first && second
          ? { kind: 'range', from: first, to: second, unit }
          : { kind: 'single', number: first, unit },
    }
  } catch (error) {
    if (!(error instanceof Unreadable)) throw error
    return { problem: { kind: 'number', text: error.text } }
  }
}

/** \qty and \unit of version 3 of siunitx, or \SI and \si of version 2 */
export type Commands = 'qty' | 'SI'

export type Look = {
  commands: Commands
  per: PerMode
  /** 4.70(5) in place of 4.70 ± 0.05 */
  isCompact: boolean
}

/** 4.70(5) for 4.7 and 0.05: the error in units of the last digit */
function compactDigits(value: string, error: string) {
  const places = Math.max(
    ...[value, error].map(digits => digits.split('.')[1]?.length ?? 0)
  )
  const last = shiftedDigits(error, places).replace(/^0+(?=\d)/, '')
  return {
    value: shiftedDigits(shiftedDigits(value, places), -places),
    error: shiftedDigits(shiftedDigits(error, places), -places),
    last,
  }
}

export function numberArgument(
  { value, error, exponent }: Value,
  isCompact = false
) {
  const power = exponent === null ? '' : `e${exponent}`
  if (error === null || value === null) return `${value ?? ''}${power}`
  if (isCompact) {
    const { value: digits, last } = compactDigits(value, error)
    return `${digits}(${last})${power}`
  }
  return `${value} +- ${error}${power && ` ${power}`}`
}

const hasPer = (unit: Unit) => unit.some(({ power }) => power < 0)

export function quantityLatex(quantity: Quantity, look: Look) {
  if (quantity.kind === 'angle') {
    const { degrees, minutes, seconds } = quantity
    return `\\ang{${degrees};${minutes};${seconds}}`
  }
  const { unit } = quantity
  const hasError = quantity.kind === 'single' && quantity.number?.error != null
  const options = [
    ...(hasError && !look.isCompact ? ['separate-uncertainty'] : []),
    ...(look.per !== 'power' && hasPer(unit) ? [`per-mode=${look.per}`] : []),
  ].join(', ')
  const given = options && `[${options}]`
  const argument = unitArgument(unit)
  const old = look.commands === 'SI'
  if (quantity.kind === 'range') {
    const ends = `{${numberArgument(quantity.from)}}{${numberArgument(quantity.to)}}`
    return unit.length === 0
      ? `\\numrange${given}${ends}`
      : `\\${old ? 'SIrange' : 'qtyrange'}${given}${ends}{${argument}}`
  }
  if (!quantity.number) return `\\${old ? 'si' : 'unit'}${given}{${argument}}`
  const number = numberArgument(quantity.number, look.isCompact)
  return unit.length === 0
    ? `\\num${given}{${number}}`
    : `\\${old ? 'SI' : 'qty'}${given}{${number}}{${argument}}`
}

/** 12345.67891 as 12 345.678 91, the way siunitx sets it */
function grouped(digits: string) {
  const [whole, rest] = digits.split('.')
  const size = whole.replace('-', '')
  const front =
    size.length >= 5 ? whole.replace(/(\d)(?=(?:\d{3})+$)/g, '$1\\,') : whole
  if (rest === undefined) return front
  return `${front}.${rest.length >= 5 ? rest.replace(/(\d{3})(?=\d)/g, '$1\\,') : rest}`
}

function numberPreview(
  { value, error, exponent }: Value,
  isCompact: boolean,
  inBrackets: boolean
) {
  let text = value === null ? '' : grouped(value)
  if (error !== null && value !== null) {
    // siunitx writes both to the same place
    const wide = compactDigits(value, error)
    if (isCompact) {
      text = `${grouped(wide.value)}(${wide.last})`
    } else {
      text = `${grouped(wide.value)} \\pm ${grouped(wide.error)}`
      if (inBrackets || exponent !== null) text = `(${text})`
    }
  }
  if (exponent === null) return text
  return `${text && `${text} \\times `}10^{${exponent}}`
}

export function quantityPreview(quantity: Quantity, look: Look) {
  if (quantity.kind === 'angle') {
    const { degrees, minutes, seconds } = quantity
    return `${degrees}^{\\circ}${minutes}'${seconds && `${seconds}''`}`
  }
  const unit = unitPreview(quantity.unit, look.per)
  const space = isAngleSign(quantity.unit) ? '' : '\\,'
  const withUnit = (number: Value) =>
    numberPreview(number, look.isCompact, unit !== '') +
    (unit && `${space}${unit}`)
  if (quantity.kind === 'range') {
    return `${withUnit(quantity.from)} \\text{ to } ${withUnit(quantity.to)}`
  }
  return quantity.number ? withUnit(quantity.number) : unit
}
