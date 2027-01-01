// Writes a flowchart as a tikzpicture. read-code.ts reads exactly this again.
import type { PreambleNeeds } from '../../../editor-toolbox/frontend/js/preamble-needs'
import {
  arrowLabelBox,
  Box,
  Chart,
  chartBox,
  Colour,
  Kind,
  KINDS,
  COLOURS,
  Route,
  routeArrows,
  Shape,
  shapeBox,
  TEXT_WIDTHS,
} from './chart'
import { isInvalidLabel, labelCode, labelLines } from './label'

export type Figure = { caption: string; label: string }
/** What the chart stands in: a figure of its own, a centred line, or nothing */
export type Frame = { figure: Figure } | 'center' | 'bare'
/** The space on the page, in centimetres */
export type Area = {
  width: number
  height: number
  /** How much of \\textheight a chart that is too high may take */
  share: number
}

export const BASE_OPTIONS = [
  'font=\\small',
  'thick',
  'every node/.style={align=flush center}',
]
export const ARROW_TIP = '>=Stealth'

const cm = (length: number) => `${number(length)}cm`

const KIND_OPTIONS: Record<Kind, string> = {
  start: 'rounded corners=5mm, inner sep=2mm, minimum height=1cm',
  process: 'inner sep=2mm, minimum height=1cm',
  decision: 'diamond, aspect=2, inner sep=1pt',
  data: 'trapezium, trapezium left angle=70, trapezium right angle=110, trapezium stretches body, inner sep=2mm, minimum height=1cm',
  state: 'circle, inner sep=1pt, minimum size=1.2cm',
  note: 'inner sep=3pt',
}

const COLOUR_OPTIONS: Record<Colour, string> = {
  plain: 'draw',
  grey: 'draw=black!65, fill=black!8',
  blue: 'draw=blue!50!black, fill=blue!8',
  green: 'draw=teal!70!black, fill=teal!12',
  orange: 'draw=orange!75!black, fill=orange!16',
  red: 'draw=red!60!black, fill=red!9',
}

export const kindStyle = (kind: Kind) =>
  `${kind}/.style={${KIND_OPTIONS[kind]}, text width=${cm(TEXT_WIDTHS[kind].normal)}}`
export const colourName = (colour: Colour) => `${colour} box`
export const colourStyle = (colour: Colour) =>
  `${colourName(colour)}/.style={${COLOUR_OPTIONS[colour]}}`

/** The lines and fills of colourStyle on white paper, for the drawing */
export const PAPER_COLOURS: Record<Colour, { line: string; fill: string }> = {
  plain: { line: '#000000', fill: '#ffffff' },
  grey: { line: '#595959', fill: '#ebebeb' },
  blue: { line: '#000080', fill: '#ebebff' },
  green: { line: '#005959', fill: '#e0f0f0' },
  orange: { line: '#bf6000', fill: '#ffebd6' },
  red: { line: '#990000', fill: '#ffe8e8' },
}

function number(value: number) {
  const rounded = Math.round(value * 100) / 100
  return String(rounded === 0 ? 0 : rounded)
}

const SMALL_WORDS = new Set(['a', 'an', 'the', 'of', 'to', 'and', 'is'])

/** A name for every node, made of the first words of its label */
export function nodeNames(shapes: Shape[]): Map<string, string> {
  const names = new Map<string, string>()
  const used = new Set<string>()
  for (const { id, kind, label } of shapes) {
    const all =
      label
        .replace(/\$[^$]*\$/g, ' ')
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .match(/[a-z0-9]+/g) ?? []
    // a shape can be called just A
    const words =
      all.length === 1 && all[0].length === 1
        ? all
        : all.filter(word => !SMALL_WORDS.has(word))
    let name = ''
    for (const word of words.slice(0, 3)) {
      if (name && name.length + word.length > 18) break
      name = name ? `${name}-${word}` : word.slice(0, 18)
    }
    name ||= kind
    let unique = name
    for (let i = 2; used.has(unique); i++) unique = `${name}-${i}`
    used.add(unique)
    names.set(id, unique)
  }
  return names
}

const scaled = (chart: Chart, x: number, y: number): Chart => ({
  ...chart,
  shapes: chart.shapes.map(shape => ({
    ...shape,
    x: shape.x * x,
    y: shape.y * y,
  })),
})

