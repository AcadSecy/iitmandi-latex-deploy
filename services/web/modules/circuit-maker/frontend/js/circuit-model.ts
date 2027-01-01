// The circuit that the drawer edits: parts on a grid of 1 cm squares, with y
// pointing up as in TikZ.

export type Point = { x: number; y: number }

/** Parts drawn between two points */
export type LineKind =
  | 'wire'
  | 'resistor'
  | 'variable-resistor'
  | 'capacitor'
  | 'polar-capacitor'
  | 'inductor'
  | 'battery'
  | 'voltage-source'
  | 'ac-source'
  | 'current-source'
  | 'controlled-voltage'
  | 'controlled-current'
  | 'diode'
  | 'zener'
  | 'led'
  | 'switch'
  | 'lamp'
  | 'fuse'
  | 'ammeter'
  | 'voltmeter'

/** Parts placed at one point */
export type NodeKind =
  | 'ground'
  | 'dot'
  | 'terminal'
  | 'op-amp'
  | 'npn'
  | 'pnp'
  | 'nmos'

export type PartKind = LineKind | NodeKind

/** A voltage or current with its name; `reversed` points it from end to start */
export type Quantity = { text: string; reversed: boolean }

export type LinePart = {
  id: number
  kind: LineKind
  a: Point
  b: Point
  label: string
  value: string
  /** Whether the label is on the left of the way from a to b, or the right */
  side: 'left' | 'right'
  voltage: Quantity | null
  current: Quantity | null
}

export const PLACES = [
  'above',
  'below',
  'left',
  'right',
  'above left',
  'above right',
  'below left',
  'below right',
] as const
export type Place = (typeof PLACES)[number]

export type NodePart = {
  id: number
  kind: NodeKind
  at: Point
  /** Degrees, counterclockwise */
  rotation: number
  /** An op-amp with + on top, or a transistor upside down */
  flip: boolean
  label: string
  /** Where the label of a dot or a terminal goes */
  place: Place
}

export type Part = LinePart | NodePart

export type SymbolStyle = 'american' | 'european'

export type Circuit = {
  parts: Part[]
  style: SymbolStyle
  /** Whether junctions of three or more wires get a dot */
  dots: boolean
}

export type LineSpec = {
  /** The key in to[...] */
  code: string
  /** Letter for automatic names such as R_1 */
  prefix: string
  /** Whether swapping the ends changes the meaning */
  polar?: boolean
  /** Sources get explicit arrow directions, because theirs default to others */
  source?: boolean
  /** Whether it can show a voltage (current sources can't: it would point back) */
  voltage?: boolean
  /** Half the length of the symbol, and how far it reaches on each side */
  half: number
  top: number
  bottom: number
}

