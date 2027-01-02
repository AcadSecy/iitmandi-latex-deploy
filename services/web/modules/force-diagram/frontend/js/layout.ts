// What the drawing shows, in the sizes that TikZ gives the same picture
import {
  FONT_SIZE,
  TextSpot,
} from '../../../circuit-maker/frontend/js/circuit-layout'
import {
  anchorFor,
  anchorPoint,
  angleOf,
  Arc,
  Body,
  bodyPlace,
  clamp,
  distance,
  forceEnds,
  Incline,
  inclineCorners,
  isBody,
  isLink,
  isSupport,
  isSurface,
  Item,
  labelWay,
  LIMITS,
  Link,
  linkPath,
  minus,
  Path,
  Place,
  placeFor,
  plus,
  Point,
  polar,
  round,
  slopeLength,
  Support,
  Surface,
  surfaceEnd,
  surfaceNormal,
  upSlope,
} from './model'
import { labelTex } from './label'

export const PT = 1 / 28.4528
/** The hatched band beside a floor */
export const HATCH = 0.25
/** TikZ's own space around the text of a node */
const GAP = FONT_SIZE / 3

/** The turns of a spring: see the coil decoration of TikZ */
export const COIL = { aspect: 0.4, amplitude: 0.2, lead: 0.2 }
/** Where the name of an angle is, outside its arc */
export const ANGLE_LABEL_GAP = 0.35

const ANCHORS: Record<Place, TextSpot['anchor']> = {
  right: 'west',
  'above right': 'south west',
  above: 'south',
  'above left': 'south east',
  left: 'east',
  'below left': 'north east',
  below: 'north',
  'below right': 'north west',
}

const textAt = (
  label: string,
  { x, y }: Point,
  place: Place | 'middle',
  shift = 0
): TextSpot => {
  const away =
    shift === 0 || place === 'middle'
      ? { x: 0, y: 0 }
      : polar(
          { right: 0, above: 90, left: 180, below: 270 }[place as 'left'],
          shift
        )
  return {
    tex: labelTex(label),
    x: x + away.x,
    y: y + away.y,
    anchor: place === 'middle' ? 'center' : ANCHORS[place],
    gap: GAP,
  }
}

/** One of the four main directions, for labels that keep a distance */
export const mainPlace = (angle: number): Place =>
  (['right', 'above', 'left', 'below'] as const)[Math.round(angle / 90) % 4]

/** The place of a line's label, and how far it keeps from it */
export function linkPlace(
  link: Link,
  path: Path
): { place: Place; shift: number } {
  const way = labelWay(path, link.side)
  if (link.kind === 'spring') {
    return { place: mainPlace(way), shift: COIL.amplitude }
  }
  return { place: placeFor(way), shift: 0 }
}

/**
 * The length of one turn in centimetres, so that the turns fill the spring.
 * Rounded down: one turn is lost when they need more than there is.
 */
export function coilLength(path: Path, coils: number) {
  const { aspect, amplitude, lead } = COIL
  const room = distance(path.a, path.b) - 2 * lead - 2 * aspect * amplitude
  return Math.max(0.05, Math.floor((room / (coils + 0.5)) * 1000) / 1000)
}

/** The number of turns that a length of one turn stands for */
export const coilsOf = (path: Path, turnLength: number) => {
  const { aspect, amplitude, lead } = COIL
  const room = distance(path.a, path.b) - 2 * lead - 2 * aspect * amplitude
  return clamp(Math.round(room / turnLength - 0.5), LIMITS.coils)
}

const f = (value: number) => String(round(value, 0.0001))

/** A spring from a to b as an svg path, with y up */
export function springPath(path: Path, coils: number) {
  const { a, b } = path
  const { aspect, amplitude, lead } = COIL
  const length = distance(a, b)
  const turnLength = coilLength(path, coils)
  const ux = (b.x - a.x) / (length || 1)
  const uy = (b.y - a.y) / (length || 1)
  const at = (x: number, y: number) =>
    `${f(a.x + x * ux - y * uy)} ${f(a.y + x * uy + y * ux)}`
  let d = `M${at(0, 0)}L${at(lead, 0)}`
  const quarters: [number, number, number][][] = [
    [
      [0, 0.555, 1],
      [0.445, 1, 2],
      [1, 1, 3],
    ],
    [
      [1.555, 1, 4],
      [2, 0.555, 5],
      [2, 0, 6],
    ],
    [
      [2, -0.555, 7],
      [1.555, -1, 8],
      [1, -1, 9],
    ],
    [
      [0.445, -1, 10],
      [0, -0.555, 11],
      [0, 0, 12],
    ],
  ]
  const curves = (start: number, count: number) => {
    for (const curve of quarters.slice(0, count)) {
      d += `C${curve
        .map(([x, y, step]) =>
          at(
            start + x * amplitude * aspect + (step * turnLength) / 12,
            y * amplitude
          )
        )
        .join(' ')}`
    }
  }
  const last = turnLength / 2 + 2 * aspect * amplitude
  let here = lead
  const end = length - lead
  if (end - here < last) return `M${at(0, 0)}L${at(length, 0)}`
  while (end - here >= turnLength + last) {
    curves(here, 4)
    here += turnLength
  }
  curves(here, 2)
  return `${d}L${at(end, 0)}L${at(length, 0)}`
}

