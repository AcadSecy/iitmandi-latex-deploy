// The units in the headings of a table, such as "Voltage (mV)"

import { superscript } from './lab-numbers'

/** Symbols with their powers, such as m and s with -2 */
export type Unit = { symbol: string; power: number }[]

const PREFIXABLE =
  'm|g|s|A|K|mol|cd|Hz|N|Pa|J|W|C|V|F|Ω|ohm|S|Wb|T|H|lm|lx|Bq|Gy|Sv|rad|sr|eV|bar|cal|L|l|M|G|B|b'
const ALONE =
  'min|h|d|°|°C|°F|deg|%|Å|u|ppm|rpm|atm|Torr|mmHg|a\\.u\\.|arb\\. units|Oe|dB|px|counts?|rev|div|ha|t|yr|years?|days?|hours?|hrs?|minutes?|seconds?|secs?|met(?:er|re)s?|centimet(?:er|re)s?|millimet(?:er|re)s?|kilomet(?:er|re)s?|grams?|kilograms?|volts?|millivolts?|amps?|amperes?|milliamps?|newtons?|joules?|watts?|kelvins?|degrees?|ohms?|hertz|pascals?'
const SYMBOL = new RegExp(
  `^(?:(?:[fpnuµkMGTcdmh]|da)?(?:${PREFIXABLE})|${ALONE})$`
)

const PLAIN: Record<string, string> = Object.fromEntries(
  [...'⁰¹²³⁴⁵⁶⁷⁸⁹'].map((digit, i) => [digit, String(i)])
)

/** Reads m/s^2, m s⁻², kg·m^2 and J/(mol K); null when it is no unit */
export function parseUnit(text: string): Unit | null {
  const plain = text
    .trim()
    .replace(/\u03bc/g, 'µ')
    .replace(/\u2126/g, 'Ω')
    .replace(/[−⁻]/g, '-')
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, digit => PLAIN[digit])
    .replace(/\\,|\$|\\mathrm|[{}]/g, '')
    .replace(/\\(?:Omega|ohm)/g, 'Ω')
    .replace(/\\mu\s*/g, 'µ')
  if (SYMBOL.test(plain)) return [{ symbol: plain, power: 1 }]
  const parts = plain.split('/')
  if (parts.length > 2) return null
  const unit: Unit = []
  for (const [i, part] of parts.entries()) {
    const inner = part.trim().replace(/^\(([^()]*)\)$/, '$1')
    const factors = inner.split(/[\s·⋅*×]+/).filter(Boolean)
    if (i === 0 && inner === '1') continue
    // J/mol K can mean two things
    if (i === 1 && factors.length > 1 && inner === part.trim()) return null
    if (factors.length === 0) return null
    for (const factor of factors) {
      const [, symbol, power] =
        /^(.*?[^\d^-])(?:\^?(-?\d))?$/.exec(factor) ?? []
      // N0 is a number of particles and no newton
      if (!symbol || power === '0' || !SYMBOL.test(symbol)) return null
      unit.push({ symbol, power: Number(power ?? 1) * (i === 0 ? 1 : -1) })
    }
  }
  return unit
}

/** The unit of y / x */
export function dividedBy(y: Unit, x: Unit): Unit {
  const powers = new Map<string, number>()
  for (const { symbol, power } of y) {
    powers.set(symbol, (powers.get(symbol) ?? 0) + power)
  }
  for (const { symbol, power } of x) {
    powers.set(symbol, (powers.get(symbol) ?? 0) - power)
  }
  return [...powers]
    .filter(([, power]) => power !== 0)
    .map(([symbol, power]) => ({ symbol, power }))
}

function written(
  unit: Unit,
  one: (symbol: string, power: number) => string,
  space: string
) {
  const above = unit.filter(({ power }) => power > 0)
  const below = unit.filter(({ power }) => power < 0)
  const list = (part: Unit, sign = 1) =>
    part.map(({ symbol, power }) => one(symbol, sign * power)).join(space)
  // a slash is easy to read with one unit after it only
  return above.length > 0 && below.length === 1
    ? `${list(above)}/${list(below, -1)}`
    : list([...above, ...below])
}

export const unitText = (unit: Unit) =>
  written(
    unit,
    (symbol, power) => (power === 1 ? symbol : symbol + superscript(power)),
    ' '
  )

const latexSymbol = (symbol: string) =>
  symbol
    .replace(' ', '\\ ')
    .replace('%', '\\%')
    .replace('°', '{}^{\\circ}')
    .replace('Ω', '\\Omega ')
    .replace('ohm', '\\Omega ')
    .replace('µ', '\\mu ')
    .replace('Å', '\\mathring{A}')
    .trim()

/** For math, such as \mathrm{m/s^{2}} */
export function unitLatex(unit: Unit) {
  if (unit.length === 0) return ''
  const body = written(
    unit,
    (symbol, power) =>
      power === 1 ? latexSymbol(symbol) : `${latexSymbol(symbol)}^{${power}}`,
    '\\,'
  )
  return `\\mathrm{${body}}`
}

// What stands in the brackets of ln(V), x(t) or Time (t) is no unit
const NO_UNIT = new RegExp(
  '(?:^|[^a-z])(?:ln|log|lg|log_?10|exp|sqrt|sin|cos|tan)[|]|√[|]|^[a-zA-Z][|]t$|' +
    '^(?:[Tt]ime.*[|][tT]|[Tt]emperature.*[|]T|[Mm]ass.*[|]m|[Ff]orce.*[|]F|' +
    '[Ll]ength.*[|][lL]|[Hh]eight.*[|]h|[Dd](?:istance|epth|iameter).*[|]d|' +
    '[Aa]rea.*[|]A|[Vv]olume.*[|]V|[Ww]ork.*[|]W)$'
)

export type Heading = { name: string; unit: Unit | null }

/** Takes "Voltage (mV)", "Voltage / mV" or "Voltage [mV]" apart */
export function parseHeading(text: string): Heading {
  const whole = text.trim().replace(/\s+/g, ' ')
  const inBrackets =
    /^(.*?)\s*\(((?:[^()]|\([^()]*\))+)\)$/.exec(whole) ??
    /^(.*?)\s*\[([^[\]]+)\]$/.exec(whole)
  if (inBrackets && NO_UNIT.test(`${inBrackets[1]}|${inBrackets[2]}`)) {
    return { name: whole, unit: null }
  }
  const match =
    inBrackets ??
    /^(.*\S)\s+\/\s*(\S.*)$/.exec(whole) ??
    /^(.*\S)\s+in\s+(\S+)$/.exec(whole)
  const unit = match ? parseUnit(match[2]) : null
  return unit ? { name: match![1], unit } : { name: whole, unit: null }
}
