import {
  GanttChart,
  MAX_COLUMNS,
  MAX_ROWS,
  MIN_COLUMNS,
  MONTHS,
  Row,
} from './gantt-code'

/** A cell with a point in time: a column number, or a date */
type Moment =
  | { kind: 'number'; value: number }
  | { kind: 'date'; year: number | null; month: number; day: number | null }

const fullYear = (text: string) =>
  text.length === 2 ? 2000 + Number(text) : Number(text)

function monthNumber(word: string) {
  const index = MONTHS.findIndex(
    name =>
      word.length >= 3 && word.toLowerCase().startsWith(name.toLowerCase())
  )
  return index + 1
}

function date(
  year: number | null,
  month: number,
  day: number | null
): Moment | null {
  if (month < 1 || month > 12) return null
  if (day !== null) {
    // a leap year allows "29 Feb" when no year is given
    const days = new Date(Date.UTC(year ?? 2024, month, 0)).getUTCDate()
    if (day < 1 || day > days) return null
  }
  return { kind: 'date', year, month, day }
}

/** Reads "3", "Week 3", "Aug 2026", "12/08/2026", "2026-08-12" and the like */
export function readMoment(cell: string): Moment | null {
  const text = cell.trim()
  let match
  if (
    (match =
      /^(?:w|wk|week|m|month|s|sem|semester|q|quarter)?\.?\s*(\d{1,2})$/i.exec(
        text
      ))
  ) {
    return { kind: 'number', value: Number(match[1]) }
  }
  if ((match = /^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?(?:[T ].*)?$/.exec(text))) {
    return date(
      Number(match[1]),
      Number(match[2]),
      match[3] ? Number(match[3]) : null
    )
  }
  // day first, as written in India
  if ((match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/.exec(text))) {
    return date(fullYear(match[3]), Number(match[2]), Number(match[1]))
  }
  if ((match = /^Q([1-4])[\s-]+(\d{4})$/i.exec(text))) {
    return date(Number(match[2]), Number(match[1]) * 3 - 2, null)
  }
  // 12 Aug 2026, 12-Aug-26
  if (
    (match = /^(\d{1,2})[\s-]+([a-z]+)\.?(?:[\s,-]+'?(\d{4}|\d{2}))?$/i.exec(
      text
    ))
  ) {
    return date(
      match[3] ? fullYear(match[3]) : null,
      monthNumber(match[2]),
      Number(match[1])
    )
  }
  // Aug, Aug 2026, Aug 12, 2026
  if (
    (match =
      /^([a-z]+)\.?(?:[\s-]+(\d{1,2}),)?(?:[\s-]*'?(\d{4}|\d{2}))?$/i.exec(
        text
      ))
  ) {
    return date(
      match[3] ? fullYear(match[3]) : null,
      monthNumber(match[1]),
      match[2] ? Number(match[2]) : null
    )
  }
  return null
}

const DAY = 24 * 3600 * 1000

export type PasteResult = {
  chart: GanttChart
  added: number
  /** The names of rows that had no start or end that could be read */
  skipped: string[]
}

/**
 * Rows copied from a spreadsheet: name, start and end, separated by tabs. A
 * row with only a start is a milestone, one with only a name is a group over
 * the rows below it. Dates set where the chart starts when it is replaced.
 */
