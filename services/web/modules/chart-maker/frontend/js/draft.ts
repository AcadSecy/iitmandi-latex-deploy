// What was typed and chosen in the dialog, and how a plan is made from it

import type { Commas } from '../../../line-fit/frontend/js/table-reading'
import { parseHeading } from '../../../line-fit/frontend/js/units'
import {
  BadCell,
  commasOf,
  emptySheet,
  filledColumns,
  groupsIn,
  namedData,
  numberColumns,
  pointsIn,
  readingsIn,
  Sheet,
} from './chart-data'
import { Colour, LINE_COLOURS, Palette } from './colours'
import {
  ExpressionProblem,
  mathCode,
  readEnd,
  readExpression,
  readNumber,
} from './expression'
import {
  CurveInput,
  LegendPlace,
  Line,
  Mark,
  planBars,
  planBoxes,
  planCurves,
  planHistogram,
  planPie,
  Planned,
  Plan,
  Size,
  Style,
} from './plan'
import type { QuartileMethod } from './statistics'

export type ChartKind = Plan['kind']

export type Curve = {
  id: number
  kind: 'function' | 'data'
  text: string
  from: string
  to: string
  x: number
  y: number
  /** null follows the function or the heading */
  name: string | null
  colour: Colour
  line: Line
  mark: Mark
}

/** A text of null follows the headings of the table */
export type Draft = {
  kind: ChartKind
  sheet: Sheet
  commas: Commas | null
  stacked: boolean
  horizontal: boolean
  hasValues: boolean
  column: number | null
  classes: number | null
  inPercent: boolean
  hasCurve: boolean
  method: QuartileMethod
  toEnds: boolean
  joinSmall: boolean
  curves: Curve[]
  logX: boolean
  logY: boolean
  xFrom: string
  xTo: string
  yFrom: string
  yTo: string
  title: string
  xlabel: string | null
  ylabel: string | null
  caption: string | null
  label: string | null
  size: Size
  palette: Palette
  patterns: boolean
  grid: boolean
  legend: LegendPlace
}

const MARKS: Mark[] = ['*', 'square*', 'triangle*', 'diamond*', 'o', 'square']
const LINES: Line[] = ['solid', 'dashed', 'dotted', 'dash dot']

export const MAX_CURVES = 8

/** Another curve, which looks like none of the others */
export function newCurve(
  curves: Curve[],
  kind: Curve['kind'],
  numbers: number[]
): Curve {
  const id = Math.max(0, ...curves.map(({ id }) => id)) + 1
  const colour =
    LINE_COLOURS.find(
      colour => !curves.some(curve => curve.colour === colour)
    ) ?? LINE_COLOURS[curves.length % LINE_COLOURS.length]
  const functions = curves.filter(({ kind }) => kind === 'function')
  const last = functions[functions.length - 1]
  const usedY = curves.filter(({ kind }) => kind === 'data').map(({ y }) => y)
  const [x = 0, ...others] = numbers
  return {
    id,
    kind,
    text: '',
    from: last?.from ?? '0',
    to: last?.to ?? '10',
    x,
    y: others.find(column => !usedY.includes(column)) ?? others[0] ?? x + 1,
    name: null,
    colour,
    line: kind === 'data' ? 'none' : LINES[functions.length % LINES.length],
    mark: kind === 'data' ? MARKS[usedY.length % MARKS.length] : 'none',
  }
}

export const newDraft = (): Draft => ({
  kind: 'bar',
  sheet: emptySheet(),
  commas: null,
  stacked: false,
  horizontal: false,
  hasValues: false,
  column: null,
  classes: null,
  inPercent: false,
  hasCurve: false,
  method: 'inclusive',
  toEnds: false,
  joinSmall: false,
  curves: [newCurve([], 'function', [])],
  logX: false,
  logY: false,
  xFrom: '',
  xTo: '',
  yFrom: '',
  yTo: '',
  title: '',
  xlabel: null,
  ylabel: null,
  caption: null,
  label: null,
  size: 'normal',
  palette: 'colours',
  patterns: false,
  grid: true,
  legend: 'above',
})

