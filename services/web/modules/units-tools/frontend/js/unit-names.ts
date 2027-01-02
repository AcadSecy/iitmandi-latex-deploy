// Reads units as students type them (kg m/s^2, km h-1, J/(mol K), degC,
// kilometres per hour) and writes them for siunitx and for the preview

export type Factor = {
  /** The symbol of the prefix, or '' */
  prefix: string
  /** The symbol without its prefix, such as m, °C or Ω */
  symbol: string
  power: number
}
export type Unit = Factor[]

export type UnitNote =
  /** Small and capital letters were mixed up */
  | { kind: 'case'; typed: string; read: string }
  /** J/mol K, where only mol goes below the line */
  | { kind: 'slash'; below: string }
  | { kind: 'coulomb' }
  /** ms^-1, where m s^-1 is often meant */
  | { kind: 'milli'; typed: string; apart: string }
  | { kind: 'unknown'; typed: string }
export type UnitReading =
  | { unit: Unit; notes: UnitNote[] }
  | { problem: { kind: 'brackets' | 'sign' | 'power'; text: string } }

const PREFIXES: Record<string, string> = {
  q: 'quecto',
  r: 'ronto',
  y: 'yocto',
  z: 'zepto',
  a: 'atto',
  f: 'femto',
  p: 'pico',
  n: 'nano',
  µ: 'micro',
  m: 'milli',
  c: 'centi',
  d: 'deci',
  da: 'deca',
  h: 'hecto',
  k: 'kilo',
  M: 'mega',
  G: 'giga',
  T: 'tera',
  P: 'peta',
  E: 'exa',
  Z: 'zetta',
  Y: 'yotta',
  R: 'ronna',
  Q: 'quetta',
}

/** The power of ten that each prefix stands for */
export const PREFIX_POWERS: Record<string, number> = {
  q: -30,
  r: -27,
  y: -24,
  z: -21,
  a: -18,
  f: -15,
  p: -12,
  n: -9,
  µ: -6,
  m: -3,
  c: -2,
  d: -1,
  da: 1,
  h: 2,
  k: 3,
  M: 6,
  G: 9,
  T: 12,
  P: 15,
  E: 18,
  Z: 21,
  Y: 24,
  R: 27,
  Q: 30,
}

type Name = {
  /** The command of siunitx, or null where it has none */
  macro: string | null
  /** Names in words, in the singular */
  words: string[]
  /** Other ways to type the symbol */
  aliases?: string[]
  takesPrefix?: boolean
}

const unit = (
  macro: string | null,
  words: string,
  { aliases = '', prefix = true } = {}
): Name => ({
  macro,
  words: words.split('|').filter(Boolean),
  aliases: aliases.split(' ').filter(Boolean),
  takesPrefix: prefix,
})
const plain = { prefix: false }

const NAMES: Record<string, Name> = {
  m: unit('metre', 'metre|meter|mtr'),
  g: unit('gram', 'gram|gramme|gm'),
  s: unit('second', 'second|sec'),
  A: unit('ampere', 'ampere|amp'),
  K: unit('kelvin', 'kelvin', { aliases: 'degK °K' }),
  mol: unit('mole', 'mole'),
  cd: unit('candela', 'candela'),
  Hz: unit('hertz', 'hertz'),
  N: unit('newton', 'newton'),
  Pa: unit('pascal', 'pascal'),
  J: unit('joule', 'joule'),
  W: unit('watt', 'watt'),
  C: unit('coulomb', 'coulomb'),
  V: unit('volt', 'volt'),
  F: unit('farad', 'farad'),
  Ω: unit('ohm', 'ohm', { aliases: 'Ohm' }),
  S: unit('siemens', 'siemens|mho'),
  Wb: unit('weber', 'weber'),
  T: unit('tesla', 'tesla'),
  H: unit('henry', 'henry'),
  lm: unit('lumen', 'lumen'),
  lx: unit('lux', 'lux'),
  Bq: unit('becquerel', 'becquerel'),
  Gy: unit('gray', 'gray'),
  Sv: unit('sievert', 'sievert'),
  kat: unit('katal', 'katal'),
  rad: unit('radian', 'radian'),
  sr: unit('steradian', 'steradian'),
  eV: unit('electronvolt', 'electronvolt|electron-volt'),
  L: unit('litre', 'litre|liter|ltr', { aliases: 'l' }),
  Da: unit('dalton', 'dalton'),
  t: unit('tonne', 'tonne'),
  B: unit('bel', 'bel'),
  Np: unit('neper', 'neper'),
  min: unit('minute', 'minute', plain),
  h: unit('hour', 'hour|hr', plain),
  d: unit('day', 'day', plain),
  ha: unit('hectare', 'hectare', plain),
  au: unit('astronomicalunit', 'astronomical unit', {
    aliases: 'AU',
    prefix: false,
  }),
  '°C': unit('degreeCelsius', 'celsius|centigrade|degreecelsius', {
    aliases: 'degC ℃ oC',
    prefix: false,
  }),
  '°': unit('degree', 'degree|deg', plain),
  '′': unit('arcminute', 'arcminute|arcmin', plain),
  '″': unit('arcsecond', 'arcsecond|arcsec', plain),
  '%': unit('percent', 'percent', plain),
  // not in siunitx: set as typed
  Å: unit(null, 'angstrom|ångström', { aliases: 'Å', prefix: false }),
  bar: unit(null, 'bar'),
  atm: unit(null, 'atmosphere', plain),
  Torr: unit(null, 'torr'),
  mmHg: unit(null, '', plain),
  cal: unit(null, 'calorie'),
  G: unit(null, 'gauss'),
  Oe: unit(null, 'oersted'),
  Ci: unit(null, 'curie'),
  M: unit(null, 'molar'),
  u: unit(null, 'amu', plain),
  D: unit(null, 'debye', plain),
  erg: unit(null, 'erg', plain),
  dyn: unit(null, 'dyne', plain),
  rpm: unit(null, '', plain),
  ppm: unit(null, '', plain),
  ppb: unit(null, '', plain),
  psi: unit(null, '', plain),
  in: unit(null, 'inch', plain),
  ft: unit(null, 'foot|feet', plain),
  yr: unit(null, 'year', plain),
  VA: unit(null, ''),
  Wh: unit(null, ''),
}

