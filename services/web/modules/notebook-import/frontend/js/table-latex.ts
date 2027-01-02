import {
  escapeText,
  TextContext,
} from '../../../text-converter/frontend/js/latex-text'
import type { HeadCell, Table } from './html-table'

/** More rows than this do not fit on a page */
export const MOST_ROWS = 32
const FIRST_ROWS = 24
const LAST_ROWS = 5

const NUMBER = /^[-−+]?(?:\d[\d,]*\.?\d*|\.\d+)(?:e[-+]?\d+)?[%jJ]?$/i
const NO_NUMBER = /^(?:nan|nat|none|null|<na>|[-−+]?inf|\.\.\.|…|-|)$/i

export const isNumber = (text: string) => NUMBER.test(text)

/** A number as it is printed: 1.2e-05 is a power of ten */
function numberLatex(text: string) {
  const power = /^([-−+]?)([\d.,]+)e([-+]?)0*(\d+)$/i.exec(text)
  if (power) {
    const [, sign, digits, minus, exponent] = power
    const ten = `10^{${minus === '-' ? '-' : ''}${exponent}}`
    return `$${sign.replace('−', '-')}${digits.replace(/,/g, '{,}')} \\times ${ten}$`
  }
  return text.replace(/^[-−]/, '$-$').replace(/%$/, '\\%')
}

