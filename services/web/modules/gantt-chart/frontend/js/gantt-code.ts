import { escapeLabel } from '../../../insert-plot/frontend/js/plot-code'
import type { PreambleNeeds } from '../../../editor-toolbox/frontend/js/preamble-needs'

export type Scale = 'weeks' | 'months' | 'quarters' | 'semesters'
export type RowKind = 'task' | 'group' | 'milestone'

export type Row = {
  id: number
  kind: RowKind
  name: string
  /** First and last column, counted from 1. A milestone sits at the end of both. */
  start: number
  end: number
  /** Percent done, written only when the chart shows progress */
  progress: number
  /** The id of the row that must be finished first */
  after: number | null
}

export type GanttChart = {
  scale: Scale
  columns: number
  /** The first column's year and its month (1 to 12) or quarter (1 to 4) */
  startYear: number
  startPart: number
  rows: Row[]
  style: string
  showProgress: boolean
  /** Lower rows and smaller letters, so that the chart fits a slide */
  compact: boolean
  /** The float around the chart, such as figure[htbp], or null for none */
  float: string | null
  caption: string
  label: string
}

export const SCALES: Scale[] = ['weeks', 'months', 'quarters', 'semesters']
export const MAX_COLUMNS: Record<Scale, number> = {
  weeks: 52,
  months: 36,
  quarters: 24,
  semesters: 12,
}
export const MIN_COLUMNS = 2
export const MAX_ROWS = 40
export const DEFAULT_FLOAT = 'figure[htbp]'
export const GANTT_NEEDS: PreambleNeeds = { packages: [{ name: 'pgfgantt' }] }

export const MONTHS = 'Jan,Feb,Mar,Apr,May,Jun,Jul,Aug,Sep,Oct,Nov,Dec'.split(
  ','
)

/** The colours of the printed chart: the bars, and the milestones */
export const STYLES = [
  { id: 'blue', color: '2F6DB5', accent: 'E08A1E' },
  { id: 'green', color: '2E8B6F', accent: 'D9A21B' },
  { id: 'plum', color: '7A4FA3', accent: 'D1567F' },
  { id: 'brick', color: 'C2593F', accent: '2C7A84' },
  { id: 'gray', color: '6B6B6B', accent: '111111' },
]

export const styleOf = (chart: Pick<GanttChart, 'style'>) =>
  STYLES.find(({ id }) => id === chart.style) ?? STYLES[0]

export type HeaderCell = { text: string; span: number }

const partsPerYear = (scale: Scale) => (scale === 'months' ? 12 : 4)

/** The year and the month or quarter of a column */
export function columnDate(
  chart: Pick<GanttChart, 'scale' | 'startYear' | 'startPart'>,
  column: number
) {
  const parts = partsPerYear(chart.scale)
  const index = chart.startYear * parts + chart.startPart - 1 + column - 1
  return { year: Math.floor(index / parts), part: (index % parts) + 1 }
}

// The text width of a beamer slide, the narrowest that a chart must fit. In
// points; font sizes are those of beamer too.
const NARROW_WIDTH = 307
const NAME_SIZE = 9

/** The two title rows above the bars */
export function headerRows(
  chart: Pick<GanttChart, 'scale' | 'columns' | 'startYear' | 'startPart'>
): { top: HeaderCell[]; bottom: HeaderCell[] } {
  const { scale, columns } = chart
  const all = Array.from({ length: columns }, (_, i) => i + 1)
  if (scale === 'weeks' || scale === 'semesters') {
    const top = [
      { text: scale === 'weeks' ? 'Week' : 'Semester', span: columns },
    ]
    if (columns <= 20) {
      return { top, bottom: all.map(n => ({ text: String(n), span: 1 })) }
    }
    const step = columns > 36 ? 6 : 4
    const bottom = all
      .filter(n => n % step === 1)
      .map(from => {
        const to = Math.min(from + step - 1, columns)
        return {
          text: from === to ? String(from) : `${from}--${to}`,
          span: to - from + 1,
        }
      })
    return { top, bottom }
  }

  const years: { year: number; span: number }[] = []
  const bottom = all.map(column => {
    const { year, part } = columnDate(chart, column)
    const last = years[years.length - 1]
    if (last?.year === year) last.span++
    else years.push({ year, span: 1 })
    const name =
      scale === 'quarters'
        ? `${columns <= 16 ? 'Q' : ''}${part}`
        : columns <= 12
          ? MONTHS[part - 1]
          : MONTHS[part - 1][0]
    return { text: name, span: 1 }
  })
  const columnWidth = (0.7 * NARROW_WIDTH) / columns
  const top = years.map(({ year, span }) => ({
    text:
      span * columnWidth >= 20
        ? String(year)
        : span * columnWidth >= 12
          ? `'${String(year % 100).padStart(2, '0')}`
          : '',
    span,
  }))
  return { top, bottom }
}