/** Whether the shapes still keep their distance when they move closer */
function keepsApart(before: Chart, after: Chart, gaps: Map<string, number>) {
  const distance = (a: Box, b: Box) =>
    Math.max(
      a.left - b.right,
      b.left - a.right,
      a.top - b.bottom,
      b.top - a.bottom
    )
  const boxes = after.shapes.map(shapeBox)
  const boxesBefore = before.shapes.map(shapeBox)
  return boxes.every((box, i) =>
    boxes.slice(0, i).every((other, j) => {
      const now = distance(box, other)
      const key = [before.shapes[i].id, before.shapes[j].id].sort().join(' ')
      return (
        now >= (gaps.get(key) ?? 0.6) ||
        now >= distance(boxesBefore[i], boxesBefore[j]) - 0.001
      )
    })
  )
}

export type Fit = {
  x: number
  y: number
  /** What the whole picture is shrunk to, when closer shapes are not enough */
  resize: 'width' | 'height' | null
  /** The size it is then printed at, in percent */
  percent: number
}

/** How the chart is made to fit on the page */
export function fitChart(
  chart: Chart,
  routes: Map<string, Route>,
  area: Area
): Fit {
  const gaps = new Map<string, number>()
  // the sides stay as they are in the dialog
  const fixed: Chart = {
    ...chart,
    arrows: chart.arrows.map(arrow => {
      const route = routes.get(arrow.id)
      const label = route && arrowLabelBox(arrow.label, route)
      if (label) {
        gaps.set(
          [arrow.from, arrow.to].sort().join(' '),
          Math.max(0.6, label.right - label.left + 0.3)
        )
      }
      return route && !arrow.straight
        ? { ...arrow, fromSide: route.fromSide, toSide: route.toSide }
        : arrow
    }),
  }
  const size = (x: number, y: number) => {
    const box = chartBox(scaled(fixed, x, y))
    return {
      width: box ? box.right - box.left : 0,
      height: box ? box.bottom - box.top : 0,
    }
  }
  const tighten = (
    sizeAt: (factor: number) => number,
    limit: number,
    at: (factor: number) => Chart
  ) => {
    let factor = 1
    for (let percent = 95; percent >= 50 && sizeAt(factor) > limit; ) {
      if (!keepsApart(fixed, at(percent / 100), gaps)) break
      factor = percent / 100
      percent -= 5
    }
    return factor
  }
  const x = tighten(
    factor => size(factor, 1).width,
    area.width,
    factor => scaled(fixed, factor, 1)
  )
  const y = tighten(
    factor => size(x, factor).height,
    area.height,
    factor => scaled(fixed, x, factor)
  )
  const { width, height } = size(x, y)
  const tooWide = width / area.width
  const tooHigh = height / area.height
  return {
    x,
    y,
    resize:
      Math.max(tooWide, tooHigh) <= 1.005
        ? null
        : tooWide >= tooHigh
          ? 'width'
          : 'height',
    percent: Math.min(100, Math.round(100 / Math.max(tooWide, tooHigh))),
  }
}

const OPERATORS = { horizontal: '-|', vertical: '|-' }

function arrowLines(chart: Chart, names: Map<string, string>, fit: Fit) {
  // relative steps are measured on paper and written in the picture's units
  const routes = routeArrows(chart)
  const onPaper = scaled(
    {
      ...chart,
      arrows: chart.arrows.map(arrow => {
        const route = routes.get(arrow.id)
        return route && !arrow.straight
          ? { ...arrow, fromSide: route.fromSide, toSide: route.toSide }
          : arrow
      }),
    },
    fit.x,
    fit.y
  )
  const paperRoutes = routeArrows(onPaper)
  return chart.arrows.flatMap(arrow => {
    const route = paperRoutes.get(arrow.id)
    const from = names.get(arrow.from)
    const to = names.get(arrow.to)
    if (!route || !from || !to) return []
    const label = labelCode(arrow.label)
    const node = (place: string) =>
      label ? ` node[${place}${route.labelSide}] {${label}}` : ''
    const options = arrow.dashed ? '->, dashed' : '->'
    const start = `\\draw[${options}] (${from}`
    if (route.way === 'direct') return `${start}) --${node('')} (${to});`

    const leavesUpOrDown =
      route.fromSide === 'north' || route.fromSide === 'south'
    const step =
      route.way === 'corner'
        ? ''
        : leavesUpOrDown
          ? ` -- ++(0,${number(-route.out / fit.y)})`
          : ` -- ++(${number(route.out / fit.x)},0)`
    // after a first step the way goes on across it
    const goesAcross = leavesUpOrDown === (route.way === 'detour')
    const operator = goesAcross ? OPERATORS.horizontal : OPERATORS.vertical
    return (
      `${start}.${route.fromSide})${step} ${operator}` +
      `${node(route.labelLast ? 'pos=0.75, ' : 'pos=0.25, ')} (${to}.${route.toSide});`
    )
  })
}

