import type { Graph, GraphNode } from './map-graph'
import type { Kind } from './read-document'
import type { Pen, Step, Style } from './map-pens'

export type Camera = { x: number; y: number; zoom: number }
export type Points = { x: ArrayLike<number>; y: ArrayLike<number> }

export type MapColours = {
  background: string
  text: string
  muted: string
  line: string
  accent: string
  danger: string
  chapters: string[]
}

export type Focus = {
  /** the items that stay bright; null when everything is */
  bright: Set<number> | null
  /** the items whose lines are drawn in full */
  core: Set<number>
  selected: number
  hovered: number
  /** 0 to 1: how far the other items have faded */
  fade: number
}

export const NO_FOCUS: Focus = {
  bright: null,
  core: new Set(),
  selected: -1,
  hovered: -1,
  fade: 0,
}

const PALETTE = 8

function mix(colour: string, other: string, share: number) {
  const parse = (value: string) =>
    [1, 3, 5].map(at => parseInt(value.slice(at, at + 2), 16))
  if (!/^#[\da-f]{6}$/i.test(colour) || !/^#[\da-f]{6}$/i.test(other)) {
    return colour
  }
  const b = parse(other)
  return `#${parse(colour)
    .map((value, i) =>
      Math.round(value * (1 - share) + b[i] * share)
        .toString(16)
        .padStart(2, '0')
    )
    .join('')}`
}

/** From the ninth chapter on, darker or lighter steps of the same colours */
export function chapterColour(colours: MapColours, chapter: number) {
  if (chapter < 0) return colours.muted
  const base = colours.chapters[chapter % PALETTE] ?? colours.accent
  const round = Math.floor(chapter / PALETTE)
  if (round === 0) return base
  return mix(
    base,
    round % 2 ? colours.text : colours.background,
    Math.min(0.6, 0.38 + 0.08 * (round - 1))
  )
}

