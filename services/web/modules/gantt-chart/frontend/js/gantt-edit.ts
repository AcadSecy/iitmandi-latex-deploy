import {
  columnDate,
  GanttChart,
  MAX_COLUMNS,
  MAX_ROWS,
  MIN_COLUMNS,
  Row,
  RowKind,
  Scale,
  sourceOf,
} from './gantt-code'

const clamp = (value: number, least: number, most: number) =>
  Math.min(Math.max(value, least), most)

const nextId = (rows: Row[]) =>
  rows.reduce((most, { id }) => Math.max(most, id), 0) + 1

export type DragPart = 'move' | 'start' | 'end'

function shifted(row: Row, part: DragPart, by: number, columns: number): Row {
  if (row.kind === 'milestone') {
    const at = clamp(row.end + by, 1, columns)
    return { ...row, start: at, end: at }
  }
  if (part === 'start') {
    return { ...row, start: clamp(row.start + by, 1, row.end) }
  }
  if (part === 'end') {
    return { ...row, end: clamp(row.end + by, row.start, columns) }
  }
  const step = clamp(by, 1 - row.start, columns - row.end)
  return { ...row, start: row.start + step, end: row.end + step }
}

/** The first column in which `row` can start once `source` is finished */
const freeAfter = (source: Row, row: Row) =>
  row.kind === 'milestone' ? source.end : source.end + 1

// Rows that waited for a changed row before keep waiting: they move to the
// right, as far as the chart has room
function pushFollowers(before: GanttChart, after: GanttChart, changed: number) {
  const rows = [...after.rows]
  const queue = [changed]
  const seen = new Set(queue)
  while (queue.length > 0) {
    const sourceId = queue.shift()!
    const old = before.rows.find(({ id }) => id === sourceId)!
    const source = rows.find(({ id }) => id === sourceId)!
    rows.forEach((row, index) => {
      if (row.after !== sourceId || seen.has(row.id)) return
      const inOrder = row.start >= freeAfter(old, row)
      const late = freeAfter(source, row) - row.start
      if (!inOrder || late <= 0) return
      seen.add(row.id)
      rows[index] = shifted(row, 'move', late, after.columns)
      queue.push(row.id)
    })
  }
  return { ...after, rows }
}

/**
 * Moves a row, or one end of it, by a number of columns. Rows that start
 * after it is finished move along when it would run into them.
 */
export function dragRow(
  chart: GanttChart,
  id: number,
  part: DragPart,
  by: number
): GanttChart {
  const rows = chart.rows.map(row =>
    row.id === id ? shifted(row, part, by, chart.columns) : row
  )
  return pushFollowers(chart, { ...chart, rows }, id)
}

/** Sets the start or the end; the other end follows when they would cross */
export function setPlace(
  chart: GanttChart,
  id: number,
  part: 'start' | 'end',
  column: number
): GanttChart {
  const rows = chart.rows.map(row => {
    if (row.id !== id) return row
    if (row.kind === 'milestone') return { ...row, start: column, end: column }
    return part === 'start'
      ? { ...row, start: column, end: Math.max(column, row.end) }
      : { ...row, end: column, start: Math.min(column, row.start) }
  })
  return pushFollowers(chart, { ...chart, rows }, id)
}

export function changeRow(
  chart: GanttChart,
  id: number,
  change: Partial<Pick<Row, 'name' | 'progress'>>
): GanttChart {
  return {
    ...chart,
    rows: chart.rows.map(row => (row.id === id ? { ...row, ...change } : row)),
  }
}

export function setKind(
  chart: GanttChart,
  id: number,
  kind: RowKind
): GanttChart {
  return {
    ...chart,
    rows: chart.rows.map(row => {
      if (row.id === id) {
        return {
          ...row,
          kind,
          start: kind === 'milestone' ? row.end : row.start,
          after: kind === 'group' ? null : row.after,
        }
      }
      // nothing waits for a heading
      return kind === 'group' && row.after === id
        ? { ...row, after: null }
        : row
    }),
  }
}

/** Whether `row` already waits, directly or not, for the row `id` */
function waitsFor(chart: GanttChart, row: Row, id: number) {
  const seen = new Set<number>()
  let current: Row | undefined = row
  while (current && !seen.has(current.id)) {
    if (current.id === id) return true
    seen.add(current.id)
    current = sourceOf(chart, current)
  }
  return false
}

