// A mechanics picture as data. Lengths are in centimetres, angles in degrees
// against the clock from the right, and y points up, as in TikZ.

export type Point = { x: number; y: number }

export const SIDES = ['north', 'east', 'south', 'west'] as const
export const CORNERS = [
  'north east',
  'south east',
  'south west',
  'north west',
] as const
export type Side = (typeof SIDES)[number]
/** A place on a body; `auto` is where a line to its centre meets its edge */
export type Anchor = 'center' | 'auto' | Side | (typeof CORNERS)[number]
/** A free point, or a place on a body that it follows */
export type Spot = Point | { of: number; anchor: Anchor }

export const PLACES = [
  'right',
  'above right',
  'above',
  'above left',
  'left',
  'below left',
  'below',
  'below right',
] as const
/** Where a label is, as TikZ calls it; the index times 45 is its angle */
export type Place = (typeof PLACES)[number]

export const INKS = [
  'black',
  'red',
  'blue',
  'green',
  'orange',
  'violet',
] as const
export type Ink = (typeof INKS)[number]
export const FILLS = ['grey', 'blue', 'green', 'orange', 'white'] as const
export type Fill = (typeof FILLS)[number]

/** Its solid side is below a floor and above a ceiling */
export type Surface = {
  id: number
  kind: 'floor' | 'ceiling' | 'wall'
  /** The left or the lower end */
  at: Point
  length: number
  /** The solid side of a wall */
  solid: 'left' | 'right'
}
export type Incline = {
  id: number
  kind: 'incline'
  /** The sharp corner at the bottom */
  at: Point
  base: number
  angle: number
  /** Whether the sharp corner is on the right */
  flip: boolean
  /** The name of its angle, or nothing for no angle mark */
  label: string
}
export type Body = {
  id: number
  kind: 'block' | 'ball' | 'pulley'
  /** The centre */
  at: Point
  /** The diameter of a ball and a pulley, which are as high as wide */
  width: number
  height: number
  /** How far a block is turned */
  angle: number
  label: string
  /** Auto is in the middle, unless forces start there */
  place: Place | 'middle' | 'auto'
  fill: Fill
}
export type Support = {
  id: number
  kind: 'pin' | 'roller'
  /** The tip, which holds something */
  at: Point
  angle: number
}
export type LinkKind = 'rope' | 'spring' | 'rod' | 'dashes' | 'dimension'
export type Link = {
  id: number
  kind: LinkKind
  a: Spot
  b: Spot
  /** The pulley that a rope goes round */
  over: number | null
  /** The turns of a spring */
  coils: number
  label: string
  /** The side of the label, seen from a to b */
  side: 'left' | 'right'
}
export type Force = {
  id: number
  kind: 'force'
  at: Spot
  /** Where the arrow points */
  angle: number
  length: number
  /** Whether the tip, and not the start, is at the spot */
  into: boolean
  label: string
  place: Place | 'auto'
  ink: Ink
  dashed: boolean
}
export type Arc = {
  id: number
  kind: 'angle'
  at: Point
  start: number
  end: number
  radius: number
  arrow: boolean
  label: string
}
export type Note = {
  id: number
  kind: 'text' | 'dot'
  at: Point
  label: string
  /** For a dot; a text is centred on its point */
  place: Place
}

export type Item =
  | Surface
  | Incline
  | Body
  | Support
  | Link
  | Force
  | Arc
  | Note
export type Kind = Item['kind']

const LINK_KINDS: Kind[] = ['rope', 'spring', 'rod', 'dashes', 'dimension']

export const isSurface = (item: Item): item is Surface =>
  item.kind === 'floor' || item.kind === 'ceiling' || item.kind === 'wall'
export const isBody = (item: Item): item is Body =>
  item.kind === 'block' || item.kind === 'ball' || item.kind === 'pulley'
export const isSupport = (item: Item): item is Support =>
  item.kind === 'pin' || item.kind === 'roller'
export const isLink = (item: Item): item is Link =>
  LINK_KINDS.includes(item.kind)
export const isNote = (item: Item): item is Note =>
  item.kind === 'text' || item.kind === 'dot'
export const isOn = (spot: Spot): spot is { of: number; anchor: Anchor } =>
  'of' in spot

/** Kinds that are drawn from one point to another */
export const isDrawn = (kind: Kind) =>
  kind === 'force' ||
  kind === 'floor' ||
  kind === 'ceiling' ||
  kind === 'wall' ||
  LINK_KINDS.includes(kind)

/** Limits that the fields, the handles and the reader share */
export const LIMITS = {
  size: [0.2, 10],
  length: [0.3, 30],
  incline: [5, 80],
  coils: [2, 30],
  radius: [0.3, 5],
} as const

