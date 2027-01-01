// Where everything in the picture goes, in centimetres with y pointing up. The
// sizes and places are those of circuitikz, so that the drawing in the dialog
// and the compiled document agree.
import {
  isLine,
  LinePart,
  LINE_SPECS,
  NODE_SPECS,
  NodePart,
  Part,
  pinsOf,
  Place,
  Point,
  SymbolStyle,
  turn,
} from './circuit-model'
import { labelTex, mathTex, valueTex } from './circuit-text'

const PT = 1 / 28.4528
/** The text size of the document, in centimetres */
export const FONT_SIZE = 10 * PT
const EX = 4.3055 * PT
const LABEL_SPACE = 0.75 * EX
const STRUT = { height: 8.4 * PT, depth: 3.6 * PT }
// the bipole length of circuitikz
const UNIT = 1.4
const AWAY_FROM_WIRE = 0.08 * UNIT

/** A drawn path; `wire` lines are thin and `part` lines are twice as thick */
export type Shape = { d: string; line: 'wire' | 'part'; fill?: boolean }

export type Anchor =
  | 'center'
  | 'base'
  | 'mid'
  | 'mid east'
  | 'mid west'
  | 'north'
  | 'south'
  | 'east'
  | 'west'
  | 'north east'
  | 'north west'
  | 'south east'
  | 'south west'
  /** The point on the edge of the text's box in this direction, in degrees */
  | number

/** Text whose `anchor` is at a point */
export type TextSpot = {
  tex: string
  x: number
  y: number
  anchor: Anchor
  /** Space around the text */
  gap: number
  /** Whether the box is as tall as a line of text at least */
  strut?: boolean
  rotate?: number
}

const n = (value: number) => String(Math.round(value * 1000) / 1000 + 0)
const line = (...points: [number, number][]) =>
  points.map(([x, y], i) => `${i ? 'L' : 'M'}${n(x)} ${n(y)}`).join('')
const circle = (r: number, x = 0, y = 0) =>
  `M${n(x + r)} ${n(y)}A${r} ${r} 0 1 1 ${n(x - r)} ${n(y)}A${r} ${r} 0 1 1 ${n(x + r)} ${n(y)}Z`

const part = (d: string): Shape => ({ d, line: 'part' })
const wire = (d: string): Shape => ({ d, line: 'wire' })
const filled = (d: string, line: Shape['line'] = 'wire'): Shape => ({
  d,
  line,
  fill: true,
})

/** A small arrow from (x, y) to (u, v) */
function arrow(x: number, y: number, u: number, v: number, by = part) {
  const angle = Math.atan2(v - y, u - x)
  const at = (back: number, side: number): [number, number] => [
    u - back * Math.cos(angle) - side * Math.sin(angle),
    v - back * Math.sin(angle) + side * Math.cos(angle),
  ]
  return [
    by(line([x, y], at(0.1, 0))),
    filled(line([u, v], at(0.17, 0.06), at(0.12, 0), at(0.17, -0.06)) + 'Z'),
  ]
}

const plus = (x: number, y: number, r = 0.115) =>
  wire(line([x - r, y], [x + r, y]) + line([x, y - r], [x, y + r]))
const minus = (x: number, y: number, r = 0.115) =>
  wire(line([x - r, y], [x + r, y]))

