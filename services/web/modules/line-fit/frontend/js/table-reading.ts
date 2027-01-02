// Reads the readings out of text: cells copied from a spreadsheet, a CSV file
// or numbers in columns.

/** Enough for a lab report; each one becomes a line of the document */
export const MAX_ROWS = 500
export const MAX_COLUMNS = 12

export type Table = { heads: string[]; rows: string[][] }
export type TableProblem = { kind: 'empty' } | { kind: 'rows'; count: number }

const SPACES = /[\u00a0\u2000-\u200b\u202f\u205f\u3000\ufeff]/g
const SUPERSCRIPTS = '⁰¹²³⁴⁵⁶⁷⁸⁹'

/** 1,234,567.8 and 1.234.567,8 and the Indian 12,34,567 */
const GROUPED =
  /^[+-]?\d{1,3}(?:(?:,\d{2,3})*,\d{3}(?:\.\d*)?|(?:\.\d{3})+(?:,\d*)?)(?:e[+-]?\d+)?$/i

/** What a comma between three digits means: 1,234 */
export type Commas = 'decimal' | 'thousands'

const plainCell = (cell: string) =>
  cell
    .replace(SPACES, ' ')
    .trim()
    .replace(/[−–]/g, '-')
    // 1 234 567
    .replace(/(\d) (?=\d{3}(?!\d))/g, '$1')

function scientificCell(cell: string) {
  const text = plainCell(cell)
  const power =
    /^(?:(.+?)\s*[x×*·]\s*|([+-]?))10\s*(?:\^\s*\{?\s*([+-]?\d+)\s*\}?|([⁻⁺]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+))$/i.exec(
      text
    )
  if (!power) return text
  const exponent =
    power[3] ??
    power[4]
      .replace('⁻', '-')
      .replace('⁺', '')
      .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, d => String(SUPERSCRIPTS.indexOf(d)))
  return `${power[1] ?? `${power[2] ?? ''}1`}e${exponent}`
}

/**
 * The number in a cell as LaTeX and JavaScript both read it, with the digits
 * as they were typed; null when it is no number.
 */
export function cleanNumber(cell: string, commas: Commas = 'decimal') {
  let text = scientificCell(cell)
  // the end of a list, and not a decimal number
  if (text.endsWith(',')) return null
  // slips such as 0..5, 1.2.3 and 1.5,3
  if ((text.match(/[.,]/g) ?? []).length > 1 && !GROUPED.test(text)) return null
  const comma = text.lastIndexOf(',')
  const dot = text.lastIndexOf('.')
  if (comma !== -1 && dot !== -1) {
    // the last of the two is the decimal sign
    text =
      comma > dot
        ? text.replace(/\./g, '').replace(',', '.')
        : text.replace(/,/g, '')
  } else if (comma !== -1) {
    const isGrouped =
      text.indexOf(',') !== comma ||
      (commas === 'thousands' &&
        /^[+-]?\d{1,3},\d{3}(?:e[+-]?\d+)?$/i.test(text))
    text = text.replace(/,/g, isGrouped ? '' : '.')
  } else if (text.indexOf('.') !== dot) {
    text = text.replace(/\./g, '')
  }
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return null
  const value = Number(text)
  // beyond what numbers of a computer can hold
  if (!Number.isFinite(value)) return null
  if (value === 0 && /[1-9]/.test(text.split(/e/i)[0])) return null
  return text
    .replace(/^\+/, '')
    .replace(/^(-?)\./, '$10.')
    .replace(/\.(?=e|$)/i, '')
    .replace('E', 'e')
    .replace('e+', 'e')
}

const isNumber = (cell: string) => cleanNumber(cell) !== null

