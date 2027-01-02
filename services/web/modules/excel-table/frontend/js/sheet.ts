// A sheet as the dialog shows it, whatever kind of file it came from

export type Kind = 'number' | 'date' | 'text'
export type Align = 'left' | 'center' | 'right'

/** A piece of the text of a cell with a look of its own */
export type Part = {
  text: string
  bold?: boolean
  italic?: boolean
  shift?: 'up' | 'down'
}

export type Cell = {
  /** As the spreadsheet shows it */
  text: string
  kind: Kind
  bold?: boolean
  italic?: boolean
  align?: Align
  /** Only when not all of the text looks the same */
  parts?: Part[]
  /** A date in the order that the computer of the reader decides */
  systemDate?: number
}

/** Places count from 0, and the last ones belong to it */
export type Range = { top: number; left: number; bottom: number; right: number }

export type Sheet = {
  name: string
  /** Rows of different length; an empty cell is undefined */
  rows: (Cell | undefined)[][]
  rowCount: number
  columnCount: number
  merges: Range[]
  /** How many hidden rows and columns were left out */
  hidden: number
  /** Whether the file has more rows or columns than are shown */
  isCut: boolean
  /** Formulas without a saved value */
  emptyFormulas: number
  /** Whether dates were counted from 1904 */
  from1904?: boolean
}

export type Book = {
  names: string[]
  read: (index: number) => Promise<Sheet>
}

export type Problem =
  | 'old_excel'
  | 'locked'
  | 'unknown_kind'
  | 'damaged'
  | 'too_large'
  | 'no_sheets'
  | 'old_browser'

export class FileProblem extends Error {
  constructor(readonly problem: Problem) {
    super(problem)
  }
}

/** What is shown of a large sheet; a table in a report is far smaller */
export const MAX_ROWS = 2000
export const MAX_COLUMNS = 100

/** Takes out hidden rows and columns and counts what is left */
export function finishedSheet(
  name: string,
  rows: (Cell | undefined)[][],
  merges: Range[],
  hiddenRows: Set<number>,
  hiddenColumns: Set<number>,
  more: Pick<Sheet, 'isCut' | 'emptyFormulas' | 'from1904'>
): Sheet {
  const isFilled = (cell: Cell | undefined) => Boolean(cell && cell.text !== '')
  let rowCount = 0
  let columnCount = 0
  for (let row = 0; row < rows.length; row++) {
    const cells = rows[row] ?? []
    for (let column = cells.length - 1; column >= 0; column--) {
      if (!isFilled(cells[column])) continue
      rowCount = row + 1
      columnCount = Math.max(columnCount, column + 1)
      break
    }
  }
  // a merged cell counts with all of its places
  for (const { top, left, bottom, right } of merges) {
    if (!isFilled(rows[top]?.[left])) continue
    rowCount = Math.max(rowCount, Math.min(bottom + 1, MAX_ROWS))
    columnCount = Math.max(columnCount, Math.min(right + 1, MAX_COLUMNS))
  }
  const shownBefore = (count: number, hidden: Set<number>) => {
    const places: number[] = []
    let shown = 0
    for (let i = 0; i <= count; i++) {
      places.push(shown)
      if (!hidden.has(i)) shown++
    }
    return places
  }
  const newRow = shownBefore(rowCount, hiddenRows)
  const newColumn = shownBefore(columnCount, hiddenColumns)
  const kept = Array.from({ length: rowCount }, (_, i) => i).filter(
    row => !hiddenRows.has(row)
  )
  const keptColumns = Array.from({ length: columnCount }, (_, i) => i).filter(
    column => !hiddenColumns.has(column)
  )
  const shownRows = kept.map(row =>
    keptColumns.map(column => rows[row]?.[column])
  )
  const shownMerges: Range[] = []
  // no program saves merged cells that overlap; a file made to do harm could
  // have so many that the page stands still
  const taken = new Uint8Array(kept.length * keptColumns.length)
  let steps = 4 * taken.length
  const isFree = ({ top, left, bottom, right }: Range) => {
    for (let row = top; row <= bottom; row++) {
      for (let column = left; column <= right; column++) {
        if (steps-- <= 0 || taken[row * keptColumns.length + column]) {
          return false
        }
      }
    }
    return true
  }
  for (const { top, left, bottom, right } of merges) {
    if (top >= rowCount || left >= columnCount) continue
    const moved = {
      top: newRow[top],
      left: newColumn[left],
      bottom: newRow[Math.min(bottom + 1, rowCount)] - 1,
      right: newColumn[Math.min(right + 1, columnCount)] - 1,
    }
    if (moved.bottom < moved.top || moved.right < moved.left) continue
    if (!isFree(moved)) continue
    for (let row = moved.top; row <= moved.bottom; row++) {
      const from = row * keptColumns.length
      taken.fill(1, from + moved.left, from + moved.right + 1)
    }
    // the text of a merged cell whose first row or column is hidden
    shownRows[moved.top][moved.left] = rows[top]?.[left]
    for (let row = moved.top; row <= moved.bottom; row++) {
      for (let column = moved.left; column <= moved.right; column++) {
        if (row !== moved.top || column !== moved.left) {
          shownRows[row][column] = undefined
        }
      }
    }
    if (moved.bottom > moved.top || moved.right > moved.left) {
      shownMerges.push(moved)
    }
  }
  return {
    name,
    rows: shownRows,
    rowCount: kept.length,
    columnCount: keptColumns.length,
    merges: shownMerges,
    hidden: rowCount - kept.length + (columnCount - keptColumns.length),
    ...more,
  }
}