/** The symbol of a part between two points, along the x axis around 0 */
export function lineSymbol(
  kind: LinePart['kind'],
  style: SymbolStyle
): Shape[] {
  const box = (x: number, y: number) =>
    line([-x, y], [x, y], [x, -y], [-x, -y]) + 'Z'
  const resistor =
    style === 'european'
      ? box(0.56, 0.21)
      : line(
          [-0.56, 0],
          [-0.467, 0.21],
          [-0.28, -0.21],
          [-0.093, 0.21],
          [0.093, -0.21],
          [0.28, 0.21],
          [0.467, -0.21],
          [0.56, 0]
        )
  const diamond = line([-0.49, 0], [0, 0.49], [0.49, 0], [0, -0.49]) + 'Z'
  const triangle = line([0.28, 0], [-0.28, 0.35], [-0.28, -0.35]) + 'Z'
  switch (kind) {
    case 'wire':
      return []
    case 'resistor':
      return [part(resistor)]
    case 'variable-resistor':
      return [
        part(resistor),
        ...(style === 'european'
          ? arrow(-0.28, -0.49, 0.28, 0.49)
          : arrow(-0.224, -0.42, 0.224, 0.42)),
      ]
    case 'capacitor':
      return [
        part(
          line([-0.14, 0.42], [-0.14, -0.42]) +
            line([0.14, 0.42], [0.14, -0.42])
        ),
      ]
    case 'polar-capacitor':
      return [
        part(
          line([-0.14, 0.35], [-0.056, 0.35], [-0.056, -0.35], [-0.14, -0.35]) +
            'Z'
        ),
        filled(
          line([0.14, 0.35], [0.056, 0.35], [0.056, -0.35], [0.14, -0.35]) +
            'Z',
          'part'
        ),
        plus(-0.29, 0.21, 0.085),
      ]
    case 'inductor':
      if (style === 'european') return [filled(box(0.56, 0.21), 'part')]
      return [
        part(
          'M-0.56 0' +
            [-0.42, -0.14, 0.14, 0.42]
              .map(x => `A0.14 0.21 0 0 0 ${n(x + 0.14)} 0`)
              .join('')
        ),
      ]
    case 'battery':
      return [
        wire(line([-0.21, 0], [-0.07, 0]) + line([0.07, 0], [0.21, 0])),
        part(
          line([-0.07, 0.42], [-0.07, -0.42]) +
            line([0.07, 0.21], [0.07, -0.21])
        ),
      ]
    case 'voltage-source':
      return [
        part(circle(0.42)),
        ...(style === 'european'
          ? [part(line([-0.42, 0], [0.42, 0]))]
          : // the signs turn with the source
            [plus(-0.17, 0), wire(line([0.17, 0.115], [0.17, -0.115]))]),
      ]
    case 'controlled-voltage':
      return [
        part(diamond),
        ...(style === 'european'
          ? [part(line([-0.49, 0], [0.49, 0]))]
          : [plus(-0.22, 0), wire(line([0.22, 0.115], [0.22, -0.115]))]),
      ]
    case 'ac-source':
      return [
        part(
          circle(0.42) +
            'M0 -0.21C-0.053 -0.175 -0.105 -0.145 -0.105 -0.105C-0.105 -0.065 -0.053 -0.035 0 0' +
            'C0.053 0.035 0.105 0.065 0.105 0.105C0.105 0.145 0.053 0.175 0 0.21'
        ),
      ]
    case 'current-source':
    case 'controlled-current': {
      const reach = kind === 'current-source' ? 0.42 : 0.49
      const outline = kind === 'current-source' ? circle(0.42) : diamond
      if (style === 'european') {
        return [part(outline), part(line([0, reach], [0, -reach]))]
      }
      const tip = 0.7 * reach
      return [
        part(outline),
        part(line([-tip, 0], [tip - 0.1, 0])),
        filled(line([tip, 0], [tip - 0.148, 0.07], [tip - 0.148, -0.07]) + 'Z'),
      ]
    }
    case 'diode':
      return [part(triangle), part(line([0.28, 0.35], [0.28, -0.35]))]
    case 'zener':
      return [
        part(triangle),
        part(line([0.28, -0.35], [0.28, 0.35], [0.168, 0.35])),
      ]
    case 'led':
      return [
        part(triangle),
        part(line([0.28, 0.35], [0.28, -0.35])),
        ...arrow(-0.112, 0.35, 0.168, 0.7, wire),
        ...arrow(0.056, 0.28, 0.336, 0.63, wire),
      ]
    case 'switch':
      return [part(line([-0.245, 0], [0.22, 0.21]))]
    case 'lamp': {
      const r = 0.42 * Math.SQRT1_2
      return [
        part(circle(0.42) + line([-r, r], [r, -r]) + line([-r, -r], [r, r])),
      ]
    }
    case 'fuse':
      return [part(box(0.35, 0.14)), wire(line([-0.35, 0], [0.35, 0]))]
    case 'ammeter':
    case 'voltmeter':
      return [part(circle(0.42))]
  }
}

