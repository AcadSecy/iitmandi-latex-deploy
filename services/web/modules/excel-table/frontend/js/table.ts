// The chosen cells as a table for LaTeX. The preview and the code are both
// made from it.

import { escapeLatex } from '@/features/source-editor/utils/escape-latex'
import type { PreambleNeeds } from '../../../editor-toolbox/frontend/js/preamble-needs'
import { textWidth } from '../../../table-fit/frontend/js/text-width'
import type { Align, Cell, Part, Range, Sheet } from './sheet'
import { DateOrder, dateText } from './number-format'

export type Lines = 'booktabs' | 'all' | 'none'
export type TextSize = 'normal' | 'small' | 'footnotesize'

export type Options = {
  hasHead: boolean
  lines: Lines
  isLong: boolean
  size: TextSize
  dates: DateOrder
  caption: string
  label: string
}

/** One cell of the table, with the places that it goes over */
export type Placed = {
  column: number
  columns: number
  rows: number
  cell: Cell | null
  align: Align
  /** Whether a cell from a row above stands here */
  isCovered: boolean
  /** The LaTeX of its text, without bold */
  latex: string
  /** In centimetres, for a text over several columns that needs more lines */
  width?: number
  /** Its lines need more room than the rows that it goes over have */
  isTall?: boolean
}

export type Column = {
  align: Align
  /** In centimetres, for text that goes on in the next line; null for none */
  width: number | null
}

export type Table = {
  columns: Column[]
  rows: Placed[][]
  headRows: number
  /** Wider than the page, in parts of its width, or null when it fits */
  tooWide: number | null
}

const RUPEE = /₹\s*/g
const isHindi = (text: string) => /[\u0900-\u097f]/.test(text)

const one = (text: string) =>
  escapeLatex(text.replace(/\s*\n\s*/g, ' ').replace(/[\u00a0\u202f]/g, ' '))
    .replace(RUPEE, '\\rupee\\,')
    .replace(/…/g, '\\dots{}')

const partLatex = ({ text, bold, italic, shift }: Part, isAllBold: boolean) => {
  let latex = one(text)
  if (latex.trim() === '') return latex
  if (shift) {
    latex = `\\text${shift === 'up' ? 'super' : 'sub'}script{${latex}}`
  }
  if (italic) latex = `\\textit{${latex}}`
  return bold && !isAllBold ? `\\textbf{${latex}}` : latex
}

/** The text of a cell as LaTeX, without the bold of the whole cell */
export function cellLatex(cell: Cell) {
  const { text, kind, parts, italic, bold } = cell
  if (kind === 'number') {
    const power = /^([-−]?)([\d.,]+)E([+-])0*(\d+)$/.exec(text)
    if (power) {
      const [, sign, digits, direction, exponent] = power
      const ten = `10^{${direction === '-' ? '-' : ''}${exponent}}`
      return `$${sign && '-'}${digits.replace(/,/g, '{,}')} \\times ${ten}$`
    }
    // a minus is longer than a hyphen
    return one(text).replace(/^-(?=\D*\d)/, '$-$')
  }
  if (parts) {
    const pieces = parts.map(part => partLatex(part, Boolean(bold))).join('')
    return pieces.trim()
  }
  const latex = one(text.trim())
  return italic && latex ? `\\textit{${latex}}` : latex
}

const fullLatex = ({ cell, latex }: Placed) =>
  cell?.bold && latex ? `\\textbf{${latex}}` : latex

const POINTS = 28.4528
/** The space beside the text of a column and its line, in points */
const GAP = 12.5

/** The rows at the top that belong together as the head */
function headRowsOf(rows: Placed[][], hasHead: boolean) {
  if (!hasHead || rows.length < 2) return 0
  let count = 1
  for (let row = 0; row < count; row++) {
    for (const placed of rows[row]) count = Math.max(count, row + placed.rows)
  }
  // a name over several columns has their own names below it
  if (
    count === 1 &&
    rows[0].some(({ columns, cell }) => columns > 1 && cell) &&
    rows.length > 2 &&
    !(rows[0].length === 1) &&
    rows[1].every(({ cell }) => !cell || cell.kind === 'text')
  ) {
    count = 2
  }
  return count < rows.length ? count : 0
}

