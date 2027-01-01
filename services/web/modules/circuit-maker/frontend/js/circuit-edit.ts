// What the person does to a circuit: placing, moving, turning and naming
// parts. Every function returns new parts and leaves the old ones alone.
import {
  distance,
  isBetween,
  isDevice,
  isLine,
  isNodeKind,
  LineKind,
  LinePart,
  LINE_SPECS,
  NodeKind,
  NodePart,
  NODE_SPECS,
  Part,
  PartKind,
  pinsOf,
  Point,
  roundPoint,
  samePoint,
  SymbolStyle,
  turn,
} from './circuit-model'

/** The size of the drawing area, in centimetres */
export const AREA = { width: 24, height: 16 }
/** The shortest distance between the ends of a part with a symbol */
export const SHORTEST = 1.4
const USUAL = 2

const clamp = (value: number, max: number) => Math.min(max, Math.max(0, value))
const inArea = ({ x, y }: Point): Point => ({
  x: clamp(x, AREA.width),
  y: clamp(y, AREA.height),
})

// The columns (or rows) that points stick to: the whole centimetres, and the
// ones that parts already use, such as the output of an op-amp between rows
function rails(parts: Part[], axis: 'x' | 'y') {
  const between = new Set<number>()
  for (const part of parts) {
    for (const pin of pinsOf(part)) {
      if (Math.abs(pin[axis] - Math.round(pin[axis])) > 0.01) {
        between.add(pin[axis])
      }
    }
  }
  return [...between]
}

const nearest = (value: number, others: number[], max: number) =>
  [clamp(Math.round(value), max), ...others].reduce((best, other) =>
    Math.abs(other - value) < Math.abs(best - value) ? other : best
  )

/** The point of the grid that is nearest */
export function snap(point: Point, parts: Part[]): Point {
  return {
    x: nearest(point.x, rails(parts, 'x'), AREA.width),
    y: nearest(point.y, rails(parts, 'y'), AREA.height),
  }
}

/** The next point of the grid in a direction, for the arrow keys */
export function step(
  point: Point,
  dx: number,
  dy: number,
  parts: Part[]
): Point {
  const next = (value: number, by: number, axis: 'x' | 'y') => {
    if (by === 0) return value
    const max = axis === 'x' ? AREA.width : AREA.height
    const whole =
      by > 0 ? Math.floor(value + 0.001) + 1 : Math.ceil(value - 0.001) - 1
    const others = rails(parts, axis).filter(other =>
      by > 0
        ? other > value + 0.01 && other < whole
        : other < value - 0.01 && other > whole
    )
    if (others.length === 0) return clamp(whole, max)
    return by > 0 ? Math.min(...others) : Math.max(...others)
  }
  return { x: next(point.x, dx, 'x'), y: next(point.y, dy, 'y') }
}

const nextId = (parts: Part[]) =>
  parts.reduce((highest, { id }) => Math.max(highest, id), 0) + 1

/** The first name that is free, such as R_3; empty for kinds without one */
export function nextName(prefix: string, taken: string[]) {
  if (!prefix) return ''
  const used = new Set(
    taken.map(name => {
      const match = /^([A-Za-z]+)_(?:(\d+)|\{(\d+)\})$/.exec(name.trim())
      return match?.[1] === prefix ? Number(match[2] ?? match[3]) : 0
    })
  )
  let number = 1
  while (used.has(number)) number++
  return `${prefix}_${number > 9 ? `{${number}}` : number}`
}

export const nextLabel = (kind: PartKind, parts: Part[]) =>
  nextName(
    isNodeKind(kind) ? NODE_SPECS[kind].prefix : LINE_SPECS[kind].prefix,
    parts.map(({ label }) => label)
  )

/** The first free name for a voltage (v) or a current (i) */
export const nextQuantity = (letter: 'v' | 'i', parts: Part[]) =>
  nextName(
    letter,
    parts.flatMap(part =>
      isLine(part) ? [part.voltage?.text ?? '', part.current?.text ?? ''] : []
    )
  )