/** The symbol of a part at one point, before it is flipped and turned */
export function nodeSymbol(kind: NodePart['kind']): Shape[] {
  const bipolar = [
    wire(
      line([0, 1], [0, 0.308], [-0.42, 0.116]) +
        line([-0.42, -0.116], [0, -0.308], [0, -1]) +
        line([-0.42, 0], [-1, 0])
    ),
    part(line([-0.42, 0.308], [-0.42, -0.308])),
  ]
  switch (kind) {
    case 'ground':
      return [
        wire(line([0, 0], [0, -0.42])),
        part(
          line([-0.21, -0.42], [0.21, -0.42]) +
            line([-0.14, -0.49], [0.14, -0.49]) +
            line([-0.088, -0.56], [0.088, -0.56])
        ),
      ]
    case 'dot':
      return [filled(circle(0.056))]
    case 'terminal':
      return [wire(circle(0.056))]
    case 'op-amp':
      return [
        part(line([0.85, 0], [-0.85, 1], [-0.85, -1]) + 'Z'),
        wire(
          line([-1.5, 0.5], [-0.85, 0.5]) +
            line([-1.5, -0.5], [-0.85, -0.5]) +
            line([0.85, 0], [1.5, 0])
        ),
      ]
    case 'npn':
      return [
        ...bipolar,
        filled(line([-0.108, -0.259], [-0.305, -0.257], [-0.238, -0.11]) + 'Z'),
      ]
    case 'pnp':
      return [
        ...bipolar,
        filled(line([-0.311, 0.165], [-0.181, 0.313], [-0.114, 0.167]) + 'Z'),
      ]
    case 'nmos':
      return [
        wire(
          line([0, 1], [0, 0.27], [-0.49, 0.27]) +
            line([-0.49, -0.27], [0, -0.27], [0, -1]) +
            line([-0.607, 0], [-1, 0])
        ),
        part(line([-0.49, 0.385], [-0.49, -0.385])),
        part(line([-0.607, 0.27], [-0.607, -0.27])),
      ]
  }
}

/** The signs at the inputs of an op-amp, in place and already turned */
export function opAmpSigns({ rotation, flip }: NodePart): Shape[] {
  const sign = flip ? 1 : -1
  const at = (y: number) => turn({ x: -0.576, y: y + 0.006 }, rotation)
  const p = at(0.5 * sign)
  const m = at(-0.5 * sign)
  const upright = rotation % 180 === 0
  return [
    plus(p.x, p.y, 0.13),
    upright
      ? minus(m.x, m.y, 0.13)
      : wire(line([m.x, m.y - 0.13], [m.x, m.y + 0.13])),
  ]
}

const degrees = (a: Point, b: Point) => {
  const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI
  return Math.round(((angle % 360) + 360) % 360)
}

/** The direction of a part between two points, in degrees */
export const direction = ({ a, b }: Pick<LinePart, 'a' | 'b'>) => degrees(a, b)

// Which side of its box a text next to a line shows to the line
function facing(angle: number, side: 1 | -1): Anchor {
  const anchors: [number, Anchor, Anchor][] = [
    [4, 'south', 'north'],
    [85, 'south east', 'north west'],
    [94, 'east', 'west'],
    [175, 'north east', 'south west'],
    [184, 'north', 'south'],
    [265, 'north west', 'south east'],
    [274, 'west', 'east'],
    [355, 'south west', 'north east'],
    [360, 'south', 'north'],
  ]
  const [, left, right] = anchors.find(([to]) => angle <= to)!
  return side > 0 ? left : right
}

export type LineLayout = {
  /** The middle of the part and its direction */
  middle: Point
  angle: number
  length: number
  texts: TextSpot[]
  /** Voltage signs and arrows, drawn in place and not turned */
  marks: Shape[]
}