export const LINE_SPECS: Record<LineKind, LineSpec> = {
  wire: { code: 'short', prefix: '', half: 0, top: 0, bottom: 0 },
  resistor: {
    code: 'R',
    prefix: 'R',
    voltage: true,
    half: 0.56,
    top: 0.231,
    bottom: 0.231,
  },
  'variable-resistor': {
    code: 'vR',
    prefix: 'R',
    voltage: true,
    half: 0.56,
    top: 0.462,
    bottom: 0.462,
  },
  capacitor: {
    code: 'C',
    prefix: 'C',
    voltage: true,
    half: 0.14,
    top: 0.462,
    bottom: 0.462,
  },
  'polar-capacitor': {
    code: 'eC',
    prefix: 'C',
    polar: true,
    voltage: true,
    half: 0.14,
    top: 0.385,
    bottom: 0.385,
  },
  inductor: {
    code: 'L',
    prefix: 'L',
    voltage: true,
    half: 0.56,
    top: 0.231,
    bottom: 0.077,
  },
  battery: {
    code: 'battery1',
    prefix: 'V',
    polar: true,
    source: true,
    voltage: true,
    half: 0.21,
    top: 0.462,
    bottom: 0.462,
  },
  'voltage-source': {
    code: 'V',
    prefix: 'V',
    polar: true,
    source: true,
    voltage: true,
    half: 0.42,
    top: 0.462,
    bottom: 0.462,
  },
  'ac-source': {
    code: 'sV',
    prefix: 'V',
    polar: true,
    source: true,
    voltage: true,
    half: 0.42,
    top: 0.462,
    bottom: 0.462,
  },
  'current-source': {
    code: 'I',
    prefix: 'I',
    polar: true,
    source: true,
    half: 0.42,
    top: 0.462,
    bottom: 0.462,
  },
  'controlled-voltage': {
    code: 'cV',
    prefix: 'V',
    polar: true,
    source: true,
    voltage: true,
    half: 0.49,
    top: 0.539,
    bottom: 0.539,
  },
  'controlled-current': {
    code: 'cI',
    prefix: 'I',
    polar: true,
    source: true,
    half: 0.49,
    top: 0.539,
    bottom: 0.539,
  },
  diode: {
    code: 'D',
    prefix: 'D',
    polar: true,
    voltage: true,
    half: 0.28,
    top: 0.385,
    bottom: 0.385,
  },
  zener: {
    code: 'zD',
    prefix: 'D',
    polar: true,
    voltage: true,
    half: 0.28,
    top: 0.385,
    bottom: 0.385,
  },
  led: {
    code: 'leD',
    prefix: 'D',
    polar: true,
    voltage: true,
    half: 0.28,
    top: 0.693,
    bottom: 0.385,
  },
  switch: {
    code: 'nos',
    prefix: 'S',
    // not polar, but its arm would swing to the other side
    polar: true,
    voltage: true,
    half: 0.245,
    top: 0.231,
    bottom: 0.154,
  },
  lamp: {
    code: 'lamp',
    prefix: '',
    voltage: true,
    half: 0.42,
    top: 0.462,
    bottom: 0.462,
  },
  fuse: {
    code: 'fuse',
    prefix: 'F',
    voltage: true,
    half: 0.35,
    top: 0.154,
    bottom: 0.154,
  },
  ammeter: {
    code: 'rmeter, t=A',
    prefix: '',
    voltage: true,
    half: 0.42,
    top: 0.462,
    bottom: 0.462,
  },
  voltmeter: {
    code: 'rmeter, t=V',
    prefix: '',
    voltage: true,
    half: 0.42,
    top: 0.462,
    bottom: 0.462,
  },
}

export type NodeSpec = {
  /** The option in node[...] */
  code: string
  prefix: string
  /** Names of its connections in TikZ, and where they are from `at` */
  pins: { name: string; x: number; y: number }[]
  /** How far it reaches around `at`, before it is turned */
  reach: { left: number; right: number; up: number; down: number }
}

const transistor = (code: string, prefix: string, pins: string[]) => ({
  code,
  prefix,
  pins: [
    { name: pins[0], x: -1, y: 0 },
    { name: pins[1], x: 0, y: 1 },
    { name: pins[2], x: 0, y: -1 },
  ],
  reach: { left: 1, right: 0.1, up: 1, down: 1 },
})

export const NODE_SPECS: Record<NodeKind, NodeSpec> = {
  ground: {
    code: 'ground',
    prefix: '',
    pins: [{ name: '', x: 0, y: 0 }],
    reach: { left: 0.25, right: 0.25, up: 0, down: 0.6 },
  },
  dot: {
    code: 'circ',
    prefix: '',
    pins: [{ name: '', x: 0, y: 0 }],
    reach: { left: 0.1, right: 0.1, up: 0.1, down: 0.1 },
  },
  terminal: {
    code: 'ocirc',
    prefix: '',
    pins: [{ name: '', x: 0, y: 0 }],
    reach: { left: 0.1, right: 0.1, up: 0.1, down: 0.1 },
  },
  'op-amp': {
    // the scale puts the inputs exactly 1 cm apart
    code: 'op amp, scale=1.02',
    prefix: 'U',
    pins: [
      { name: '-', x: -1.5, y: 0.5 },
      { name: '+', x: -1.5, y: -0.5 },
      { name: 'out', x: 1.5, y: 0 },
    ],
    reach: { left: 1.5, right: 1.5, up: 1, down: 1 },
  },
  npn: transistor('npn', 'Q', ['B', 'C', 'E']),
  // the emitter of a pnp is on top
  pnp: transistor('pnp', 'Q', ['B', 'E', 'C']),
  nmos: transistor('nmos', 'M', ['G', 'D', 'S']),
}