export const line = (...points: Point[]) =>
  points.map(({ x, y }, i) => `${i ? 'L' : 'M'}${f(x)} ${f(y)}`).join('')

/** An arc from one angle to another, which may be further than 360 */
export function arcPath(
  centre: Point,
  radius: number,
  start: number,
  end: number
) {
  const from = plus(centre, polar(start, radius))
  const sweep = end - start
  // in pieces, because one arc can't be more than half a circle
  const steps = Math.max(1, Math.ceil(Math.abs(sweep) / 120))
  let d = `M${f(from.x)} ${f(from.y)}`
  for (let i = 1; i <= steps; i++) {
    const { x, y } = plus(centre, polar(start + (sweep * i) / steps, radius))
    d += `A${f(radius)} ${f(radius)} 0 0 ${sweep > 0 ? 1 : 0} ${f(x)} ${f(y)}`
  }
  return d
}

/** The outline of an arrow tip, Stealth in TikZ, for a line of this width */
export function tipPath(tip: Point, angle: number, lineWidth: number) {
  const length = 3 * PT + 4.5 * lineWidth
  const back = (along: number, across: number) =>
    plus(tip, {
      x: plus(polar(angle, -along), polar(angle + 90, across)).x,
      y: plus(polar(angle, -along), polar(angle + 90, across)).y,
    })
  return `${line(
    tip,
    back(length, length * 0.375),
    back(length * 0.675, 0),
    back(length, -length * 0.375)
  )}Z`
}
/** How much shorter the line of an arrow is, so that it ends inside its tip */
export const tipCut = (lineWidth: number) => (3 * PT + 4.5 * lineWidth) * 0.66

export function bodyOutline(body: Body) {
  if (body.kind === 'block') {
    return `${line(
      anchorPoint(body, 'south west'),
      anchorPoint(body, 'south east'),
      anchorPoint(body, 'north east'),
      anchorPoint(body, 'north west')
    )}Z`
  }
  return `${arcPath(body.at, body.width / 2, 0, 360)}Z`
}

/** The hatched band of a floor, wall or ceiling */
export function hatchPath(item: Surface) {
  const end = surfaceEnd(item)
  const away = polar(surfaceNormal(item), -HATCH)
  return `${line(item.at, end, plus(end, away), plus(item.at, away))}Z`
}

/** Places in a support, which is drawn below its tip and then turned */
export const SUPPORT = {
  width: 0.3,
  foot: 0.45,
  band: 0.2,
  pin: { height: 0.5, ground: 0.5 },
  roller: { height: 0.4, ground: 0.56, wheel: 0.08, apart: 0.15 },
}
export function supportShapes({ kind, at, angle }: Support) {
  const spot = (x: number, y: number) =>
    plus(at, plus(polar(angle, x), polar(angle + 90, y)))
  const { width, foot, band } = SUPPORT
  const { height, ground } = SUPPORT[kind]
  return {
    body: `${line(spot(0, 0), spot(-width, -height), spot(width, -height))}Z`,
    hatch: `${line(
      spot(-foot, -ground),
      spot(foot, -ground),
      spot(foot, -ground - band),
      spot(-foot, -ground - band)
    )}Z`,
    ground: line(spot(-foot, -ground), spot(foot, -ground)),
    wheels:
      kind === 'roller'
        ? [-1, 1].map(side =>
            arcPath(
              spot(side * SUPPORT.roller.apart, -height - SUPPORT.roller.wheel),
              SUPPORT.roller.wheel,
              0,
              360
            )
          )
        : [],
  }
}

/** The mark at the sharp corner of an incline */
export function inclineArc(item: Incline): Arc | null {
  if (!item.label.trim()) return null
  const up = upSlope(item)
  return {
    id: item.id,
    kind: 'angle',
    at: item.at,
    start: item.flip ? up : 0,
    end: item.flip ? 180 : up,
    // small angles need more room for their name
    radius: round(
      Math.min(item.angle < 25 ? 1.6 : 1.1, slopeLength(item) / 3),
      0.1
    ),
    arrow: false,
    label: item.label,
  }
}

const arcText = (arc: Arc): TextSpot =>
  textAt(
    arc.label,
    plus(
      arc.at,
      polar((arc.start + arc.end) / 2, round(arc.radius + ANGLE_LABEL_GAP))
    ),
    'middle'
  )

