import { groupAt } from './latex-tokens'
import { PageSize, toPoints } from './page-size'
import { Table } from './read-table'
import { longestWord, Look, textWidth } from './text-width'

export const SIZE_NAMES = [
  'tiny',
  'scriptsize',
  'footnotesize',
  'small',
  'normalsize',
  'large',
  'Large',
  'LARGE',
  'huge',
  'Huge',
]
// The sizes that the names stand for when the normal size is 10, 11 or 12 pt
const SIZES: Record<number, number[]> = {
  10: [5, 7, 8, 9, 10, 12, 14.4, 17.3, 20.7, 24.9],
  11: [6, 8, 9, 10, 10.95, 12, 14.4, 17.3, 20.7, 24.9],
  12: [6, 8, 10, 10.95, 12, 14.4, 17.3, 20.7, 24.9, 24.9],
}

/** The size in points of a name such as small, on this page */
export function sizeOf(name: string, page: PageSize) {
  const base = page.fontSize < 10.5 ? 10 : page.fontSize < 11.5 ? 11 : 12
  return (
    SIZES[base][SIZE_NAMES.indexOf(name)] *
    (page.fontSize < 9.5 || page.fontSize > 12.5 ? page.fontSize / base : 1)
  )
}

// Small type is a little wider than large type made smaller
const widening = (size: number) =>
  size >= 11.5
    ? 0.98
    : size >= 9.8
      ? 1
      : size >= 8.5
        ? 1.03
        : size >= 7.5
          ? 1.063
          : size >= 6.5
            ? 1.14
            : 1.25

/** A cell with what is needed to tell how wide it is */
export type MeasuredCell = {
  column: number
  span: number
  /** In parts of the size of the type */
  width: number
  longestWord: number
  text: string
}
export type MeasuredTable = {
  rows: MeasuredCell[][]
  /** Whether lines are between rows, as with \hline or booktabs */
  ruled: number
}

/** The text of a cell without \multicolumn or \multirow around it */
export function cellText(text: string) {
  let inner = text.trim()
  let rows = 1
  for (let i = 0; i < 3; i++) {
    const match =
      /^\\(multicolumn|multirow)(?![a-zA-Z])\*?\s*(?:\[[^\]]*\]\s*)?/.exec(
        inner
      )
    if (!match) break
    const first = groupAt(inner, match[0].length)
    const middle =
      first && /^\s*(?:\[[^\]]*\]\s*)?/.exec(inner.slice(first.end))
    const second = first && groupAt(inner, first.end + middle![0].length)
    const shift =
      second && /^\s*(?:\[[^\]]*\]\s*)?/.exec(inner.slice(second.end))
    const third = second && groupAt(inner, second.end + shift![0].length)
    if (!third) break
    if (match[1] === 'multirow') {
      rows = Number(inner.slice(first.inside.from, first.inside.to)) || 1
    }
    inner = inner.slice(third.inside.from, third.inside.to).trim()
  }
  return { text: inner, rows: Math.max(1, Math.abs(rows)) }
}

const lookOf = (before: string): Look => ({
  bold: /\\(?:bfseries|bf)(?![a-zA-Z])/.test(before),
  math: before.includes('$'),
})

/** Measures the cells once; the widths below are made from it */
export function measureCells(table: Table): MeasuredTable {
  const looks = table.columns.map(column => lookOf(column.before))
  const rows = table.rows.map(row => {
    const styled = /\\rowstyle\{[^}]*bfseries/.test(
      table.text.slice(row.from, row.from + 60)
    )
    return row.cells.map(cell => {
      const source = table.text.slice(cell.from, cell.to)
      const { text } = cellText(source)
      const look = cell.span > 1 ? {} : { ...looks[cell.column] }
      if (styled) look.bold = true
      return {
        column: cell.column,
        span: cell.span,
        width: textWidth(text, look),
        longestWord: longestWord(text, look),
        text,
      }
    })
  })
  const ruled =
    table.rows.reduce((sum, row) => sum + row.rules.length, 0) +
    table.tail.rules.length
  return { rows, ruled }
}