// Rough widths in ems, on the generous side
const charWidth = (ch: string) =>
  /[ijlt.,:;'|!()[\]]/.test(ch) ? 0.33 : /[A-Zmw@%]/.test(ch) ? 0.78 : 0.53
const textWidth = (text: string) =>
  [...text].reduce((total, ch) => total + charWidth(ch), 0)
const plainName = (name: string) => name.replace(/\$|\\/g, '')

function lineCount(name: string, width: number) {
  let lines = 1
  let used = 0
  for (const word of plainName(name).trim().split(/\s+/)) {
    const length = textWidth(word)
    if (used > 0 && used + 0.33 + length > width) {
      lines++
      used = length
    } else {
      used += (used > 0 ? 0.33 : 0) + length
    }
  }
  return lines
}

// The part of the line that bar names are indented by, under group names
const INDENT = 0.02

/**
 * How the chart shares the line: the width of the names as a part of
 * \linewidth, and how many lines the longest of them takes there.
 */
export function nameColumn(rows: Pick<Row, 'name' | 'kind'>[]) {
  const linesAt = (part: number) =>
    Math.max(
      1,
      ...rows.map(({ name, kind }) => {
        const own = kind === 'group' ? part : part - INDENT
        const width = (own * NARROW_WIDTH) / NAME_SIZE
        // bold is wider
        return lineCount(name, kind === 'group' ? width / 1.12 : width)
      })
    )
  const longestWord = Math.max(
    0,
    ...rows.flatMap(({ name }) => plainName(name).split(/\s+/).map(textWidth))
  )
  const least = Math.min(
    0.44,
    (longestWord * 1.05 * NAME_SIZE) / NARROW_WIDTH + INDENT
  )
  const options = Array.from({ length: 15 }, (_, i) => (16 + 2 * i) / 100)
    .filter(part => part >= least)
    .map(part => ({ part, lines: linesAt(part) }))
  return (
    options.find(({ part, lines }) => lines === 1 && part <= 0.34) ??
    options.find(({ part, lines }) => lines <= 2 && part <= 0.38) ??
    options.find(({ part }) => part >= 0.38)!
  )
}

const round = (value: number, digits = 2) =>
  String(Number(value.toFixed(digits)))

/** Height of one row in the document, in centimetres */
export function rowHeight({ rows, compact }: GanttChart) {
  const { lines } = nameColumn(rows)
  if (compact) {
    return lines === 1
      ? Math.min(0.45, Math.max(0.35, 5 / rows.length))
      : 0.33 * lines
  }
  if (lines === 1) return rows.length > 24 ? 0.5 : 0.6
  return 0.4 * lines
}

/** Height of the whole chart in the document, in centimetres */
export const chartHeight = (chart: GanttChart) =>
  (chart.compact ? 0.8 : 1) + chart.rows.length * rowHeight(chart)

/** What is left for the chart on a page, or on a slide with a title */
export const roomFor = (chart: GanttChart) => (chart.compact ? 6.5 : 19)

// A usual text width in centimetres, for sizes that do not follow the columns
const LINE = 14.5

function lookOptions(chart: GanttChart) {
  const { rows, columns } = chart
  const { part } = nameColumn(rows)
  const unit = Math.floor(((0.975 - part) / columns) * 1e4) / 1e4
  const height = Number(round(rowHeight(chart)))
  const bar = Number(round((chart.compact ? 0.24 : 0.32) / height))
  const diamond = (chart.compact ? 0.24 : 0.32) / (unit * LINE)
  const peak = Math.min(0.5, 0.12 / (unit * LINE))
  const { bottom } = headerRows(chart)
  const tiny = chart.compact || columns > 36 || bottom.length > 20
  const nameFont = chart.compact ? '\\scriptsize' : '\\footnotesize'
  const numbers = bottom.every(({ text }) => /^\d+$/.test(text))
  const names = (indent: number) =>
    `align=left, text width=${round(part - indent)}\\linewidth`
  const has = (kind: RowKind) => rows.some(row => row.kind === kind)

  const options = [
    `x unit=${unit}\\linewidth, y unit title=${chart.compact ? 0.4 : 0.5}cm, y unit chart=${height}cm`,
    'canvas/.style={draw=black!25}, hgrid=black!10, vgrid=black!10',
    'title/.append style={draw=white, fill=ganttcolor!15}, title height=1',
    `title label font=${tiny ? '\\tiny' : '\\scriptsize'}`,
  ]
  if (!numbers) options.push('title list options={var=\\x}')
  if (has('task')) {
    options.push(
      'bar/.append style={draw=none, fill=ganttcolor, rounded corners=1.5pt}',
      `bar height=${bar}, bar top shift=${round((1 - bar) / 2, 3)}, bar label font=${nameFont}`,
      `bar label node/.append style={${names(INDENT)}}`
    )
    if (chart.showProgress) {
      options.push(
        'bar incomplete/.append style={fill=ganttcolor!35}, progress label text={}'
      )
    }
  }
  if (has('group')) {
    options.push(
      'group/.append style={fill=ganttcolor!60!black}, group height=0.2, group top shift=0.4',
      `group left shift=0, group right shift=0, group peaks width=${round(peak)}`,
      `group label font=${nameFont}\\bfseries, group label node/.append style={${names(0)}}`
    )
  }
  if (has('milestone')) {
    options.push(
      `milestone/.append style={draw=none, fill=ganttaccent}, milestone label font=${nameFont}`,
      `milestone left shift=${round(1 - diamond / 2)}, milestone right shift=${round(diamond / 2)}`,
      `milestone height=${bar}, milestone top shift=${round((1 - bar) / 2, 3)}`,
      `milestone label node/.append style={${names(INDENT)}}`
    )
  }
  if (rows.some(row => sourceOf(chart, row))) {
    const bulge = Math.min(0.4, 0.25 / (unit * LINE))
    options.push(
      `link/.append style={draw=black!65}, link bulge=${round(bulge)}`
    )
  }
  return options
}

const titleCell = ({ text, span }: HeaderCell) =>
  `\\gantttitle{${text}}{${span}}`

function titleLine(cells: HeaderCell[]) {
  const { span } = cells[0]
  // only the last group of weeks can be shorter than the others
  const lastDiffers = cells[cells.length - 1].span !== span
  const same = lastDiffers ? cells.slice(0, -1) : cells
  if (same.length < 3 || same.some(cell => cell.span !== span)) {
    return cells.map(titleCell).join(' ')
  }
  const counted = same.every(({ text }, i) => text === String(i + 1))
  const list = counted
    ? `1,...,${same.length}`
    : same.map(({ text }) => text).join(',')
  const titles = `\\gantttitlelist{${list}}{${span}}`
  return lastDiffers
    ? `${titles} ${titleCell(cells[cells.length - 1])}`
    : titles
}

/** The row that `row` waits for, if it is still in the chart */
export const sourceOf = (chart: Pick<GanttChart, 'rows'>, row: Row) =>
  row.after === null || row.after === row.id
    ? undefined
    : chart.rows.find(({ id }) => id === row.after)

/**
 * How the arrow between two rows runs: straight down, down and then across,
 * or around when the second row starts before the first one ends.
 */
export function linkShape(
  from: Row,
  to: Row
): 'straight' | 'corner' | 'around' {
  const arrive = to.kind === 'milestone' ? to.end : to.start - 1
  if (arrive === from.end) return 'straight'
  return arrive > from.end ? 'corner' : 'around'
}

function linkLine(from: Row, to: Row, fromIndex: number, toIndex: number) {
  const source = `t${fromIndex + 1}`
  const target = `t${toIndex + 1}`
  const shape = linkShape(from, to)
  if (shape === 'around') return `\\ganttlink{${source}}{${target}}`
  const down = toIndex > fromIndex
  const leave =
    (down ? 'south' : 'north') + (from.kind === 'milestone' ? '' : ' east')
  if (shape === 'corner') {
    return `\\draw[/pgfgantt/link] (${source}.${leave}) |- (${target}.west);`
  }
  const arrive =
    (down ? 'north' : 'south') + (to.kind === 'milestone' ? '' : ' west')
  return `\\draw[/pgfgantt/link] (${source}.${leave}) -- (${target}.${arrive});`
}

const singleLine = (text: string) => text.replace(/\s+/g, ' ').trim()

/** A label with only what \ref takes without trouble */
export const cleanLabel = (label: string) =>
  label
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^\w:.-]/g, '')
    .replace(/_/g, '-')

