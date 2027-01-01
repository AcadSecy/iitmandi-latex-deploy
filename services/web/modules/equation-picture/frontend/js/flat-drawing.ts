// Turns the SVG that MathJax draws for a web page into one that stands alone:
// plain paths with their coordinates worked out. PowerPoint and some other
// programs lose the references, nested drawings and style sheets of the first.

type Matrix = [number, number, number, number, number, number]
type Point = [number, number]
type Box = { left: number; top: number; right: number; bottom: number }

export type Shape = {
  tag: 'path' | 'rect' | 'ellipse' | 'line' | 'text'
  attributes: Record<string, string>
  /** Null for the colour of the whole formula */
  fill: string | null
  stroke: string | null
  text?: string
}

/** 1000 units are the size of the letters */
export type Drawing = {
  shapes: Shape[]
  box: Box
  /** Letters that MathJax has no shape for, drawn with a font of the reader */
  letters: string
}

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]
const MAIN = 'currentColor'

const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
]

const apply = (m: Matrix, [x, y]: Point): Point => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
]

const numbers = (text: string | null) =>
  (text?.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) ?? []).map(Number)

const short = (value: number) => String(Math.round(value * 10) / 10 || 0)

function transformOf(element: Element): Matrix {
  let result = IDENTITY
  const transform = element.getAttribute('transform') ?? ''
  for (const [, name, list] of transform.matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const [a = 0, b, c, d, e, f] = numbers(list)
    if (name === 'translate') {
      result = multiply(result, [1, 0, 0, 1, a, b ?? 0])
    } else if (name === 'scale') {
      result = multiply(result, [a, 0, 0, b ?? a, 0, 0])
    } else if (name === 'matrix') {
      result = multiply(result, [a, b, c, d, e, f])
    } else if (name === 'rotate') {
      const angle = (a * Math.PI) / 180
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
      result = multiply(result, [1, 0, 0, 1, b ?? 0, c ?? 0])
      result = multiply(result, [cos, sin, -sin, cos, 0, 0])
      result = multiply(result, [1, 0, 0, 1, -(b ?? 0), -(c ?? 0)])
    }
  }
  return result
}

const LENGTHS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1 }
const CURVES: Record<string, number> = { Q: 4, T: 2, C: 6, S: 4 }

type Step = { command: string; points: Point[] }

/** The steps of a path, moved by the matrix. H and V become L. */
function movedPath(d: string, matrix: Matrix): Step[] {
  const steps: Step[] = []
  let at: Point = [0, 0]
  let start: Point = [0, 0]
  for (const [, command, list] of d.matchAll(/([a-z])([^a-df-z]*)/gi)) {
    if (command === 'Z' || command === 'z') {
      steps.push({ command: 'Z', points: [] })
      at = start
      continue
    }
    const upper = command.toUpperCase()
    const isRelative = command !== upper
    const length = LENGTHS[upper] ?? CURVES[upper]
    if (!length) throw new Error(`path with ${command}`)
    const values = numbers(list)
    for (let i = 0; i + length <= values.length; i += length) {
      const part = values.slice(i, i + length)
      const origin: Point = isRelative ? at : [0, 0]
      const points: Point[] =
        upper === 'H'
          ? [[origin[0] + part[0], at[1]]]
          : upper === 'V'
            ? [[at[0], origin[1] + part[0]]]
            : Array.from(
                { length: length / 2 },
                (_, n): Point => [
                  origin[0] + part[2 * n],
                  origin[1] + part[2 * n + 1],
                ]
              )
      at = points[points.length - 1]
      if (upper === 'M' && i === 0) start = at
      steps.push({
        command: upper in CURVES ? upper : upper === 'M' && i === 0 ? 'M' : 'L',
        points: points.map(point => apply(matrix, point)),
      })
    }
  }
  return steps
}

const between = (a: Point, b: Point, t: number): Point => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
]

// The point of a curve at t, from its control points
function curvePoint(points: Point[], t: number): Point {
  let level = points
  while (level.length > 1) {
    level = level.slice(1).map((point, i) => between(level[i], point, t))
  }
  return level[0]
}

/** The closed outlines of a path, with the curves as many short lines */
function outlines(steps: Step[]): Point[][] {
  const result: Point[][] = []
  let control: Point | null = null
  for (const { command, points } of steps) {
    if (command === 'M') result.push([...points])
    const outline = result[result.length - 1]
    if (!outline || command === 'M' || command === 'Z') continue
    const at = outline[outline.length - 1]
    if (command === 'L') {
      outline.push(points[0])
      control = null
      continue
    }
    // T and S go on from the last control point, mirrored
    const mirrored: Point = control
      ? [2 * at[0] - control[0], 2 * at[1] - control[1]]
      : at
    const all = [
      at,
      ...(command === 'T' || command === 'S' ? [mirrored] : []),
      ...points,
    ]
    for (let i = 1; i <= 8; i++) outline.push(curvePoint(all, i / 8))
    control = all[all.length - 2]
  }
  return result
}