const cellLatex = (text: string, context: TextContext) => {
  if (isNumber(text)) return numberLatex(text)
  context.before = ''
  const latex = escapeText(text, context)
  // a row that starts with [ would be read as an option of the row before
  return latex.replace(/^([[*])/, '{$1}')
}

/** About how wide some text is, in digits */
const printed = (text: string) =>
  [...text].reduce(
    (sum, char) =>
      sum +
      (/[A-Z_@%&mwMW]/.test(char) ? 1.35 : /[ijl.,:;|]/.test(char) ? 0.6 : 1),
    0
  )

const SIZES: [string, number][] = [
  ['', 1],
  ['\\small', 0.91],
  ['\\footnotesize', 0.82],
]
const GAP = 12
/** Text that is longer than this may break inside of its cell */
const LONG = 26

export type Page = {
  /** The width of the text and of one digit, in points */
  width: number
  digit: number
}

type Layout = { size: string; widths: (number | null)[] }

/** Widths for the columns, null for a column as wide as its text */
function layOut(naturals: number[], page: Page): Layout | null {
  for (const [size, scale] of SIZES) {
    const points = naturals.map(width => width * page.digit * scale)
    const gaps = naturals.length * GAP
    const room = page.width - gaps
    const total = points.reduce((sum, width) => sum + width, 0)
    if (total <= room) return { size, widths: naturals.map(() => null) }
    const isLong = naturals.map(width => width > LONG)
    const short = points.reduce(
      (sum, width, c) => sum + (isLong[c] ? 0 : width),
      0
    )
    const long = total - short
    const least = Math.min(
      ...points
        .filter((_, c) => isLong[c])
        .map(w => (w / long) * (room - short))
    )
    if (long > 0 && least >= 75 && (size || long < 4 * (room - short))) {
      return {
        size,
        widths: points.map((width, c) =>
          isLong[c] ? ((width / long) * (room - short)) / page.width : null
        ),
      }
    }
  }
  return null
}

export type TableLatex = {
  /** One tabular, or several when the columns do not fit beside each other */
  parts: { size: string; tabular: string }[]
  /** Rows that were left out in the middle */
  leftOut: number
  needsArray: boolean
}

export function tableLatex(
  table: Table,
  page: Page,
  context: TextContext
): TableLatex {
  const { columns, labels } = table
  const isCut = table.rows.length > MOST_ROWS
  const rows = isCut
    ? [
        ...table.rows.slice(0, FIRST_ROWS),
        null,
        ...table.rows.slice(-LAST_ROWS),
      ]
    : table.rows
  const leftOut = isCut ? table.rows.length - FIRST_ROWS - LAST_ROWS : 0
  const all = Array.from({ length: columns }, (_, c) => c)
  // for each row of the head, the cell that stands above each column
  const head = table.head.map(row => {
    const above: HeadCell[] = []
    for (const cell of row) {
      for (let i = 0; i < cell.span; i++) above.push(cell)
    }
    return above.slice(0, columns)
  })
  const isRight = all.map(
    c =>
      c >= labels &&
      table.rows.some(row => isNumber(row[c])) &&
      table.rows.every(row => isNumber(row[c]) || NO_NUMBER.test(row[c]))
  )
  const naturals = all.map(c =>
    Math.max(
      1,
      ...rows.map(row => (row ? printed(row[c]) : 1)),
      ...head.map(row => {
        const cell = row[c]
        return cell ? printed(cell.text) / cell.span : 0
      })
    )
  )

  const groups: { columns: number[]; layout: Layout }[] = []
  const whole = layOut(naturals, page)
  if (whole) {
    groups.push({ columns: all, layout: whole })
  } else {
    // the names of the rows stand in every part
    const names = labels > 0 ? all.slice(0, Math.min(labels, 2)) : []
    let group = [...names]
    let layout: Layout | null = null
    for (const c of all.slice(names.length)) {
      const wider = layOut(
        [...group, c].map(c => naturals[c]),
        page
      )
      if (wider) {
        layout = wider
        group.push(c)
        continue
      }
      if (layout) groups.push({ columns: group, layout })
      group = [...names, c]
      layout = layOut(
        group.map(c => naturals[c]),
        page
      ) ?? {
        size: '\\footnotesize',
        widths: group.map(c => (c === group.at(-1) ? 0.6 : null)),
      }
    }
    if (layout) groups.push({ columns: group, layout })
    // all parts in the same size
    const sizes = SIZES.map(([size]) => size)
    const smallest = Math.max(
      ...groups.map(({ layout }) => sizes.indexOf(layout.size))
    )
    for (const { layout } of groups) layout.size = sizes[smallest]
  }

  let needsArray = false
  const parts = groups.map(({ columns: shown, layout }) => {
    const spec = shown
      .map((c, i) => {
        const width = layout.widths[i]
        if (width === null) return isRight[c] ? 'r' : 'l'
        needsArray = true
        return `>{\\raggedright\\arraybackslash}p{${Math.max(0.08, width).toFixed(2)}\\linewidth}`
      })
      .join('')
    const lines = ['\\toprule']
    head.forEach((row, r) => {
      const cells: string[] = []
      const rules: string[] = []
      for (let i = 0; i < shown.length; ) {
        const cell = row[shown[i]]
        let end = i + 1
        while (end < shown.length && cell && row[shown[end]] === cell) end++
        const text = cell ? cellLatex(cell.text, context) : ''
        if (end - i > 1) {
          cells.push(`\\multicolumn{${end - i}}{c}{${text}}`)
          if (text) rules.push(`\\cmidrule(lr){${i + 1}-${end}}`)
        } else {
          cells.push(text)
        }
        i = end
      }
      lines.push(`${cells.join(' & ')} \\\\`)
      if (r < head.length - 1 && rules.length > 0) lines.push(rules.join(' '))
    })
    if (head.length > 0) lines.push('\\midrule')
    for (const row of rows) {
      lines.push(
        `${shown
          .map(c => (row ? cellLatex(row[c], context) : '$\\vdots$'))
          .join(' & ')} \\\\`
      )
    }
    lines.push('\\bottomrule')
    const tabular = [
      `\\begin{tabular}{${spec}}`,
      ...lines.flatMap(line => breakRow(line).map(part => `  ${part}`)),
      '\\end{tabular}',
    ].join('\n')
    return { size: layout.size, tabular }
  })
  return { parts, leftOut, needsArray }
}

/** A long row over several lines of the file, broken between its cells */
function breakRow(row: string) {
  if (row.length <= 90) return [row]
  const lines: string[] = []
  let line = ''
  for (const cell of row.split(/(?<=(?<!\\)& )/)) {
    if (line && line.length + cell.length > 88) {
      lines.push(line.trimEnd())
      line = '  '
    }
    line += cell
  }
  lines.push(line.trimEnd())
  return lines
}