export const isNodeKind = (kind: PartKind): kind is NodeKind =>
  kind in NODE_SPECS
export const isLine = (part: Part): part is LinePart => 'a' in part

/** Shapes with names and connections of their own */
export const isDevice = (kind: PartKind) =>
  isNodeKind(kind) && NODE_SPECS[kind].pins.length > 1

const round = (n: number) => Math.round(n * 100) / 100 + 0
export const roundPoint = ({ x, y }: Point): Point => ({
  x: round(x),
  y: round(y),
})
export const samePoint = (p: Point, q: Point) =>
  Math.abs(p.x - q.x) < 0.005 && Math.abs(p.y - q.y) < 0.005
export const distance = (p: Point, q: Point) => Math.hypot(q.x - p.x, q.y - p.y)

/** `point` around the origin, flipped upside down and then turned */
export function turn({ x, y }: Point, rotation: number, flip = false): Point {
  const v = flip ? -y : y
  switch (((rotation % 360) + 360) % 360) {
    case 90:
      return { x: -v, y: x }
    case 180:
      return { x: -x, y: -v }
    case 270:
      return { x: v, y: -x }
    default:
      return { x, y: v }
  }
}

/** Where a part connects, with the names that TikZ has for these points */
export function pinsOf(part: Part): (Point & { name: string })[] {
  if (isLine(part)) {
    return [
      { name: 'a', ...part.a },
      { name: 'b', ...part.b },
    ]
  }
  // an op-amp keeps its shape when its inputs are swapped
  const swapInputs = part.kind === 'op-amp' && part.flip
  return NODE_SPECS[part.kind].pins.map(pin => {
    const at = turn(pin, part.rotation, part.flip && !swapInputs)
    const mirrored = swapInputs
      ? turn({ x: pin.x, y: -pin.y }, part.rotation)
      : at
    return {
      name: pin.name,
      ...roundPoint({ x: part.at.x + mirrored.x, y: part.at.y + mirrored.y }),
    }
  })
}

/** Whether `point` is on the line between a and b, not at its ends */
export function isBetween(point: Point, a: Point, b: Point) {
  if (samePoint(point, a) || samePoint(point, b)) return false
  const length = distance(a, b)
  if (length === 0) return false
  const cross = (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x)
  const along = (b.x - a.x) * (point.x - a.x) + (b.y - a.y) * (point.y - a.y)
  return (
    Math.abs(cross) / length < 0.005 && along > 0 && along < length * length
  )
}

/** The points where three or more connections meet */
export function junctions(parts: Part[]): Point[] {
  const found: { point: Point; count: number }[] = []
  for (const part of parts) {
    if (part.kind === 'dot' || part.kind === 'terminal') continue
    for (const { x, y } of pinsOf(part)) {
      const entry = found.find(({ point }) => samePoint(point, { x, y }))
      if (entry) entry.count++
      else found.push({ point: { x, y }, count: 1 })
    }
  }
  for (const part of parts) {
    if (part.kind !== 'wire') continue
    for (const entry of found) {
      if (isBetween(entry.point, part.a, part.b)) entry.count += 2
    }
  }
  return found
    .filter(
      ({ point, count }) =>
        count >= 3 &&
        !parts.some(
          part => part.kind === 'terminal' && samePoint(part.at, point)
        )
    )
    .map(({ point }) => point)
}

/** The dots drawn at junctions, without those that have a dot of their own */
export function automaticDots({ parts, dots }: Circuit): Point[] {
  if (!dots) return []
  return junctions(parts).filter(
    point =>
      !parts.some(part => part.kind === 'dot' && samePoint(part.at, point))
  )
}