/** Columns whose width is given in points instead of by their contents */
export type FixedWidths = Map<number, number>

export type Layout = {
  /** In points, without the space beside the columns */
  columns: number[]
  /** The space beside the columns and what stands between them */
  extra: number
  width: number
  rows: number[]
  height: number
}

export type LayoutOptions = {
  /** In points */
  size: number
  columnSpace: number
  page: PageSize
  line: number
  fixed?: FixedWidths
}

const SPACE_ON_TOP: Record<string, number> = {
  toprule: 4.8,
  midrule: 5.5,
  bottomrule: 4.8,
  cmidrule: 2.5,
  addlinespace: 5,
  hline: 0.4,
}

/** How wide and high a table gets */
export function layOut(
  table: Table,
  cells: MeasuredTable,
  { size, columnSpace, page, line, fixed }: LayoutOptions
): Layout {
  const em = size * widening(size) * page.letters
  const given = table.columns.map((column, index) => {
    const own = fixed?.get(index)
    if (own !== undefined) return own
    return column.width === null
      ? null
      : (toPoints(column.width, line, size) ?? 80)
  })
  const columns = given.map(width => width ?? 0)
  for (const row of cells.rows) {
    for (const cell of row) {
      if (cell.span === 1 && given[cell.column] === null) {
        columns[cell.column] = Math.max(columns[cell.column], cell.width * em)
      }
    }
  }
  table.columns.forEach((column, index) => {
    if (given[index] !== null) return
    columns[index] += textWidth(column.after) * em
    // a column of siunitx keeps room for more digits
    if (column.type === 'S') columns[index] = Math.max(columns[index], 2.6 * em)
  })
  // what is between the columns
  const beside = table.gaps.map(
    (gap, index) =>
      gap.bars * 0.4 +
      Math.max(0, gap.bars - 1) * 2 +
      (gap.text ? textWidth(gap.text) * em : 0) +
      (gap.noSpace
        ? 0
        : index === 0 || index === table.columns.length
          ? columnSpace
          : 2 * columnSpace)
  )
  for (const row of cells.rows) {
    for (const { column, span, width } of row) {
      if (span === 1) continue
      const last = column + span - 1
      let room = 0
      for (let i = column; i <= last; i++) {
        room += columns[i] + (i > column ? beside[i] : 0)
      }
      if (width * em > room && given[last] === null) {
        columns[last] += width * em - room
      }
    }
  }
  const stretch = Number(
    /\\arraystretch\}?\s*\{\s*([\d.]+)\s*\}/.exec(table.text)?.[1] ?? 1
  )
  const lineHeight = page.lineHeight * (size / page.fontSize) * 1.02
  const rows = cells.rows.map((row, index) => {
    let lines = 1
    for (const cell of row) {
      if (cell.span === 1 && given[cell.column] !== null) {
        const room = Math.max(columns[cell.column], 10)
        lines = Math.max(lines, Math.ceil((cell.width * em * 1.06) / room))
      }
      const broken = /\\(?:makecell|shortstack|thead)(?![a-zA-Z])/.test(
        cell.text
      )
        ? cell.text.split('\\\\').length
        : 1
      lines = Math.max(lines, broken)
    }
    const rules = table.rows[index].rules.reduce(
      (sum, { name }) => sum + (SPACE_ON_TOP[name] ?? 1),
      0
    )
    return (
      rules +
      lineHeight * (stretch > 0 ? stretch : 1) +
      (lines - 1) * lineHeight
    )
  })
  const extra = beside.reduce((sum, space) => sum + space, 0)
  return {
    columns,
    extra,
    width: columns.reduce((sum, width) => sum + width, 0) + extra,
    rows,
    height: rows.reduce((sum, height) => sum + height, 0) + 6,
  }
}
