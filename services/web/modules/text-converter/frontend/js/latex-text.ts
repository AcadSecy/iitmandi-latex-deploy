import type { HindiSetup } from '../../../hindi-typing/frontend/js/hindi-setup'
import {
  INVISIBLE,
  MATH_SIGNS,
  SUBSCRIPT_LETTERS,
  SUBSCRIPTS,
  SUPERSCRIPT_LETTERS,
  SUPERSCRIPTS,
  TEXT_SIGNS,
} from './signs'
import type { Notes } from './notes'

export type TextContext = {
  notes: Notes
  /** Packages that the result needs */
  packages: Set<string>
  /** How the document prints Hindi, or null when it does not yet */
  hindi: HindiSetup | null
  /** Whether letters such as ą can be printed (T1 fonts, XeLaTeX, LuaLaTeX) */
  hasAllLatin: boolean
  /** The character before the text, which decides how a quote opens */
  before: string
}

// commands of amssymb among the signs
const AMSSYMB =
  /\\(?:nexists|nparallel|measuredangle|square|blacksquare|blacklozenge|therefore|because|nmid|mathbb|checkmark|bigstar|triangleq|rightleftarrows)(?![a-zA-Z])/

// Letters that every font of pdfLaTeX has
const PLAIN_LATIN =
  /[a-zA-Z0-9\u00a1\u00aa\u00ba\u00bf-\u00cf\u00d1-\u00d6\u00d8-\u00dd\u00df-\u00ef\u00f1-\u00f6\u00f8-\u00fd\u00ff\u0100-\u0103\u0106-\u010f\u0112-\u0117\u011a-\u0121\u0124\u0125\u0128-\u012d\u0130\u0131\u0134-\u0137\u0139-\u013e\u0141-\u0148\u014c-\u0165\u0168-\u0171\u0174-\u017e]/
// Letters that need other fonts, with what comes closest
const OTHER_LATIN: Record<string, string> = {
  Ð: 'D',
  ð: 'd',
  Þ: 'Th',
  þ: 'th',
  Đ: 'D',
  đ: 'd',
  Ŋ: 'N',
  ŋ: 'n',
  ĸ: 'k',
  ſ: 's',
  Ą: 'A',
  ą: 'a',
  Ę: 'E',
  ę: 'e',
  Į: 'I',
  į: 'i',
  Ų: 'U',
  ų: 'u',
  Ģ: 'G',
  ģ: 'g',
  Ħ: 'H',
  ħ: 'h',
  Ŧ: 'T',
  ŧ: 't',
  Ŀ: 'L',
  ŀ: 'l',
  ŉ: "'n",
  Ĳ: 'IJ',
  ĳ: 'ij',
  ə: 'e',
}
const T1_LATIN = /[ÐðÞþĐđŊŋĄąĘęĮįŲųĢģ]/

const ACCENTS: Record<string, string> = {
  '\u0300': '\\`',
  '\u0301': "\\'",
  '\u0302': '\\^',
  '\u0303': '\\~',
  '\u0304': '\\=',
  '\u0306': '\\u',
  '\u0307': '\\.',
  '\u0308': '\\"',
  '\u030a': '\\r',
  '\u030b': '\\H',
  '\u030c': '\\v',
  '\u0323': '\\d',
  '\u0327': '\\c',
  '\u0331': '\\b',
  '\u0332': '\\b',
}

/** ṭ as \d{t}, or null when the marks have no command */
function accented(letter: string) {
  const [base, ...marks] = letter.normalize('NFD')
  if (!/[a-zA-Z]/.test(base) || marks.length === 0) return null
  let result = base
  for (const mark of marks) {
    const command = ACCENTS[mark]
    if (!command) return null
    result = `${command}{${result}}`
  }
  return result
}