/** Whether all that the cells tell is 1,234, which can mean two things */
export function commasAreUnclear(cells: string[]) {
  const plain = cells.map(plainCell).filter(cell => /\d/.test(cell))
  const grouped = plain.filter(cell => {
    if (!/^[+-]?[1-9]\d{0,2},\d{3}(?!\d)/.test(cell)) return false
    const decimal = cleanNumber(cell)
    const thousands = cleanNumber(cell, 'thousands')
    return decimal !== null && thousands !== null && decimal !== thousands
  })
  return (
    grouped.length > 0 &&
    !plain.some(
      cell => cell.includes(',') && !grouped.includes(cell) && isNumber(cell)
    )
  )
}

/** With a point as decimal sign or grouped thousands somewhere, commas group thousands */
export const usualCommas = (cells: string[]): Commas =>
  cells.some(cell => {
    const text = scientificCell(cell)
    const comma = text.lastIndexOf(',')
    const dot = text.lastIndexOf('.')
    const looksGrouped =
      /^[+-]?\d*\.\d+(?:e[+-]?\d+)?$/i.test(text) ||
      (comma !== -1 &&
        GROUPED.test(text) &&
        (dot > comma || text.indexOf(',') !== comma))
    return looksGrouped && cleanNumber(text, 'thousands') !== null
  })
    ? 'thousands'
    : 'decimal'

/** Splits a text into lines and cells; quotes hold separators and line ends */
function splitCells(text: string, separator: string): string[][] {
  const rows: string[][] = [[]]
  let cell = ''
  let isQuoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (isQuoted) {
      if (ch !== '"') cell += ch
      else if (text[i + 1] === '"') cell += text[i++]
      else isQuoted = false
    } else if (ch === '"' && cell.trim() === '') {
      cell = ''
      isQuoted = true
    } else if (ch === separator || ch === '\n') {
      rows[rows.length - 1].push(cell)
      cell = ''
      if (ch === '\n') rows.push([])
    } else {
      cell += ch
    }
  }
  rows[rows.length - 1].push(cell)
  return rows
}

const bySpaces = (line: string) => line.trim().split(/\s+/)

function splitTable(text: string): string[][] {
  const lines = text.split('\n')
  if (text.includes('\t')) return splitCells(text, '\t')
  if (text.includes(';')) return splitCells(text, ';')
  const inColumns = lines.filter(line => {
    const cells = bySpaces(line)
    return cells.length > 1 && cells.every(isNumber)
  })
  // "1,5 2,3" has decimal commas, "1, 5" and "1,5" separate two numbers
  if (text.includes(',') && inColumns.length < lines.length / 2) {
    return splitCells(text, ',')
  }
  const width = inColumns.length ? bySpaces(inColumns[0]).length : 1
  return lines.map(line => {
    const cells = bySpaces(line)
    if (cells.every(isNumber)) return cells
    // headings of more than one word have wider gaps between them
    const wide = line.trim().split(/\s{2,}/)
    return wide.length === width
      ? wide
      : cells.length === width
        ? cells
        : [line.trim()]
  })
}

const filled = (row: string[]) => row.filter(cell => cell !== '')

