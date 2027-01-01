import { DEFAULT_FLOAT, GanttChart, Row, RowKind } from './gantt-code'

export type StarterId = 'lab' | 'btech' | 'phd' | 'empty'

export const STARTERS: { id: StarterId; label: string }[] = [
  { id: 'btech', label: 'gantt_starter_btech' },
  { id: 'phd', label: 'gantt_starter_phd' },
  { id: 'lab', label: 'gantt_starter_lab' },
  { id: 'empty', label: 'gantt_starter_empty' },
]

type Line = [
  kind: RowKind,
  name: string,
  start: number,
  end: number,
  /** The number of the line, from 1, that must be finished first */
  after?: number,
]

const rows = (lines: Line[]): Row[] =>
  lines.map(([kind, name, start, end, after], index) => ({
    id: index + 1,
    kind,
    name,
    start,
    end,
    progress: 0,
    after: after ?? null,
  }))

// The first month of the running academic year
const startYear = (now: Date) =>
  now.getMonth() >= 5 ? now.getFullYear() : now.getFullYear() - 1

export function starter(id: StarterId, now = new Date()): GanttChart {
  const base = {
    startYear: startYear(now),
    startPart: 8,
    style: 'blue',
    showProgress: false,
    compact: false,
    float: DEFAULT_FLOAT,
    caption: 'Work plan',
    label: 'fig:work-plan',
  }
  switch (id) {
    case 'btech':
      return {
        ...base,
        scale: 'months',
        columns: 10,
        rows: rows([
          ['group', 'Semester 7', 1, 5],
          ['task', 'Literature survey', 1, 2],
          ['task', 'Problem statement', 2, 3],
          ['task', 'First prototype', 4, 5, 3],
          ['milestone', 'Mid evaluation', 5, 5, 4],
          ['group', 'Semester 8', 6, 10],
          ['task', 'Improve the design', 6, 7],
          ['task', 'Experiments', 7, 9],
          ['task', 'Write the report', 8, 10],
          ['milestone', 'Final evaluation', 10, 10, 9],
        ]),
      }
    case 'phd':
      return {
        ...base,
        scale: 'quarters',
        startPart: 3,
        columns: 16,
        rows: rows([
          ['group', 'Foundations', 1, 5],
          ['task', 'Course work', 1, 3],
          ['task', 'Literature review', 2, 5],
          ['milestone', 'Comprehensive exam', 4, 4],
          ['group', 'Research', 5, 13],
          ['task', 'First study', 5, 8],
          ['task', 'Second study', 8, 11],
          ['task', 'Third study', 11, 13],
          ['milestone', 'Journal paper', 9, 9, 6],
          ['group', 'Thesis', 13, 16],
          ['task', 'Write the thesis', 13, 15],
          ['milestone', 'Submission', 15, 15, 11],
          ['milestone', 'Defence', 16, 16],
        ]),
      }
    case 'lab':
      return {
        ...base,
        scale: 'weeks',
        columns: 12,
        rows: rows([
          ['task', 'Read and plan', 1, 2],
          ['task', 'Order the parts', 2, 3],
          ['task', 'Build the setup', 4, 6, 2],
          ['milestone', 'Setup works', 6, 6, 3],
          ['task', 'Measurements', 7, 9, 4],
          ['task', 'Data analysis', 8, 10],
          ['task', 'Report', 10, 12],
          ['milestone', 'Talk and demo', 12, 12, 7],
        ]),
      }
    default:
      return {
        ...base,
        scale: 'weeks',
        columns: 12,
        rows: rows([['task', 'First task', 1, 3]]),
      }
  }
}

/** A label that the document does not use yet */
export function freeLabel(doc: string, label = 'fig:work-plan') {
  let candidate = label
  for (let n = 2; doc.includes(`\\label{${candidate}}`); n++) {
    candidate = `${label}-${n}`
  }
  return candidate
}