const RAD = Math.PI / 180
/** Exact where a multiple of 90 degrees should be */
export const cos = (angle: number) => {
  const value = Math.cos(angle * RAD)
  return Math.abs(value) < 1e-12 ? 0 : value
}
export const sin = (angle: number) => {
  const value = Math.sin(angle * RAD)
  return Math.abs(value) < 1e-12 ? 0 : value
}
export const polar = (angle: number, length: number): Point => ({
  x: length * cos(angle),
  y: length * sin(angle),
})
export const plus = (p: Point, q: Point): Point => ({
  x: p.x + q.x,
  y: p.y + q.y,
})
export const minus = (p: Point, q: Point): Point => ({
  x: p.x - q.x,
  y: p.y - q.y,
})
export const distance = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y)
export const samePoint = (p: Point, q: Point) => distance(p, q) < 0.02
/** From 0 up to 360 */
export const turn = (angle: number) => {
  const rest = ((angle % 360) + 360) % 360
  return rest > 359.9999 ? 0 : rest
}
export const angleOf = ({ x, y }: Point) => turn(Math.atan2(y, x) / RAD)
/** How far two directions are apart, from 0 to 180 */
export const apart = (a: number, b: number) => {
  const gap = turn(a - b)
  return gap > 180 ? 360 - gap : gap
}
export const round = (value: number, step = 0.01) =>
  // the second rounding takes away what the division leaves, as in 0.30000004
  Math.round(Math.round(value / step) * step * 1e6) / 1e6 + 0
export const roundPoint = ({ x, y }: Point, step = 0.01): Point => ({
  x: round(x, step),
  y: round(y, step),
})
export const clamp = (value: number, [low, high]: readonly [number, number]) =>
  Math.min(high, Math.max(low, value))

/** The direction up a slope: 30, or 150 when it rises to the left */
export const upSlope = ({ angle, flip }: Incline) =>
  flip ? 180 - angle : angle
export const slopeLength = ({ base, angle }: Incline) => base / cos(angle)
/** How a block on a slope is turned */
export const slopeTurn = ({ angle, flip }: Incline) => (flip ? -angle : angle)
/** The corners: the sharp one, the top one and the right angle */
export const inclineCorners = (item: Incline): [Point, Point, Point] => {
  const end = plus(item.at, { x: item.flip ? -item.base : item.base, y: 0 })
  const top = plus(end, {
    x: 0,
    y: item.base * (sin(item.angle) / cos(item.angle)),
  })
  return [item.at, top, end]
}

export const surfaceEnd = ({ kind, at, length }: Surface): Point =>
  kind === 'wall'
    ? { x: at.x, y: at.y + length }
    : { x: at.x + length, y: at.y }
/** The direction away from the solid side */
export const surfaceNormal = ({ kind, solid }: Surface) => {
  if (kind === 'floor') return 90
  if (kind === 'ceiling') return 270
  return solid === 'left' ? 0 : 180
}

const ANCHOR_WAYS: Record<Anchor, [number, number]> = {
  center: [0, 0],
  auto: [0, 0],
  north: [0, 1],
  east: [1, 0],
  south: [0, -1],
  west: [-1, 0],
  'north east': [1, 1],
  'south east': [1, -1],
  'south west': [-1, -1],
  'north west': [-1, 1],
}

/** Where an anchor of a body is; TikZ turns the anchors of a block with it */
export function anchorPoint(body: Body, anchor: Anchor): Point {
  const [x, y] = ANCHOR_WAYS[anchor]
  if (body.kind !== 'block') {
    const length = Math.hypot(x, y) || 1
    return plus(body.at, {
      x: ((x / length) * body.width) / 2,
      y: ((y / length) * body.width) / 2,
    })
  }
  const dx = (x * body.width) / 2
  const dy = (y * body.height) / 2
  return plus(body.at, {
    x: dx * cos(body.angle) - dy * sin(body.angle),
    y: dx * sin(body.angle) + dy * cos(body.angle),
  })
}

/** Where the line from the centre towards a point leaves the body */
export function edgePoint(body: Body, towards: Point): Point {
  const way = minus(towards, body.at)
  const length = Math.hypot(way.x, way.y)
  if (length < 1e-6) return body.at
  let reach = body.width / 2
  if (body.kind === 'block') {
    const along = Math.abs(way.x * cos(body.angle) + way.y * sin(body.angle))
    const across = Math.abs(way.y * cos(body.angle) - way.x * sin(body.angle))
    reach = Math.min(
      (body.width / 2 / (along || 1e-9)) * length,
      (body.height / 2 / (across || 1e-9)) * length
    )
  }
  return plus(body.at, {
    x: (way.x / length) * reach,
    y: (way.y / length) * reach,
  })
}

export const findBody = (items: Item[], id: number | null) =>
  items.find((item): item is Body => item.id === id && isBody(item))

/** Where a spot is; the centre for one on the edge */
export function spotPoint(items: Item[], spot: Spot): Point {
  if (!isOn(spot)) return spot
  const body = findBody(items, spot.of)
  return body ? anchorPoint(body, spot.anchor) : { x: 0, y: 0 }
}

export type Path = {
  a: Point
  b: Point
  /** The part of a rope that lies on its pulley */
  arc: { centre: Point; radius: number; start: number; end: number } | null
}

