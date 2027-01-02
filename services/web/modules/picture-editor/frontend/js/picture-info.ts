// What a picture file says about itself, read from its bytes: which way up the
// camera was, whether it holds the place where it was taken, and how many
// pixels make an inch, which decides its size in LaTeX.

export type PictureType = 'png' | 'jpeg' | 'webp'

export type PictureInfo = {
  /** Null for a file that is none of these, whatever its name says */
  type: PictureType | null
  /** 1 is upright; 2 to 8 are turned or mirrored, as EXIF counts them */
  orientation: number
  hasPlace: boolean
  /** Pixels per inch, or null when the file does not say */
  density: number | null
}

const ascii = (view: DataView, at: number, length: number) => {
  let text = ''
  for (let i = 0; i < length && at + i < view.byteLength; i++) {
    text += String.fromCharCode(view.getUint8(at + i))
  }
  return text
}

const ORIENTATION = 0x0112
const X_RESOLUTION = 0x011a
const RESOLUTION_UNIT = 0x0128
const GPS = 0x8825

/** The EXIF entries that matter here; `at` is where the TIFF header starts */
function readExif(view: DataView, at: number, end: number, info: PictureInfo) {
  const order = ascii(view, at, 2)
  if (order !== 'II' && order !== 'MM') return
  const little = order === 'II'
  const short = (offset: number) => view.getUint16(at + offset, little)
  const long = (offset: number) => view.getUint32(at + offset, little)
  const size = end - at
  const first = long(4)
  if (first + 2 > size) return
  let resolution: number | null = null
  let unit = 2
  const count = short(first)
  for (let i = 0; i < count; i++) {
    const entry = first + 2 + i * 12
    if (entry + 12 > size) break
    const tag = short(entry)
    if (tag === ORIENTATION) {
      const value = short(entry + 8)
      if (value >= 1 && value <= 8) info.orientation = value
    } else if (tag === RESOLUTION_UNIT) {
      unit = short(entry + 8)
    } else if (tag === X_RESOLUTION) {
      const place = long(entry + 8)
      if (place + 8 <= size && long(place + 4) > 0) {
        resolution = long(place) / long(place + 4)
      }
    } else if (tag === GPS) {
      const place = long(entry + 8)
      // a phone with the place switched off still writes an empty list
      info.hasPlace = place + 2 <= size && short(place) > 1
    }
  }
  if (resolution && info.density === null && (unit === 2 || unit === 3)) {
    info.density = unit === 3 ? resolution * 2.54 : resolution
  }
}

function readJpeg(view: DataView, info: PictureInfo) {
  let at = 2
  while (at + 4 <= view.byteLength && view.getUint8(at) === 0xff) {
    const marker = view.getUint8(at + 1)
    // the picture itself starts here
    if (marker === 0xda || marker === 0xd9) return
    const length = view.getUint16(at + 2)
    const body = at + 4
    const end = Math.min(at + 2 + length, view.byteLength)
    if (marker === 0xe0 && ascii(view, body, 4) === 'JFIF') {
      const unit = view.getUint8(body + 7)
      const across = view.getUint16(body + 8)
      if (across > 0 && unit === 1) info.density = across
      if (across > 0 && unit === 2) info.density = across * 2.54
    } else if (marker === 0xe1 && ascii(view, body, 4) === 'Exif') {
      readExif(view, body + 6, end, info)
    }
    at += 2 + length
  }
}

function readPng(view: DataView, info: PictureInfo) {
  let at = 8
  while (at + 12 <= view.byteLength) {
    const length = view.getUint32(at)
    const name = ascii(view, at + 4, 4)
    const body = at + 8
    if (body + length > view.byteLength) return
    if (name === 'pHYs' && length >= 9 && view.getUint8(body + 8) === 1) {
      info.density = view.getUint32(body) * 0.0254
    } else if (name === 'eXIf') readExif(view, body, body + length, info)
    at = body + length + 4
  }
}