/** Whether the first row looks like names of the columns */
export function looksLikeHead({ rows }: Sheet, range: Range) {
  const cells = (row: number) =>
    (rows[row] ?? []).slice(range.left, range.right + 1)
  const first = cells(range.top).filter(Boolean) as Cell[]
  if (first.length === 0 || range.bottom === range.top) return false
  const isText = first.every(
    ({ kind, text }) => kind === 'text' || /^(?:19|20)\d\d$/.test(text)
  )
  return isText || first.every(({ bold }) => bold)
}

function columnAlign(cells: Cell[]): Align {
  if (cells.length === 0) return 'left'
  const count = (test: (cell: Cell) => boolean) => cells.filter(test).length
  for (const align of ['center', 'left', 'right'] as const) {
    if (count(cell => cell.align === align) * 2 > cells.length) return align
  }
  return count(({ kind }) => kind === 'number') * 2 >= cells.length
    ? 'right'
    : 'left'
}

export function makeTable(
  sheet: Sheet,
  range: Range,
  { hasHead, size, dates }: Pick<Options, 'hasHead' | 'size' | 'dates'>,
  /** The width of a line of the page, in points, and the size of its type */
  page: { columnWidth: number; fontSize: number }
): Table {
  const count = range.right - range.left + 1
  const shown = (cell: Cell | undefined): Cell | null =>
    !cell || cell.text === ''
      ? null
      : cell.systemDate !== undefined && dates !== 'day'
        ? { ...cell, text: dateText(cell.systemDate, dates, sheet.from1904) }
        : cell
  const merges = sheet.merges.filter(
    ({ top, left, bottom, right }) =>
      top <= range.bottom &&
      bottom >= range.top &&
      left <= range.right &&
      right >= range.left
  )
  const rows: Placed[][] = []
  for (let row = range.top; row <= range.bottom; row++) {
    const placed: Placed[] = []
    for (let column = range.left; column <= range.right; column++) {
      const merge = merges.find(
        ({ top, left, bottom, right }) =>
          row >= top && row <= bottom && column >= left && column <= right
      )
      const top = merge ? Math.max(merge.top, range.top) : row
      const right = merge ? Math.min(merge.right, range.right) : column
      const isCovered = merge !== undefined && row > top
      const cell = isCovered
        ? null
        : shown(
            merge
              ? sheet.rows[merge.top]?.[merge.left]
              : sheet.rows[row]?.[column]
          )
      placed.push({
        column: column - range.left,
        columns: right - column + 1,
        rows:
          merge && !isCovered
            ? Math.min(merge.bottom, range.bottom) - row + 1
            : 1,
        cell,
        isCovered,
        align: 'left',
        latex: cell ? cellLatex(cell) : '',
      })
      column = right
    }
    rows.push(placed)
  }

  const headRows = headRowsOf(rows, hasHead)
  const inColumn = (column: number) =>
    rows.flatMap((cells, row) =>
      cells
        .filter(
          placed =>
            placed.column === column && placed.columns === 1 && placed.cell
        )
        .map(placed => ({ placed, isHead: row < headRows }))
    )
  const scale =
    page.fontSize * { normal: 1, small: 0.9, footnotesize: 0.8 }[size]
  const natural: number[] = []
  const columns = Array.from({ length: count }, (_, column): Column => {
    const all = inColumn(column)
    const body = all.filter(({ isHead }) => !isHead)
    natural.push(
      Math.max(
        0,
        ...all.map(
          ({ placed }) =>
            textWidth(placed.latex, { bold: placed.cell?.bold }) * scale
        )
      )
    )
    return {
      align: columnAlign(
        (body.length > 0 ? body : all).map(({ placed }) => placed.cell!)
      ),
      width: null,
    }
  })
  for (const cells of rows) {
    for (const placed of cells) {
      const { cell, columns: over, column } = placed
      placed.align =
        cell?.align ?? (over > 1 ? 'center' : columns[column].align)
      if (over === 1) placed.align = columns[column].align
    }
  }

  // text that is too long for the page goes on in the next line
  const room = page.columnWidth - count * GAP
  const total = natural.reduce((sum, width) => sum + width, 0)
  let tooWide: number | null = null
  if (total > room) {
    const canBreak = natural.flatMap((width, column) =>
      width > 7 * scale &&
      columns[column].align === 'left' &&
      inColumn(column).some(({ placed }) => /\S\s+\S/.test(placed.cell!.text))
        ? [column]
        : []
    )
    const fixed = natural.reduce(
      (sum, width, column) => (canBreak.includes(column) ? sum : sum + width),
      0
    )
    // the short ones keep their width, and the long ones share the rest
    let left = room - fixed
    const waiting = canBreak.sort((a, b) => natural[a] - natural[b])
    const least = 5 * scale
    if (waiting.length > 0 && left >= least * waiting.length) {
      waiting.forEach((column, i) => {
        const share = left / (waiting.length - i)
        if (natural[column] <= share) left -= natural[column]
        else {
          columns[column].width = Math.floor((share / POINTS) * 10) / 10
          left -= share
        }
      })
    } else {
      tooWide = (total + count * GAP) / page.columnWidth
    }
  }

  // a title over several columns can be longer than they are
  const widthOf = ({ width }: Column, column: number) =>
    (width === null ? natural[column] : width * POINTS) + GAP
  const whole = columns.reduce((sum, one, i) => sum + widthOf(one, i), 0)
  for (const placed of rows.flat()) {
    const { cell, column, columns: over, latex } = placed
    if (over === 1 || !cell) continue
    const own = columns
      .slice(column, column + over)
      .reduce((sum, one, i) => sum + widthOf(one, column + i), 0)
    const free = page.columnWidth - (whole - own)
    const text = textWidth(latex, { bold: cell.bold }) * scale + GAP
    if (text <= Math.max(own, free)) continue
    if (/\S\s+\S/.test(cell.text)) {
      const width = Math.max(own, Math.min(free, 0.6 * page.columnWidth)) - GAP
      placed.width = Math.floor((width / POINTS) * 10) / 10
    } else {
      tooWide = Math.max(tooWide ?? 0, (whole - own + text) / page.columnWidth)
    }
  }
  for (const placed of rows.flat()) {
    const width =
      placed.columns === 1 ? columns[placed.column].width : placed.width
    if (placed.rows === 1 || !width || !placed.cell) continue
    const text = textWidth(placed.latex, { bold: placed.cell.bold }) * scale
    // lines are never quite full
    placed.isTall = (text * 1.1) / (width * POINTS) > placed.rows
  }
  return { columns, rows, headRows, tooWide }
}

