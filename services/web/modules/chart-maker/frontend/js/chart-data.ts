// The small table of the dialog, and what each kind of chart takes from it

import {
  cleanNumber,
  Commas,
  MAX_COLUMNS,
  MAX_ROWS as ROWS_AT_ONCE,
  readTable,
  Table,
  TableProblem,
  usualCommas,
} from '../../../line-fit/frontend/js/table-reading'

export type Sheet = Table

/** Enough for the readings of a class; more would make TeX slow */
export const MAX_ROWS = 2000
const EMPTY_ROWS = 6
const MIN_COLUMNS = 3

const blank = (width: number) => Array<string>(width).fill('')
const isBlank = (cells: string[]) => cells.every(cell => cell.trim() === '')

export const emptySheet = (): Sheet => ({
  heads: blank(MIN_COLUMNS),
  rows: Array.from({ length: EMPTY_ROWS }, () => blank(MIN_COLUMNS)),
})

export const isEmptySheet = ({ heads, rows }: Sheet) =>
  isBlank(heads) && rows.every(isBlank)

/** A table with room to go on typing */
export function roomy({ heads, rows }: Table): Sheet {
  const width = Math.max(MIN_COLUMNS, heads.length)
  const fill = (cells: string[]) => [...cells, ...blank(width - cells.length)]
  const filled = rows.map(fill)
  while (filled.length < EMPTY_ROWS) filled.push(blank(width))
  return { heads: fill(heads), rows: filled }
}

const isNumber = (cell: string) => cleanNumber(cell) !== null
const isYear = (cell: string) => /^(?:1[89]|20)\d\d(?:[-–]\d\d)?$/.test(cell)

/** Years as headings look like numbers, but not like the numbers below them */
function withYearHeads({ heads, rows }: Table): Table {
  const [first, ...rest] = rows
  if (
    !isBlank(heads) ||
    !first ||
    rest.length === 0 ||
    isNumber(first[0]) ||
    first.length < 2 ||
    !first.slice(1).every(cell => isYear(cell) || cell === '') ||
    first.slice(1).every(cell => cell === '') ||
    rest.every(row => row.slice(1).every(cell => isYear(cell) || cell === ''))
  ) {
    return { heads, rows }
  }
  return { heads: first, rows: rest }
}

/** The table in a text. A long one is read in parts of some hundred lines. */
export function readSheet(
  text: string
): { table: Table } | { problem: TableProblem } {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\s+$/, '').split('\n')
  if (lines.length <= ROWS_AT_ONCE) {
    const result = readTable(text)
    return 'problem' in result ? result : { table: withYearHeads(result.table) }
  }
  if (lines.length > MAX_ROWS + 10) {
    return { problem: { kind: 'rows', count: lines.length } }
  }
  let whole: Table | null = null
  for (let i = 0; i < lines.length; i += ROWS_AT_ONCE) {
    const result = readTable(lines.slice(i, i + ROWS_AT_ONCE).join('\n'))
    if ('problem' in result) {
      if (result.problem.kind === 'empty') continue
      return { problem: { kind: 'rows', count: lines.length } }
    }
    const { heads, rows } = result.table
    if (!whole) whole = withYearHeads(result.table)
    else {
      if (!isBlank(heads)) whole.rows.push(heads)
      whole.rows.push(...rows)
    }
  }
  if (!whole) return { problem: { kind: 'empty' } }
  if (whole.rows.length > MAX_ROWS) {
    return { problem: { kind: 'rows', count: whole.rows.length } }
  }
  const width = whole.heads.length
  return {
    table: {
      heads: whole.heads,
      rows: whole.rows.map(row =>
        Array.from({ length: width }, (_, i) => row[i] ?? '')
      ),
    },
  }
}

/** The sheet with one cell changed; row -1 holds the headings */
export function withCell(
  { heads, rows }: Sheet,
  row: number,
  column: number,
  text: string
): Sheet {
  const change = (cells: string[]) =>
    cells.map((old, i) => (i === column ? text : old))
  if (row === -1) return { heads: change(heads), rows }
  const changed = rows.map((cells, i) => (i === row ? change(cells) : cells))
  // a new row waits below the last one
  if (row === rows.length - 1 && text !== '' && rows.length < MAX_ROWS) {
    changed.push(blank(heads.length))
  }
  return { heads, rows: changed }
}

/** The sheet after a table was pasted at a cell */
export function withPasted(
  sheet: Sheet,
  text: string,
  row: number,
  column: number
): { sheet: Sheet } | { problem: TableProblem } {
  const result = readSheet(text)
  if ('problem' in result) return result
  const { table } = result
  if (
    isEmptySheet(sheet) ||
    (row <= 0 &&
      column === 0 &&
      (table.heads.length > 1 || sheet.heads.slice(1).every(h => h === '')) &&
      table.rows.length > 1)
  ) {
    return { sheet: roomy(table) }
  }
  const from = Math.max(0, row)
  const count = Math.max(sheet.rows.length, from + table.rows.length)
  if (count > MAX_ROWS) return { problem: { kind: 'rows', count } }
  const width = Math.min(
    MAX_COLUMNS,
    Math.max(sheet.heads.length, column + table.heads.length)
  )
  const merged = (cells: string[], pasted: string[] | undefined) =>
    Array.from(
      { length: width },
      (_, i) => pasted?.[i - column] ?? cells[i] ?? ''
    )
  return {
    sheet: {
      heads: merged(
        sheet.heads,
        isBlank(table.heads) ? undefined : table.heads
      ),
      rows: Array.from({ length: count }, (_, i) =>
        merged(sheet.rows[i] ?? [], table.rows[i - from])
      ),
    },
  }
}