/** The end of a part that starts at `a`: far enough for its symbol */
export function reachEnd(kind: LineKind, a: Point, b: Point): Point {
  const length = distance(a, b)
  if (kind === 'wire' || length === 0 || length >= SHORTEST) return b
  const along = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y)
  const dx = along ? Math.sign(b.x - a.x) * USUAL : 0
  const dy = along ? 0 : Math.sign(b.y - a.y) * USUAL
  const end = { x: a.x + dx, y: a.y + dy }
  return samePoint(end, inArea(end)) ? end : { x: a.x - dx, y: a.y - dy }
}

// The label goes above, or on the left of a part that stands upright
const usualSide = (a: Point, b: Point): LinePart['side'] =>
  b.x < a.x || (b.x === a.x && b.y < a.y) ? 'right' : 'left'

/** Adds an arrow to a source whose IEC symbol doesn't show its direction */
export function withDirection<P extends Part>(part: P, style: SymbolStyle): P {
  if (style !== 'european' || !isLine(part)) return part
  const arrow = { text: '', reversed: false }
  switch (part.kind) {
    case 'voltage-source':
    case 'controlled-voltage':
      return { ...part, voltage: part.voltage ?? arrow }
    case 'current-source':
    case 'controlled-current':
      return { ...part, current: part.current ?? arrow }
    default:
      return part
  }
}

export function newLine(
  kind: LineKind,
  a: Point,
  b: Point,
  parts: Part[],
  style: SymbolStyle = 'american'
): LinePart {
  const end = reachEnd(kind, a, b)
  return withDirection(
    {
      id: nextId(parts),
      kind,
      a,
      b: end,
      label: nextLabel(kind, parts),
      value: '',
      side: usualSide(a, end),
      voltage: null,
      current: null,
    },
    style
  )
}

/** A part whose first connection is at `point`, moved in from the border */
export function newNode(
  kind: NodeKind,
  point: Point,
  parts: Part[],
  rotation = 0,
  flip = false
): NodePart {
  const part: NodePart = {
    id: nextId(parts),
    kind,
    at: point,
    rotation,
    flip,
    label: nextLabel(kind, parts),
    place: kind === 'terminal' ? 'left' : 'above',
  }
  const [first] = pinsOf(part)
  return keepInside({
    ...part,
    at: roundPoint({
      x: 2 * point.x - first.x,
      y: 2 * point.y - first.y,
    }),
  }) as NodePart
}

const shiftPart = (part: Part, dx: number, dy: number): Part => {
  const move = ({ x, y }: Point) => roundPoint({ x: x + dx, y: y + dy })
  return isLine(part)
    ? { ...part, a: move(part.a), b: move(part.b) }
    : { ...part, at: move(part.at) }
}

function keepInside(part: Part): Part {
  const pins = pinsOf(part)
  const xs = pins.map(({ x }) => x)
  const ys = pins.map(({ y }) => y)
  const inwards = (low: number, high: number, max: number) =>
    low < 0 ? -low : high > max ? max - high : 0
  const dx = inwards(Math.min(...xs), Math.max(...xs), AREA.width)
  const dy = inwards(Math.min(...ys), Math.max(...ys), AREA.height)
  return dx || dy ? shiftPart(part, dx, dy) : part
}

/** Whether two parts take exactly the same place */
function samePlace(p: Part, q: Part) {
  if (isLine(p) && isLine(q)) {
    return (
      (samePoint(p.a, q.a) && samePoint(p.b, q.b)) ||
      (samePoint(p.a, q.b) && samePoint(p.b, q.a))
    )
  }
  if (isLine(p) || isLine(q) || isDevice(p.kind) !== isDevice(q.kind)) {
    return false
  }
  return (
    samePoint(p.at, q.at) && (p.kind === 'ground') === (q.kind === 'ground')
  )
}