const SYMBOLS = new Map<string, string>()
const WORDS = new Map<string, string>()
for (const [symbol, { aliases = [], words }] of Object.entries(NAMES)) {
  for (const name of [symbol, ...aliases]) SYMBOLS.set(name, symbol)
  for (const word of words) WORDS.set(word, symbol)
}
const PREFIX_WORDS = Object.entries(PREFIXES).map(
  ([symbol, word]) => [word, symbol] as const
)

type Named = { prefix: string; symbol: string }

function bySymbol(text: string): Named | null {
  const whole = SYMBOLS.get(text)
  if (whole) return { prefix: '', symbol: whole }
  for (const prefix of Object.keys(PREFIXES)) {
    for (const typed of prefix === 'µ' ? ['µ', 'u'] : [prefix]) {
      const symbol =
        text.startsWith(typed) && SYMBOLS.get(text.slice(typed.length))
      if (symbol && NAMES[symbol].takesPrefix) return { prefix, symbol }
    }
  }
  return null
}

function byWord(text: string): Named | null {
  const word = text.toLowerCase()
  const singular = (name: string) =>
    WORDS.get(name) ??
    (name.endsWith('s') ? WORDS.get(name.slice(0, -1)) : undefined)
  const whole = singular(word)
  if (whole) return { prefix: '', symbol: whole }
  for (const [name, prefix] of PREFIX_WORDS) {
    const symbol = word.startsWith(name) && singular(word.slice(name.length))
    if (symbol && NAMES[symbol].takesPrefix) return { prefix, symbol }
  }
  return null
}

// kgs and mins, but not ms
const withoutPlural = (text: string) =>
  /^(?:kgs|mins|hrs|lbs|gms|mls|cms|kms)$/i.test(text)
    ? text.slice(0, -1)
    : null

// rev is no ronto-electronvolt
const COMMON_PREFIXES = [...'fpnµmcdhkMGT']

/** Kg, khz and KPa, with the fewest letters changed */
function byOtherCase(text: string): Named | null {
  let best: (Named & { cost: number }) | null = null
  const lower = text.toLowerCase().replace(/µ/g, 'u')
  for (const [typed, symbol] of SYMBOLS) {
    const prefixes = NAMES[symbol].takesPrefix ? ['', ...COMMON_PREFIXES] : ['']
    for (const prefix of prefixes) {
      const name = prefix.replace('µ', 'u') + typed
      if (name.length !== text.length || name.toLowerCase() !== lower) continue
      // KG is a kilogram and no kilogauss
      const cost =
        [...name].filter((letter, i) => letter !== text[i]).length +
        (NAMES[symbol].macro ? 0 : 2)
      if (!best || cost < best.cost) best = { prefix, symbol, cost }
    }
  }
  return best && { prefix: best.prefix, symbol: best.symbol }
}

// Two symbols without a space, as in Nm, mAh and Js
const STUCK =
  /(\/\s*)?(?<!\p{L})([kMGmµun]?)(N|J|V|A|W|Pa)(m|s|h)((?:\^?[+-]?\d+)?)(?!\p{L})/gu

const PLAIN = '0123456789+-'
const RAISED = '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻'

