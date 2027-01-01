// Turning, straightening and cropping as numbers. The "frame" is the turned
// picture, as large as it can be without empty corners.

export type Point = { x: number; y: number }
export type Size = { width: number; height: number }
/** A part of the frame; everything from 0 to 1 */
export type Crop = Point & Size
export type Turn = {
  /** Turns to the right by 90 degrees, from 0 to 3 */
  quarter: number
  /** Straightening in degrees, to the right */
  tilt: number
}

export const WHOLE: Crop = { x: 0, y: 0, width: 1, height: 1 }
export const MOST_TILT = 20
const SMALLEST = 0.03

const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value))

/** The size with its sides and area kept to what a page can hold */
export function fitted(
  { width, height }: Size,
  longest: number,
  area = Infinity
): Size {
  const scale = Math.min(
    1,
    longest / Math.max(width, height),
    Math.sqrt(area / (width * height))
  )
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

export function frameSize(source: Size, { quarter, tilt }: Turn): Size {
  const [width, height] =
    quarter % 2 === 0
      ? [source.width, source.height]
      : [source.height, source.width]
  const angle = (Math.abs(tilt) * Math.PI) / 180
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const scale =
    1 / Math.max(cos + (height / width) * sin, cos + (width / height) * sin)
  return { width: width * scale, height: height * scale }
}

/** The size in pixels of a part of the frame at full size */
export function regionSize(source: Size, turn: Turn, region: Crop): Size {
  const frame = frameSize(source, turn)
  return {
    width: frame.width * region.width,
    height: frame.height * region.height,
  }
}

export const turnAngle = ({ quarter, tilt }: Turn) =>
  ((quarter * 90 + tilt) * Math.PI) / 180

/** From the picture as it came (0 to 1) to the frame (0 to 1) */
export function toFrame(point: Point, source: Size, turn: Turn): Point {
  const frame = frameSize(source, turn)
  const angle = turnAngle(turn)
  const x = (point.x - 0.5) * source.width
  const y = (point.y - 0.5) * source.height
  return {
    x: (x * Math.cos(angle) - y * Math.sin(angle)) / frame.width + 0.5,
    y: (x * Math.sin(angle) + y * Math.cos(angle)) / frame.height + 0.5,
  }
}

/** From the frame back to the picture as it came */
export function fromFrame(point: Point, source: Size, turn: Turn): Point {
  const frame = frameSize(source, turn)
  const angle = turnAngle(turn)
  const x = (point.x - 0.5) * frame.width
  const y = (point.y - 0.5) * frame.height
  return {
    x: (x * Math.cos(angle) + y * Math.sin(angle)) / source.width + 0.5,
    y: (-x * Math.sin(angle) + y * Math.cos(angle)) / source.height + 0.5,
  }
}

/** The crop after a turn to the right, or to the left */
export const turnCrop = (crop: Crop, right: boolean): Crop =>
  right
    ? {
        x: 1 - crop.y - crop.height,
        y: crop.x,
        width: crop.height,
        height: crop.width,
      }
    : {
        x: crop.y,
        y: 1 - crop.x - crop.width,
        width: crop.height,
        height: crop.width,
      }

export const moveCrop = (crop: Crop, dx: number, dy: number): Crop => ({
  ...crop,
  x: clamp(crop.x + dx, 0, 1 - crop.width),
  y: clamp(crop.y + dy, 0, 1 - crop.height),
})

/** n, e, s, w and the corners made of them */
export type Edge = 'n' | 'e' | 's' | 'w' | 'ne' | 'se' | 'sw' | 'nw'
export const EDGES: Edge[] = ['n', 'e', 's', 'w', 'ne', 'se', 'sw', 'nw']

/**
 * The crop with one edge or corner at another point. `ratio` is the width
 * divided by the height in parts of the frame, or null for a free shape.
 */
export function dragEdge(
  crop: Crop,
  edge: Edge,
  point: Point,
  ratio: number | null
): Crop {
  let left = crop.x
  let top = crop.y
  let right = crop.x + crop.width
  let bottom = crop.y + crop.height
  if (edge.includes('w')) left = clamp(point.x, 0, right - SMALLEST)
  if (edge.includes('e')) right = clamp(point.x, left + SMALLEST, 1)
  if (edge.includes('n')) top = clamp(point.y, 0, bottom - SMALLEST)
  if (edge.includes('s')) bottom = clamp(point.y, top + SMALLEST, 1)
  if (ratio !== null) {
    let width = right - left
    let height = bottom - top
    if (edge === 'n' || edge === 's') width = height * ratio
    else if (edge === 'e' || edge === 'w') height = width / ratio
    else if (width / height > ratio) width = height * ratio
    else height = width / ratio
    // the side across from the dragged one stays; a middle one stays centred
    const room = {
      width: edge.includes('w')
        ? right
        : edge.includes('e')
          ? 1 - left
          : 2 * Math.min((left + right) / 2, 1 - (left + right) / 2),
      height: edge.includes('n')
        ? bottom
        : edge.includes('s')
          ? 1 - top
          : 2 * Math.min((top + bottom) / 2, 1 - (top + bottom) / 2),
    }
    const scale = Math.min(1, room.width / width, room.height / height)
    width *= scale
    height *= scale
    if (edge.includes('w')) left = right - width
    else if (!edge.includes('e')) left = (left + right - width) / 2
    if (edge.includes('n')) top = bottom - height
    else if (!edge.includes('s')) top = (top + bottom - height) / 2
    right = left + width
    bottom = top + height
  }
  return { x: left, y: top, width: right - left, height: bottom - top }
}

/** The largest crop of a shape around the middle of the one before */
export function cropOfShape(crop: Crop, ratio: number): Crop {
  const middle = { x: crop.x + crop.width / 2, y: crop.y + crop.height / 2 }
  let { width, height } = crop
  if (width / height > ratio) width = height * ratio
  else height = width / ratio
  return {
    x: clamp(middle.x - width / 2, 0, 1 - width),
    y: clamp(middle.y - height / 2, 0, 1 - height),
    width,
    height,
  }
}

export const isWhole = ({ x, y, width, height }: Crop) =>
  x < 0.001 && y < 0.001 && width > 0.999 && height > 0.999