const isDevanagari = (char: string) => /[\u0900-\u097f\ua8e0-\ua8ff]/.test(char)
const HINDI_RUN =
  /[\u0900-\u097f](?:[\u0900-\u097f\u200c\u200d\s0-9,;:!?().'"\u2013\u2018\u2019\u201c\u201d-]*[\u0900-\u097f])?/g

const SCRIPT_NAMES = [
  'Arabic',
  'Bengali',
  'Cyrillic',
  'Greek',
  'Gujarati',
  'Gurmukhi',
  'Han',
  'Hangul',
  'Hebrew',
  'Hiragana',
  'Kannada',
  'Katakana',
  'Malayalam',
  'Oriya',
  'Sinhala',
  'Tamil',
  'Telugu',
  'Thai',
  'Tibetan',
  'Armenian',
  'Georgian',
  'Ethiopic',
].map(name => [name, new RegExp(`\\p{Script=${name}}`, 'u')] as const)

const OPENS = /^$|[\s([{\u2013\u2014\u00a0/=-]/
const PICTURE =
  /\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|[\u200d\u20e3]/u

function needs(latex: string, context: TextContext) {
  if (AMSSYMB.test(latex)) context.packages.add('amssymb')
}

/** Writes text so that LaTeX prints it as it is, on every engine */
export function escapeText(text: string, context: TextContext): string {
  text = text
    .normalize('NFC')
    // a picture of a digit in a box is the digit
    .replace(/([0-9#*])\ufe0f?\u20e3/g, '$1')
    .replace(INVISIBLE, '')
  const wrap = context.hindi?.wrap
  if (!context.hindi || !wrap) return escapeRun(text, context)
  let result = ''
  let from = 0
  for (const match of text.matchAll(HINDI_RUN)) {
    result += escapeRun(text.slice(from, match.index), context)
    result += wrap.open + escapeRun(match[0], context) + wrap.close
    from = match.index + match[0].length
  }
  return result + escapeRun(text.slice(from), context)
}

function escapeRun(text: string, context: TextContext): string {
  const { notes } = context
  const chars = [...text]
  let result = ''
  let math = ''
  const flush = () => {
    if (!math) return
    result += `$${math}$`
    math = ''
  }
  const addMath = (sign: string) => {
    // a command must not run into the next letter
    math +=
      /\\[a-zA-Z]+$/.test(math) && /^[a-zA-Z]/.test(sign) ? ` ${sign}` : sign
    needs(sign, context)
  }
  const script = (
    i: number,
    signs: string,
    letters: string,
    command: string
  ) => {
    let run = ''
    while (i < chars.length && signs.includes(chars[i])) {
      run += letters[signs.indexOf(chars[i])]
      i++
    }
    flush()
    result += `\\${command}{${run}}`
    return i - 1
  }

  for (let i = 0; i < chars.length; i++) {
    const char = chars[i]
    const last = context.before
    const next = chars[i + 1] ?? ''
    context.before = char

    if (SUPERSCRIPTS.includes(char)) {
      i = script(i, SUPERSCRIPTS, SUPERSCRIPT_LETTERS, 'textsuperscript')
      continue
    }
    if (SUBSCRIPTS.includes(char)) {
      i = script(i, SUBSCRIPTS, SUBSCRIPT_LETTERS, 'textsubscript')
      continue
    }
    const greek = /\p{Script=Greek}/u.test(char)
    if (greek) {
      let end = i
      while (end < chars.length && /\p{Script=Greek}/u.test(chars[end])) end++
      // one or two letters are symbols, more are a word
      if (end - i > 2) {
        flush()
        notes.add('script', 'Greek')
        result += chars.slice(i, end).join('')
        i = end - 1
        continue
      }
    }
    // the sign of physics, and not the letter of Maltese
    if (char === 'ħ' && !/\p{L}/u.test(last) && !/\p{L}/u.test(next)) {
      addMath('\\hbar')
      continue
    }
    if (/[\u{1d400}-\u{1d7ff}]/u.test(char)) {
      const plain = char.normalize('NFKC')
      addMath(MATH_SIGNS[plain] ?? plain)
      continue
    }
    if (!(char in TEXT_SIGNS) && char in MATH_SIGNS) {
      addMath(MATH_SIGNS[char])
      continue
    }
    flush()

    if (char === '"') {
      result += OPENS.test(last) ? '``' : "''"
    } else if (char === "'") {
      const rest = chars.slice(i + 1).join('')
      const opens =
        OPENS.test(last) && /^\p{L}[^']*[^\s']'(?!\p{L})/u.test(rest)
      result += opens ? '`' : "'"
    } else if (char === '`') {
      result += '\\textasciigrave{}'
    } else if (
      char === '-' &&
      next === '-' &&
      /^$|\s/.test(last) &&
      /[a-zA-Z]/.test(chars[i + 2] ?? '')
    ) {
      // --help is an option, not a dash
      result += '-{}-'
      context.before = '-'
      i++
    } else if (char === '~' && /\d/.test(next)) {
      result += '$\\sim$'
    } else if (char in TEXT_SIGNS) {
      const sign = TEXT_SIGNS[char]
      result += sign
      if (sign.startsWith('$')) needs(sign, context)
    } else if (/[\s!-~]/.test(char) || PLAIN_LATIN.test(char)) {
      result += char
    } else if (char === '\u0964' || isDevanagari(char)) {
      if (!context.hindi) notes.add('hindi')
      result += char
    } else if (/\p{Script=Latin}/u.test(char)) {
      const known = accented(char)
      if (known) {
        result += known
      } else if (context.hasAllLatin && T1_LATIN.test(char)) {
        result += char
      } else {
        notes.add('letters', char)
        result +=
          OTHER_LATIN[char] ??
          (/^[a-zA-Z]/.test(char.normalize('NFD'))
            ? char.normalize('NFD')[0]
            : '')
      }
    } else if (/\p{M}/u.test(char)) {
      // a mark on a letter that has no sign together with it
      const command = ACCENTS[char]
      if (command && /[a-zA-Z]$/.test(result)) {
        result = `${result.slice(0, -1)}${command}{${result.slice(-1)}}`
      } else if (SCRIPT_NAMES.some(([, pattern]) => pattern.test(last))) {
        result += char
      } else {
        notes.add('letters', last + char)
      }
    } else if (PICTURE.test(char)) {
      const isFlag = /\p{Regional_Indicator}/u
      if (isFlag.test(char) && isFlag.test(next))
        notes.add('emoji', char + chars[++i])
      else if (!/[\u200d\p{Emoji_Modifier}]/u.test(char))
        notes.add('emoji', char)
      // no gap where the picture was
      if (/\s$/.test(result) && /\s/.test(chars[i + 1] ?? '')) i++
      context.before = last
    } else if (/\p{L}|\p{N}/u.test(char)) {
      const name = SCRIPT_NAMES.find(([, pattern]) => pattern.test(char))?.[0]
      notes.add('script', name ?? char)
      result += char
    } else if (
      /[\u3001\u3002\uff00-\uffef]/.test(char) &&
      /\p{L}/u.test(last)
    ) {
      result += char
    } else if (/\s/.test(char)) {
      result += ' '
    } else {
      notes.add('signs', char)
    }
  }
  flush()
  return result
}

/** Code in a line: every character as it is, in the type of a typewriter */
export function escapeCode(code: string, context: TextContext): string {
  const wrap = context.hindi?.wrap
  if (wrap && /[\u0900-\u097f]/.test(code)) {
    // the typewriter font has no Hindi
    const plain = { ...context, hindi: { wrap: null } }
    return code
      .split(/([\u0900-\u097f]+)/)
      .filter(Boolean)
      .map(part =>
        /^[\u0900-\u097f]/.test(part)
          ? wrap.open + part + wrap.close
          : escapeCode(part, plain)
      )
      .join('')
  }
  const special: Record<string, string> = {
    '"': '"',
    "'": '\\textquotesingle{}',
    '`': '\\textasciigrave{}',
    '-': '-',
  }
  let result = ''
  for (const char of code.replace(INVISIBLE, '').replace(/\s+/g, ' ')) {
    if (char in special) {
      // two hyphens in a row would become a dash
      result += char === '-' && result.endsWith('-') ? '{}-' : special[char]
    } else {
      result += escapeText(char, context)
    }
    context.before = char
  }
  return `\\texttt{${result}}`
}

// What to print in verbatim for signs that the typewriter font lacks
const CODE_SIGNS: Record<string, string> = {
  '\u201c': '"',
  '\u201d': '"',
  '\u2018': "'",
  '\u2019': "'",
  '\u2013': '-',
  '\u2014': '--',
  '\u2011': '-',
  '\u2212': '-',
  '\u2026': '...',
  '\u00a0': ' ',
  '\u202f': ' ',
  '\u2009': ' ',
  '→': '->',
  '←': '<-',
  '⇒': '=>',
  '↔': '<->',
  '≤': '<=',
  '≥': '>=',
  '≠': '!=',
  '×': 'x',
  '÷': '/',
  '·': '.',
  '•': '*',
  '●': '*',
  '○': 'o',
  '✓': '[ok]',
  '✔': '[ok]',
  '✅': '[ok]',
  '❌': '[x]',
  '✗': '[x]',
  '│': '|',
  '┃': '|',
  '║': '|',
  '─': '-',
  '━': '-',
  '═': '=',
  '├': '|',
  '┤': '|',
  '└': '`',
  '┘': "'",
  '┌': '.',
  '┐': '.',
  '┬': '+',
  '┴': '+',
  '┼': '+',
  '▼': 'v',
  '▲': '^',
  '↓': 'v',
  '↑': '^',
  '▶': '>',
  '°': ' deg',
  π: 'pi',
  α: 'alpha',
  β: 'beta',
  θ: 'theta',
  λ: 'lambda',
  μ: 'mu',
  µ: 'u',
  σ: 'sigma',
  Δ: 'Delta',
  '²': '^2',
  '³': '^3',
  '¹': '^1',
  '√': 'sqrt',
  '∞': 'inf',
  '₹': 'Rs.',
  '€': 'EUR',
  '£': 'GBP',
  '∑': 'sum',
  '∈': 'in',
  '≈': '~=',
}

/** The text of a block of code, which LaTeX prints character by character */
export function plainCode(code: string, context: TextContext) {
  const { notes } = context
  let result = ''
  for (const char of code.replace(/\r\n?/g, '\n').replace(INVISIBLE, '')) {
    if (char === '\t') {
      const column = result.length - (result.lastIndexOf('\n') + 1)
      result += ' '.repeat(4 - (column % 4))
    } else if (/[\n -~]/.test(char) || /[\u00c0-\u00ff]/.test(char)) {
      result += char
    } else if (char in CODE_SIGNS) {
      result += CODE_SIGNS[char]
      if (!/\s/.test(char)) notes.add('code-signs', char)
    } else if (isDevanagari(char)) {
      // the typewriter font never has these
      notes.add('code-signs', 'हिंदी')
      result += char
    } else if (PICTURE.test(char)) {
      notes.add('emoji', char)
    } else if (/\p{L}/u.test(char)) {
      const base = char.normalize('NFKD')[0]
      if (/[a-zA-Z0-9]/.test(base)) result += base
      else {
        notes.add(
          'script',
          SCRIPT_NAMES.find(([, p]) => p.test(char))?.[0] ?? char
        )
        result += char
      }
    } else {
      notes.add('code-signs', char)
      result += '?'
    }
  }
  return result
}