function readWebp(view: DataView, info: PictureInfo) {
  let at = 12
  while (at + 8 <= view.byteLength) {
    const length = view.getUint32(at + 4, true)
    const body = at + 8
    if (ascii(view, at, 4) === 'EXIF') {
      const start = ascii(view, body, 4) === 'Exif' ? body + 6 : body
      readExif(view, start, Math.min(body + length, view.byteLength), info)
    }
    at = body + length + (length % 2)
  }
}

export function readPictureInfo(bytes: ArrayBuffer): PictureInfo {
  const info: PictureInfo = {
    type: null,
    orientation: 1,
    hasPlace: false,
    density: null,
  }
  const view = new DataView(bytes)
  if (view.byteLength < 12) return info
  try {
    if (view.getUint16(0) === 0xffd8) {
      info.type = 'jpeg'
      readJpeg(view, info)
    } else if (view.getUint32(0) === 0x89504e47) {
      info.type = 'png'
      readPng(view, info)
    } else if (ascii(view, 0, 4) === 'RIFF' && ascii(view, 8, 4) === 'WEBP') {
      info.type = 'webp'
      readWebp(view, info)
    }
  } catch (error) {
    // a broken file: the browser decides whether it can show the picture
    if (!(error instanceof RangeError)) throw error
  }
  return info
}

function crc(bytes: Uint8Array) {
  let value = 0xffffffff
  for (const byte of bytes) {
    value ^= byte
    for (let bit = 0; bit < 8; bit++) {
      value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1
    }
  }
  return (value ^ 0xffffffff) >>> 0
}

/**
 * The same file with its pixels per inch written in, so that LaTeX gives the
 * new picture the size of the old one. The bytes stay as they are when there
 * is no place for it.
 */
export function withDensity(bytes: ArrayBuffer, density: number): ArrayBuffer {
  const old = new Uint8Array(bytes)
  const view = new DataView(bytes)
  if (!Number.isFinite(density) || !(density >= 1) || old.length < 4) {
    return bytes
  }
  if (old[0] === 0xff && old[1] === 0xd8) {
    const value = Math.min(65535, Math.round(density))
    const header = new Uint8Array(20)
    const write = new DataView(header.buffer)
    header.set([0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 1])
    write.setUint16(12, value)
    write.setUint16(14, value)
    // after the start marker, in place of a header that is there
    if (old[3] === 0xe0 && old.length < 6) return bytes
    const rest = old[3] === 0xe0 ? 4 + view.getUint16(4) : 2
    if (rest > old.length) return bytes
    const result = new Uint8Array(2 + 18 + old.length - rest)
    result.set(old.subarray(0, 2))
    result.set(header.subarray(0, 18), 2)
    result.set(old.subarray(rest), 20)
    return result.buffer
  }
  if (old.length < 33 || view.getUint32(0) !== 0x89504e47) return bytes
  const chunk = new Uint8Array(21)
  const write = new DataView(chunk.buffer)
  write.setUint32(0, 9)
  chunk.set([0x70, 0x48, 0x59, 0x73], 4)
  const perMetre = Math.min(0xffffffff, Math.round(density / 0.0254))
  write.setUint32(8, perMetre)
  write.setUint32(12, perMetre)
  chunk[16] = 1
  write.setUint32(17, crc(chunk.subarray(4, 17)))
  // after IHDR, which is always first, without the one that is there
  const parts: Uint8Array[] = [old.subarray(0, 33), chunk]
  for (let at = 33; at + 12 <= old.length; ) {
    const length = view.getUint32(at)
    const end = at + 12 + length
    if (end > old.length) return bytes
    if (ascii(view, at + 4, 4) !== 'pHYs') parts.push(old.subarray(at, end))
    at = end
  }
  const result = new Uint8Array(
    parts.reduce((length, part) => length + part.length, 0)
  )
  let at = 0
  for (const part of parts) {
    result.set(part, at)
    at += part.length
  }
  return result.buffer
}