/** Everything around the symbol of a part between two points */
export function lineLayout(p: LinePart, style: SymbolStyle): LineLayout {
  const { a, b } = p
  const spec = LINE_SPECS[p.kind]
  const european = style === 'european'
  const angle = degrees(a, b)
  const length = Math.hypot(b.x - a.x, b.y - a.y)
  const cos = (b.x - a.x) / (length || 1)
  const sin = (b.y - a.y) / (length || 1)
  const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  // from "along the part" and "to its left" to the page
  const place = (along: number, left: number): Point => ({
    x: middle.x + along * cos - left * sin,
    y: middle.y + along * sin + left * cos,
  })
  const bottom = p.kind === 'inductor' && european ? spec.top : spec.bottom
  const europeanVariable = p.kind === 'variable-resistor' && european
  const reach = (side: 1 | -1) =>
    europeanVariable ? 0.539 : side > 0 ? spec.top : bottom
  const texts: TextSpot[] = []
  const marks: Shape[] = []
  const labelSide = p.side === 'left' ? 1 : -1

  const addLabel = (tex: string, side: 1 | -1) => {
    const edge = reach(side)
    const quarter = angle % 90
    if (quarter > 20 && quarter < 70) {
      // next to a slanted part the text is slanted too
      const upsideDown = angle > 90 && angle < 270
      let away = 1.5 * LABEL_SPACE
      if (side < 0) away *= 1.5
      if (upsideDown && side > 0) away *= 1.5
      texts.push({
        tex,
        ...place(0, side * (edge + away)),
        anchor: 'mid',
        gap: 0,
        rotate: upsideDown ? angle - 180 : angle,
      })
      return
    }
    // the way from the text to the part
    const toPart = (((side > 0 ? angle - 90 : angle + 90) % 360) + 360) % 360
    const spot = { tex, gap: LABEL_SPACE / 2, strut: true }
    const near = (target: number) => Math.abs(toPart - target) < 6
    if (near(270)) {
      const { x, y } = place(0, side * edge)
      texts.push({ ...spot, x, y: y + LABEL_SPACE, anchor: 'base' })
    } else {
      texts.push({
        ...spot,
        ...place(0, side * edge),
        anchor: near(90)
          ? 'north'
          : near(0) || near(360)
            ? 'mid east'
            : near(180)
              ? 'mid west'
              : toPart,
      })
    }
  }

  const showsVoltage = Boolean(p.voltage && spec.voltage)
  const label = labelTex(p.label)
  const value = valueTex(p.value)
  if (p.kind !== 'wire') {
    if (showsVoltage) {
      // the other side is for the voltage
      const both = joinedLabel(p.label, p.value)
      if (both) addLabel(both, labelSide)
    } else {
      if (label) addLabel(label, labelSide)
      if (value) addLabel(value, -labelSide as 1 | -1)
    }
  }
  if (p.kind === 'ammeter' || p.kind === 'voltmeter') {
    texts.push({
      tex: p.kind === 'ammeter' ? '\\mathrm{A}' : '\\mathrm{V}',
      ...middle,
      anchor: 'center',
      gap: 0,
    })
  }

  if (showsVoltage && p.voltage) {
    const side = -labelSide as 1 | -1
    const edge = reach(side)
    const facingPart = facing(angle, side)
    const text = { tex: mathTex(p.voltage.text), gap: 2 * PT }
    const sign = p.voltage.reversed ? -1 : 1
    if (spec.source) {
      // 1.2 times as far as the edge of the symbol's box, at 60 degrees
      const x = p.kind === 'battery' ? 0.277 : 0.6928 * spec.top
      const y = side * (p.kind === 'battery' ? 0.48 : 1.2 * spec.top)
      const plain =
        !european &&
        (p.kind === 'voltage-source' || p.kind === 'controlled-voltage')
      const further = plain ? 0 : 0.2 * (spec.top / 1.1)
      texts.push({
        ...text,
        ...place(0, y + side * further),
        anchor: facingPart,
      })
      if (european) {
        marks.push(...voltageArrow(place, [-x * sign, y], [x * sign, y]))
      } else if (!plain) {
        const start = place(-x * sign, y)
        const end = place(x * sign, y)
        marks.push(plus(start.x, start.y), minus(end.x, end.y))
      }
    } else {
      const wide = european && (p.kind === 'resistor' || p.kind === 'inductor')
      const tip = UNIT / 16
      const fraction = wide ? 0.4 : 0.5
      const outer = length / 2 - tip
      const x = outer + fraction * (spec.half - outer)
      const y = side * AWAY_FROM_WIRE
      if (european) {
        const bump = wide ? 2 : 1.5
        const tan = Math.tan(Math.PI / 9)
        const halfWidth = p.kind === 'capacitor' ? 0.154 : Infinity
        const cx = Math.min(edge * tan, halfWidth)
        const cy = side * (bump * Math.min(edge, cx / tan) + AWAY_FROM_WIRE)
        texts.push({ ...text, ...place(0, cy), anchor: facingPart })
        marks.push(
          ...voltageArrow(
            place,
            [-x * sign, y],
            [x * sign, y],
            [-bump * cx * sign, cy],
            [bump * cx * sign, cy]
          )
        )
      } else {
        texts.push({
          ...text,
          ...place(0, side * (edge + AWAY_FROM_WIRE)),
          anchor: facingPart,
        })
        const [start, end] = [-x * sign, x * sign].map(along => {
          const { x, y: up } = place(along, y)
          return signCentre(x, up, facingPart)
        })
        marks.push(plus(start.x, start.y), minus(end.x, end.y))
      }
    }
  }

  if (p.current) {
    const along = p.kind === 'wire' ? 0 : (spec.half + length / 2) / 2
    const { x, y } = place(along, 0)
    const way = p.current.reversed ? -1 : 1
    const at = (u: number, v: number): [number, number] => [
      x + way * (u * cos - v * sin),
      y + way * (u * sin + v * cos),
    ]
    marks.push(
      filled(line(at(0.0875, 0), at(-0.06, 0.07), at(-0.06, -0.07)) + 'Z')
    )
    texts.push({
      tex: mathTex(p.current.text),
      x,
      y,
      // on the label's side, because the voltage is on the other
      anchor: facing(angle, labelSide),
      gap: 3.533 * PT,
    })
  }
  return { middle, angle, length, texts, marks }
}

