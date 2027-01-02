// Labels as people type them, as LaTeX, and back. A label is math (mg, \vec N,
// m_1 = 2 kg), except for words such as Load or Hindi text, which stay text.
import {
  isInvalidText,
  isWords,
  mathTex,
} from '../../../circuit-maker/frontend/js/circuit-text'
import {
  isInvalidLabel,
  labelCode as textLabelCode,
  labelLines,
  readLabelCode,
} from '../../../flowchart-maker/frontend/js/label'

const UNIT =
  'N(?:/m|\\s?m|\\s?s)?|kN(?:/m|\\s?m)?|kg(?:/m)?|g|mg|t|mm|cm|km|m(?:/s(?:\\^2)?)?|s|J|kJ|W|kW|Pa|kPa|MPa|rad(?:/s(?:\\^2)?)?'
// a lone "2 m" is two metres, and 2m is twice the mass
const QUANTITY = new RegExp(
  `(^|=\\s*)([-+]?\\d+(?:[.,]\\d+)?)\\s+(${UNIT})(?=\\s*$)`
)

const quantities = (text: string) =>
  text.replace(QUANTITY, (_, before, amount, unit: string) => {
    const [letters, power] = unit.split('^')
    return (
      `${before}${amount}\\,\\mathrm{${letters.replace(/\s+/, '\\,')}` +
      `${power ? `^${power}` : ''}}`
    )
  })

const SIGNS = /[\u2126\u0391-\u03c9\u00b0\u00b1\u00b5\u00b7\u00d7\u2212\u221e]/g

/** Whether a label is text, with any math in it between dollar signs */
export function isText(label: string) {
  const text = label.trim()
  const inside = /^\$[^$]*\$$/.test(text)
  return (
    !inside &&
    !QUANTITY.test(text) &&
    (isWords(text) ||
      text.includes('$') ||
      /[^\x20-\x7e]/.test(text.replace(SIGNS, '')) ||
      // 50% and Load & rope are no math; a command is
      (/[%&#]/.test(text) && !text.includes('\\')) ||
      (/[A-Za-z]{3}.* |.* [A-Za-z]{3}/.test(text) && !/[\\^_{}=+]/.test(text)))
  )
}

// \vec without its letter, and \frac with one number: an error when compiling
const UNFINISHED =
  /\\(?:vec|hat|bar|dot|ddot|tilde|sqrt|overline|underline|widehat|widetilde|overrightarrow|text|mathrm|mathbf|mathbb|mathcal)\s*(?:$|[)}=,+-])|\\[dt]?frac\s*(?:\{[^{}]*\}|[^\s{])?\s*(?:$|[)}=,+-])/

/** Whether the braces or the math of a label are broken */
export const isInvalid = (label: string) => {
  const text = label.trim()
  if (text === '') return false
  return isText(text)
    ? isInvalidLabel(text)
    : isInvalidText(text) || /\\\\/.test(text) || UNFINISHED.test(text)
}

/** A label in the text of a node, with its dollar signs */
export function labelCode(label: string): string {
  const text = label.trim()
  if (text === '') return ''
  return isText(text) ? textLabelCode(text) : `$${mathTex(quantities(text))}$`
}

/** A label as math, for the drawing */
export function labelTex(label: string): string {
  const text = label.trim()
  if (text === '') return ''
  if (!isText(text)) return mathTex(quantities(text))
  const pieces = labelLines(text)?.[0] ?? [{ math: false, text }]
  return pieces
    .map(({ math, text }) =>
      math
        ? text
        : `\\text{${text.replace(/[\\{}$]/g, sign => (sign === '\\' ? '\u2216' : `\\${sign}`))}}`
    )
    .join('')
}

/** What someone would type for the text of a node; null when it's not ours */
export function readLabel(code: string): string | null {
  const math = /^\$((?:\\[^]|[^$\\])*)\$$/.exec(code.trim())
  if (!math) return readLabelCode(code)
  return math[1].replace(
    /(\d)\\,\\mathrm\{([a-zA-Z]+)(\\,[a-zA-Z]+)?(\/[a-z]+)?(\^2)?\}$/,
    (_, digit, first, second = '', per = '', power = '') =>
      `${digit} ${first}${second.replace('\\,', ' ')}${per}${power}`
  )
}
