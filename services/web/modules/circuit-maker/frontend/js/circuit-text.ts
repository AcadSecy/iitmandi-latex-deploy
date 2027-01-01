// Labels and values as LaTeX, and back. A label is math (R_1), except for
// words such as Load, which stay upright. A value such as "10 k\Omega" is a
// number with an upright unit.
import {
  escapeMath,
  isInvalidMath,
} from '../../../commutative-diagram/frontend/js/tikzcd-code'
import { hasBadScript, withoutOpenScript } from './bad-script'

const SYMBOLS: Record<string, string> = {
  '\u2126': '\\Omega',
  '\u03a9': '\\Omega',
  '\u00b5': '\\mu',
  '\u03bc': '\\mu',
  '\u00b0': '^\\circ',
  '\u00d7': '\\times',
  '\u00b7': '\\cdot',
  '\u221e': '\\infty',
  '\u00b1': '\\pm',
  '\u2212': '-',
  '\u03b1': '\\alpha',
  '\u03b2': '\\beta',
  '\u03b3': '\\gamma',
  '\u03b4': '\\delta',
  '\u03b5': '\\varepsilon',
  '\u03b8': '\\theta',
  '\u03bb': '\\lambda',
  '\u03c0': '\\pi',
  '\u03c1': '\\rho',
  '\u03c3': '\\sigma',
  '\u03c4': '\\tau',
  '\u03c6': '\\varphi',
  '\u03c9': '\\omega',
  '\u0394': '\\Delta',
  '\u03a6': '\\Phi',
}

// A command needs a space before a letter that follows it
const namedSymbols = (text: string) =>
  text.replace(/[^\x20-\x7e]/g, (ch, at: number) => {
    const name = SYMBOLS[ch] ?? ch
    return name.includes('\\') && /[a-zA-Z]/.test(text[at + 1] ?? '')
      ? `${name} `
      : name
  })

// Load, output port, 1N4148 or LM741, but not Vs or RC
const WORDS = /^(?:[A-Za-z]{3,}(?: [A-Za-z0-9]+)*|\d?[A-Z]{1,3}\d{3,}[A-Z]*)$/
const VALUE =
  /^((?:[-+]|\\pm ?)?\d+(?:[.,]\d+)?(?:\s*\\times\s*10\^(?:\d|\{-?\d+\}))?)\s*(?=[^\s])([pnumkMGT]|\\mu)?\s*(\\Omega|[Oo]hms?|Hz|V|A|F|H|W|S|s)?$/
const TYPESET_VALUE =
  /^((?:[-+]|\\pm ?)?\d[^=]*?)\\,(\\mu)?(?:\\mathrm\{([a-zA-Z]+)\})?(\\Omega)?$/

/** Whether text can't be written as math, for example with an open brace */
export function isInvalidText(text: string) {
  const math = namedSymbols(text)
  return (
    isInvalidMath(math) ||
    hasBadScript(withoutOpenScript(math)) ||
    /[^\x20-\x7e]/.test(math) ||
    // these would end the picture's options or start a comment or a macro
    /\\(?:begin|end|input|include|def|let|write|csname)(?![a-zA-Z])/.test(math)
  )
}

export const mathTex = (text: string) =>
  escapeMath(withoutOpenScript(namedSymbols(text))).trim()

// To ADC, AC mains or 230 V, 50 Hz: as math they would lose their spaces
const isPhrase = (text: string) =>
  /^[A-Za-z0-9.]+(?:,? [A-Za-z0-9.]+)+$/.test(text) &&
  /[A-Za-z]{3}|[A-Z]{2}|\d [A-Za-z]{1,2},? [A-Za-z0-9]/.test(text)

/** Whether a label is written as words, without dollar signs */
export const isWords = (label: string) => {
  const text = label.trim()
  return WORDS.test(text) || (isPhrase(text) && !isValue(text))
}

/** A label as math */
export function labelTex(label: string): string {
  const text = label.trim()
  if (isWords(text)) return `\\text{${text}}`
  // an amount, with its unit
  return isValue(text) ? valueTex(text) : mathTex(text)
}

/** Whether text is an amount, such as 10 k\Omega */
export const isValue = (text: string) => VALUE.test(namedSymbols(text).trim())

/** A value as math: a number with an upright unit after a thin space */
export function valueTex(value: string): string {
  const text = namedSymbols(value).trim()
  const match = VALUE.exec(text)
  if (!match) return labelTex(value)
  const [, amount, prefix = '', unit = ''] = match
  const micro = prefix === 'u' || prefix === '\\mu'
  const isOhm = /^(?:\\Omega|ohms?)$/i.test(unit)
  const letters = (micro ? '' : prefix) + (isOhm ? '' : unit)
  // the symbols stay outside: not every font for \mathrm has them
  return (
    `${amount.replace(/\s+/g, '')}\\,` +
    (micro ? '\\mu' : '') +
    (letters ? `\\mathrm{${letters}}` : '') +
    (isOhm ? '\\Omega' : '')
  )
}

/** A label or value in the text of the document, with its dollar signs */
export const textCode = (tex: string) => {
  const words = /^\\text\{([^{}]*)\}$/.exec(tex)
  return words ? words[1] : `$${tex.replace(WORDS_IN_MATH, wordsInMath)}$`
}

// \text would need amsmath
const WORDS_IN_MATH = /(?<=^| = )\\text\{([^{}]*)\}/g
const wordsInMath = (code: string, words: string) =>
  isWords(words) ? `\\mathrm{${words.replaceAll(' ', '\\ ')}}` : code

/** What the person would type for math that `labelTex` or `valueTex` wrote */
export function typedText(tex: string) {
  const words = /^\\mathrm\{((?:[^{}\\]|\\ )*)\}$/.exec(tex)
  if (words) return words[1].replaceAll('\\ ', ' ')
  const value = TYPESET_VALUE.exec(tex)
  if (!value) return tex
  const [, amount, micro, letters = '', ohm = ''] = value
  return `${amount} ${micro ? `${micro}${letters && ' '}` : ''}${letters}${ohm}`
}
