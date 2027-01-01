// Arrows, boxes, circles and words on a picture
import type { Point } from './geometry'

export const MARK_KINDS = ['arrow', 'box', 'circle', 'text'] as const
export type MarkKind = (typeof MARK_KINDS)[number]
// These are in the picture that is made, not in the interface
export const MARK_COLOURS = {
  red: '#d92020',
  orange: '#f08c00',
  green: '#1f9d3a',
  blue: '#1c62d8',
  black: '#111111',
  white: '#ffffff',
} as const
export type MarkColour = keyof typeof MARK_COLOURS
export const MARK_SIZES = ['small', 'medium', 'large'] as const
export type MarkSize = (typeof MARK_SIZES)[number]

export type Mark = {
  id: number
  kind: MarkKind
  /**
   * Where an arrow starts, a corner, or the middle of a text, from 0 to 1 in
   * the picture as it came, so that it stays on what it marks
   */
  a: Point
  /** Where an arrow points, or the other corner */
  b: Point
  text: string
  colour: MarkColour
  size: MarkSize
}

/** In hundredths of the longer side of the picture that is made */
const LINE: Record<MarkSize, number> = { small: 0.35, medium: 0.6, large: 1 }
const LETTERS: Record<MarkSize, number> = {
  small: 2.8,
  medium: 4,
  large: 6,
}
const FONT = '"Noto Sans", "Noto Sans Devanagari", Arial, sans-serif'

export const fontOf = (mark: Mark, unit: number) =>
  `600 ${LETTERS[mark.size] * unit}px ${FONT}`

const linesOf = (mark: Mark) => mark.text.split('\n')

/** About how much space a text takes */
export function textSize(mark: Mark, unit: number) {
  const letters = LETTERS[mark.size] * unit
  const lines = linesOf(mark)
  const longest = Math.max(1, ...lines.map(line => [...line].length))
  return {
    width: longest * letters * 0.6,
    height: lines.length * letters * 1.2,
  }
}

function arrowPath(a: Point, b: Point, line: number) {
  const length = Math.hypot(b.x - a.x, b.y - a.y)
  const way = { x: (b.x - a.x) / (length || 1), y: (b.y - a.y) / (length || 1) }
  const head = Math.min(line * 5.5, length * 0.7)
  const at = (along: number, across: number): Point => ({
    x: b.x - way.x * along - way.y * across,
    y: b.y - way.y * along + way.x * across,
  })
  return [
    b,
    at(head, head * 0.48),
    at(head * 0.8, line / 2),
    at(length, line / 2),
    at(length, -line / 2),
    at(head * 0.8, -line / 2),
    at(head, -head * 0.48),
  ]
}

/** Draws the marks. `place` gives where a point of the picture is now */
export function drawMarks(
  context: CanvasRenderingContext2D,
  marks: Mark[],
  place: (point: Point) => Point,
  unit: number
) {
  context.save()
  context.lineJoin = 'round'
  context.lineCap = 'round'
  for (const mark of marks) {
    const a = place(mark.a)
    const b = place(mark.b)
    const line = LINE[mark.size] * unit
    const colour = MARK_COLOURS[mark.colour]
    // a light edge, so that marks are seen on a dark part too
    const edge = mark.colour === 'white' ? MARK_COLOURS.black : '#ffffff'
    const halo = Math.max(0.35 * unit, line * 0.5)
    context.strokeStyle = edge
    context.fillStyle = colour
    if (mark.kind === 'text') {
      const letters = LETTERS[mark.size] * unit
      context.font = fontOf(mark, unit)
      context.textAlign = 'center'
      context.textBaseline = 'middle'
      context.lineWidth = letters * 0.22
      const lines = linesOf(mark)
      lines.forEach((text, i) => {
        const y = a.y + (i - (lines.length - 1) / 2) * letters * 1.2
        context.strokeText(text, a.x, y)
        context.fillText(text, a.x, y)
      })
      continue
    }
    context.beginPath()
    if (mark.kind === 'arrow') {
      arrowPath(a, b, line).forEach(({ x, y }, i) =>
        i === 0 ? context.moveTo(x, y) : context.lineTo(x, y)
      )
      context.closePath()
      context.lineWidth = halo * 2
      context.stroke()
      context.fill()
      continue
    }
    const left = Math.min(a.x, b.x)
    const top = Math.min(a.y, b.y)
    const width = Math.abs(a.x - b.x)
    const height = Math.abs(a.y - b.y)
    if (mark.kind === 'box') context.rect(left, top, width, height)
    else {
      context.ellipse(
        left + width / 2,
        top + height / 2,
        width / 2,
        height / 2,
        0,
        0,
        2 * Math.PI
      )
    }
    context.lineWidth = line + halo * 2
    context.stroke()
    context.strokeStyle = colour
    context.lineWidth = line
    context.stroke()
  }
  context.restore()
}

const toSegment = (point: Point, a: Point, b: Point) => {
  const length = (b.x - a.x) ** 2 + (b.y - a.y) ** 2
  const along = length
    ? Math.min(
        1,
        Math.max(
          0,
          ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) /
            length
        )
      )
    : 0
  return Math.hypot(
    point.x - a.x - along * (b.x - a.x),
    point.y - a.y - along * (b.y - a.y)
  )
}

/** The mark at a point of the drawing, the last one first */
export function markAt(
  point: Point,
  marks: Mark[],
  place: (point: Point) => Point,
  unit: number,
  reach: number
): Mark | null {
  for (const mark of [...marks].reverse()) {
    const a = place(mark.a)
    const b = place(mark.b)
    const near = reach + (LINE[mark.size] * unit) / 2
    let hit = false
    if (mark.kind === 'text') {
      const { width, height } = textSize(mark, unit)
      hit =
        Math.abs(point.x - a.x) < width / 2 + reach / 2 &&
        Math.abs(point.y - a.y) < height / 2 + reach / 2
    } else if (mark.kind === 'arrow') {
      hit = toSegment(point, a, b) < near
    } else if (mark.kind === 'box') {
      const corners = [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }]
      hit = corners.some(
        (corner, i) => toSegment(point, corner, corners[(i + 1) % 4]) < near
      )
    } else {
      const radius = {
        x: Math.abs(a.x - b.x) / 2 || 1,
        y: Math.abs(a.y - b.y) / 2 || 1,
      }
      const off = Math.hypot(
        (point.x - (a.x + b.x) / 2) / radius.x,
        (point.y - (a.y + b.y) / 2) / radius.y
      )
      hit = Math.abs(off - 1) * Math.min(radius.x, radius.y) < near
    }
    if (hit) return mark
  }
  return null
}
