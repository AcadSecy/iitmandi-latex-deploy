// The flowchart as the dialog keeps it, and its geometry: how big each shape
// is and which way each arrow runs. Lengths are centimetres on paper, x to
// the right and y down. The sizes follow the TikZ styles in tikz-code.ts.
import { lineWidth, labelLines, wrapLabel } from './label'

export const KINDS = [
  'start',
  'process',
  'decision',
  'data',
  'state',
  'note',
] as const
export type Kind = (typeof KINDS)[number]

export const COLOURS = [
  'plain',
  'grey',
  'blue',
  'green',
  'orange',
  'red',
] as const
export type Colour = (typeof COLOURS)[number]

export const WIDTHS = ['narrow', 'normal', 'wide'] as const
export type Width = (typeof WIDTHS)[number]

export const SIDES = ['south', 'east', 'west', 'north'] as const
export type Side = (typeof SIDES)[number]

export type Shape = {
  id: string
  kind: Kind
  /** The middle of the shape */
  x: number
  y: number
  label: string
  colour: Colour
  width: Width
}

export type Arrow = {
  id: string
  from: string
  to: string
  label: string
  straight: boolean
  dashed: boolean
  /** The sides it leaves from and arrives at; null picks the best one */
  fromSide: Side | null
  toSide: Side | null
}

export type Chart = { shapes: Shape[]; arrows: Arrow[] }

export type Point = { x: number; y: number }
export type Box = { left: number; right: number; top: number; bottom: number }

export const EMPTY_CHART: Chart = { shapes: [], arrows: [] }
export const MAX_SHAPES = 60
/** Shapes snap to a grid with this distance */
export const GRID = 0.5

export const snap = (value: number) => Math.round(value / GRID) * GRID

/** The width of the text in each kind of shape */
export const TEXT_WIDTHS: Record<Kind, Record<Width, number>> = {
  start: { narrow: 1.6, normal: 2.6, wide: 4.2 },
  process: { narrow: 1.6, normal: 2.6, wide: 4.2 },
  decision: { narrow: 1.6, normal: 2.2, wide: 3.2 },
  data: { narrow: 1.4, normal: 2.2, wide: 3.8 },
  state: { narrow: 0.9, normal: 1.3, wide: 2 },
  note: { narrow: 1.6, normal: 2.6, wide: 4.2 },
}

const FIRST_LINE = 0.28
export const LINE_HEIGHT = 0.387
const BOX_SEP = 0.2
const THIN_SEP = 0.035
const MIN_HEIGHT = 1
const MIN_CIRCLE = 1.2
/** How far a parallelogram leans to each side of its middle, per height */
const LEAN = 0.182

export type Size = {
  /** From the middle to where the arrows on that side start */
  halfWidth: number
  halfHeight: number
  /** For a parallelogram: how far its top is moved to the right */
  lean: number
}

export function shapeSize({
  kind,
  label,
  width,
}: Pick<Shape, 'kind' | 'label' | 'width'>): Size {
  const textWidth = TEXT_WIDTHS[kind][width]
  const lines = Math.max(1, wrapLabel(label, textWidth).length)
  const textHeight = FIRST_LINE + (lines - 1) * LINE_HEIGHT
  const boxHeight = Math.max(MIN_HEIGHT, textHeight + 2 * BOX_SEP)
  if (kind === 'decision') {
    const halfHeight =
      textHeight / 2 + THIN_SEP + (textWidth / 2 + THIN_SEP) / 2
    return { halfWidth: 2 * halfHeight, halfHeight, lean: 0 }
  }
  if (kind === 'state') {
    const radius = Math.max(
      MIN_CIRCLE / 2,
      Math.hypot(textWidth / 2 + THIN_SEP, textHeight / 2 + THIN_SEP)
    )
    return { halfWidth: radius, halfHeight: radius, lean: 0 }
  }
  if (kind === 'data') {
    const lean = LEAN * (textHeight + 2 * BOX_SEP)
    return {
      halfWidth: textWidth / 2 + BOX_SEP + lean,
      halfHeight: boxHeight / 2,
      lean,
    }
  }
  if (kind === 'note') {
    return {
      halfWidth: textWidth / 2 + 0.105,
      halfHeight: textHeight / 2 + 0.105,
      lean: 0,
    }
  }
  return {
    halfWidth: textWidth / 2 + BOX_SEP,
    halfHeight: boxHeight / 2,
    lean: 0,
  }
}

export function shapeBox(shape: Shape): Box {
  const { halfWidth, halfHeight, lean } = shapeSize(shape)
  return {
    left: shape.x - halfWidth - lean,
    right: shape.x + halfWidth + lean,
    top: shape.y - halfHeight,
    bottom: shape.y + halfHeight,
  }
}

