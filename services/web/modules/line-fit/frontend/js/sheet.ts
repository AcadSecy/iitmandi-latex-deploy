import {
  cleanNumber,
  guessRoles,
  MAX_COLUMNS,
  MAX_ROWS,
  readTable,
  Role,
  Table,
  TableProblem,
} from './table-reading'

/** What the grid shows: headings, cells as typed, and what each column is */
export type Sheet = Table & { roles: Role[] }

const EMPTY_ROWS = 6
const MIN_COLUMNS = 3

export const emptySheet = (): Sheet => ({
  heads: ['', '', ''],
  rows: Array.from({ length: EMPTY_ROWS }, () => ['', '', '']),
  roles: ['x', 'y', 'ey'],
})

const isEmptyRow = (cells: string[]) => cells.every(cell => cell.trim() === '')

export const isEmptySheet = ({ heads, rows }: Sheet) =>
  isEmptyRow(heads) && rows.every(isEmptyRow)

/** A table for the grid, with room to go on typing */
export function sheetOf(table: Table): Sheet {
  const width = Math.max(MIN_COLUMNS, table.heads.length)
  const fill = (cells: string[]) => [
    ...cells,
    ...Array<string>(width - cells.length).fill(''),
  ]
  const roles = guessRoles(table.heads)
  // the column that is added is for the errors
  while (roles.length < width) {
    roles.push(
      (['y', 'ey'] as const).find(role => !roles.includes(role)) ?? 'none'
    )
  }
  const rows = table.rows.map(fill)
  while (rows.length < EMPTY_ROWS) rows.push(fill([]))
  return { heads: fill(table.heads), rows, roles }
}

/** The sheet with one cell changed; row -1 holds the headings */
export function withCell(
  sheet: Sheet,
  row: number,
  column: number,
  text: string
): Sheet {
  const change = (cells: string[]) =>
    cells.map((old, i) => (i === column ? text : old))
  if (row === -1) return { ...sheet, heads: change(sheet.heads) }
  const rows = sheet.rows.map((cells, i) => (i === row ? change(cells) : cells))
  // a new row waits below the last one
  if (row === rows.length - 1 && text !== '' && rows.length < MAX_ROWS) {
    rows.push(sheet.heads.map(() => ''))
  }
  return { ...sheet, rows }
}

/** The sheet after a table was pasted at a cell */
export function withPasted(
  sheet: Sheet,
  text: string,
  row: number,
  column: number
): { sheet: Sheet } | { problem: TableProblem } {
  const result = readTable(text)
  if ('problem' in result) return result
  const { table } = result
  // a whole table at the start takes the place of the old one, but one row
  // of readings or headings does not
  if (
    isEmptySheet(sheet) ||
    (row <= 0 &&
      column === 0 &&
      table.heads.length > 1 &&
      table.rows.length > 1)
  ) {
    return { sheet: sheetOf(table) }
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
        table.heads.some(Boolean) ? table.heads : undefined
      ),
      rows: Array.from({ length: count }, (_, i) =>
        merged(sheet.rows[i] ?? [], table.rows[i - from])
      ),
      roles: Array.from(
        { length: width },
        (_, i) =>
          sheet.roles[i] ??
          (['y', 'ey'] as const).find(role => !sheet.roles.includes(role)) ??
          'none'
      ),
    },
  }
}

/** The sheet for a selected text, if that is a table of numbers */
export function sheetOfSelection(text: string): Sheet | null {
  if (!/\d/.test(text) || /[\\{}]/.test(text)) return null
  const result = readTable(text)
  if ('problem' in result) return null
  const { table } = result
  const rows = table.rows.filter(
    cells => cells.filter(cell => cleanNumber(cell) !== null).length > 1
  )
  return rows.length > 1 && rows.length === table.rows.length
    ? sheetOf(table)
    : null
}

/** Readings of a spring, to try the tool with */
export const exampleSheet = (x: string, y: string, error: string): Sheet =>
  sheetOf({
    heads: [x, y, error],
    rows: [
      ['0.020', '0.52', '0.05'],
      ['0.041', '0.98', '0.05'],
      ['0.059', '1.55', '0.05'],
      ['0.082', '2.01', '0.05'],
      ['0.099', '2.53', '0.08'],
      ['0.121', '2.96', '0.08'],
      ['0.140', '3.55', '0.08'],
    ],
  })
