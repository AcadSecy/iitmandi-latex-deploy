import type { Picture } from './notebook'

/** A picture that can go into the project */
export type ReadyPicture = {
  id: string
  blob: Blob
  extension: 'png' | 'jpg'
  width: number
  height: number
  /** It was a drawing (SVG) or a format that LaTeX does not know */
  wasConverted: boolean
  alt: string
}
export type PictureProblem = 'damaged' | 'format'
export type PictureState =
  | ReadyPicture
  | { id: string; problem: PictureProblem }

/** The longer side of a picture made of a drawing, which has no size itself */
const DRAWING_SIZE = 2000
const MOST_PIXELS = 24_000_000

export function bytesOf(base64: string): Uint8Array<ArrayBuffer> | null {
  let text: string
  try {
    text = atob(base64.replace(/%0A/gi, '').replace(/\s+/g, ''))
  } catch {
    return null
  }
  const bytes = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i)
  return bytes
}

const startsWith = (bytes: Uint8Array, start: number[]) =>
  start.every((byte, i) => bytes[i] === byte)

/** What a picture is by its own bytes, or null when LaTeX would stop at it */
export function readPicture(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    // every part says how long it is; one that was cut off has no end
    for (let at = 8; at + 12 <= bytes.length; ) {
      const length = view.getUint32(at)
      if (view.getUint32(at + 4) === 0x49454e44) {
        if (bytes.length < 24) return null
        const width = view.getUint32(16)
        const height = view.getUint32(20)
        return width && height
          ? { extension: 'png' as const, width, height }
          : null
      }
      at += length + 12
    }
    return null
  }
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) {
    for (let at = 2; at + 9 < bytes.length; ) {
      if (bytes[at] !== 0xff) return null
      const marker = bytes[at + 1]
      if (marker === 0xff) {
        at++
        continue
      }
      const isFrame =
        marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)
      if (isFrame) {
        const height = view.getUint16(at + 5)
        const width = view.getUint16(at + 7)
        return width && height
          ? { extension: 'jpg' as const, width, height }
          : null
      }
      at += 2 + view.getUint16(at + 2)
    }
  }
  return null
}

/** Draws a picture that LaTeX does not know as a PNG, or gives null */
async function redraw(blob: Blob, isDrawing: boolean) {
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('too slow')), 8000)
      image.onload = () => {
        clearTimeout(timer)
        resolve()
      }
      image.onerror = () => {
        clearTimeout(timer)
        reject(new Error('not a picture'))
      }
      image.src = url
    })
    let { naturalWidth: width, naturalHeight: height } = image
    if (!width || !height) return null
    const scale = Math.min(
      isDrawing ? DRAWING_SIZE / Math.max(width, height) : 1,
      Math.sqrt(MOST_PIXELS / (width * height))
    )
    width = Math.round(width * scale)
    height = Math.round(height * scale)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) return null
    context.fillStyle = '#fff'
    context.fillRect(0, 0, width, height)
    context.drawImage(image, 0, 0, width, height)
    const png = await new Promise<Blob | null>(resolve =>
      canvas.toBlob(resolve, 'image/png')
    )
    return png && { png, width, height }
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** An SVG from a notebook is text, or base64 inside of a text cell */
function svgBlob(data: string) {
  let text = data
  if (!data.includes('<')) {
    const bytes = bytesOf(data)
    text = bytes ? new TextDecoder().decode(bytes) : ''
  }
  if (!/<svg[\s>]/i.test(text)) return null
  // a picture is only drawn when it says what it is
  if (!/<svg[^>]*\sxmlns\s*=/i.test(text)) {
    text = text.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"')
  }
  return new Blob([text], { type: 'image/svg+xml' })
}

export async function preparePicture({
  id,
  mime,
  data,
  alt,
}: Picture): Promise<PictureState> {
  if (mime === 'image/svg+xml') {
    const svg = svgBlob(data)
    if (!svg) return { id, problem: 'damaged' }
    const drawn = await redraw(svg, true).catch(() => null)
    if (!drawn) return { id, problem: 'format' }
    return {
      id,
      blob: drawn.png,
      extension: 'png',
      width: drawn.width,
      height: drawn.height,
      wasConverted: true,
      alt,
    }
  }
  const bytes = bytesOf(data)
  if (!bytes || bytes.length === 0) return { id, problem: 'damaged' }
  const known = readPicture(bytes)
  if (known) {
    const type = known.extension === 'png' ? 'image/png' : 'image/jpeg'
    return {
      id,
      blob: new Blob([bytes], { type }),
      ...known,
      wasConverted: false,
      alt,
    }
  }
  if (mime === 'image/png' || mime === 'image/jpeg') {
    return { id, problem: 'damaged' }
  }
  const drawn = await redraw(new Blob([bytes], { type: mime }), false).catch(
    () => null
  )
  if (!drawn) return { id, problem: 'format' }
  return {
    id,
    blob: drawn.png,
    extension: 'png',
    width: drawn.width,
    height: drawn.height,
    wasConverted: true,
    alt,
  }
}

/**
 * How wide a picture is printed, as a part of the line. Plots come in the
 * size that a notebook shows them in, so a small one stays smaller.
 */
export function printedShare(
  { width, height, wasConverted }: ReadyPicture,
  twoColumns = false
) {
  const shape = height / width
  const byHeight = 0.95 / shape
  const byWidth =
    wasConverted || width >= 560
      ? twoColumns || shape < 0.45
        ? 1
        : 0.8
      : Math.max(0.2, width / (twoColumns ? 450 : 700))
  const share = Math.min(1, byHeight, byWidth)
  return Math.max(0.1, Math.round(share * 20) / 20)
}
