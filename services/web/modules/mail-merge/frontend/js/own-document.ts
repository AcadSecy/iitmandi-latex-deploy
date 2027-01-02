// "Use my own document": a main file with fields such as {{name}} becomes a
// new file that prints it once for each person.
import {
  argumentAt,
  maskLatex,
} from '../../../submit-check/frontend/js/document-text'
import { fieldKey, List } from './rows'
import { needsUnicode, scriptLines, toTex } from './tex-text'

const FIELD = /\{\{\s*([^{}\n]{1,60}?)\s*\}\}/g

export type OwnDocument = {
  /** the columns that it prints */
  columns: number[]
  /** what stands in {{ }} and is no column: it stays as it is */
  unknown: string[]
  /** the lines with fields, with their number in the file */
  lines: { number: number; text: string }[]
}

export type OwnProblem = 'not-main' | 'no-fields' | 'verbatim' | 'open-group'

/** \fieldName, \fieldRollNo or, for a name without Latin letters, \fieldC */
export function fieldCommands(heads: string[], columns: number[]) {
  const taken = new Set<string>()
  const commands = new Map<number, string>()
  for (const column of columns) {
    const words = heads[column]
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .match(/[a-zA-Z]+/g)
    let name = (words ?? [String.fromCharCode(65 + column)])
      .map(word => word[0].toUpperCase() + word.slice(1))
      .join('')
      .slice(0, 24)
    while (taken.has(name.toLowerCase())) name += 'X'
    taken.add(name.toLowerCase())
    commands.set(column, `\\field${name}`)
  }
  return commands
}

/** The fields of the document that LaTeX really reads */
function findFields(source: string, masked: string, heads: string[]) {
  const keys = heads.map(fieldKey)
  const fields: { from: number; to: number; column: number; name: string }[] =
    []
  for (const match of source.matchAll(FIELD)) {
    // in a comment or a listing the mask has only spaces
    if (masked.slice(match.index, match.index + 2) !== '{{') continue
    fields.push({
      from: match.index,
      to: match.index + match[0].length,
      column: keys.indexOf(fieldKey(match[1])),
      name: match[1],
    })
  }
  return fields
}

const BEGIN = /\\begin\s*\{document\}/
const END = /\\end\s*\{document\}/

export function readOwn(
  source: string,
  list: List
): { problem: OwnProblem } | { document: OwnDocument } {
  const masked = maskLatex(source).text
  const begin = BEGIN.exec(masked)
  const end = END.exec(masked)
  if (!/\\documentclass/.test(masked) || !begin || !end) {
    return { problem: 'not-main' }
  }
  const fields = findFields(source, masked, list.heads)
  const known = fields.filter(({ column }) => column >= 0)
  if (known.length === 0) return { problem: 'no-fields' }
  const body = masked.slice(begin.index + begin[0].length, end.index)
  if (
    /\\begin\s*\{(?:[a-zA-Z]*[vV]erbatim\*?|lstlisting|minted|alltt|filecontents\*?|comment)\}|\\(?:verb|lstinline|mintinline)(?![a-zA-Z])/.test(
      body
    )
  ) {
    return { problem: 'verbatim' }
  }
  // the text becomes one argument, so its braces have to match
  const group = argumentAt(`{${body}}`, 0)
  if (!group || group.end !== body.length + 2) return { problem: 'open-group' }

  const lines: OwnDocument['lines'] = []
  for (const { from } of known) {
    const number = source.slice(0, from).split('\n').length
    if (lines.at(-1)?.number === number) continue
    const start = source.lastIndexOf('\n', from - 1) + 1
    const stop = source.indexOf('\n', from)
    lines.push({
      number,
      text: source.slice(start, stop < 0 ? undefined : stop).trim(),
    })
  }
  return {
    document: {
      columns: [...new Set(known.map(({ column }) => column))],
      unknown: [
        ...new Set(
          fields.filter(({ column }) => column < 0).map(({ name }) => name)
        ),
      ],
      lines,
    },
  }
}

/** The part of `source` with commands in place of the fields */
function replaceFields(
  source: string,
  from: number,
  to: number,
  fields: ReturnType<typeof findFields>,
  commands: Map<number, string>,
  words: (text: string) => string = text => text
) {
  let result = ''
  let done = from
  for (const field of fields) {
    if (field.from < from || field.to > to || field.column < 0) continue
    result += words(source.slice(done, field.from))
    result += `${commands.get(field.column)}{}`
    done = field.to
  }
  return result + words(source.slice(done, to))
}