/** A, B ... Z, AA */
export function columnName(column: number): string {
  const before = Math.floor(column / 26)
  return (
    (before > 0 ? columnName(before - 1) : '') +
    String.fromCharCode(65 + (column % 26))
  )
}

/** The place in a name such as C7 or $C$7 */
export function placeOf(name: string) {
  const match = /^\$?([A-Z]{1,3})\$?(\d{1,7})$/i.exec(name.trim())
  if (!match) return null
  let column = 0
  for (const letter of match[1].toUpperCase()) {
    column = column * 26 + letter.charCodeAt(0) - 64
  }
  const row = Number(match[2])
  return row > 0 ? { row: row - 1, column: column - 1 } : null
}

export const rangeName = ({ top, left, bottom, right }: Range) => {
  const from = `${columnName(left)}${top + 1}`
  const to = `${columnName(right)}${bottom + 1}`
  return from === to ? from : `${from}:${to}`
}

/** The range in a text such as B2:E9 */
export function readRange(text: string): Range | null {
  const [from, to = from, ...rest] = text.split(/:|\.\.|\s*-\s*/).map(placeOf)
  if (!from || !to || rest.length > 0) return null
  return {
    top: Math.min(from.row, to.row),
    left: Math.min(from.column, to.column),
    bottom: Math.max(from.row, to.row),
    right: Math.max(from.column, to.column),
  }
}

/** The range that holds these merged cells whole */
export function withWholeMerges(range: Range, merges: Range[]): Range {
  let result = range
  for (let changed = true; changed; ) {
    changed = false
    for (const merge of merges) {
      if (
        merge.top > result.bottom ||
        merge.bottom < result.top ||
        merge.left > result.right ||
        merge.right < result.left
      ) {
        continue
      }
      const grown = {
        top: Math.min(result.top, merge.top),
        left: Math.min(result.left, merge.left),
        bottom: Math.max(result.bottom, merge.bottom),
        right: Math.max(result.right, merge.right),
      }
      if (rangeName(grown) !== rangeName(result)) {
        result = grown
        changed = true
      }
    }
  }
  return result
}

/** From the first to the last cell with something in it */
export function filledRange({ rows, rowCount, columnCount }: Sheet): Range {
  let top = rowCount
  let left = columnCount
  for (const [row, cells] of rows.entries()) {
    const first = cells.findIndex(cell => cell && cell.text !== '')
    if (first === -1) continue
    top = Math.min(top, row)
    left = Math.min(left, first)
  }
  return {
    top: Math.min(top, Math.max(0, rowCount - 1)),
    left: Math.min(left, Math.max(0, columnCount - 1)),
    bottom: Math.max(0, rowCount - 1),
    right: Math.max(0, columnCount - 1),
  }
}