export type CurveProblem =
  | ExpressionProblem
  | { kind: 'ends' }
  | { kind: 'no_points' }

/** Names and labels that follow from the headings, as text */
type Suggested = {
  xlabel: string
  ylabel: string
  /** What the caption can speak of: y and x without their units */
  about: { x: string; y: string } | null
}

export type Worked = {
  planned: Planned<Plan>
  bad: BadCell[]
  commas: Commas
  /** Columns that the chart takes something from, and what */
  uses: Map<number, 'names' | 'numbers' | 'readings' | 'group' | 'x' | 'y'>
  suggested: Suggested
  curveProblems: Map<number, CurveProblem>
  /** Names of curves as they stand in the legend */
  curveNames: Map<number, string>
  /** Empty cells that count as 0 in stacked bars */
  hasGaps: boolean
}

const nameOf = (heading: string) => parseHeading(heading).name
const aboutOf = (x: string, y: string) =>
  x && y ? { x: nameOf(x), y: nameOf(y) } : null

/** Words that the dialog gives in the language of the page */
export type Words = { other: string; count: string; percent: string }

export function workOut(draft: Draft, words: Words): Worked {
  const { kind, sheet } = draft
  const commas = commasOf(sheet, draft.commas)
  const style: Style = {
    size: draft.size,
    palette: draft.palette,
    patterns: draft.patterns,
    grid: draft.grid,
    legend: draft.legend,
  }
  const worked: Omit<Worked, 'planned'> = {
    bad: [],
    commas,
    uses: new Map(),
    suggested: { xlabel: '', ylabel: '', about: null },
    curveProblems: new Map(),
    curveNames: new Map(),
    hasGaps: false,
  }
  const filled = filledColumns(sheet)
  const head = (column: number) => sheet.heads[column]?.trim() ?? ''

  if (kind === 'bar' || kind === 'pie') {
    const data = namedData(sheet, commas)
    const numbers = filled.filter(column => column > 0)
    worked.uses.set(0, 'names')
    for (const column of kind === 'pie' ? numbers.slice(0, 1) : numbers) {
      worked.uses.set(column, 'numbers')
    }
    if (numbers.length === 0) worked.uses.set(1, 'numbers')
    worked.bad = data.bad.filter(({ column }) => worked.uses.has(column))
    const y = numbers.length === 1 || kind === 'pie' ? head(numbers[0]) : ''
    worked.suggested = {
      xlabel: head(0),
      ylabel: y,
      about: aboutOf(head(0), y),
    }
    if (kind === 'pie') {
      return {
        ...worked,
        planned: planPie(
          data,
          { joinSmall: draft.joinSmall, other: words.other },
          style
        ),
      }
    }
    worked.hasGaps =
      draft.stacked &&
      data.series.length > 1 &&
      data.series.some(({ values }) => values.includes(null))
    if (draft.horizontal) {
      const { xlabel, ylabel } = worked.suggested
      worked.suggested.xlabel = ylabel
      worked.suggested.ylabel = xlabel
    }
    return { ...worked, planned: planBars(data, draft, style) }
  }

  if (kind === 'histogram') {
    const columns = numberColumns(sheet, commas)
    const column =
      draft.column !== null && columns.includes(draft.column)
        ? draft.column
        : // a first column 1, 2, 3 ... only counts the readings
          (columns.find(column => !isCounting(sheet, column)) ?? columns[0])
    worked.uses.set(column ?? 0, 'readings')
    const { values, bad } =
      column === undefined
        ? { values: [], bad: [] }
        : readingsIn(sheet, column, commas)
    worked.bad = bad
    const xlabel = column === undefined ? '' : head(column)
    worked.suggested = {
      xlabel,
      ylabel: draft.inPercent ? words.percent : words.count,
      about: xlabel ? { x: nameOf(xlabel), y: '' } : null,
    }
    return {
      ...worked,
      planned:
        values.length === 0
          ? { problem: { kind: 'no_data' } }
          : planHistogram(values, draft, style),
    }
  }

  if (kind === 'box') {
    const { groups, heads, bad } = groupsIn(sheet, commas)
    worked.bad = bad
    const numbers = numberColumns(sheet, commas)
    if (numbers.length === 1 && filled[0] < numbers[0]) {
      worked.uses.set(filled[0], 'names')
      worked.uses.set(numbers[0], 'readings')
    } else {
      for (const column of numbers.length ? numbers : [0, 1]) {
        worked.uses.set(column, 'group')
      }
    }
    worked.suggested = {
      xlabel: heads[0],
      ylabel: heads[1],
      about: aboutOf(heads[0], heads[1]),
    }
    return { ...worked, planned: planBoxes(groups, draft, style) }
  }

  const inputs: CurveInput[] = []
  let inPi = false
  const heads = { x: '', y: [] as string[] }
  for (const curve of draft.curves) {
    const { id, name, colour, line, mark } = curve
    const look = {
      colour,
      line: mark === 'none' && line === 'none' ? ('solid' as const) : line,
      mark,
    }
    if (curve.kind === 'function') {
      const result = readExpression(curve.text)
      if ('problem' in result) {
        worked.curveProblems.set(id, result.problem)
        continue
      }
      const suggested = `$${mathCode(result.expression)}$`
      worked.curveNames.set(id, suggested)
      const from = readEnd(curve.from)
      const to = readEnd(curve.to)
      if (!from || !to || from.value >= to.value) {
        worked.curveProblems.set(id, { kind: 'ends' })
        continue
      }
      inPi ||= from.hasPi || to.hasPi
      inputs.push({
        ...look,
        kind: 'function',
        name: name ?? suggested,
        expression: result.expression,
        from: from.value,
        to: to.value,
        ends: [from.code, to.code],
      })
    } else {
      const width = sheet.heads.length
      const x = Math.min(curve.x, width - 1)
      const y = Math.min(curve.y, width - 1)
      worked.uses.set(x, 'x')
      worked.uses.set(y, 'y')
      const { points, bad } = pointsIn(sheet, x, y, commas)
      worked.bad.push(...bad)
      const suggested = head(y)
      worked.curveNames.set(id, suggested)
      if (points.length === 0) {
        worked.curveProblems.set(id, { kind: 'no_points' })
        continue
      }
      heads.x ||= head(x)
      heads.y.push(head(y))
      inputs.push({ ...look, kind: 'data', name: name ?? suggested, points })
    }
  }
  const hasFunctions = inputs.some(({ kind }) => kind === 'function')
  worked.suggested = {
    xlabel: heads.x || (hasFunctions ? '$x$' : ''),
    ylabel:
      heads.y.length === 1
        ? heads.y[0]
        : hasFunctions && !heads.y.length
          ? '$y$'
          : '',
    about: heads.y.length === 1 ? aboutOf(heads.x, heads.y[0]) : null,
  }
  const end = (text: string) => (text.trim() ? readNumber(text) : null)
  return {
    ...worked,
    planned: planCurves(
      inputs,
      {
        logX: draft.logX,
        logY: draft.logY,
        xRange: [end(draft.xFrom), end(draft.xTo)],
        yRange: [end(draft.yFrom), end(draft.yTo)],
        inPi,
      },
      style
    ),
  }
}

const isCounting = (sheet: Sheet, column: number) => {
  const cells = sheet.rows
    .map(row => row[column].trim())
    .filter(cell => cell !== '')
  return cells.length > 2 && cells.every((cell, i) => cell === String(i + 1))
}