// \maketitle forgets the title after its first use, in most classes
const TITLE_AGAIN = `% \\maketitle forgets the title after its first use, so it is kept here
\\makeatletter
\\newcommand{\\titleparts}{\\do\\maketitle\\do\\@maketitle\\do\\@title\\do\\@author
  \\do\\@date\\do\\title\\do\\author\\do\\date\\do\\thanks\\do\\and}
\\AtBeginDocument{{\\def\\do#1{\\global\\expandafter\\let
  \\csname kept\\string#1\\endcsname#1}\\titleparts}}
\\newcommand{\\titleagain}{{\\def\\do##1{\\global\\expandafter\\let\\expandafter
  ##1\\csname kept\\string##1\\endcsname}\\titleparts}}
\\makeatother
`

/** The line that names the engine has to stay near the start */
const keptMagic = (source: string) =>
  source.match(/^\s*%\s*!\s*TEX.*$/im)?.slice(0, 1) ?? []

const COUNTERS = [
  'chapter',
  'section',
  'subsection',
  'equation',
  'figure',
  'table',
  'footnote',
]

const wrapCounters = () =>
  COUNTERS.map(
    (name, i) =>
      `  \\startcounter{${name}}{0}${i < COUNTERS.length - 1 ? '%' : '}'}`
  )

/**
 * The new file. `source` is the document as it is now; null when it has no
 * longer what was shown.
 */
export function ownFile(
  source: string,
  list: List,
  sourceName: string,
  isLua = false
) {
  const read = readOwn(source, list)
  if ('problem' in read || read.document.columns.length > MAX_OWN_FIELDS) {
    return null
  }
  const { columns } = read.document
  const masked = maskLatex(source).text
  const begin = BEGIN.exec(masked)!
  const end = END.exec(masked)!
  const fields = findFields(source, masked, list.heads)
  const commands = fieldCommands(list.heads, columns)
  const people = list.rows.filter(row => columns.some(column => row[column]))
  const values = people
    .flatMap(row => columns.map(column => row[column]))
    .join('\n')
  const preamble = replaceFields(source, 0, begin.index, fields, commands)
  const bodyStart = begin.index + begin[0].length
  const body = replaceFields(source, bodyStart, end.index, fields, commands)
    // a command has #1 for its own arguments, so a # of the text is doubled
    .replace(/(\\[\s\S])|#/g, (_, escaped) => escaped ?? '##')
  const hasTitle = /\\maketitle(?![a-zA-Z])/.test(
    masked.slice(bodyStart, end.index)
  )
  const maskedPreamble = masked.slice(0, begin.index)
  const extra: string[] = []
  const scripts = scriptLines(values, isLua).filter((line, i, all) => {
    // a document in Hindi may have such a command already
    const command = /\{?\\([a-z]+?)(?:font)?[}[]/.exec(
      line.replace(/^\\new(?:fontfamily|command)/, '')
    )?.[1]
    return (
      !command || !new RegExp(`\\\\${command}(?![a-zA-Z])`).test(maskedPreamble)
    )
  })
  if (needsUnicode(values) && !/\{fontspec\}/.test(maskedPreamble)) {
    extra.push(
      '% These names need XeLaTeX or LuaLaTeX. The portal changes to XeLaTeX by itself.',
      '\\usepackage{fontspec}'
    )
  }
  extra.push(...scripts)
  if (values.includes('\u20b9') && !maskedPreamble.includes('tfrupee')) {
    extra.push('\\usepackage{tfrupee}')
  }
  if (hasTitle) extra.push(TITLE_AGAIN.trimEnd())

  return [
    ...keptMagic(source),
    `% Made from ${sourceName}: one copy for each person in the list at the end.`,
    '% The fields, which \\person fills for each one',
    ...[...commands.values()].map(command => `\\newcommand{${command}}{}`),
    '',
    preamble.trim(),
    '',
    '% ---- From here on, what makes the copies ----',
    ...extra,
    '',
    '% The document',
    `\\newcommand{\\onecopy}{%`,
    body.replace(/^\n+/, '').trimEnd(),
    '}',
    '',
    `% \\person${columns.map(column => `{${list.heads[column].replace(/[%\r\n]/g, ' ')}}`).join('')}`,
    `\\newcommand{\\person}[${columns.length}]{%`,
    ...columns.map(
      (column, i) => `  \\renewcommand{${commands.get(column)}}{#${i + 1}}%`
    ),
    `  \\begingroup\\startagain${hasTitle ? '\\titleagain' : ''}\\onecopy\\clearpage\\endgroup}`,
    '% Every copy counts its pages, sections and formulas from the start',
    '\\newcommand{\\startcounter}[2]{%',
    '  \\ifcsname c@#1\\endcsname\\setcounter{#1}{#2}\\fi}',
    '\\newcommand{\\startagain}{\\startcounter{page}{1}%',
    ...wrapCounters(),
    '',
    '\\begin{document}',
    ...people.map(
      row =>
        `\\person${columns.map(column => `{${toTex(row[column])}}`).join('')}`
    ),
    '\\end{document}',
    '',
  ].join('\n')
}

export const MAX_OWN_FIELDS = 9
