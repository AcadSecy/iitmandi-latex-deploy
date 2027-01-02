// Units as people type them: "m/s", "kg m^-3", "W/m²K", "°C"

const BASES =
  'm g s A K mol cd Hz N Pa J W C V F Ω ohm Ohm S Wb T H lm lx Bq Gy Sv kat eV u Da L l t ha h min d yr a rad sr dB dBm B bit b bps rpm ppm ppb bar atm psi Torr mmHg cal Cal % °C °F ° R D M Wh Ah VA var px pixel pixels day days year years hour hours cm3'.split(
    ' '
  )
const KNOWN = new Set(BASES)
const PREFIXED = /^(?:da|[fpnuµμmcdhkMGTPEZY])(.+)$/

const isUnitWord = (word: string) => {
  const name = word.replace(/\^?\{?[-−+]?\d+\}?$/, '')
  if (KNOWN.has(name)) return true
  const base = PREFIXED.exec(name)?.[1]
  return (
    base !== undefined &&
    KNOWN.has(base) &&
    !/^(?:min|day|year|hour)/.test(base)
  )
}

const SUPERSCRIPTS: Record<string, string> = {
  '⁰': '0',
  '¹': '1',
  '²': '2',
  '³': '3',
  '⁴': '4',
  '⁵': '5',
  '⁶': '6',
  '⁷': '7',
  '⁸': '8',
  '⁹': '9',
  '⁻': '-',
  '⁺': '+',
}

/** Writes powers as ^2 and ^-1, and every product as a space */
const spell = (text: string) =>
  text
    .replace(
      /[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]+/g,
      power => `^${Array.from(power, char => SUPERSCRIPTS[char]).join('')}`
    )
    .replace(/\^\{([-+]?\d+)\}/g, '^$1')
    .replace(/(\^[-+]?\d+)(?=[A-Za-zΩµ°])/g, '$1 ')
    .replace(/[−–]/g, '-')
    .replace(/[μ]/g, 'µ')
    .replace(/Ω/g, 'Ω')
    .replace(/[·⋅*]|\\,|\\cdot\s?|~/g, ' ')
    .replace(/\s*\/\s*/g, '/')
    .replace(/\s+/g, ' ')
    .trim()

/** Whether every part of the text is a unit, so "in vacuum" is none */
export function isUnitText(text: string) {
  const parts = spell(text)
    .split(/[ /()]+/)
    .filter(Boolean)
  return (
    parts.length > 0 &&
    parts.length <= 6 &&
    parts.every((part, i) => isUnitWord(part) || (i === 0 && part === '1'))
  )
}

/** The LaTeX of a unit that was typed, as text for a table cell */
export function unitLatex(typed: string, escape: (text: string) => string) {
  const text = typed.trim()
  if (/^\$[^$]*\$$/.test(text) || /^\\(?:si|unit)\{[^{}]*\}$/.test(text)) {
    return text
  }
  if (!isUnitText(text)) return escape(text)
  const spelled = spell(text)
  if (/^[a-zA-Z/]+$/.test(spelled)) return spelled
  const inner = spelled
    // m/s2 and m3, as they are often typed
    .replace(/([A-Za-zΩµ])\^?([-+]?\d+)/g, '$1^{$2}')
    .replace(/%/g, '\\%')
    .replace(/ /g, '\\,')
    .replace(/°C/g, '{}^{\\circ}C')
    .replace(/°F/g, '{}^{\\circ}F')
    .replace(/°/g, '{}^{\\circ}')
    // the upright letters of slides have no Greek ones among them
    .replace(/Ω/g, '}\\Omega\\mathrm{')
    .replace(/µ/g, '}\\mu\\mathrm{')
  const whole = `\\mathrm{${inner}}`.replace(/\\mathrm\{\}/g, '')
  return `$${whole}$`
}

/** "\si{\metre\per\second}" stays; "\mathrm{m\,s^{-1}}" becomes "m s^-1" */
export function plainUnit(tex: string) {
  const text = tex
    .replace(/\\(?:mathrm|text|textrm|rm|operatorname)\s*/g, '')
    .replace(/\\(?:,|;|:|!| |cdot|times)/g, ' ')
    .replace(/\\Omega/g, 'Ω')
    .replace(/\\mu/g, 'µ')
    .replace(/\^\s*\{?\s*\\circ\s*\}?/g, '°')
    .replace(/\\%/g, '%')
    .replace(/\^\{([^{}]*)\}/g, '^$1')
    .replace(/[{}$]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return isUnitText(text) ? text : null
}