const normal = (text: string) =>
  text
    .replace(
      /[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]+/g,
      digits =>
        `^${[...digits].map(digit => PLAIN[RAISED.indexOf(digit)]).join('')}`
    )
    .replace(/[−–]/g, '-')
    .replace(/\u03bc/g, 'µ')
    .replace(/\u2126/g, 'Ω')
    .replace(/\u212b/g, 'Å')
    .replace(/℃/g, '°C')
    .replace(/°\s+C\b/g, '°C')
    .replace(/\bdeg(?:rees?)?\s*(?:C|[Cc]elsius|[Cc]entigrade)\b/g, '°C')
    .replace(/\*\*/g, '^')
    .replace(/\bper\b/gi, '/')
    .replace(/\\,|~/g, ' ')
    .replace(/\bmm\s+Hg\b/g, 'mmHg')
    .replace(/(?<!\p{L})cc(?!\p{L})/gu, 'cm^3')
    .replace(STUCK, (whole, slash, prefix, first, second, power) => {
      if (bySymbol(prefix + first + second)) return whole
      const apart = `${prefix}${first} ${second}${power}`
      return slash ? `${slash}(${apart})` : apart
    })
    .replace(
      /\b(square|cubic)\s+(\p{L}+)/giu,
      (_, word, name) => `${name}^${word.toLowerCase() === 'square' ? 2 : 3}`
    )
    .replace(/\s*\bsquared\b/gi, '^2')
    .replace(/\s*\bcubed\b/gi, '^3')