/** The table in a text, with its headings found */
export function readTable(
  source: string
): { table: Table } | { problem: TableProblem } {
  const text = source
    .replace(/^\ufeff/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/^sep=.\n/i, '')
    .replace(/^[ \t]*[#%].*\n?/gm, '')
    .replace(/^\n+|\s+$/g, '')
  if (text === '') return { problem: { kind: 'empty' } }
  const rows = splitTable(text)
    .map(row =>
      row.map(cell => cell.replace(/\s+/g, ' ').replace(SPACES, ' ').trim())
    )
    .filter(row => filled(row).length > 0)
  const isData = (row: string[]) => {
    const cells = filled(row)
    const count = cells.filter(isNumber).length
    return count > 0 && count >= cells.length / 2
  }
  const first = Math.max(0, rows.findIndex(isData))
  const before = rows.slice(0, first)
  const dataRows =
    first === 0 && !isData(rows[0]) ? rows.slice(1) : rows.slice(first)
  if (dataRows.length > MAX_ROWS) {
    return { problem: { kind: 'rows', count: dataRows.length } }
  }
  const width = Math.min(
    MAX_COLUMNS,
    Math.max(
      ...(dataRows.length > 0 ? dataRows : rows).map(row => {
        let end = row.length
        while (end > 0 && row[end - 1] === '') end--
        return end
      })
    )
  )
  const fit = (row: string[]) =>
    Array.from({ length: width }, (_, i) => row[i] ?? '')
  let heads = fit([])
  const last =
    before[before.length - 1] ??
    (dataRows.length < rows.length ? rows[0] : undefined)
  if (last) {
    heads = fit(last)
    // a row of units below the names
    const names = before[before.length - 2]
    if (
      names &&
      filled(names).length > 1 &&
      filled(last).every(cell => cell.length <= 12) &&
      filled(names).length >= filled(last).length
    ) {
      heads = fit(names).map((name, i) => {
        const unit = heads[i].replace(/^[([](.*)[)\]]$/, '$1')
        return unit && name ? `${name} (${unit})` : name || unit
      })
    }
  }
  return { table: { heads, rows: dataRows.map(fit) } }
}

export type Role = 'x' | 'y' | 'ex' | 'ey' | 'none'

const ERROR_WORD =
  /\b(?:err(?:ors?)?|uncertaint(?:y|ies)|unc|std|stdev|sd|sigma|delta)\b|[σΔδ±]|\+\/-|^[du][_ (]?[a-z]{1,2}\)?(?:\s*[([/].*)?$/i

/** Which column is which, going by the headings */
export function guessRoles(heads: string[]): Role[] {
  const isError = heads.map((head, i) => i > 0 && ERROR_WORD.test(head))
  // a temperature difference ΔT can be the reading itself
  if (isError.filter(error => !error).length < 2) isError.fill(false)
  const roles: Role[] = heads.map(() => 'none')
  const y = isError.findIndex((error, i) => i > 0 && !error)
  roles[0] = 'x'
  if (y === -1) return roles
  roles[y] = 'y'
  const between = isError.findIndex((error, i) => error && i < y)
  if (between !== -1) roles[between] = 'ex'
  const after = heads.flatMap((_, i) => {
    const next = isError.findIndex((error, n) => n > y && !error)
    return isError[i] && i > y && (next === -1 || i < next) ? [i] : []
  })
  if (after.length > 1 && between === -1) {
    roles[after[0]] = 'ex'
    roles[after[1]] = 'ey'
  } else if (after.length > 0) {
    roles[after[0]] = 'ey'
  }
  return roles
}

export type CleanReading = {
  /** The place of the row in the table */
  row: number
  x: string
  y: string
  ex: string | null
  ey: string | null
}

export type BadCell = { row: number; column: number; text: string }

/** The readings that can be used, and the cells that hold no number */
export function readingsOf(
  rows: string[][],
  roles: Role[],
  commas: Commas
): { readings: CleanReading[]; bad: BadCell[]; incomplete: number[] } {
  const column = (role: Role) => roles.indexOf(role)
  const readings: CleanReading[] = []
  const bad: BadCell[] = []
  const incomplete: number[] = []
  for (const [row, cells] of rows.entries()) {
    const read = (role: Role) => {
      const at = column(role)
      const text = (at === -1 ? '' : (cells[at] ?? '')).trim()
      if (text === '') return null
      const isError = role === 'ex' || role === 'ey'
      const number = cleanNumber(
        isError ? text.replace(/^(?:±|\+\/-)\s*/, '') : text,
        commas
      )
      if (number === null || (isError && Number(number) < 0)) {
        bad.push({ row, column: at, text })
        return null
      }
      return number
    }
    const [x, y, ex, ey] = (['x', 'y', 'ex', 'ey'] as const).map(read)
    if (x !== null && y !== null) readings.push({ row, x, y, ex, ey })
    else if (
      [column('x'), column('y')].some(at => (cells[at] ?? '').trim() !== '')
    ) {
      incomplete.push(row)
    }
  }
  return { readings, bad, incomplete }
}