/** Cuts a closed outline off at the edges of the box */
function cutOff(outline: Point[], box: Box): Point[] {
  const edges: [0 | 1, number, 1 | -1][] = [
    [0, box.left, 1],
    [0, box.right, -1],
    [1, box.top, 1],
    [1, box.bottom, -1],
  ]
  let points = outline
  for (const [axis, limit, side] of edges) {
    const isIn = (point: Point) => side * (point[axis] - limit) >= 0
    points = points.flatMap((point, i) => {
      const before = points[(i + points.length - 1) % points.length]
      if (isIn(before) === isIn(point)) return isIn(point) ? [point] : []
      const t = (limit - before[axis]) / (point[axis] - before[axis])
      const crossing = between(before, point, t)
      return isIn(point) ? [crossing, point] : [crossing]
    })
  }
  return points
}

const written = (steps: Step[]) =>
  steps
    .map(
      ({ command, points }) =>
        command + points.map(point => point.map(short).join(' ')).join(' ')
    )
    .join('')

type Paint = {
  fill: string
  stroke: string
  width: number
  font: string
}

/** The plain shapes of a drawing by MathJax; null when it has no fixed size */
export function flatDrawing(svg: Element): Drawing | null {
  const view = numbers(svg.getAttribute('viewBox'))
  if (view.length !== 4) return null
  const box: Box = {
    left: view[0],
    top: view[1],
    right: view[0] + view[2],
    bottom: view[1] + view[3],
  }
  const glyphs = new Map<string, string>()
  for (const path of svg.querySelectorAll('defs path')) {
    glyphs.set(`#${path.id}`, path.getAttribute('d') ?? '')
  }
  const shapes: Shape[] = []
  let letters = ''

  // letters may lean out of the box that they are set in
  const reach = ([x, y]: Point, more = 0) => {
    box.left = Math.min(box.left, x - more)
    box.right = Math.max(box.right, x + more)
    box.top = Math.min(box.top, y - more)
    box.bottom = Math.max(box.bottom, y + more)
  }
  const colour = (value: string) =>
    value === 'none' ? 'none' : value === MAIN ? null : value

  const addPath = (d: string, matrix: Matrix, paint: Paint, clip?: Box) => {
    let steps = movedPath(d, matrix)
    if (clip) {
      steps = outlines(steps)
        .map(outline => cutOff(outline, clip))
        .filter(outline => outline.length > 2)
        .flatMap(outline => [
          ...outline.map((point, i) => ({
            command: i === 0 ? 'M' : 'L',
            points: [point],
          })),
          { command: 'Z', points: [] },
        ])
    }
    if (steps.length === 0) return
    for (const { points } of steps) for (const point of points) reach(point)
    shapes.push({
      tag: 'path',
      attributes: { d: written(steps) },
      fill: colour(paint.fill),
      stroke: 'none',
    })
  }

  const visit = (
    element: Element,
    outer: Matrix,
    inherited: Paint,
    clip?: Box
  ) => {
    const tag = element.localName
    if (tag === 'defs' || tag === 'title') return
    let matrix = multiply(outer, transformOf(element))
    const style = (name: string) =>
      (element as SVGElement).style?.getPropertyValue(name) ||
      element.getAttribute(name)
    const isLine =
      element.hasAttribute('data-line') || element.hasAttribute('data-frame')
    const paint: Paint = {
      fill: isLine ? 'none' : style('fill') || inherited.fill,
      stroke: style('stroke') || inherited.stroke,
      width: parseFloat(style('stroke-width') ?? '') || inherited.width,
      font: style('font-family') || inherited.font,
    }
    if (isLine && !parseFloat(style('stroke-width') ?? '')) paint.width = 70

    const get = (name: string) => parseFloat(element.getAttribute(name) ?? '0')
    if (tag === 'use') {
      const name =
        element.getAttribute('href') ?? element.getAttribute('xlink:href') ?? ''
      addPath(glyphs.get(name) ?? '', matrix, paint, clip)
      return
    }
    if (tag === 'path') {
      addPath(element.getAttribute('d') ?? '', matrix, paint, clip)
      return
    }
    if (tag === 'text') {
      const text = element.textContent ?? ''
      if (!text.trim()) return
      letters += text
      const size = parseFloat(style('font-size') ?? '') || 1000
      const end = apply(matrix, [get('x') + size * text.length, 0])
      reach([end[0], end[1] - size * Math.abs(matrix[3])])
      shapes.push({
        tag: 'text',
        attributes: {
          transform: `matrix(${matrix.map(n => Number(n.toFixed(4))).join(' ')})`,
          'font-size': short(size),
          'font-family': paint.font || 'serif',
        },
        fill: colour(paint.fill),
        stroke: 'none',
        text,
      })
      return
    }
    if (tag === 'rect' || tag === 'line' || tag === 'ellipse') {
      const [from, to]: [Point, Point] =
        tag === 'line'
          ? [
              [get('x1'), get('y1')],
              [get('x2'), get('y2')],
            ]
          : tag === 'rect'
            ? [
                [get('x'), get('y')],
                [get('x') + get('width'), get('y') + get('height')],
              ]
            : [
                [get('cx') - get('rx'), get('cy') - get('ry')],
                [get('cx') + get('rx'), get('cy') + get('ry')],
              ]
      const scale = Math.sqrt(
        Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2])
      )
      const width = paint.width * scale
      const a = apply(matrix, from)
      const b = apply(matrix, to)
      const left = Math.min(a[0], b[0])
      const top = Math.min(a[1], b[1])
      const [w, h] = [Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])]
      if (tag !== 'line' && (w === 0 || h === 0)) return
      if (tag === 'line' && width === 0) return
      reach(a, width / 2)
      reach(b, width / 2)
      const radius = get('rx') * scale
      const dashed = /\bmjx-(dashed|dotted)\b/.exec(
        element.getAttribute('class') ?? ''
      )?.[1]
      shapes.push({
        tag,
        attributes: {
          ...(tag === 'line'
            ? {
                x1: short(a[0]),
                y1: short(a[1]),
                x2: short(b[0]),
                y2: short(b[1]),
              }
            : tag === 'rect'
              ? {
                  x: short(left),
                  y: short(top),
                  width: short(w),
                  height: short(h),
                  ...(radius ? { rx: short(radius) } : {}),
                }
              : {
                  cx: short(left + w / 2),
                  cy: short(top + h / 2),
                  rx: short(w / 2),
                  ry: short(h / 2),
                }),
          ...(width > 0 ? { 'stroke-width': short(width) } : {}),
          ...(dashed === 'dashed'
            ? { 'stroke-dasharray': short(140 * scale) }
            : {}),
          ...(dashed === 'dotted'
            ? {
                'stroke-dasharray': `0 ${short(140 * scale)}`,
                'stroke-linecap': 'round',
              }
            : {}),
        },
        fill: tag === 'line' ? 'none' : colour(paint.fill),
        stroke: width > 0 ? colour(paint.stroke) : 'none',
      })
      return
    }
    if (tag === 'svg' && element !== svg) {
      // the long part of a tall bracket or a wide arrow, cut to its length
      const [x, y, w, h] = numbers(element.getAttribute('viewBox'))
      const [width, height] = [get('width'), get('height')]
      if (!w || !h || !width || !height) return
      matrix = multiply(matrix, [1, 0, 0, 1, get('x'), get('y')])
      matrix = multiply(matrix, [width / w, 0, 0, height / h, 0, 0])
      matrix = multiply(matrix, [1, 0, 0, 1, -x, -y])
      const a = apply(matrix, [x, y])
      const b = apply(matrix, [x + w, y + h])
      clip = {
        left: Math.min(a[0], b[0]),
        right: Math.max(a[0], b[0]),
        top: Math.min(a[1], b[1]),
        bottom: Math.max(a[1], b[1]),
      }
    }
    for (const child of element.children) visit(child, matrix, paint, clip)
  }

  visit(svg, IDENTITY, { fill: MAIN, stroke: MAIN, width: 0, font: '' })
  return shapes.length === 0 ? null : { shapes, box, letters }
}