const onLine = (point: Point, { a, b }: LinePart) =>
  samePoint(point, a) || samePoint(point, b) || isBetween(point, a, b)

// Where a part lies along a wire, from 0 to the wire's length, or null when it
// is not on the wire's line or only touches its end
function overlap(wire: LinePart, part: LinePart) {
  const length = distance(wire.a, wire.b)
  const ux = (wire.b.x - wire.a.x) / length
  const uy = (wire.b.y - wire.a.y) / length
  const ends = [part.a, part.b].map(point => {
    const dx = point.x - wire.a.x
    const dy = point.y - wire.a.y
    return { point, at: ux * dx + uy * dy, off: Math.abs(ux * dy - uy * dx) }
  })
  if (ends.some(({ off }) => off > 0.005)) return null
  const [near, far] = ends[0].at < ends[1].at ? ends : [ends[1], ends[0]]
  if (far.at < 0.005 || near.at > length - 0.005) return null
  return { near, far, length }
}

const isPlainWire = (part: Part): part is LinePart =>
  part.kind === 'wire' && isLine(part) && !part.current

// What is left of a wire when a part with a symbol goes on it
function cutWire(wire: LinePart, part: LinePart): LinePart[] {
  const on = overlap(wire, part)
  if (!on) return [wire]
  return [
    ...(on.near.at > 0.005 ? [{ ...wire, b: on.near.point }] : []),
    ...(on.far.at < on.length - 0.005 ? [{ ...wire, a: on.far.point }] : []),
  ]
}

// One wire for two that lie on each other, or null when they don't
function mergeWires(wire: LinePart, other: LinePart): LinePart | null {
  const on = overlap(wire, other)
  if (!on) return null
  return {
    ...wire,
    a: on.near.at < -0.005 ? on.near.point : wire.a,
    b: on.far.at > on.length + 0.005 ? on.far.point : wire.b,
  }
}

const insertAt = (parts: Part[], index: number, added: Part[]) => [
  ...parts.slice(0, index),
  ...added,
  ...parts.slice(index),
]

/**
 * Puts a new or changed part in the circuit. A part with a symbol cuts the
 * wire under it, a wire goes around the symbols on its way, and wires that lie
 * on each other become one.
 */
export function putPart(parts: Part[], part: Part): Part[] {
  const index = parts.findIndex(({ id }) => id === part.id)
  const others = parts.filter(
    other => other.id !== part.id && !samePlace(other, part)
  )
  const replaced = parts
    .slice(0, index === -1 ? parts.length : index)
    .filter(other => others.includes(other)).length
  if (!isLine(part) || (part.kind === 'wire' && part.current)) {
    return insertAt(others, replaced, [part])
  }
  if (part.kind !== 'wire') {
    const cut = others.map(other =>
      isPlainWire(other) ? cutWire(other, part) : [other]
    )
    const before = cut.slice(0, replaced).flat().length
    return withIds(insertAt(cut.flat(), before, [part]), part.id)
  }
  let pieces: LinePart[] = [part]
  for (const other of others) {
    if (isLine(other) && !isPlainWire(other)) {
      pieces = pieces.flatMap(piece => cutWire(piece, other))
    }
  }
  let rest = others
  pieces = pieces.map(piece => {
    let merged = piece
    let found: Part | undefined
    while (
      (found = rest.find(
        other => isPlainWire(other) && mergeWires(merged, other)
      ))
    ) {
      merged = mergeWires(merged, found as LinePart)!
      rest = rest.filter(other => other !== found)
    }
    return merged
  })
  const position = others
    .slice(0, replaced)
    .filter(other => rest.includes(other)).length
  return withIds(insertAt(rest, position, pieces), part.id)
}

