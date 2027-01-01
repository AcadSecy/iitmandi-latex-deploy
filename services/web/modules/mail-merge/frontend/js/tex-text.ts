// Words that somebody typed, as LaTeX prints them
import { fieldKey } from './rows'

type Script = {
  command: string
  script: string
  font: string
  letters: string
}

/** Scripts that need a font of their own, from the fonts of the portal */
export const SCRIPTS: Script[] = [
  {
    command: 'hindi',
    script: 'Devanagari',
    font: 'Noto Serif Devanagari',
    letters: '\u0900-\u097f\u1cd0-\u1cff\ua8e0-\ua8ff',
  },
  {
    command: 'bengali',
    script: 'Bengali',
    font: 'Noto Serif Bengali',
    letters: '\u0980-\u09ff',
  },
  {
    command: 'punjabi',
    script: 'Gurmukhi',
    font: 'Noto Serif Gurmukhi',
    letters: '\u0a00-\u0a7f',
  },
  {
    command: 'gujarati',
    script: 'Gujarati',
    font: 'Noto Serif Gujarati',
    letters: '\u0a80-\u0aff',
  },
  {
    command: 'odia',
    script: 'Oriya',
    font: 'Noto Sans Oriya',
    letters: '\u0b00-\u0b7f',
  },
  {
    command: 'tamil',
    script: 'Tamil',
    font: 'Noto Serif Tamil',
    letters: '\u0b80-\u0bff',
  },
  {
    command: 'telugu',
    script: 'Telugu',
    font: 'Noto Serif Telugu',
    letters: '\u0c00-\u0c7f',
  },
  {
    command: 'kannada',
    script: 'Kannada',
    font: 'Noto Serif Kannada',
    letters: '\u0c80-\u0cff',
  },
  {
    command: 'malayalam',
    script: 'Malayalam',
    font: 'Noto Serif Malayalam',
    letters: '\u0d00-\u0d7f',
  },
]

const ANY_SCRIPT = new RegExp(`[${SCRIPTS.map(s => s.letters).join('')}]`)
const RUNS = SCRIPTS.map(({ command, letters }) => ({
  command,
  run: new RegExp(
    `[${letters}](?:[${letters}\\u200c\\u200d]|\\s+(?=[${letters}]))*`,
    'g'
  ),
}))

/** What pdfLaTeX prints with its usual fonts */
const LATIN =
  '\u0020-\u007e\u00a0-\u017f\u2013\u2014\u2018-\u201e\u2022\u2026\u20b9\n'
const NOT_LATIN = new RegExp(`[^${LATIN}]`, 'u')
const KNOWN = new RegExp(
  `[^${LATIN}\u200c\u200d${SCRIPTS.map(s => s.letters).join('')}]`,
  'gu'
)

/** Whether the words need XeLaTeX or LuaLaTeX */
export const needsUnicode = (text: string) => NOT_LATIN.test(text)

/** Letters that no font of the document has */
export const missingLetters = (text: string) => [
  ...new Set(text.match(KNOWN) ?? []),
]

const ESCAPES: Record<string, string> = {
  '\\': '\\textbackslash{}',
  '~': '\\textasciitilde{}',
  '^': '\\textasciicircum{}',
  '\u00a0': '~',
  '\u20b9': '\\rupee{}',
}

/** One line of words, with every sign as it was typed */
export function toTex(text: string) {
  let tex = text
    .normalize('NFC')
    .replace(/[\\{}$&#%_~^\u00a0\u20b9]/g, char => ESCAPES[char] ?? `\\${char}`)
    // after \\\\ these would be read as an option
    .replace(/^(\s*)([[*])/, '$1{$2}')
  if (ANY_SCRIPT.test(tex)) {
    for (const { command, run } of RUNS) {
      tex = tex.replace(run, words => `\\${command}{${words}}`)
    }
  }
  return tex
}

const FIELD = /\{\{\s*([^{}\n]{1,60}?)\s*\}\}/g

/** The columns that a text asks for, and the fields that no column has */
export function fieldsIn(text: string, heads: string[]) {
  const keys = heads.map(fieldKey)
  const columns = new Set<number>()
  const unknown = new Set<string>()
  for (const [, name] of text.matchAll(FIELD)) {
    const column = keys.indexOf(fieldKey(name))
    if (column >= 0) columns.add(column)
    else unknown.add(name)
  }
  return { columns: [...columns], unknown: [...unknown] }
}

/** Writes `text` piece by piece: plain words and fields */
export function withFields(
  text: string,
  heads: string[],
  words: (text: string) => string,
  field: (column: number) => string
) {
  const keys = heads.map(fieldKey)
  let result = ''
  let done = 0
  for (const match of text.matchAll(FIELD)) {
    const column = keys.indexOf(fieldKey(match[1]))
    if (column < 0) continue
    result += words(text.slice(done, match.index)) + field(column)
    done = match.index + match[0].length
  }
  return result + words(text.slice(done))
}

/** The same text as the person in `row` reads it */
export const filled = (text: string, heads: string[], row: string[]) =>
  withFields(
    text,
    heads,
    words => words,
    column => row[column] ?? ''
  )

/** The lines of the preamble that choose the fonts for all these words */
export function fontLines(allWords: string, isLua = false) {
  const lines: string[] = []
  if (!needsUnicode(allWords)) {
    lines.push(
      '\\usepackage{iftex}',
      '\\iftutex % XeLaTeX and LuaLaTeX',
      '  \\usepackage{fontspec}',
      `  ${PAGELLA}`,
      '\\else',
      '  \\usepackage[T1]{fontenc}',
      '  \\usepackage{tgpagella}',
      '\\fi'
    )
  } else {
    lines.push(
      '% These names need XeLaTeX or LuaLaTeX. The portal changes to XeLaTeX by itself.',
      '\\usepackage{fontspec}',
      PAGELLA,
      ...scriptLines(allWords, isLua)
    )
  }
  if (allWords.includes('\u20b9')) lines.push('\\usepackage{tfrupee}')
  return lines
}

const PAGELLA =
  '\\setmainfont{TeXGyrePagellaX}[Extension=.otf, UprightFont=*-Regular,\n' +
  '    BoldFont=*-Bold, ItalicFont=*-Italic, BoldItalicFont=*-BoldItalic]'

/** A command such as \hindi{...} for each script in these words */
export const scriptLines = (allWords: string, isLua = false) =>
  SCRIPTS.filter(({ letters }) =>
    new RegExp(`[${letters}]`).test(allWords)
  ).flatMap(({ command, script, font }) => [
    `\\newfontfamily\\${command}font[Script=${script}${
      // without it LuaLaTeX puts some letters in the wrong order
      isLua ? ',Renderer=HarfBuzz' : ''
    }]{${font}}`,
    `\\newcommand{\\${command}}[1]{{\\${command}font #1}}`,
  ])
