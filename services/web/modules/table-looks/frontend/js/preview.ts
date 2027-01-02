import { groupAt, optionAt } from '../../../table-fit/frontend/js/latex-tokens'
import { cellText } from '../../../table-fit/frontend/js/measure-table'
import {
  previewPieces,
  Piece,
} from '../../../box-maker/frontend/js/preview-text'
import {
  alignOf,
  Align,
  Choices,
  lookOf,
  numberColumns,
  Reading,
  shownCell,
} from './looks'

export type PreviewCell = {
  pieces: Piece[]
  column: number
  span: number
  rows: number
  align: Align | 'j'
  bold: boolean
  /** Digits that are only room, so that the decimal points line up */
  room: [string, string] | null
}
export type PreviewRow = {
  cells: PreviewCell[]
  isHead: boolean
  /** Whether it has the colour of a stripe */
  isStripe: boolean
  /** A line above it, over all columns */
  line: boolean
}
export type Preview = { rows: PreviewRow[]; more: number; lastLine: boolean }

const LONGEST = 200

/** What the caption says, with its formulas */
export function captionPieces({ table }: Reading): Piece[] {
  const item = [...table.before, ...table.after].find(
    ({ kind }) => kind === 'caption'
  )
  if (!item) return []
  const code = table.text.slice(item.from, item.to)
  const name = /^\\caption(?:of\s*\{[^{}]*\})?\*?/.exec(code)?.[0].length ?? 0
  const text = groupAt(code, optionAt(code, name)?.end ?? name)
  return text
    ? previewPieces(
        code.slice(text.inside.from, text.inside.to).replaceAll('\\,', ' ')
      )
    : []
}

/** About how wide the table is, in em, so that it can be drawn to fit */
export function roughWidth({ rows }: Preview) {
  const widths: number[] = []
  for (const { cells } of rows) {
    for (const { column, span, pieces } of cells) {
      if (span > 1) continue
      const length = pieces.reduce(
        (sum, piece) =>
          sum +
          (piece.type === 'text'
            ? piece.text.length
            : piece.type === 'math'
              ? piece.tex.replace(/\\[a-zA-Z]+/g, 'x').length * 0.8
              : 1),
        0
      )
      widths[column] = Math.max(widths[column] ?? 0, Math.min(length, 34))
    }
  }
  return widths.reduce((sum, width) => sum + (width ?? 0) * 0.46 + 1.25, 2)
}

/** The first rows of the table in its new look, for a picture of it */
export function previewOf(
  reading: Reading,
  choices: Choices,
  most: number
): Preview {
  const { table } = reading
  const { rules, stripes } = lookOf(choices.look)
  const { headRows } = choices
  const formats = numberColumns(reading, headRows)
  const aligns = table.columns.map((column, index): Align | 'j' => {
    const align = alignOf(reading, choices, index)
    return /^[lcrS]$/.test(align) ? (align as Align) : 'j'
  })
  const shown = table.rows.slice(0, headRows + most)
  const inside = table.rows.slice(headRows + 1)
  const ruled = inside.filter(({ rules }) => rules.length > 0).length
  const isGrid = inside.length > 0 && ruled >= inside.length * 0.6
  const covered = new Set<string>()
  const rows = shown.map((row, index): PreviewRow => {
    const isHead = index < headRows
    const cells = row.cells.flatMap((cell): PreviewCell[] => {
      if (covered.has(`${index} ${cell.column}`)) return []
      const source = shownCell(table, row, cell)
      const { text, rows } = cellText(source)
      const height = Math.min(rows, shown.length - index)
      for (let i = 1; i < height; i++) {
        covered.add(`${index + i} ${cell.column}`)
      }
      const many = /^\\multicolumn\s*\{[^{}]*\}\s*\{[|:\s]*([lcr])/.exec(source)
      const align = many ? (many[1] as Align) : aligns[cell.column]
      const plain = text.replace(/^\{([^]*)\}$/, '$1')
      const format = formats[cell.column]
      const digits = /^-?(\d+)(?:\.(\d+))?$/.exec(plain)
      return [
        {
          pieces: previewPieces(plain.slice(0, LONGEST)),
          column: cell.column,
          span: cell.span,
          rows: height,
          align,
          bold: choices.bold && cell.column === 0 && !many,
          room:
            align === 'S' && !isHead && format && digits
              ? [
                  '0'.repeat(format.before - digits[1].length) +
                    (format.sign && !plain.startsWith('-') ? '−' : ''),
                  format.after === 0
                    ? ''
                    : (digits[2] ? '' : '.') +
                      '0'.repeat(format.after - (digits[2]?.length ?? 0)),
                ]
              : null,
        },
      ]
    })
    const has = row.rules.some(({ name }) => !/^(?:cline|cmidrule)$/.test(name))
    return {
      cells,
      isHead,
      isStripe: stripes && !isHead && (index - headRows) % 2 === 0,
      line:
        index > headRows &&
        has &&
        !isGrid &&
        (rules === 'booktabs' || rules === 'plain'),
    }
  })
  return {
    rows,
    more: table.rows.length - shown.length,
    lastLine: shown.length === table.rows.length,
  }
}