const isVertical = (side: Side) => side === 'north' || side === 'south'
/** 1 for the sides on which the coordinates grow, -1 for the others */
const outward = (side: Side) => (side === 'south' || side === 'east' ? 1 : -1)

export function port(shape: Shape, side: Side): Point {
  const { halfWidth, halfHeight } = shapeSize(shape)
  return isVertical(side)
    ? { x: shape.x, y: shape.y + outward(side) * halfHeight }
    : { x: shape.x + outward(side) * halfWidth, y: shape.y }
}

/** Where the line from the middle of a shape to `towards` leaves the shape */
function borderPoint(shape: Shape, towards: Point): Point {
  const { halfWidth, halfHeight, lean } = shapeSize(shape)
  const dx = towards.x - shape.x
  const dy = towards.y - shape.y
  if (dx === 0 && dy === 0) return { x: shape.x, y: shape.y }
  let factor: number
  if (shape.kind === 'state') {
    factor = halfWidth / Math.hypot(dx, dy)
  } else if (shape.kind === 'decision') {
    factor = 1 / (Math.abs(dx) / halfWidth + Math.abs(dy) / halfHeight)
  } else {
    // the slanted sides of a parallelogram: x + lean * y / halfHeight
    const across = Math.abs(dx + (lean * dy) / halfHeight)
    factor = Math.min(
      across > 0 ? halfWidth / across : Infinity,
      dy !== 0 ? halfHeight / Math.abs(dy) : Infinity
    )
  }
  return { x: shape.x + dx * factor, y: shape.y + dy * factor }
}

/**
 * The way of an arrow:
 * - direct: a straight line
 * - corner: out of one side, one corner, into another side
 * - detour: `out` centimetres out of the side first, then around a corner
 */
export type Route = {
  way: 'direct' | 'corner' | 'detour'
  fromSide: Side
  toSide: Side
  out: number
  points: Point[]
  /** The middle of the part that carries the label, and the side it is on */
  labelAt: Point
  labelSide: LabelSide
  /** Whether that part is the last one, in place of the one before it */
  labelLast: boolean
}
export type LabelSide =
  | 'above'
  | 'left'
  | 'right'
  | 'above left'
  | 'above right'

const middle = (a: Point, b: Point) => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
})

const DETOUR = 0.75

type Segment = [Point, Point]
const segments = (points: Point[]): Segment[] =>
  points.slice(1).map((point, index) => [points[index], point])

function crossesBox([a, b]: Segment, box: Box, margin: number) {
  return (
    Math.max(a.x, b.x) > box.left - margin &&
    Math.min(a.x, b.x) < box.right + margin &&
    Math.max(a.y, b.y) > box.top - margin &&
    Math.min(a.y, b.y) < box.bottom + margin
  )
}

/** Whether two upright or level lines lie on each other for a while */
function overlaps([a, b]: Segment, [c, d]: Segment) {
  const level = Math.abs(a.y - b.y) < 0.01
  if (level !== Math.abs(c.y - d.y) < 0.01) return false
  const [along, across]: ('x' | 'y')[] = level ? ['x', 'y'] : ['y', 'x']
  return (
    Math.abs(a[across] - c[across]) < 0.15 &&
    Math.min(Math.max(a[along], b[along]), Math.max(c[along], d[along])) -
      Math.max(Math.min(a[along], b[along]), Math.min(c[along], d[along])) >
      0.1
  )
}

/** Whether an upright and a level line go through each other */
function crosses(one: Segment, other: Segment) {
  const isLevel = ([a, b]: Segment) => Math.abs(a.y - b.y) < 0.01
  if (isLevel(one) === isLevel(other)) return false
  const [[a, b], [c, d]] = isLevel(one) ? [one, other] : [other, one]
  return (
    c.x > Math.min(a.x, b.x) + 0.05 &&
    c.x < Math.max(a.x, b.x) - 0.05 &&
    a.y > Math.min(c.y, d.y) + 0.05 &&
    a.y < Math.max(c.y, d.y) - 0.05
  )
}

type Placed = { shape: Shape; box: Box }