/**
 * Where a line runs. A rope over a pulley touches it, and goes the shorter way
 * round. Null when one of its ends is inside the pulley.
 */
export function linkPath(items: Item[], link: Link): Path | null {
  const a = spotPoint(items, link.a)
  const b = spotPoint(items, link.b)
  const edge = (spot: Spot, from: Point, towards: Point) => {
    const body =
      isOn(spot) && spot.anchor === 'auto' ? findBody(items, spot.of) : null
    return body ? edgePoint(body, towards) : from
  }
  const pulley = findBody(items, link.over)
  if (!pulley)
    return { a: edge(link.a, a, b), b: edge(link.b, b, a), arc: null }
  const centre = pulley.at
  const radius = pulley.width / 2
  const open = (end: Point) => {
    const gap = distance(end, centre)
    return gap < radius - 0.001
      ? null
      : Math.acos(Math.min(1, radius / gap)) / RAD
  }
  const openA = open(a)
  const openB = open(b)
  if (openA === null || openB === null) return null
  const wayA = angleOf(minus(a, centre))
  const wayB = angleOf(minus(b, centre))
  // with the clock, and against it
  const withClock = { start: turn(wayA - openA), end: turn(wayB + openB) }
  const against = { start: turn(wayA + openA), end: turn(wayB - openB) }
  const sweepWith = turn(withClock.start - withClock.end)
  const sweepAgainst = turn(against.end - against.start)
  const isWith = sweepWith <= sweepAgainst + 0.001
  // rounded here, so that the drawing is what the code says
  const start = round((isWith ? withClock : against).start, 0.1)
  const end = round(start + (isWith ? -sweepWith : sweepAgainst), 0.1)
  const touch = (angle: number) => plus(centre, polar(angle, radius))
  return {
    a: edge(link.a, a, touch(start)),
    b: edge(link.b, b, touch(end)),
    arc: { centre, radius, start, end },
  }
}

/** The two ends of an arrow, the tip second */
export function forceEnds(items: Item[], force: Force): [Point, Point] {
  const spot = spotPoint(items, force.at)
  const way = polar(force.angle, force.length)
  return force.into ? [minus(spot, way), spot] : [spot, plus(spot, way)]
}

export const placeFor = (angle: number): Place =>
  PLACES[Math.round(turn(angle) / 45) % 8]
export const placeAngle = (place: Place) => PLACES.indexOf(place) * 45

/** The side of a line on which its label stands, as a direction */
export function labelWay(path: Path, side: 'left' | 'right') {
  const to = path.arc
    ? plus(path.arc.centre, polar(path.arc.start, path.arc.radius))
    : path.b
  return turn(angleOf(minus(to, path.a)) + (side === 'left' ? 90 : -90))
}

/**
 * Where the label of a body goes by itself: in the middle when it is free, and
 * otherwise outside, far from the arrows and lines there.
 */
export function bodyPlace(items: Item[], body: Body): Place | 'middle' {
  if (body.place !== 'auto') return body.place
  const taken: number[] = []
  // nothing is drawn through the middle of a pulley but its axle
  let isFree = body.kind !== 'pulley'
  for (const item of items) {
    if (item.kind === 'force' && isOn(item.at) && item.at.of === body.id) {
      if (item.at.anchor === 'center') isFree = false
      taken.push(item.into ? item.angle + 180 : item.angle)
    } else if (isLink(item)) {
      for (const [spot, other] of [
        [item.a, item.b],
        [item.b, item.a],
      ]) {
        if (!isOn(spot) || spot.of !== body.id) continue
        if (spot.anchor === 'center') isFree = false
        const next = item.over
          ? { of: item.over, anchor: 'center' as const }
          : other
        taken.push(angleOf(minus(spotPoint(items, next), body.at)))
      }
      if (item.over === body.id) {
        for (const spot of [item.a, item.b]) {
          taken.push(angleOf(minus(spotPoint(items, spot), body.at)))
        }
      }
    }
  }
  if (isFree) return 'middle'
  // what it lies on
  if (body.kind === 'block') taken.push(body.angle - 90)
  const order: Place[] = [
    'right',
    'left',
    'above',
    'above right',
    'above left',
    'below',
    'below right',
    'below left',
  ]
  const room = (place: Place) =>
    Math.min(90, ...taken.map(angle => apart(placeAngle(place), angle)))
  return order.reduce((best, place) =>
    room(place) > room(best) + 1 ? place : best
  )
}

/** The anchor of a body that is furthest in the direction of a place */
export function anchorFor(body: Body, place: Place): Anchor {
  const way = polar(placeAngle(place), 1)
  let best: Anchor = 'north'
  let furthest = -Infinity
  for (const anchor of [...SIDES, ...CORNERS]) {
    const from = minus(anchorPoint(body, anchor), body.at)
    const reach = from.x * way.x + from.y * way.y
    if (reach > furthest + 0.001) {
      furthest = reach
      best = anchor
    }
  }
  return best
}