export const withRow = ({ heads, rows }: Sheet): Sheet => ({
  heads,
  rows: [...rows, blank(heads.length)],
})

export const withColumn = ({ heads, rows }: Sheet): Sheet => ({
  heads: [...heads, ''],
  rows: rows.map(cells => [...cells, '']),
})

/** The sheet for a selected text, if that is a table with numbers */
export function sheetOfSelection(text: string): Sheet | null {
  if (!/\d/.test(text) || /[\\{}]/.test(text) || !/\n/.test(text.trim())) {
    return null
  }
  const result = readSheet(text)
  if ('problem' in result) return null
  const { rows } = result.table
  return rows.length > 1 &&
    rows.every(cells => cells.some(isNumber)) &&
    rows.some(cells => cells.filter(Boolean).length > 1)
    ? roomy(result.table)
    : null
}

export type BadCell = { row: number; column: number; text: string }

/** What 1,234 means in this sheet, unless it was chosen */
export const commasOf = (sheet: Sheet, chosen: Commas | null) =>
  chosen ?? usualCommas(sheet.rows.flat())

/** The places of the columns that have something in them */
export const filledColumns = (sheet: Sheet) =>
  sheet.heads.flatMap((_, i) =>
    sheet.rows.some(row => row[i].trim() !== '') ? [i] : []
  )

function numberIn(
  sheet: Sheet,
  row: number,
  column: number,
  commas: Commas,
  bad: BadCell[]
) {
  const text = sheet.rows[row][column].trim()
  if (text === '') return null
  // 45 % in a cell is the number 45
  const number = cleanNumber(text.replace(/\s*%$/, ''), commas)
  if (number === null) bad.push({ row, column, text })
  return number
}

export type Series = {
  name: string
  /** Numbers as they were typed; null for an empty cell */
  values: (string | null)[]
}
export type NamedData = { names: string[]; series: Series[]; bad: BadCell[] }

/** Names in the first column, numbers in the others */
export function namedData(sheet: Sheet, commas: Commas): NamedData {
  const columns = filledColumns(sheet).filter(column => column > 0)
  const bad: BadCell[] = []
  const read = sheet.rows.map((_, row) =>
    columns.map(column => numberIn(sheet, row, column, commas, bad))
  )
  const rows = read.flatMap((numbers, row) =>
    numbers.some(number => number !== null) ? [row] : []
  )
  return {
    names: rows.map(row => sheet.rows[row][0].trim().replace(/\s+/g, ' ')),
    series: columns
      .map((column, i) => ({
        name: sheet.heads[column].trim(),
        values: rows.map(row => read[row][i]),
      }))
      .filter(({ values }) => values.some(value => value !== null)),
    bad,
  }
}

/** Whether a column has more numbers than words */
const isOfNumbers = (sheet: Sheet, column: number, commas: Commas) => {
  const cells = sheet.rows
    .map(row => row[column].trim())
    .filter(cell => cell !== '')
  const count = cells.filter(
    cell => cleanNumber(cell.replace(/\s*%$/, ''), commas) !== null
  ).length
  return count > 0 && count * 2 >= cells.length
}

export const numberColumns = (sheet: Sheet, commas: Commas) =>
  filledColumns(sheet).filter(column => isOfNumbers(sheet, column, commas))

/** The readings in one column */
export function readingsIn(sheet: Sheet, column: number, commas: Commas) {
  const bad: BadCell[] = []
  const values = sheet.rows.flatMap((_, row) => {
    const number = numberIn(sheet, row, column, commas, bad)
    return number === null ? [] : [number]
  })
  return { values, bad }
}

export type Group = { name: string; values: string[] }

/**
 * The groups of a box plot: one in each column, or the names of the groups in
 * the first column and the readings in the second
 */
export function groupsIn(sheet: Sheet, commas: Commas) {
  const columns = filledColumns(sheet)
  const numbers = columns.filter(column => isOfNumbers(sheet, column, commas))
  const [first] = columns
  const bad: BadCell[] = []
  if (numbers.length === 1 && first < numbers[0]) {
    const groups = new Map<string, string[]>()
    for (const row of sheet.rows.keys()) {
      const number = numberIn(sheet, row, numbers[0], commas, bad)
      if (number === null) continue
      const name = sheet.rows[row][first].trim()
      groups.set(name, [...(groups.get(name) ?? []), number])
    }
    return {
      groups: [...groups].map(([name, values]): Group => ({ name, values })),
      /** The heading above the names and the one above the readings */
      heads: [sheet.heads[first].trim(), sheet.heads[numbers[0]].trim()],
      bad,
    }
  }
  return {
    groups: numbers.map((column): Group => {
      const read = readingsIn(sheet, column, commas)
      bad.push(...read.bad)
      return { name: sheet.heads[column].trim(), values: read.values }
    }),
    heads: ['', ''],
    bad,
  }
}

/** The points of a curve, from two columns */
export function pointsIn(sheet: Sheet, x: number, y: number, commas: Commas) {
  const bad: BadCell[] = []
  const points = sheet.rows.flatMap((_, row): [string, string][] => {
    const px = numberIn(sheet, row, x, commas, bad)
    const py = numberIn(sheet, row, y, commas, bad)
    return px !== null && py !== null ? [[px, py]] : []
  })
  return { points, bad }
}

/** A, B, C ... for the columns */
export const columnLetter = (column: number) => String.fromCharCode(65 + column)