const luminance = (colour: string) => {
  const [r, g, b] = [1, 3, 5].map(at => {
    const value = parseInt(colour.slice(at, at + 2), 16) / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
/** Black or white, whichever is easier to read on the colour */
export const inkOn = (colour: string) =>
  luminance(colour) > 0.3 ? '#10151d' : '#ffffff'

const polygon = (
  x: number,
  y: number,
  r: number,
  corners: number,
  turn: number
): Step[] => {
  const steps: Step[] = []
  for (let i = 0; i < corners; i++) {
    const angle = turn + (i * 2 * Math.PI) / corners
    steps.push([
      i ? 'L' : 'M',
      x + Math.cos(angle) * r,
      y + Math.sin(angle) * r,
    ])
  }
  steps.push(['Z'])
  return steps
}
const box = (x: number, y: number, w: number, h: number): Step[] => [
  ['M', x - w, y - h],
  ['L', x + w, y - h],
  ['L', x + w, y + h],
  ['L', x - w, y + h],
  ['Z'],
]

/** Every kind has a shape of its own, so that colour is never the only sign */
export function drawShape(
  pen: Pen,
  kind: Kind,
  x: number,
  y: number,
  r: number,
  style: Style
) {
  switch (kind) {
    case 'figure':
      pen.path(box(x, y, r * 0.95, r * 0.95), style)
      break
    case 'table':
      pen.path(box(x, y, r * 1.25, r * 0.75), style)
      break
    case 'equation':
      pen.path(polygon(x, y, r * 1.2, 4, 0), style)
      break
    case 'theorem':
      pen.path(polygon(x, y + r * 0.15, r * 1.25, 3, -Math.PI / 2), style)
      break
    case 'listing':
      pen.path(polygon(x, y, r * 1.1, 6, 0), style)
      break
    default:
      pen.circle(x, y, r, style)
  }
}

export function drawPaper(
  pen: Pen,
  x: number,
  y: number,
  r: number,
  fill: string,
  alpha: number,
  stroke = fill
) {
  pen.circle(x, y, r, { fill, alpha: alpha * 0.3 })
  pen.circle(x, y, r, { stroke, width: 1.6, alpha })
}

/** The outline of points, without the ones inside (monotone chain) */
export function convexHull(points: [number, number][]) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  if (sorted.length < 3) return sorted
  const cross = (
    o: [number, number],
    a: [number, number],
    b: [number, number]
  ) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const half = (list: [number, number][]) => {
    const chain: [number, number][] = []
    for (const point of list) {
      while (
        chain.length > 1 &&
        cross(chain.at(-2)!, chain.at(-1)!, point) <= 0
      ) {
        chain.pop()
      }
      chain.push(point)
    }
    chain.pop()
    return chain
  }
  return [...half(sorted), ...half(sorted.reverse())]
}

function island(points: [number, number][]): Step[] {
  const hull = convexHull(points)
  if (hull.length < 3) return []
  const middle = (a: [number, number], b: [number, number]) =>
    [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as const
  const start = middle(hull.at(-1)!, hull[0])
  const steps: Step[] = [['M', start[0], start[1]]]
  hull.forEach((point, i) => {
    const next = middle(point, hull[(i + 1) % hull.length])
    steps.push(['Q', point[0], point[1], next[0], next[1]])
  })
  steps.push(['Z'])
  return steps
}

export const toScreen = (
  camera: Camera,
  width: number,
  height: number,
  x: number,
  y: number
) =>
  [
    (x - camera.x) * camera.zoom + width / 2,
    (y - camera.y) * camera.zoom + height / 2,
  ] as const

export function fitCamera(
  graph: Graph,
  { x, y }: Points,
  width: number,
  height: number,
  margin = 40
): Camera {
  let left = Infinity
  let right = -Infinity
  let top = Infinity
  let bottom = -Infinity
  graph.nodes.forEach((node, i) => {
    const r = node.r + 16
    left = Math.min(left, x[i] - r)
    right = Math.max(right, x[i] + r)
    top = Math.min(top, y[i] - r)
    bottom = Math.max(bottom, y[i] + r)
  })
  if (!Number.isFinite(left)) return { x: 0, y: 0, zoom: 1 }
  const zoom = Math.min(
    Math.max(40, width - margin * 2) / (right - left),
    Math.max(40, height - margin * 2) / (bottom - top),
    1.7
  )
  return { x: (left + right) / 2, y: (top + bottom) / 2, zoom }
}

export function shorten(text: string, length: number) {
  if (text.length <= length) return text
  const cut = text.slice(0, length)
  const space = cut.lastIndexOf(' ')
  return (space > length * 0.6 ? cut.slice(0, space) : cut).trimEnd() + '…'
}

type Scene = {
  graph: Graph
  points: Points
  camera: Camera
  width: number
  height: number
  colours: MapColours
  focus: Focus
  /** the name written beside an item: short, or long when it is looked at */
  label: (node: GraphNode, long: boolean) => string
}

const visible = (alpha: number, bright: boolean, fade: number) =>
  bright ? alpha : alpha * (1 - 0.86 * fade)

export function drawMap(pen: Pen, scene: Scene) {
  const { graph, points, camera, width, height, colours, focus, label } = scene
  const { nodes, edges } = graph
  const { zoom } = camera
  const at = (i: number) =>
    toScreen(camera, width, height, points.x[i], points.y[i])
  const screen = nodes.map((_, i) => at(i))
  const size = nodes.map(node => Math.max(1.6, node.r * zoom))
  const isBright = (i: number) => !focus.bright || focus.bright.has(i)
  const colour = (i: number) => chapterColour(colours, nodes[i].chapter)
  const outside = (i: number, margin: number) =>
    screen[i][0] < -margin ||
    screen[i][1] < -margin ||
    screen[i][0] > width + margin ||
    screen[i][1] > height + margin

  // An island for each chapter
  const shores: [number, number][][] = []
  const parentOf = nodes.map(node => graph.shownAs.get(node.parent ?? '') ?? -1)
  nodes.forEach((node, i) => {
    if (node.chapter < 0) return
    const shore = (shores[node.chapter] ??= [])
    const reach = size[i] + 13 * Math.min(1.4, zoom)
    for (let k = 0; k < 8; k++) {
      const angle = (k * Math.PI) / 4
      shore.push([
        screen[i][0] + Math.cos(angle) * reach,
        screen[i][1] + Math.sin(angle) * reach,
      ])
    }
  })
  shores.forEach((shore, chapter) => {
    const steps = island(shore)
    if (!steps.length) return
    const fill = chapterColour(colours, chapter)
    const alpha = 1 - 0.5 * focus.fade
    pen.path(steps, { fill, alpha: 0.1 * alpha })
    pen.path(steps, { stroke: fill, width: 1, alpha: 0.28 * alpha })
  })

  // Lines, lighter when there are very many
  const crowd = Math.max(0.55, Math.min(1, 250 / Math.max(1, edges.length)))
  const isLit = (from: number, to: number) =>
    focus.bright != null && (focus.core.has(from) || focus.core.has(to))
  const litLines = focus.bright
    ? edges.filter(edge => isLit(edge.from, edge.to)).length
    : 0
  const litAlpha = litLines > 40 ? 0.5 : 0.9
  const litWidth = litLines > 40 ? 1.2 : 1.8
  for (const { from, to, kind, count } of edges) {
    if (outside(from, 400) && outside(to, 400)) continue
    const [x1, y1] = screen[from]
    const [x2, y2] = screen[to]
    const lit = isLit(from, to)
    if (kind === 'contains') {
      pen.path(
        [
          ['M', x1, y1],
          ['L', x2, y2],
        ],
        {
          stroke: from === 0 ? colours.muted : colour(to),
          width: (from === 0 ? 1.6 : 1.2) * Math.min(1.6, Math.max(0.6, zoom)),
          alpha: visible(
            from === 0 ? 0.35 : 0.5,
            !focus.bright || lit,
            focus.fade
          ),
        }
      )
      continue
    }
    // Shown by the line to its heading already
    if (!lit && kind === 'refers' && parentOf[to] === from) continue
    const bend = kind === 'cites' ? 0.12 : 0.2
    const cx = (x1 + x2) / 2 - (y2 - y1) * bend
    const cy = (y1 + y2) / 2 + (x2 - x1) * bend
    const stroke = kind === 'cites' ? colour(from) : colours.text
    const alpha = visible(
      lit ? litAlpha : kind === 'cites' ? 0.22 * crowd : 0.3 * crowd,
      !focus.bright || lit,
      focus.fade
    )
    pen.path(
      [
        ['M', x1, y1],
        ['Q', cx, cy, x2, y2],
      ],
      {
        stroke,
        width:
          (lit ? litWidth : 0.9) *
          Math.min(2.2, 0.8 + 0.2 * count) *
          Math.min(1.5, Math.max(0.7, zoom)),
        alpha,
        dash: kind === 'refers' ? [5, 4] : undefined,
      }
    )
    if (lit && litLines <= 40) {
      const length = Math.hypot(x2 - cx, y2 - cy) || 1
      const ux = (x2 - cx) / length
      const uy = (y2 - cy) / length
      const tipX = x2 - ux * (size[to] + 3)
      const tipY = y2 - uy * (size[to] + 3)
      pen.path(
        [
          ['M', tipX, tipY],
          ['L', tipX - ux * 8 - uy * 4, tipY - uy * 8 + ux * 4],
          ['L', tipX - ux * 8 + uy * 4, tipY - uy * 8 - ux * 4],
          ['Z'],
        ],
        { fill: stroke, alpha }
      )
    }
  }

  // Items; what stands for more is drawn later
  const order = nodes.map((_, i) => i).sort((a, b) => nodes[a].r - nodes[b].r)
  for (const i of order) {
    const node = nodes[i]
    const [x, y] = screen[i]
    const r = size[i]
    if (outside(i, r + 10)) continue
    const alpha = visible(1, isBright(i), focus.fade)
    const own = colour(i)
    const marked = i === focus.selected || i === focus.hovered
    if (marked) {
      drawShape(pen, node.kind, x, y, r + 5, {
        stroke: colours.text,
        width: 2,
        alpha: i === focus.selected ? 1 : 0.6,
      })
    }
    // Blocks the lines behind a faded item, too
    drawShape(pen, node.kind, x, y, r + (r > 4 ? 1.5 : 0.8), {
      fill: colours.background,
    })
    const missing = node.node?.source === 'missing' && node.kind === 'paper'
    if (node.kind === 'document') {
      pen.circle(x, y, r, { fill: colours.text, alpha })
    } else if (node.kind === 'paper') {
      drawPaper(pen, x, y, r, own, alpha, missing ? colours.danger : own)
    } else {
      drawShape(pen, node.kind, x, y, r, { fill: own, alpha })
    }
    if (!node.node && r > 7) {
      const count = String(node.members.length)
      const fontSize = Math.min(13, r * 0.95)
      pen.text(count, x, y, {
        size: fontSize,
        bold: true,
        align: 'middle',
        colour: node.kind === 'paper' ? colours.text : inkOn(own),
        alpha,
      })
    } else if (node.isChapter && node.node!.number && r > 8) {
      pen.text(node.node!.number, x, y, {
        size: Math.min(22, r * 0.95),
        bold: true,
        align: 'middle',
        colour: inkOn(own),
        alpha,
      })
    } else if (node.kind === 'document' && r > 8) {
      for (const [row, share] of [
        [-0.3, 0.42],
        [0, 0.42],
        [0.3, 0.22],
      ]) {
        pen.path(
          [
            ['M', x - r * 0.42, y + row * r],
            ['L', x - r * 0.42 + 2 * share * r, y + row * r],
          ],
          {
            stroke: colours.background,
            width: Math.max(1.5, r * 0.12),
            alpha,
          }
        )
      }
    }
  }

  // Names: the most important first, and none on top of another
  const taken: [number, number, number, number][] = []
  const isFree = (box: [number, number, number, number]) =>
    taken.every(
      other =>
        box[0] > other[2] ||
        box[2] < other[0] ||
        box[1] > other[3] ||
        box[3] < other[1]
    )
  nodes.forEach((node, i) => {
    if (!node.isChapter && node.kind !== 'document') return
    const [x, y] = screen[i]
    taken.push([x - size[i], y - size[i], x + size[i], y + size[i]])
  })
  const rank = (i: number) => {
    const node = nodes[i]
    if (i === focus.selected || i === focus.hovered) return 0
    if (node.isChapter) return 1
    if (focus.bright?.has(i)) return 2
    if (node.kind === 'section') return 3 + node.node!.level / 10
    return 4 - Math.min(0.9, node.r / 30)
  }
  const small = Math.min(width, 560) < 560
  const candidates = nodes
    .map((_, i) => i)
    .filter(i => {
      const node = nodes[i]
      if (outside(i, 0) || node.kind === 'document') return false
      if (focus.bright && focus.fade > 0.5 && !isBright(i)) {
        return node.isChapter
      }
      if (rank(i) <= 1) return true
      if (focus.bright?.has(i)) return true
      if (node.kind === 'section') return size[i] > 6.5
      return size[i] > (node.kind === 'paper' ? 8 : 9)
    })
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, 260)
  const covers = (box: [number, number, number, number], own: number) => {
    let count = 0
    for (let i = 0; i < nodes.length; i++) {
      if (i === own) continue
      const [x, y] = screen[i]
      const r = size[i]
      if (
        x + r > box[0] &&
        x - r < box[2] &&
        y + r > box[1] &&
        y - r < box[3]
      ) {
        count++
      }
    }
    return count
  }
  for (const i of candidates) {
    const node = nodes[i]
    const importance = rank(i)
    const bold = importance <= 1
    const fontSize = node.isChapter ? (small ? 12 : 14) : 12
    const text = shorten(
      label(node, importance === 0),
      importance === 0 ? 60 : node.isChapter ? (small ? 20 : 34) : 30
    )
    if (!text) continue
    const wide = pen.measure(text, fontSize, bold)
    const [x, y] = screen[i]
    const gap = size[i] + 5
    const half = fontSize * 0.7
    const spots: [number, number, 'start' | 'middle' | 'end'][] = [
      [x, y + gap + half, 'middle'],
      [x, y - gap - half, 'middle'],
      [x + gap, y, 'start'],
      [x - gap, y, 'end'],
    ]
    if (node.isChapter && importance > 0) {
      // Its name stands at the shore of the island, away from the middle
      const shore = shores[node.chapter]
      const ys = shore.map(point => point[1])
      const xs = shore.map(point => point[0])
      const centre = (Math.min(...xs) + Math.max(...xs)) / 2
      const above = [centre, Math.min(...ys) - half - 1, 'middle'] as const
      const below = [centre, Math.max(...ys) + half + 1, 'middle'] as const
      spots.unshift(
        ...(points.y[i] > 0 ? [below, above] : [above, below]).map(
          spot => [...spot] as [number, number, 'middle']
        )
      )
    } else {
      spots.unshift(spots.splice(2, 1)[0])
    }
    let best: { spot: (typeof spots)[number]; covered: number } | null = null
    let bestArea: [number, number, number, number] | null = null
    for (const spot of spots) {
      const [tx, ty, align] = spot
      const left =
        align === 'middle' ? tx - wide / 2 : align === 'end' ? tx - wide : tx
      const area: [number, number, number, number] = [
        left - 3,
        ty - half,
        left + wide + 3,
        ty + half,
      ]
      const inside =
        area[0] > 0 && area[2] < width && area[1] > 0 && area[3] < height
      if (!inside || (importance !== 0 && !isFree(area))) continue
      // Beside the island is better than on it, even over a small dot
      const onShore =
        node.isChapter && importance > 0 && spots.indexOf(spot) < 2
      const covered = Math.max(0, covers(area, i) - (onShore ? 1 : 0))
      if (!best || covered < best.covered) {
        best = { spot, covered }
        bestArea = area
      }
      if (covered === 0) break
    }
    if (!best || !bestArea) continue
    if (importance > 1 && best.covered > (focus.bright?.has(i) ? 2 : 0))
      continue
    taken.push(bestArea)
    pen.text(text, best.spot[0], best.spot[1], {
      size: fontSize,
      bold,
      align: best.spot[2],
      colour: colours.text,
      halo: colours.background,
      alpha: visible(1, isBright(i), focus.fade * 0.6),
    })
  }
}

/** The item at this place on the screen, with some room around small ones */
export function itemAt(
  graph: Graph,
  points: Points,
  camera: Camera,
  width: number,
  height: number,
  px: number,
  py: number,
  reach = 6
) {
  let best = -1
  let nearest = Infinity
  graph.nodes.forEach((node, i) => {
    const [x, y] = toScreen(camera, width, height, points.x[i], points.y[i])
    const distance = Math.hypot(px - x, py - y) - node.r * camera.zoom
    if (distance < reach && distance < nearest) {
      nearest = distance
      best = i
    }
  })
  return best
}

/** The nearest item in the direction of an arrow key */
export function nextInDirection(
  points: Points,
  count: number,
  from: number,
  dx: number,
  dy: number
) {
  let best = -1
  let lowest = Infinity
  for (let i = 0; i < count; i++) {
    if (i === from) continue
    const x = points.x[i] - points.x[from]
    const y = points.y[i] - points.y[from]
    const ahead = x * dx + y * dy
    const aside = Math.abs(x * dy) + Math.abs(y * dx)
    if (ahead <= 0 || aside > ahead * 1.5) continue
    const cost = ahead + aside * 2
    if (cost < lowest) {
      lowest = cost
      best = i
    }
  }
  return best
}