/** The rows that `row` can wait for, without going round in a circle */
export const possibleSources = (chart: GanttChart, row: Row) =>
  chart.rows.filter(
    other =>
      other.id !== row.id &&
      other.kind !== 'group' &&
      !waitsFor(chart, other, row.id)
  )

/** Makes a row wait for another; it moves to the right when it must */
export function setAfter(
  chart: GanttChart,
  id: number,
  after: number | null
): GanttChart {
  const source = chart.rows.find(row => row.id === after)
  const linked = {
    ...chart,
    rows: chart.rows.map(row => (row.id === id ? { ...row, after } : row)),
  }
  const row = linked.rows.find(row => row.id === id)
  if (!source || !row) return linked
  const late = freeAfter(source, row) - row.start
  return late > 0 ? dragRow(linked, id, 'move', late) : linked
}

/** Adds a row below `below` (or at the end), right after it in time */
export function addRow(
  chart: GanttChart,
  kind: RowKind,
  name: string,
  below?: number
): { chart: GanttChart; id: number } {
  const id = nextId(chart.rows)
  if (chart.rows.length >= MAX_ROWS) return { chart, id: below ?? id }
  const index = chart.rows.findIndex(row => row.id === below)
  const at = index === -1 ? chart.rows.length : index + 1
  const previous = chart.rows[at - 1]
  const { columns } = chart
  const start = !previous
    ? 1
    : previous.kind === 'group'
      ? previous.start
      : Math.min(previous.end + (kind === 'milestone' ? 0 : 1), columns)
  const length = Math.max(1, Math.round(columns / 6))
  const end =
    kind === 'milestone' ? start : Math.min(start + length - 1, columns)
  const row: Row = { id, kind, name, start, end, progress: 0, after: null }
  return {
    chart: {
      ...chart,
      rows: [...chart.rows.slice(0, at), row, ...chart.rows.slice(at)],
    },
    id,
  }
}

export const removeRow = (chart: GanttChart, id: number): GanttChart => ({
  ...chart,
  rows: chart.rows
    .filter(row => row.id !== id)
    .map(row => (row.after === id ? { ...row, after: null } : row)),
})

/** Moves a row to another place in the list */
export function reorderRow(
  chart: GanttChart,
  id: number,
  to: number
): GanttChart {
  const from = chart.rows.findIndex(row => row.id === id)
  const target = clamp(to, 0, chart.rows.length - 1)
  if (from === -1 || from === target) return chart
  const rows = [...chart.rows]
  const [row] = rows.splice(from, 1)
  rows.splice(target, 0, row)
  return { ...chart, rows }
}

/** Changes the number of columns; rows are cut to fit */
export function setColumns(chart: GanttChart, wanted: number): GanttChart {
  const columns = clamp(
    Math.round(wanted) || MIN_COLUMNS,
    MIN_COLUMNS,
    MAX_COLUMNS[chart.scale]
  )
  return {
    ...chart,
    columns,
    rows: chart.rows.map(row => ({
      ...row,
      start: Math.min(row.start, columns),
      end: Math.min(row.end, columns),
    })),
  }
}

// How many weeks one column stands for, to carry a plan to another scale
const WEEKS: Record<Scale, number> = {
  weeks: 1,
  months: 52 / 12,
  quarters: 13,
  semesters: 26,
}

/** The same plan on another time scale, over about the same time */
export function setScale(chart: GanttChart, scale: Scale): GanttChart {
  if (scale === chart.scale) return chart
  const factor = WEEKS[chart.scale] / WEEKS[scale]
  const columns = clamp(
    Math.ceil(chart.columns * factor - 0.01),
    MIN_COLUMNS,
    MAX_COLUMNS[scale]
  )
  const dated = chart.scale === 'months' || chart.scale === 'quarters'
  let { startYear, startPart } = chart
  if (dated && scale === 'quarters') {
    startPart = Math.ceil(columnDate(chart, 1).part / 3)
  } else if (chart.scale === 'quarters') {
    startPart = startPart * 3 - 2
  } else if (scale === 'quarters') {
    startPart = Math.ceil(startPart / 3)
  }
  const rows = chart.rows.map(row => {
    const end = clamp(Math.round(row.end * factor), 1, columns)
    if (row.kind === 'milestone') return { ...row, start: end, end }
    const start = clamp(Math.floor((row.start - 1) * factor) + 1, 1, columns)
    return { ...row, start: Math.min(start, end), end: Math.max(start, end) }
  })
  return { ...chart, scale, columns, startYear, startPart, rows }
}