/** The label and the value on one side, as in R_1 = 10 kΩ */
export function joinedLabel(label: string, value: string) {
  const name = labelTex(label)
  const amount = valueTex(value)
  return name && amount ? `${name} = ${amount}` : name || amount
}

// The voltage signs have no space around them, and the plus sign's box
function signCentre(x: number, y: number, anchor: Anchor) {
  const text = String(anchor)
  const dx = text.includes('west') ? 1 : text.includes('east') ? -1 : 0
  const dy = text.includes('north') ? -1 : text.includes('south') ? 1 : 0
  return { x: x + dx * 3.89 * PT, y: y + dy * 3.33 * PT }
}

function voltageArrow(
  place: (along: number, left: number) => Point,
  start: [number, number],
  end: [number, number],
  c1?: [number, number],
  c2?: [number, number]
): Shape[] {
  const from = place(...start)
  const to = place(...end)
  const before = place(...(c2 ?? start))
  const size = Math.hypot(to.x - before.x, to.y - before.y)
  const ux = (to.x - before.x) / size
  const uy = (to.y - before.y) / size
  const at = (back: number, side: number): [number, number] => [
    to.x - back * ux - side * uy,
    to.y - back * uy + side * ux,
  ]
  const curve =
    c1 && c2
      ? `M${n(from.x)} ${n(from.y)}C${[
          place(...c1),
          place(...c2),
          { x: at(0.05, 0)[0], y: at(0.05, 0)[1] },
        ]
          .map(({ x, y }) => `${n(x)} ${n(y)}`)
          .join(' ')}`
      : line([from.x, from.y], at(0.05, 0))
  return [
    wire(curve),
    filled(line([to.x, to.y], at(0.148, 0.07), at(0.148, -0.07)) + 'Z'),
  ]
}