/** The label of an item and its place, or null without one */
export function itemText(items: Item[], item: Item): TextSpot | null {
  if (!('label' in item) || !item.label.trim()) return null
  if (isBody(item)) {
    const place = bodyPlace(items, item)
    return textAt(
      item.label,
      place === 'middle' ? item.at : anchorPoint(item, anchorFor(item, place)),
      place
    )
  }
  if (isLink(item)) {
    const path = linkPath(items, item)
    if (!path) return null
    const { place, shift } = linkPlace(item, path)
    const to = path.arc
      ? plus(path.arc.centre, polar(path.arc.start, path.arc.radius))
      : path.b
    const middle = { x: (path.a.x + to.x) / 2, y: (path.a.y + to.y) / 2 }
    return textAt(item.label, middle, place, shift)
  }
  switch (item.kind) {
    case 'incline':
      return arcText(inclineArc(item)!)
    case 'angle':
      return arcText(item)
    case 'force': {
      const [start, end] = forceEnds(items, item)
      return textAt(item.label, item.into ? start : end, forcePlace(item))
    }
    case 'text':
      return textAt(item.label, item.at, 'middle')
    case 'dot':
      return textAt(item.label, item.at, item.place)
    default:
      return null
  }
}

/** Where the label of an arrow is: beyond its free end, unless chosen */
export const forcePlace = (force: Extract<Item, { kind: 'force' }>): Place =>
  force.place === 'auto'
    ? placeFor(force.into ? force.angle + 180 : force.angle)
    : force.place

export type Box = { left: number; right: number; top: number; bottom: number }

// about: only the space on the screen and the warning for wide pictures
// depend on it
const textWidth = (tex: string) =>
  tex
    .replace(/\\(?:text|mathrm|vec|hat|,)/g, '')
    .replace(/\\[a-z]+/gi, 'm')
    .replace(/[\\{}_^\s]/g, '').length *
  FONT_SIZE *
  0.55

/** The space that one item takes */
export function itemBox(items: Item[], item: Item): Box {
  const box: Box = { left: 1e9, right: -1e9, top: -1e9, bottom: 1e9 }
  const add = ({ x, y }: Point, margin = 0) => {
    box.left = Math.min(box.left, x - margin)
    box.right = Math.max(box.right, x + margin)
    box.top = Math.max(box.top, y + margin)
    box.bottom = Math.min(box.bottom, y - margin)
  }
  if (isSurface(item)) {
    const end = surfaceEnd(item)
    const away = polar(surfaceNormal(item), -HATCH)
    for (const point of [item.at, end, plus(item.at, away), plus(end, away)]) {
      add(point)
    }
  } else if (isBody(item)) {
    if (item.kind === 'block') {
      for (const corner of [
        'north east',
        'north west',
        'south east',
        'south west',
      ] as const) {
        add(anchorPoint(item, corner))
      }
    } else add(item.at, item.width / 2)
  } else if (isSupport(item)) {
    add(item.at)
    const { foot, band } = SUPPORT
    const { ground } = SUPPORT[item.kind]
    for (const x of [-foot, foot]) {
      add(
        plus(
          item.at,
          plus(polar(item.angle, x), polar(item.angle + 90, -ground - band))
        )
      )
    }
  } else if (isLink(item)) {
    const path = linkPath(items, item)
    if (path) {
      const margin = item.kind === 'spring' ? COIL.amplitude : 0.08
      add(path.a, margin)
      add(path.b, margin)
    }
  } else if (item.kind === 'incline') {
    inclineCorners(item).forEach(corner => add(corner))
  } else if (item.kind === 'force') {
    forceEnds(items, item).forEach(end => add(end, 0.1))
  } else if (item.kind === 'angle') {
    add(item.at, item.radius)
  } else add(item.at, 0.06)

  const text = itemText(items, item)
  if (text) {
    const width = textWidth(text.tex) + 0.1
    const anchor = String(text.anchor)
    const x = anchor.endsWith('west') ? 0.5 : anchor.endsWith('east') ? -0.5 : 0
    const y = anchor.startsWith('south')
      ? 0.5
      : anchor.startsWith('north')
        ? -0.5
        : 0
    const height = FONT_SIZE * 0.8
    const middle = {
      x: text.x + x * (width + 2 * GAP),
      y: text.y + y * (height + 2 * GAP),
    }
    add({ x: middle.x - width / 2, y: middle.y - height / 2 })
    add({ x: middle.x + width / 2, y: middle.y + height / 2 })
  }
  return box
}

export function pictureBox(items: Item[]): Box | null {
  if (items.length === 0) return null
  return items
    .map(item => itemBox(items, item))
    .reduce((a, b) => ({
      left: Math.min(a.left, b.left),
      right: Math.max(a.right, b.right),
      top: Math.max(a.top, b.top),
      bottom: Math.min(a.bottom, b.bottom),
    }))
}

/** The direction from one point to another */
export const wayOf = (a: Point, b: Point) => angleOf(minus(b, a))