const IN = '    '
const LETTERS: Record<Align, string> = { left: 'l', center: 'c', right: 'r' }

const SIDES: Record<Align, string> = {
  left: 'raggedright',
  center: 'centering',
  right: 'raggedleft',
}

const columnCode = ({ align, width }: Column) =>
  width === null
    ? LETTERS[align]
    : `>{\\raggedright\\arraybackslash}p{${width}cm}`

function cellCode(placed: Placed, table: Table, lines: Lines) {
  const { column, columns, rows, align, isCovered, isTall } = placed
  let latex = fullLatex(placed)
  // below \\ a [ would be read as a distance
  if (column === 0 && /^[[*]/.test(latex)) latex = `{}${latex}`
  // \multirow would print a long text over the rows below it
  if (rows > 1 && latex && !isTall) {
    const width =
      placed.width !== undefined ||
      (table.columns[column].width !== null && columns === 1)
    latex = `\\multirow{${rows}}{${width ? '=' : '*'}}{${latex}}`
  }
  if (columns === 1 && !isCovered) return latex
  if (columns === 1) return ''
  const bar = lines === 'all' ? '|' : ''
  const kind = placed.width
    ? `>{\\${SIDES[align]}\\arraybackslash}p{${placed.width}cm}`
    : LETTERS[align]
  const letter = `${column === 0 ? bar : ''}${kind}${bar}`
  return `\\multicolumn{${columns}}{${letter}}{${latex}}`
}

/** The lines below a row: whole, or only where no cell goes on */
function lineBelow(row: number, table: Table) {
  const next = table.rows[row + 1]
  if (!next) return '\\hline'
  const open = Array<boolean>(table.columns.length).fill(true)
  for (const { column, columns, isCovered } of next) {
    if (isCovered) open.fill(false, column, column + columns)
  }
  if (open.every(Boolean)) return '\\hline'
  return rangesOf(open)
    .map(([from, to]) => `\\cline{${from + 1}-${to + 1}}`)
    .join(' ')
}

function rangesOf(marks: boolean[]) {
  const ranges: [number, number][] = []
  marks.forEach((mark, i) => {
    if (!mark) return
    const last = ranges[ranges.length - 1]
    if (last && last[1] === i - 1) last[1] = i
    else ranges.push([i, i])
  })
  return ranges
}

const LONGEST = 96

/** A long text in lines; a line end is a space to LaTeX */
function brokenText(text: string) {
  const lines: string[] = []
  for (const word of text.split(' ')) {
    const last = lines.length - 1
    if (last >= 0 && (lines[last] + word).length < LONGEST - 16) {
      lines[last] += ` ${word}`
    } else lines.push(word)
  }
  return lines.map((line, i) => (i > 0 ? IN + line : line))
}

/** The rows with their & below one another where the lines stay short */
function rowLines(cells: string[][], table: Table) {
  const isPlain = (row: number) =>
    table.rows[row].every(({ columns }) => columns === 1)
  const widths = table.columns.map((_, column) =>
    Math.max(
      0,
      ...cells.map((row, i) => (isPlain(i) ? [...row[column]].length : 0))
    )
  )
  const isNarrow =
    widths.reduce((sum, width) => sum + width + 3, 0) < LONGEST - 8
  return cells.map((row, i) => {
    if (isNarrow && isPlain(i)) {
      const padded = row.map(
        (cell, column) => cell + ' '.repeat(widths[column] - [...cell].length)
      )
      return [`${padded.join(' & ')} \\\\`]
    }
    const lines = ['']
    row.forEach((cell, column) => {
      const last = lines.length - 1
      const piece = `${column > 0 ? '& ' : ''}${cell}`
      if (lines[last] && (lines[last] + piece).length > LONGEST - 12) {
        lines.push(...brokenText(piece).map(line => IN + line))
      } else if (lines[last] === '') {
        lines.splice(last, 1, ...brokenText(piece))
      } else lines[last] += ` ${piece}`
    })
    lines[lines.length - 1] += ' \\\\'
    return lines
  })
}

/** The rows with their lines, divided into the head and the rest */
function bodyCode(table: Table, lines: Lines) {
  const cells = table.rows.map(row =>
    row.map(placed => cellCode(placed, table, lines))
  )
  const head: string[] = []
  const body: string[] = []
  rowLines(cells, table).forEach((row, i) => {
    const target = i < table.headRows ? head : body
    target.push(...row)
    const isLastOfHead = i === table.headRows - 1
    if (lines === 'all') target.push(lineBelow(i, table))
    else if (lines === 'booktabs') {
      if (isLastOfHead) target.push('\\midrule')
      else if (i < table.headRows - 1) {
        // a short line below each name over several columns
        const rules = table.rows[i]
          .filter(
            ({ cell, columns, rows }) => cell && columns > 1 && rows === 1
          )
          .map(
            ({ column, columns }) =>
              `\\cmidrule(lr){${column + 1}-${column + columns}}`
          )
        if (rules.length > 0) target.push(rules.join(' '))
      }
    }
  })
  return { head, body }
}

export function tableCode(
  table: Table,
  { lines, isLong, size, caption, label }: Omit<Options, 'hasHead' | 'dates'>,
  /** The line below the part of a long table that goes on */
  goesOn: string
) {
  const bar = lines === 'all' ? '|' : ''
  const letters = table.columns.map(columnCode)
  const join = lines === 'all' ? '|' : ''
  const spec = `${bar}${letters.join(join)}${bar}`
  // a long one in lines of its own
  const specLines =
    spec.length <= LONGEST - 30
      ? [`{${spec}}`]
      : [
          '{',
          ...letters
            .map(
              (letter, i) =>
                `${IN}${i === 0 ? bar : ''}${letter}${i < letters.length - 1 ? join : bar}`
            )
            .reduce<string[]>((all, piece) => {
              const last = all.length - 1
              if (
                last >= 0 &&
                (all[last] + piece.trim()).length < LONGEST - 12
              ) {
                all[last] += piece.trim()
              } else all.push(piece)
              return all
            }, []),
          '}',
        ]
  const { head, body } = bodyCode(table, lines)
  const top = { booktabs: ['\\toprule'], all: ['\\hline'], none: [] }[lines]
  const bottom = lines === 'booktabs' ? ['\\bottomrule'] : []
  const title = one(caption.trim())
  const captionLines = title
    ? [`\\caption{${title}}`, ...(label ? [`\\label{${label}}`] : [])]
    : []
  const sized = size === 'normal' ? [] : [`\\${size}`]
  const indented = (code: string[]) => code.map(line => IN + line)

  if (!isLong) {
    return [
      '\\begin{table}[htbp]',
      `${IN}\\centering`,
      ...indented(captionLines),
      ...(title ? [`${IN}\\smallskip`] : []),
      ...indented(sized),
      `${IN}\\begin{tabular}${specLines[0]}`,
      ...indented(specLines.slice(1)),
      ...indented(indented([...top, ...head, ...body, ...bottom])),
      `${IN}\\end{tabular}`,
      '\\end{table}',
    ].join('\n')
  }
  const repeated = head.length > 0 || top.length > 0
  const width = table.columns.length
  return [
    ...(sized.length ? ['\\begingroup', ...sized] : []),
    `\\begin{longtable}${specLines[0]}`,
    ...specLines.slice(1),
    ...(title
      ? [`${IN}\\caption{${title}}${label ? ` \\label{${label}}` : ''} \\\\`]
      : []),
    ...(repeated
      ? [
          ...indented([...top, ...head]),
          ...(title
            ? [
                `${IN}\\endfirsthead`,
                `${IN}% the head again on each page that follows`,
                ...indented([...top, ...head]),
              ]
            : []),
          `${IN}\\endhead`,
          ...(lines === 'booktabs' ? [`${IN}\\midrule`] : []),
          `${IN}\\multicolumn{${width}}{r}{\\textit{${one(goesOn)}}} \\\\`,
          `${IN}\\endfoot`,
          ...indented(bottom),
          `${IN}\\endlastfoot`,
        ]
      : []),
    ...indented(body),
    '\\end{longtable}',
    ...(sized.length ? ['\\endgroup'] : []),
  ].join('\n')
}

/** What the finished code needs in the preamble */
export function tableNeeds(code: string): PreambleNeeds {
  const names = [
    [/\\(?:top|mid|cmid|bottom)rule/, 'booktabs'],
    [/\\multirow/, 'multirow'],
    [/\\begin\{longtable\}/, 'longtable'],
    [/\\arraybackslash/, 'array'],
    [/\\rupee\b/, 'tfrupee'],
  ] as const
  return {
    packages: names
      .filter(([pattern]) => pattern.test(code))
      .map(([, name]) => ({
        name,
        ...(name === 'array'
          ? { alternatives: ['tabularx', 'tabulary', 'colortbl', 'siunitx'] }
          : {}),
      })),
  }
}

export const hasHindi = (table: Table) =>
  table.rows.some(row => row.some(({ cell }) => cell && isHindi(cell.text)))

/** More rows than this do not fit on one page */
export const ROWS_ON_PAGE = 40
