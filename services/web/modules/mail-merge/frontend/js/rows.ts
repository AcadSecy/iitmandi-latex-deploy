// Reads a list of people out of text: cells copied from a spreadsheet, a CSV
// file, or one name in each line.

/** A page each; that many still compile well within the time of the portal */
export const MAX_ROWS = 500
export const MAX_COLUMNS = 12

export type List = {
  /** the names of the columns, each one different */
  heads: string[]
  rows: string[][]
}

export type Reading = {
  /** every row as it was typed, the headings too */
  grid: string[][]
  /** whether the first row looks like headings */
  hasHeads: boolean
}

const SPACES = /[\u00a0\u2000-\u200a\u202f\u205f\u3000\t\r]/g
// eslint-disable-next-line no-control-regex
const CONTROLS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b\ufeff]/g

const cleanCell = (cell: string) =>
  cell.replace(CONTROLS, '').replace(SPACES, ' ').replace(/\s+/g, ' ').trim()

/** Splits into rows and cells; quotes hold separators and ends of lines */
export function splitCells(text: string, separator: string) {
  const rows: string[][] = [[]]
  let cell = ''
  let isQuoted = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (isQuoted) {
      if (char !== '"') cell += char
      else if (text[i + 1] === '"') cell += text[i++]
      else isQuoted = false
    } else if (
      char === '"' &&
      cell.trim() === '' &&
      // a quote that is never closed is only a quote
      text.includes('"', i + 1)
    ) {
      cell = ''
      isQuoted = true
    } else if (char === separator || char === '\n') {
      rows.at(-1)!.push(cell)
      cell = ''
      if (char === '\n') rows.push([])
    } else {
      cell += char
    }
  }
  rows.at(-1)!.push(cell)
  return rows
}

function separatorOf(text: string) {
  if (text.includes('\t')) return '\t'
  const lines = text.split('\n').filter(line => line.trim())
  for (const separator of [';', ',']) {
    const many = lines.filter(line => line.includes(separator)).length
    if (many > 0 && many >= lines.length * 0.6) return separator
  }
  return '\n'
}

const HEADING =
  /^(?:(?:full |student'?s? |participant'?s? |first |last )?names?|(?:s|sr|sl)\.? ?(?:no\.?|number)|serial.*|roll.*|reg(?:istration|n)?\.?(?: no.*)?|enrol.*|e-?mail.*|phone.*|mobile.*|dept\.?|department|branch|programme|program|course|school|college|institute|university|class|year|batch|semester|section|group|team|event|rank|position|place|prize|award|role|designation|title|date|marks|grade|score|set|seat.*|room|city|state|address|company|organi[sz]ation|topic|नाम|पूरा नाम|छात्र का नाम|विभाग|कक्षा|अनुक्रमांक|स्थान|पुरस्कार|पता|क्रमांक)$/i

export function readRows(text: string): Reading {
  const plain = text.replace(/\r\n?/g, '\n')
  let grid = splitCells(plain, separatorOf(plain))
    .map(row => row.map(cleanCell))
    .filter(row => row.some(Boolean))
  const width = Math.min(
    MAX_COLUMNS,
    grid.reduce(
      (most, row) =>
        Math.max(most, row.length - [...row].reverse().findIndex(Boolean)),
      0
    )
  )
  // "1. Ravi Kumar" in a list that was numbered by hand
  if (width === 1 && grid.every(([cell]) => /^\d+[.)]\s+\S/.test(cell))) {
    grid = grid.map(([cell]) => [cell.replace(/^\d+[.)]\s+/, '')])
  }
  grid = grid.map(row => Array.from({ length: width }, (_, i) => row[i] ?? ''))
  return {
    grid,
    hasHeads: grid.length > 1 && grid[0].some(cell => HEADING.test(cell)),
  }
}

/** "{{ Roll No. }}" and "roll no" are the same field */
export const fieldKey = (name: string) =>
  name
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '')

const isNumber = (cell: string) => /^[\d\s.,/-]*$/.test(cell)

const firstWords = (rows: string[][]) =>
  Math.max(
    0,
    (rows[0] ?? []).findIndex((_, i) => !rows.every(row => isNumber(row[i])))
  )

/** The list, with a name for every column; `columnName` names those without */
export function listOf(
  { grid }: Reading,
  hasHeads: boolean,
  columnName: (number: number) => string
): List {
  const width = grid[0]?.length ?? 0
  const first = hasHeads ? grid[0] : []
  // without headings, the first column with words has the names
  const names = hasHeads ? -1 : firstWords(grid)
  const seen = new Set<string>()
  const heads = Array.from({ length: width }, (_, i) => {
    // braces would end the field that carries the name
    const wanted =
      first[i]?.replace(/[{}]/g, '').trim() ||
      columnName(i === names ? 0 : i + 1)
    let name = fieldKey(wanted) ? wanted : columnName(i + 1)
    for (let n = 2; seen.has(fieldKey(name)); n++) name = `${wanted} ${n}`
    seen.add(fieldKey(name))
    return name
  })
  return { heads, rows: hasHeads ? grid.slice(1) : grid }
}

/** The column with the names of the people */
export function guessName({ heads, rows }: List) {
  const named = heads.findIndex(
    head =>
      /\bname|नाम/i.test(head) &&
      !/father|mother|event|team|college|school|guide|user/i.test(head)
  )
  if (named >= 0) return named
  return firstWords(rows)
}

export function guessColumn({ heads }: List, pattern: RegExp, not: number[]) {
  const at = heads.findIndex(
    (head, i) => pattern.test(head) && !not.includes(i)
  )
  return at < 0 ? null : at
}

/** Names that are in the list more than once */
export function repeatedNames(list: List, column: number) {
  const seen = new Map<string, number>()
  for (const row of list.rows) {
    const name = row[column]?.toLowerCase()
    if (name) seen.set(name, (seen.get(name) ?? 0) + 1)
  }
  return list.rows
    .map(row => row[column])
    .filter((name, i, all) => {
      const key = name?.toLowerCase()
      return (
        key &&
        seen.get(key)! > 1 &&
        all.findIndex(other => other?.toLowerCase() === key) === i
      )
    })
}