function routeBetween(
  from: Shape,
  to: Shape,
  fromSide: Side,
  toSide: Side,
  shapes: Placed[],
  otherLines: Segment[]
): Route {
  const start = port(from, fromSide)
  const end = port(to, toSide)
  const vertical = isVertical(fromSide)
  const [along, across]: ('x' | 'y')[] = vertical ? ['y', 'x'] : ['x', 'y']
  const direction = outward(fromSide)
  const base = { fromSide, toSide, out: 0, labelLast: false }

  if (vertical !== isVertical(toSide)) {
    const corner = vertical
      ? { x: start.x, y: end.y }
      : { x: end.x, y: start.y }
    return {
      ...base,
      way: 'corner',
      points: [start, corner, end],
      labelAt: middle(start, corner),
      labelSide: vertical ? 'right' : 'above',
    }
  }

  const gap = (end[along] - start[along]) * direction
  const facing = outward(toSide) !== direction
  if (facing && gap > 0 && Math.abs(start[across] - end[across]) < 0.05) {
    return {
      ...base,
      way: 'direct',
      points: [start, end],
      labelAt: middle(start, end),
      labelSide: vertical ? 'right' : 'above',
    }
  }

  let turn: number
  if (facing) {
    turn = start[along] + direction * (gap > 0.4 ? gap / 2 : DETOUR)
  } else {
    // past both shapes, and past whatever else is in the way
    const far = direction > 0 ? Math.max : Math.min
    turn = far(start[along], end[along]) + direction * DETOUR
    const line = (): Segment => [
      { ...start, [along]: turn },
      { ...end, [along]: turn },
    ]
    for (let tries = 0; tries < shapes.length + 5; tries++) {
      const inTheWay = shapes.find(({ box }) => crossesBox(line(), box, 0.2))
      if (inTheWay) {
        const edge = vertical
          ? direction > 0
            ? inTheWay.box.bottom
            : inTheWay.box.top
          : direction > 0
            ? inTheWay.box.right
            : inTheWay.box.left
        turn = edge + direction * DETOUR
      } else if (otherLines.some(other => overlaps(line(), other))) {
        turn += direction * 0.4
      } else {
        break
      }
    }
  }
  const first = { ...start, [along]: turn }
  const second = { ...end, [along]: turn }
  return {
    ...base,
    way: 'detour',
    out: turn - start[along],
    points: [start, first, second, end],
    labelAt: middle(first, second),
    labelSide: vertical ? 'above' : direction < 0 && !facing ? 'left' : 'right',
  }
}

/** Whether most arrows of the chart run to the right rather than down */
export function runsToTheRight({ shapes, arrows }: Chart) {
  const byId = new Map(shapes.map(shape => [shape.id, shape]))
  let balance = 0
  for (const { from, to } of arrows) {
    const a = byId.get(from)
    const b = byId.get(to)
    if (!a || !b) continue
    // shapes are wider than high, and so are the distances between them
    balance += Math.sign(Math.abs(b.x - a.x) - 1.6 * Math.abs(b.y - a.y))
  }
  return balance > 0
}

function routeCost(
  route: Route,
  from: Shape,
  to: Shape,
  shapes: Placed[],
  right: boolean,
  otherLines: Segment[],
  portsInUse: (shape: Shape, side: Side) => { out: number; in: number }
) {
  const lines = segments(route.points)
  let cost = 0
  for (const line of lines) {
    cost +=
      0.5 * (Math.abs(line[0].x - line[1].x) + Math.abs(line[0].y - line[1].y))
    for (const { shape, box } of shapes) {
      // the sides of a parallelogram lean out of the way of its own arrows
      const lean = shape === from || shape === to ? shapeSize(shape).lean : 0
      const inner = { ...box, left: box.left + lean, right: box.right - lean }
      if (crossesBox(line, inner, -0.05)) cost += 12
    }
    for (const other of otherLines) if (crosses(line, other)) cost += 2.5
  }
  cost += 1.2 * (lines.length - 1)
  const [ahead, behind] = right ? ['east', 'west'] : ['south', 'north']
  if (route.fromSide !== ahead) cost += from.kind === 'decision' ? 0 : 2
  if (route.toSide !== behind) cost += 1.5
  // an arrow that arrives where another one leaves is hard to follow
  const leaving = portsInUse(from, route.fromSide)
  const arriving = portsInUse(to, route.toSide)
  cost += 4 * (leaving.in > 0 ? 1 : 0) + 4 * (arriving.out > 0 ? 1 : 0)
  cost += (from.kind === 'decision' ? 3 : 0.5) * leaving.out
  return cost
}

function straightRoute(from: Shape, to: Shape): Route {
  const start = borderPoint(from, to)
  const end = borderPoint(to, from)
  const dx = end.x - start.x
  const dy = end.y - start.y
  return {
    way: 'direct',
    fromSide: Math.abs(dx) > Math.abs(dy) ? 'east' : 'south',
    toSide: Math.abs(dx) > Math.abs(dy) ? 'west' : 'north',
    out: 0,
    points: [start, end],
    labelAt: middle(start, end),
    labelLast: false,
    labelSide:
      Math.abs(dx) < 0.3
        ? 'right'
        : Math.abs(dy) < 0.3
          ? 'above'
          : dx * dy > 0
            ? 'above right'
            : 'above left',
  }
}