export const isInvalidFigureLabel = (label: string) =>
  !/^[A-Za-z0-9:_./-]*$/.test(label.trim())

export function isInvalidChart({ shapes, arrows }: Chart) {
  return [...shapes, ...arrows].some(({ label }) => isInvalidLabel(label))
}

const isBlank = (label: string) => labelLines(label)?.length === 0

/** The LaTeX of the chart, or null when it is empty or a label is broken */
export function flowchartCode(
  chart: Chart,
  frame: Frame,
  area: Area
): string | null {
  if (chart.shapes.length === 0 || isInvalidChart(chart)) return null
  const names = nodeNames(chart.shapes)
  const fit = fitChart(chart, routeArrows(chart), area)
  const kinds = KINDS.filter(kind => chart.shapes.some(s => s.kind === kind))
  const colours = COLOURS.filter(colour =>
    chart.shapes.some(s => s.kind !== 'note' && s.colour === colour)
  )

  const base = [...BASE_OPTIONS]
  if (chart.arrows.length > 0) base.splice(2, 0, ARROW_TIP)
  if (fit.y !== 1) base.unshift(`y=${cm(fit.y)}`)
  if (fit.x !== 1) base.unshift(`x=${cm(fit.x)}`)
  const picture = [
    '\\begin{tikzpicture}[',
    `  ${base.join(', ')},`,
    ...kinds.map(kind => `  ${kindStyle(kind)},`),
    ...colours.map(colour => `  ${colourStyle(colour)},`),
    ']',
    ...chart.shapes.map(shape => {
      const options: string[] = [shape.kind]
      if (shape.kind !== 'note') options.push(colourName(shape.colour))
      if (shape.width !== 'normal') {
        options.push(`text width=${cm(TEXT_WIDTHS[shape.kind][shape.width])}`)
      }
      return (
        `  \\node[${options.join(', ')}] (${names.get(shape.id)}) at ` +
        `(${number(shape.x)},${number(-shape.y)}) {${labelCode(shape.label)}};`
      )
    }),
    ...arrowLines(chart, names, fit).map(line => `  ${line}`),
    '\\end{tikzpicture}',
  ]
  if (fit.resize) {
    const size =
      fit.resize === 'width'
        ? '{\\linewidth}{!}'
        : `{!}{${area.share}\\textheight}`
    picture.unshift(`\\resizebox${size}{%`)
    picture[picture.length - 1] += '%'
    picture.push('}')
  }
  if (frame === 'bare') return picture.join('\n')

  const lines = picture.map(line => `  ${line}`)
  if (frame === 'center') {
    return ['\\begin{center}', ...lines, '\\end{center}'].join('\n')
  }
  const { caption, label } = frame.figure
  return [
    '\\begin{figure}[htbp]',
    '  \\centering',
    ...lines,
    ...(isBlank(caption) ? [] : [`  \\caption{${labelCode(caption)}}`]),
    // without a caption it would stand for the number of the section
    ...(label.trim() && !isBlank(caption)
      ? [`  \\label{${label.trim()}}`]
      : []),
    '\\end{figure}',
  ].join('\n')
}

/** The TikZ libraries that the chart needs */
export function flowchartNeeds({ shapes, arrows }: Chart): PreambleNeeds {
  const tikzLibraries: string[] = []
  if (shapes.some(({ kind }) => kind === 'decision' || kind === 'data')) {
    tikzLibraries.push('shapes.geometric')
  }
  if (arrows.length > 0) tikzLibraries.push('arrows.meta')
  return {
    packages: [{ name: 'tikz', alternatives: TIKZ_LOADERS }],
    tikzLibraries,
  }
}

const TIKZ_LOADERS = ['pgfplots', 'tikz-cd', 'circuitikz', 'pgfgantt']
