// Draws the picture with everything that was done to it. The same way for the
// preview and for the file, only larger.
import {
  Crop,
  fitted,
  frameSize,
  Point,
  regionSize,
  Size,
  toFrame,
  Turn,
  turnAngle,
} from './geometry'
import { applyLight, changesLight, fieldSize, Light } from './pixels'
import { drawMarks, Mark } from './marks'

export type Edit = Turn &
  Light & {
    crop: Crop
    marks: Mark[]
    /** The longer side of the new picture in pixels, or null for all there is */
    longest: number | null
    format: 'jpg' | 'png'
  }

/** More than this and some phones and browsers give up */
export const MOST_SIDE = 4096
export const MOST_PIXELS = 12_000_000
/** Not even opened */
export const TOO_MANY_PIXELS = 260_000_000
const PREVIEW = 1400
const JPEG_QUALITY = 0.86

export class PictureError extends Error {
  constructor(readonly code: 'unreadable' | 'too-large') {
    super(code)
  }
}

export function newCanvas({ width, height }: Size) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  return canvas
}

function contextOf(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('2d')
  if (!context) throw new PictureError('unreadable')
  context.imageSmoothingQuality = 'high'
  return context
}

/** Gives the memory of a canvas back at once, which phones are short of */
export function freeCanvas(canvas: HTMLCanvasElement | null) {
  if (!canvas) return
  canvas.width = 0
  canvas.height = 0
}

/**
 * The picture on a canvas, the right way up, and smaller when it is very
 * large. `size` is what the file holds.
 */
export async function openPicture(
  blob: Blob
): Promise<{ source: HTMLCanvasElement; size: Size }> {
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new PictureError('unreadable'))
      image.src = url
    })
    // the browser has turned it as the camera said
    const size = { width: image.naturalWidth, height: image.naturalHeight }
    if (!size.width || !size.height) throw new PictureError('unreadable')
    if (size.width * size.height > TOO_MANY_PIXELS) {
      throw new PictureError('too-large')
    }
    const source = newCanvas(fitted(size, MOST_SIDE, MOST_PIXELS))
    contextOf(source).drawImage(image, 0, 0, source.width, source.height)
    image.src = ''
    return { source, size }
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** The size of the new picture */
export const resultSize = (source: Size, edit: Edit): Size =>
  fitted(regionSize(source, edit, edit.crop), edit.longest ?? Infinity)

/** A part of the turned picture, without its changes in colour */
export function drawRegion(
  source: HTMLCanvasElement,
  turn: Turn,
  region: Crop,
  size: Size,
  paper: string | null
): HTMLCanvasElement {
  const canvas = newCanvas(size)
  const context = contextOf(canvas)
  if (paper) {
    context.fillStyle = paper
    context.fillRect(0, 0, canvas.width, canvas.height)
  }
  const frame = frameSize(source, turn)
  // what is drawn on it later does not turn with the picture
  context.save()
  context.scale(
    canvas.width / (frame.width * region.width),
    canvas.height / (frame.height * region.height)
  )
  context.translate(
    frame.width * (0.5 - region.x),
    frame.height * (0.5 - region.y)
  )
  context.rotate(turnAngle(turn))
  context.drawImage(source, -source.width / 2, -source.height / 2)
  context.restore()
  return canvas
}

/** The colours of a canvas changed, on a canvas of its own */
export function withLight(
  canvas: HTMLCanvasElement,
  light: Light,
  region: Crop
): HTMLCanvasElement {
  if (!changesLight(light)) return canvas
  const { width, height } = canvas
  const data = contextOf(canvas).getImageData(0, 0, width, height)
  // fields of the same size in the picture, however much of it is shown
  const whole = Math.max(width / region.width, height / region.height)
  applyLight(data.data, width, height, light, fieldSize(whole))
  const result = newCanvas(canvas)
  contextOf(result).putImageData(data, 0, 0)
  return result
}

/** Where a point of the picture is on a drawing of a region */
export const placeIn =
  (source: Size, turn: Turn, region: Crop, size: Size) =>
  (point: Point): Point => {
    const { x, y } = toFrame(point, source, turn)
    return {
      x: ((x - region.x) / region.width) * size.width,
      y: ((y - region.y) / region.height) * size.height,
    }
  }

/** The unit for lines and letters: a hundredth of the longer side */
export const unitOf = (source: Size, edit: Edit, region: Crop, size: Size) => {
  const cropped = regionSize(source, edit, edit.crop)
  const shown = regionSize(source, edit, region)
  const scale = size.width / shown.width
  return (Math.max(cropped.width, cropped.height) * scale) / 100
}

export const previewSize = (source: Size, turn: Turn, region: Crop) =>
  fitted(regionSize(source, turn, region), PREVIEW)

/** The finished picture as a file */
export async function makeFile(
  source: HTMLCanvasElement,
  edit: Edit
): Promise<{ blob: Blob; size: Size }> {
  const size = resultSize(source, edit)
  const drawn = drawRegion(
    source,
    edit,
    edit.crop,
    size,
    edit.format === 'jpg' ? '#ffffff' : null
  )
  const canvas = withLight(drawn, edit, edit.crop)
  if (canvas !== drawn) freeCanvas(drawn)
  drawMarks(
    contextOf(canvas),
    edit.marks,
    placeIn(source, edit, edit.crop, canvas),
    unitOf(source, edit, edit.crop, canvas)
  )
  const blob = await new Promise<Blob | null>(resolve =>
    canvas.toBlob(
      resolve,
      edit.format === 'jpg' ? 'image/jpeg' : 'image/png',
      JPEG_QUALITY
    )
  )
  freeCanvas(canvas)
  if (!blob) throw new PictureError('unreadable')
  return { blob, size }
}