export function pasteRows(
  chart: GanttChart,
  text: string,
  replace: boolean
): PasteResult {
  const lines = text
    .split(/\r?\n/)
    .map(line => line.split('\t').map(cell => cell.trim()))
    .filter(cells => cells.some(Boolean))
  const read = lines.map(([name = '', start = '', end = '']) => ({
    name: name.replace(/^"(.*)"$/, '$1').replace(/\s+/g, ' '),
    start: readMoment(start),
    end: readMoment(end),
    onlyName: start === '' && end === '',
    unread:
      (start !== '' && !readMoment(start)) || (end !== '' && !readMoment(end)),
  }))
  // the line with the titles of the columns
  if (read.length > 1 && read[0].unread) read.shift()

  const skipped = read.filter(({ unread }) => unread).map(({ name }) => name)
  const good = read.filter(({ unread }) => !unread)

  // years left out are taken from the date before
  let lastYear = chart.startYear
  let lastMonth = replace ? 1 : chart.startPart
  const moments = good.flatMap(({ start, end }) => [start, end])
  for (const moment of moments) {
    if (moment?.kind !== 'date') continue
    if (moment.year === null) {
      moment.year = moment.month < lastMonth - 6 ? lastYear + 1 : lastYear
    }
    lastYear = moment.year
    lastMonth = moment.month
  }

  const { scale } = chart
  const parts = scale === 'months' ? 12 : 4
  const monthIndex = (moment: Moment & { kind: 'date' }) =>
    moment.year! * 12 + moment.month - 1
  const dates = moments.filter(moment => moment?.kind === 'date') as (Moment & {
    kind: 'date'
  })[]
  let { startYear, startPart } = chart
  const dated = scale === 'months' || scale === 'quarters'
  if (replace && dates.length > 0 && dated) {
    const first = Math.min(...dates.map(monthIndex))
    startYear = Math.floor(first / 12)
    startPart = Math.floor((first % 12) / (12 / parts)) + 1
  }
  const dayOf = (moment: Moment & { kind: 'date' }, last: boolean) =>
    moment.day !== null
      ? Date.UTC(moment.year!, moment.month - 1, moment.day) / DAY
      : Date.UTC(moment.year!, moment.month - (last ? 0 : 1), last ? 0 : 1) /
        DAY
  const firstDay = Math.min(...dates.map(moment => dayOf(moment, false)))
  const firstMonth = Math.min(...dates.map(monthIndex))

  const column = (moment: Moment, last: boolean) => {
    if (moment.kind === 'number') return moment.value
    if (scale === 'weeks') {
      return Math.floor((dayOf(moment, last) - firstDay) / 7) + 1
    }
    if (scale === 'semesters') {
      return Math.floor((monthIndex(moment) - firstMonth) / 6) + 1
    }
    const index = Math.floor(monthIndex(moment) / (12 / parts))
    return index - (startYear * parts + startPart - 1) + 1
  }

  const kept = replace ? [] : chart.rows
  let id = chart.rows.reduce((most, row) => Math.max(most, row.id), 0)
  const rows: Row[] = good.map(({ name, start, end, onlyName }) => {
    const from = start ? column(start, false) : end ? column(end, true) : 1
    const to = start && end ? column(end, true) : from
    return {
      id: ++id,
      kind: onlyName ? 'group' : start && end ? 'task' : 'milestone',
      name,
      start: Math.min(from, to),
      end: Math.max(from, to),
      progress: 0,
      after: null,
    }
  })
  rows.forEach((row, index) => {
    if (row.kind !== 'group') return
    const next = rows.findIndex(
      (other, i) => i > index && other.kind === 'group'
    )
    const inside = rows.slice(index + 1, next === -1 ? undefined : next)
    if (inside.length === 0) return
    row.start = Math.min(...inside.map(({ start }) => start))
    row.end = Math.max(...inside.map(({ end }) => end))
  })

  const added = rows.slice(0, MAX_ROWS - kept.length)
  const most = MAX_COLUMNS[scale]
  const needed = Math.max(MIN_COLUMNS, ...added.map(({ end }) => end))
  const columns = Math.min(
    most,
    replace && added.length > 0 ? needed : Math.max(chart.columns, needed)
  )
  const fit = (value: number) => Math.min(Math.max(value, 1), columns)
  return {
    chart:
      added.length === 0
        ? chart
        : {
            ...chart,
            startYear,
            startPart,
            columns,
            rows: [
              ...kept,
              ...added.map(row => ({
                ...row,
                start: fit(row.start),
                end: fit(row.end),
              })),
            ],
          },
    added: added.length,
    skipped: [...skipped, ...rows.slice(added.length).map(({ name }) => name)],
  }
}