const NODE_ANCHORS: Record<Place, Anchor> = {
  above: 'south',
  below: 'north',
  left: 'east',
  right: 'west',
  'above left': 'south east',
  'above right': 'south west',
  'below left': 'north east',
  'below right': 'north west',
}

/** Where the name of a transistor goes: opposite to its base */
export function transistorPlace(rotation: number): Place {
  return (['right', 'above', 'left', 'below'] as const)[
    (((rotation / 90) % 4) + 4) % 4
  ]
}

/** The label of a part at one point */
export function nodeTexts(p: NodePart): TextSpot[] {
  const tex = labelTex(p.label)
  if (!tex || p.kind === 'ground') return []
  const spot = { tex, ...p.at, gap: 3.533 * PT }
  if (p.kind === 'op-amp') return [{ ...spot, anchor: 'center' }]
  const place =
    p.kind === 'dot' || p.kind === 'terminal'
      ? p.place
      : transistorPlace(p.rotation)
  return [{ ...spot, anchor: NODE_ANCHORS[place] }]
}

/**
 * Where the text's baseline starts, from the sizes of the text itself. The
 * text is then turned around the spot's own point.
 */
export function textStart(
  spot: TextSpot,
  size: { width: number; height: number; depth: number }
): Point {
  const height = spot.strut ? Math.max(size.height, STRUT.height) : size.height
  const depth = spot.strut ? Math.max(size.depth, STRUT.depth) : size.depth
  const w = size.width / 2 + spot.gap
  const h = (height + depth) / 2 + spot.gap
  // the anchor from the middle of the box, and the middle from the baseline
  const centre = (height - depth) / 2
  let x = 0
  let y = 0
  const { anchor } = spot
  if (typeof anchor === 'number') {
    const cos = Math.cos((anchor * Math.PI) / 180)
    const sin = Math.sin((anchor * Math.PI) / 180)
    const scale = Math.min(w / Math.abs(cos || 1e-9), h / Math.abs(sin || 1e-9))
    x = scale * cos
    y = scale * sin
  } else if (anchor === 'base') {
    y = -centre
  } else {
    if (anchor.startsWith('mid')) y = EX / 2 - centre
    if (anchor.startsWith('north')) y = h
    if (anchor.startsWith('south')) y = -h
    if (anchor.endsWith('east')) x = w
    if (anchor.endsWith('west')) x = -w
  }
  return { x: spot.x - x - size.width / 2, y: spot.y - y - centre }
}

export type Box = { left: number; right: number; top: number; bottom: number }

/** The space that parts take, with room for their labels; null for no parts */
export function boundingBox(parts: Part[]): Box | null {
  if (parts.length === 0) return null
  const box = { left: 1e9, right: -1e9, top: -1e9, bottom: 1e9 }
  const add = (x: number, y: number, margin: number) => {
    box.left = Math.min(box.left, x - margin)
    box.right = Math.max(box.right, x + margin)
    box.top = Math.max(box.top, y + margin)
    box.bottom = Math.min(box.bottom, y - margin)
  }
  for (const p of parts) {
    for (const { x, y } of pinsOf(p)) add(x, y, 0.4)
    if (isLine(p)) {
      if (p.kind !== 'wire') {
        add((p.a.x + p.b.x) / 2, (p.a.y + p.b.y) / 2, 1.2)
      }
    } else {
      const { left, right, up, down } = NODE_SPECS[p.kind].reach
      for (const corner of [
        { x: -left, y: up },
        { x: right, y: -down },
      ]) {
        const at = turn(corner, p.rotation, p.flip && p.kind !== 'op-amp')
        add(p.at.x + at.x, p.at.y + at.y, 0.2)
      }
      if (p.label) add(p.at.x, p.at.y, 0.9)
    }
  }
  return box
}
