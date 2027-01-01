import type { TFunction } from 'i18next'
import { columnDate, GanttChart, MONTHS, Row } from './gantt-code'

/** What a column is called: Week 3, Aug 2026, Q1 2027 or Semester 2 */
export function columnName(t: TFunction, chart: GanttChart, column: number) {
  if (chart.scale === 'weeks') return t('gantt_week', { number: column })
  if (chart.scale === 'semesters') {
    return t('gantt_semester', { number: column })
  }
  const { year, part } = columnDate(chart, column)
  return chart.scale === 'months'
    ? `${MONTHS[part - 1]} ${year}`
    : `Q${part} ${year}`
}

/** When a row takes place */
export function placeName(t: TFunction, chart: GanttChart, row: Row) {
  const end = columnName(t, chart, row.end)
  if (row.kind === 'milestone') return t('gantt_at_end_of', { time: end })
  if (row.start === row.end) return end
  return t('gantt_from_to', {
    start: columnName(t, chart, row.start),
    end,
  })
}

export const rowName = (t: TFunction, row: Row) =>
  row.name.trim() || t('gantt_no_name')