// Pieces of one wire need numbers of their own; the first keeps its number
function withIds(parts: Part[], keep: number): Part[] {
  const seen = new Set<number>()
  let next = nextId(parts)
  let kept = false
  return parts.map(part => {
    const repeated = part.id === keep ? kept : seen.has(part.id)
    if (part.id === keep) kept = true
    seen.add(part.id)
    return repeated ? { ...part, id: next++ } : part
  })
}

/** The part moved; it stays inside the drawing area */
export const movePart = (part: Part, dx: number, dy: number) =>
  keepInside(shiftPart(part, dx, dy))

/** The part with one end somewhere else, or null when it gets too short */
export function moveEnd(
  part: LinePart,
  end: 'a' | 'b',
  to: Point
): LinePart | null {
  const moved = { ...part, [end]: to }
  const length = distance(moved.a, moved.b)
  return length < (part.kind === 'wire' ? 0.1 : SHORTEST) ? null : moved
}

/** A quarter turn counterclockwise, around the first connection */
export function rotatePart(part: Part): Part {
  if (isLine(part)) {
    const by = turn({ x: part.b.x - part.a.x, y: part.b.y - part.a.y }, 90)
    return keepInside({
      ...part,
      b: roundPoint({ x: part.a.x + by.x, y: part.a.y + by.y }),
    })
  }
  const [first] = pinsOf(part)
  const turned = { ...part, rotation: (part.rotation + 90) % 360 }
  const [now] = pinsOf(turned)
  return keepInside(shiftPart(turned, first.x - now.x, first.y - now.y))
}

/** Start and end swapped, with the label where it was */
export const swapEnds = (part: LinePart): LinePart => ({
  ...part,
  a: part.b,
  b: part.a,
  side: part.side === 'left' ? 'right' : 'left',
})

/** Whether something already connects at this point */
export const isConnected = (point: Point, parts: Part[]) =>
  parts.some(
    part =>
      pinsOf(part).some(pin => samePoint(pin, point)) ||
      (part.kind === 'wire' && isLine(part) && onLine(point, part))
  )

const toLine = (point: Point, { a, b }: LinePart) => {
  const length = distance(a, b) || 1
  const t =
    ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) /
    length ** 2
  const at = Math.min(1, Math.max(0, t))
  return Math.hypot(
    point.x - a.x - at * (b.x - a.x),
    point.y - a.y - at * (b.y - a.y)
  )
}

/** The part at a place in the drawing, the nearest one first */
export function partAt(point: Point, parts: Part[], reach = 0.25): Part | null {
  let best: Part | null = null
  let bestDistance = Infinity
  for (const part of parts) {
    let away: number
    if (isLine(part)) {
      const spec = LINE_SPECS[part.kind]
      const middle = {
        x: (part.a.x + part.b.x) / 2,
        y: (part.a.y + part.b.y) / 2,
      }
      const size = Math.max(spec.half, spec.top)
      const inside = distance(point, middle) <= size
      away = inside ? 0 : toLine(point, part)
    } else if (isDevice(part.kind)) {
      const { left, right, up, down } = NODE_SPECS[part.kind].reach
      const at = turn(
        { x: point.x - part.at.x, y: point.y - part.at.y },
        -part.rotation
      )
      const inside =
        at.x > -left - 0.05 &&
        at.x < right + 0.05 &&
        Math.abs(at.y) < Math.max(up, down)
      away = inside ? 0.05 : Infinity
    } else {
      // on top of the wires that meet here
      const middle =
        part.kind === 'ground'
          ? turn({ x: 0, y: -0.35 }, part.rotation)
          : { x: 0, y: 0 }
      const gap = distance(point, {
        x: part.at.x + middle.x,
        y: part.at.y + middle.y,
      })
      away = gap < (part.kind === 'ground' ? 0.35 : 0.2) ? 0 : gap
    }
    // the last of two is drawn on top
    if (away <= reach && away <= bestDistance) {
      best = part
      bestDistance = away
    }
  }
  return best
}
