// Writes results the way a lab report does: the uncertainty with one or two
// digits that count, and the value to the same place.

export type Digits = 'auto' | 1 | 2

/** value and error stand for themselves times 10^exponent */
export type LabNumber = {
  value: string
  error: string | null
  exponent: number
}

/** x times 10^places, without the rounding of a multiplication */
function shifted(x: number, places: number) {
  const [digits, exponent = '0'] = String(x).split('e')
  return Number(`${digits}e${Number(exponent) + places}`)
}

const exponentOf = (x: number) =>
  x === 0 ? 0 : Number(x.toExponential().split('e')[1])

const withoutMinusZero = (text: string) =>
  /^-0(?:\.0*)?$/.test(text) ? text.slice(1) : text

// Numbers from 0.001 to 99999 are easier to read without a power of ten
const isPlain = (exponent: number) => exponent >= -3 && exponent <= 4

/** A number with up to `digits` digits that count */
export function plainNumber(value: number, digits = 4): LabNumber {
  const rounded = Number(value.toPrecision(digits))
  const exponent = exponentOf(rounded)
  if (isPlain(exponent)) {
    return { value: String(rounded), error: null, exponent: 0 }
  }
  return { value: String(shifted(rounded, -exponent)), error: null, exponent }
}

/** The last place that is written, as a power of ten */
function lastPlace(error: number, digits: Digits) {
  const exponent = exponentOf(error)
  if (digits === 'auto') {
    // One digit, but two after a 1: between 0.1 and 0.2 lies a lot. An error
    // such as 0.097 becomes 0.10.
    return shifted(error, -exponent) < 1.95 ? exponent - 1 : exponent
  }
  return exponentOf(Number(error.toPrecision(digits))) - digits + 1
}

export function labNumber(
  value: number,
  error: number | null,
  digits: Digits = 'auto'
): LabNumber {
  if (error === null) return plainNumber(value)
  if (error === 0) return plainNumber(value, 6)
  const place = lastPlace(error, digits)
  const scaledValue = shifted(value, -place)
  const scaledError = shifted(error, -place)
  const largest =
    Number.isFinite(scaledValue) && Number.isFinite(scaledError)
      ? exponentOf(
          Math.max(
            Math.abs(Number(scaledValue.toFixed(0))),
            Number(scaledError.toFixed(0))
          )
        ) + place
      : Math.max(exponentOf(value), exponentOf(error))
  const exponent = isPlain(largest) && place <= 0 ? 0 : largest
  const decimals = Math.min(100, Math.max(0, exponent - place))
  return {
    value: withoutMinusZero(shifted(value, -exponent).toFixed(decimals)),
    error: shifted(error, -exponent).toFixed(decimals),
    exponent,
  }
}

/** R squared with enough digits to tell it from 1 */
export function rSquaredText(rSquared: number) {
  const rest = 1 - rSquared
  if (rest <= 0) return '1'
  const digits = Math.min(10, Math.max(3, Math.ceil(-Math.log10(rest)) + 1))
  return rSquared.toFixed(digits)
}

/** In math, such as (1.60 \pm 0.03) \times 10^{-19} */
export function latexNumber({ value, error, exponent }: LabNumber, unit = '') {
  const both = error === null ? value : `${value} \\pm ${error}`
  const power = exponent === 0 ? '' : ` \\times 10^{${exponent}}`
  const body = error !== null && (power || unit) ? `(${both})` : both
  return `${body}${power}${unit && `\\,${unit}`}`
}

const SUPERSCRIPTS = '⁰¹²³⁴⁵⁶⁷⁸⁹'
export const superscript = (exponent: number) =>
  String(exponent)
    .replace('-', '⁻')
    .replace(/\d/g, digit => SUPERSCRIPTS[Number(digit)])

/** As text, such as (1.60 ± 0.03) × 10⁻¹⁹ C */
export function textNumber({ value, error, exponent }: LabNumber, unit = '') {
  const minus = value.replace('-', '−')
  const both = error === null ? minus : `${minus} ± ${error}`
  const power = exponent === 0 ? '' : ` × 10${superscript(exponent)}`
  const body = error !== null && (power || unit) ? `(${both})` : both
  return `${body}${power}${unit && ` ${unit}`}`
}

/** A number for the plot, with `digits` digits that count and no rounding noise */
export function codeNumber(value: number, digits = 6) {
  const rounded = Number(value.toPrecision(digits))
  const exponent = exponentOf(rounded)
  return exponent >= 6 || exponent <= -4
    ? `${Number(shifted(rounded, -exponent).toPrecision(digits))}e${exponent}`
    : String(rounded)
}