const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
}
const xml = (text: string) =>
  text
    // no XML file may have these characters
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/[&<>"]/g, ch => ENTITIES[ch])

const tagText = (name: string, attributes: Record<string, string>) =>
  [
    `<${name}`,
    ...Object.entries(attributes).map(
      ([key, value]) => `${key}="${xml(value)}"`
    ),
  ].join(' ')

export type Look = {
  /** The height of the letters, in pixels */
  size: number
  /** Such as #000000 */
  colour: string
  /** Null for none */
  background: string | null
}

/** The size of the picture in whole pixels, with a small margin */
export function pictureSize({ box }: Drawing, { size, background }: Look) {
  const margin = background ? 400 : 120
  const left = Math.floor(box.left - margin)
  const top = Math.floor(box.top - margin)
  const width = Math.ceil(((box.right + margin - left) * size) / 1000)
  const height = Math.ceil(((box.bottom + margin - top) * size) / 1000)
  return { left, top, width, height }
}

/** The drawing as an SVG file */
export function svgFile(drawing: Drawing, look: Look, title = '') {
  const { left, top, width, height } = pictureSize(drawing, look)
  const view = [
    left,
    top,
    (width * 1000) / look.size,
    (height * 1000) / look.size,
  ]
  const lines = [
    `${tagText('svg', {
      xmlns: 'http://www.w3.org/2000/svg',
      width: String(width),
      height: String(height),
      viewBox: view.map(short).join(' '),
    })}>`,
  ]
  if (title) lines.push(`<title>${xml(title)}</title>`)
  if (look.background) {
    lines.push(
      `${tagText('rect', {
        x: short(view[0]),
        y: short(view[1]),
        width: short(view[2]),
        height: short(view[3]),
        fill: look.background,
      })}/>`
    )
  }
  for (const { tag, attributes, fill, stroke, text } of drawing.shapes) {
    const start = tagText(tag, {
      ...attributes,
      fill: fill ?? look.colour,
      ...(stroke === 'none' ? {} : { stroke: stroke ?? look.colour }),
    })
    lines.push(
      text === undefined ? `${start}/>` : `${start}>${xml(text)}</text>`
    )
  }
  return [...lines, '</svg>', ''].join('\n')
}