const LETTERS = /^(?:°C|[°′″%'"]|[\p{L}\p{M}]+)/u
const POWER =
  /^(?:\s*\^\s*(?:\{\s*([^{}]*?)\s*\}|\(\s*([^()]*?)\s*\)|([+-]?\d+(?:\.\d+)?))|([+-]?\d+))/

class ReadingError extends Error {
  constructor(
    public kind: 'brackets' | 'sign' | 'power',
    public text: string
  ) {
    super(kind)
  }
}

export const sameUnit = (a: Named, b: Named) =>
  a.prefix === b.prefix && a.symbol === b.symbol

export function parseUnit(typed: string): UnitReading {
  const text = normal(typed).trim()
  const notes: UnitNote[] = []
  let at = 0
  const skip = () => {
    while (/^[\s·⋅•*×.]/.test(text.slice(at))) at++
  }

  const power = () => {
    const match = POWER.exec(text.slice(at))
    if (!match) return 1
    at += match[0].length
    const written = match[1] ?? match[2] ?? match[3] ?? match[4]
    const value = /^([+-]?\d+(?:\.\d+)?)(?:\/(\d+))?$/.exec(written)
    const result = value ? Number(value[1]) / Number(value[2] ?? 1) : NaN
    if (!Number.isFinite(result) || Math.abs(result) > 99 || result === 0) {
      throw new ReadingError('power', match[0].trim())
    }
    return Number(result.toPrecision(12))
  }

  const name = (): Named => {
    const typed = LETTERS.exec(text.slice(at))?.[0]
    if (!typed) throw new ReadingError('sign', text[at])
    at += typed.length
    const sign = { "'": '′', '"': '″' }[typed]
    if (sign) return { prefix: '', symbol: sign }
    const plural = withoutPlural(typed)
    const found =
      bySymbol(typed) ?? byWord(typed) ?? (plural ? bySymbol(plural) : null)
    if (found) return found
    const other = byOtherCase(plural ?? typed)
    if (other) {
      notes.push({ kind: 'case', typed, read: other.prefix + other.symbol })
      return other
    }
    notes.push({ kind: 'unknown', typed })
    return { prefix: '', symbol: typed }
  }

  const product = (depth: number): Unit => {
    const factors: Unit = []
    let sign = 1
    // what follows a slash and one unit without brackets
    let slashes = 0
    let afterSlash = ''
    for (skip(); at < text.length && text[at] !== ')'; skip()) {
      if (text[at] === '/') {
        at++
        slashes++
        sign = -1
        skip()
        if (at >= text.length) throw new ReadingError('sign', '/')
        continue
      }
      // the 1 of 1/s, and the hyphen of N-m
      if (/^1\s*\//.test(text.slice(at)) && factors.length === 0) {
        at++
        continue
      }
      if (/^-\s*\p{L}/u.test(text.slice(at)) && factors.length > 0) {
        at++
        continue
      }
      let part: Unit
      if (text[at] === '(') {
        const start = at++
        if (depth > 3) throw new ReadingError('brackets', text)
        part = product(depth + 1)
        if (text[at] !== ')' || part.length === 0) {
          throw new ReadingError('brackets', text.slice(start))
        }
        at++
      } else {
        part = [{ ...name(), power: 1 }]
      }
      const own = power()
      const raised = own * sign
      // ms^-2 is no m s^-2, but ms and V/ms are clear
      if (own < 0 && part.length === 1 && part[0].prefix === 'm') {
        const { symbol } = part[0]
        if (symbol === 's') {
          notes.push({
            kind: 'milli',
            typed: `ms^${own}`,
            apart: `m s^${own}`,
          })
        }
      }
      if (sign === 1 && slashes === 1 && raised > 0 && afterSlash) {
        notes.push({ kind: 'slash', below: afterSlash })
        slashes = 0
      }
      afterSlash =
        sign === -1 ? part.map(one => one.prefix + one.symbol).join(' ') : ''
      factors.push(...part.map(one => ({ ...one, power: one.power * raised })))
      sign = 1
    }
    return factors
  }

  try {
    const unit = product(0)
    if (at < text.length) throw new ReadingError('brackets', text)
    if (unit.length === 1 && unit[0].symbol === 'C' && !unit[0].prefix) {
      notes.push({ kind: 'coulomb' })
    }
    return { unit, notes }
  } catch (error) {
    if (!(error instanceof ReadingError)) throw error
    return { problem: { kind: error.kind, text: error.text } }
  }
}

const macroPower = (power: number) =>
  power === 1
    ? ''
    : power === 2
      ? '\\squared'
      : power === 3
        ? '\\cubed'
        : `\\tothe{${power}}`

const escapeName = (symbol: string) =>
  /^[a-zA-Z]+$/.test(symbol) ? symbol : `\\text{${symbol}}`

/** How a unit without a command of its own is set among others */
const LITERAL: Record<string, string> = {
  Å: '\\text{\\AA}',
  Ω: '\\ohm ',
  '°C': '\\degreeCelsius ',
  '°': '\\degree ',
  '%': '\\percent ',
  '′': '\\arcminute ',
  '″': '\\arcsecond ',
}

/** \kilo\gram\per\metre\cubed, or L.atm.mol^{-1} when siunitx lacks a name */
export function unitArgument(unit: Unit) {
  if (unit.every(({ symbol }) => NAMES[symbol]?.macro)) {
    return unit
      .map(
        ({ prefix, symbol, power }) =>
          (power < 0 ? '\\per' : '') +
          (prefix ? `\\${PREFIXES[prefix]}` : '') +
          `\\${NAMES[symbol].macro}` +
          macroPower(Math.abs(power))
      )
      .join('')
  }
  return unit
    .map(({ prefix, symbol, power }) => {
      const name = LITERAL[symbol] ?? escapeName(symbol)
      const before = prefix === 'µ' ? '\\micro ' : prefix
      return before + (power === 1 ? name : `${name.trim()}^{${power}}`)
    })
    .join('.')
    .trim()
}

/** powers: m s^-1, symbol: m/s, fraction: m above s */
export type PerMode = 'power' | 'symbol' | 'fraction'

const PREVIEW: Record<string, string> = {
  Å: '\\mathring{A}',
  Ω: '\\Omega',
  '°C': '{}^{\\circ}C',
  '°': '{}^{\\circ}',
  '%': '\\%',
  '′': "{}'",
  '″': "{}''",
}

/** For MathJax, which does not know siunitx */
export function unitPreview(unit: Unit, mode: PerMode = 'power') {
  const one = (size: number) =>
    function ({ prefix, symbol, power }: Factor) {
      const name = PREVIEW[symbol] ?? escapeName(symbol)
      const whole = `\\mathrm{${prefix}${name}}`
      return power * size === 1 ? whole : `${whole}^{${power * size}}`
    }
  const above = unit.filter(({ power }) => power > 0)
  const below = unit.filter(({ power }) => power < 0)
  if (mode === 'power' || below.length === 0) {
    return unit.map(one(1)).join('\\,')
  }
  const top = above.map(one(1)).join('\\,') || '1'
  const bottom = below.map(one(-1)).join('\\,')
  if (mode === 'fraction') return `\\frac{${top}}{${bottom}}`
  return `${top}/${below.length > 1 ? `(${bottom})` : bottom}`
}

/** No space goes before the signs of degrees, minutes and seconds */
export const isAngleSign = (unit: Unit) =>
  unit.length === 1 && /^[°′″]$/.test(unit[0].symbol)

const raised = (power: number) =>
  String(power).replace(/[\d-]/g, ch => RAISED[PLAIN.indexOf(ch)])

/** As plain text, such as kg·m⁻³ */
export const unitText = (unit: Unit) =>
  unit
    .map(
      ({ prefix, symbol, power }) =>
        prefix + symbol + (power === 1 ? '' : raised(power))
    )
    .join(' ')

/** In the way that the field takes, such as kg m^-3 */
export const typedUnit = (unit: Unit) =>
  unit
    .map(
      ({ prefix, symbol, power }) =>
        prefix + symbol + (power === 1 ? '' : `^${power}`)
    )
    .join(' ')
