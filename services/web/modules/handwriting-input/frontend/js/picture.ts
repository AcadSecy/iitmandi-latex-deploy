import type { Picture } from './recognition'

export type Area = { x: number; y: number; width: number; height: number }

// The recognizer needs no more than this; the rest would only slow the upload
const MAX_PIXELS = 1_000_000
const MAX_SIDE = 3000

/** How much to shrink an area so that the recognizer accepts it. */
export function shrinkFor(width: number, height: number) {
  return Math.min(
    1,
    MAX_SIDE / Math.max(width, height),
    Math.sqrt(MAX_PIXELS / (width * height))
  )
}

/** One grey byte for each RGBA pixel, on white where the picture is clear. */
export function greyOf(rgba: Uint8ClampedArray) {
  const grey = new Uint8Array(rgba.length / 4)
  for (let i = 0; i < grey.length; i++) {
    const [r, g, b, a] = rgba.subarray(i * 4, i * 4 + 4)
    const light = 0.299 * r + 0.587 * g + 0.114 * b
    grey[i] = Math.round((light * a + 255 * (255 - a)) / 255)
  }
  return grey
}

export function toBase64(bytes: Uint8Array) {
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(text)
}

/** The box between two corners, kept inside the picture. */
export function areaBetween(
  a: { x: number; y: number },
  b: { x: number; y: number },
  size: { width: number; height: number }
): Area {
  const inside = (v: number, max: number) => Math.min(Math.max(v, 0), max)
  const x0 = inside(Math.min(a.x, b.x), size.width)
  const y0 = inside(Math.min(a.y, b.y), size.height)
  return {
    x: x0,
    y: y0,
    width: inside(Math.max(a.x, b.x), size.width) - x0,
    height: inside(Math.max(a.y, b.y), size.height) - y0,
  }
}

/**
 * The grey pixels of one area of a picture. The browser opens the image file,
 * so the server only ever receives numbers.
 */
export function readArea(image: ImageBitmap, area: Area): Picture {
  const scale = shrinkFor(area.width, area.height)
  const width = Math.max(8, Math.floor(area.width * scale))
  const height = Math.max(8, Math.floor(area.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('no canvas')
  context.imageSmoothingQuality = 'high'
  context.drawImage(
    image,
    area.x,
    area.y,
    area.width,
    area.height,
    0,
    0,
    width,
    height
  )
  const { data } = context.getImageData(0, 0, width, height)
  return { width, height, pixels: toBase64(greyOf(data)) }
}