/** Moves a label that has no room on the first part of a corner to the last */
function withRoomForLabel(route: Route, label: string): Route {
  if (route.way !== 'corner' || label.trim() === '') return route
  const [start, corner, end] = route.points
  const length = (a: Point, b: Point) => Math.abs(a.x - b.x + a.y - b.y)
  const upright = isVertical(route.fromSide)
  const width = Math.max(0, ...(labelLines(label) ?? []).map(lineWidth))
  const needed = upright ? 0.6 : width + 0.2
  if (
    length(start, corner) >= needed ||
    length(corner, end) <= length(start, corner)
  ) {
    return route
  }
  return {
    ...route,
    labelLast: true,
    labelAt: middle(corner, end),
    labelSide: upright ? 'above' : 'right',
  }
}

/** The way of every arrow, by its id */
export function routeArrows(chart: Chart): Map<string, Route> {
  const byId = new Map(chart.shapes.map(shape => [shape.id, shape]))
  const placed = chart.shapes.map(shape => ({ shape, box: shapeBox(shape) }))
  const right = runsToTheRight(chart)
  const routes = new Map<string, Route>()

  // the second round knows which sides the later arrows take
  for (let round = 0; round < 2; round++) {
    for (const arrow of chart.arrows) {
      const from = byId.get(arrow.from)
      const to = byId.get(arrow.to)
      if (!from || !to) continue
      if (arrow.straight) {
        routes.set(arrow.id, straightRoute(from, to))
        continue
      }
      const others = chart.arrows.filter(other => other.id !== arrow.id)
      const portsInUse = (shape: Shape, side: Side) => {
        const use = { out: 0, in: 0 }
        for (const other of others) {
          const route = routes.get(other.id)
          if (!route) continue
          if (other.from === shape.id && route.fromSide === side) use.out++
          if (other.to === shape.id && route.toSide === side) use.in++
        }
        return use
      }
      const linesOf = (arrows: Arrow[]) =>
        arrows.flatMap(other => segments(routes.get(other.id)?.points ?? []))
      const allLines = linesOf(others)
      // arrows to the same shape may join
      const otherLines = linesOf(others.filter(({ to }) => to !== arrow.to))
      let best: Route | null = null
      let bestCost = Infinity
      for (const fromSide of arrow.fromSide ? [arrow.fromSide] : SIDES) {
        for (const toSide of arrow.toSide ? [arrow.toSide] : SIDES) {
          const route = routeBetween(
            from,
            to,
            fromSide,
            toSide,
            placed,
            otherLines
          )
          const cost = routeCost(
            route,
            from,
            to,
            placed,
            right,
            allLines,
            portsInUse
          )
          if (cost < bestCost - 0.001) {
            best = route
            bestCost = cost
          }
        }
      }
      if (best) routes.set(arrow.id, withRoomForLabel(best, arrow.label))
    }
  }
  return routes
}

/** The box around an arrow's label */
export function arrowLabelBox(label: string, route: Route): Box | null {
  const lines = labelLines(label) ?? [[{ math: false, text: label }]]
  if (lines.length === 0) return null
  const width = Math.max(...lines.map(lineWidth)) + 0.21
  const height = FIRST_LINE + (lines.length - 1) * LINE_HEIGHT + 0.21
  const { x, y } = route.labelAt
  const left = route.labelSide.includes('left')
    ? x - width
    : route.labelSide.includes('right')
      ? x
      : x - width / 2
  const top = route.labelSide.includes('above') ? y - height : y - height / 2
  return { left, right: left + width, top, bottom: top + height }
}

export function chartBox(
  chart: Chart,
  routes = routeArrows(chart)
): Box | null {
  if (chart.shapes.length === 0) return null
  const boxes = chart.shapes.map(shapeBox)
  for (const arrow of chart.arrows) {
    const route = routes.get(arrow.id)
    if (!route) continue
    for (const { x, y } of route.points) {
      boxes.push({ left: x, right: x, top: y, bottom: y })
    }
    const label = arrowLabelBox(arrow.label, route)
    if (label) boxes.push(label)
  }
  return {
    left: Math.min(...boxes.map(box => box.left)),
    right: Math.max(...boxes.map(box => box.right)),
    top: Math.min(...boxes.map(box => box.top)),
    bottom: Math.max(...boxes.map(box => box.bottom)),
  }
}

/** The shape at a point, the last drawn first */
export function shapeAt(chart: Chart, { x, y }: Point) {
  return [...chart.shapes].reverse().find(shape => {
    const box = shapeBox(shape)
    return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
  })
}