/** The chart as LaTeX, or null when it has no rows */
export function ganttCode(chart: GanttChart): string | null {
  const { rows, columns, float } = chart
  if (rows.length === 0) return null
  const { color, accent } = styleOf(chart)
  const { top, bottom } = headerRows(chart)
  const linked = new Set<number>()
  for (const row of rows) {
    const source = sourceOf(chart, row)
    if (source) linked.add(source.id).add(row.id)
  }

  const lines = rows.map((row, index) => {
    const settings = [
      ...(linked.has(row.id) ? [`name=t${index + 1}`] : []),
      ...(chart.showProgress && row.kind === 'task'
        ? [`progress=${row.progress}`]
        : []),
    ]
    const options = settings.length > 0 ? `[${settings.join(', ')}]` : ''
    const name = escapeLabel(singleLine(row.name))
    const command = row.kind === 'task' ? 'bar' : row.kind
    const place =
      row.kind === 'milestone' ? `{${row.end}}` : `{${row.start}}{${row.end}}`
    const end = index < rows.length - 1 ? ' \\\\' : ''
    return `\\gantt${command}${options}{${name}}${place}${end}`
  })
  rows.forEach((row, index) => {
    const source = sourceOf(chart, row)
    if (source) lines.push(linkLine(source, row, rows.indexOf(source), index))
  })

  const [, environment, position = ''] =
    /^([a-z*]+)(\[.*\])?$/.exec(float ?? 'center') ?? []
  const caption = singleLine(chart.caption)
  const label = cleanLabel(chart.label)
  return [
    `\\begin{${environment}}${position}`,
    ...(float === null ? [] : ['  \\centering']),
    `  \\definecolor{ganttcolor}{HTML}{${color}}`,
    ...(rows.some(({ kind }) => kind === 'milestone')
      ? [`  \\definecolor{ganttaccent}{HTML}{${accent}}`]
      : []),
    '  \\begin{ganttchart}[',
    lookOptions(chart)
      .map(line => `      ${line}`)
      .join(',\n'),
    `    ]{1}{${columns}}`,
    `    ${titleLine(top)} \\\\`,
    `    ${titleLine(bottom)} \\\\`,
    ...lines.map(line => `    ${line}`),
    '  \\end{ganttchart}',
    ...(float !== null && caption
      ? [`  \\caption{${escapeLabel(caption)}}`]
      : []),
    // a label without a caption would point at the section
    ...(float !== null && caption && label ? [`  \\label{${label}}`] : []),
    `\\end{${environment}}`,
  ].join('\n')
}
