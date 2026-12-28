import Settings from '@overleaf/settings'
import logger from '@overleaf/logger'
import { expressify } from '@overleaf/promise-utils'
import { multer } from '../../../../app/src/infrastructure/Multer.mjs'

const MAX_STROKES = 200
const MAX_POINTS = 20000
const MAX_COORD = 1e6
const MAX_LATEX_LENGTH = 2000
const MAX_PIXELS = 1_200_000
const MAX_PICTURE_SIDE = 4000
const MAX_OTHERS = 4
const TIMEOUT_MS = 10000
// The recognizer takes no more either
const MAX_INK_BYTES = 2_000_000

const inkPart = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_INK_BYTES, files: 1, fields: 0 },
}).single('ink')

/**
 * The panel sends its JSON as a file, because the Institute's proxy refuses
 * long JSON bodies (send-ink.ts). A page that was loaded before that still
 * sends a JSON body, which passes through here as it is.
 */
function receiveInk(req, res, next) {
  inkPart(req, res, err => {
    if (err instanceof multer.MulterError) {
      const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400
      return res.status(status).json({ error: 'invalid_strokes' })
    }
    if (err || !req.file) return next(err)
    try {
      req.body = JSON.parse(req.file.buffer.toString('utf8'))
    } catch {
      return res.status(400).json({ error: 'invalid_strokes' })
    }
    next()
  })
}

function isValidStrokes(strokes) {
  if (!Array.isArray(strokes) || strokes.length === 0) return false
  if (strokes.length > MAX_STROKES) return false
  let points = 0
  for (const stroke of strokes) {
    if (!Array.isArray(stroke) || stroke.length === 0) return false
    points += stroke.length
    if (points > MAX_POINTS) return false
    for (const point of stroke) {
      if (
        !Number.isFinite(point?.x) ||
        !Number.isFinite(point?.y) ||
        Math.abs(point.x) >= MAX_COORD ||
        Math.abs(point.y) >= MAX_COORD
      ) {
        return false
      }
    }
  }
  return true
}

/**
 * A picture arrives as bare grey pixels, one byte each, which the browser took
 * from the photo. So no image file is ever opened on the server.
 */
function isValidPicture(picture) {
  const { width, height, pixels } = picture ?? {}
  if (!Number.isInteger(width) || !Number.isInteger(height)) return false
  if (width < 8 || height < 8) return false
  if (width > MAX_PICTURE_SIDE || height > MAX_PICTURE_SIDE) return false
  const byteCount = width * height
  if (byteCount > MAX_PIXELS || typeof pixels !== 'string') return false
  if (pixels.length !== Math.ceil(byteCount / 3) * 4) return false
  const rem = byteCount % 3
  const padCount = rem === 0 ? 0 : 3 - rem
  const body = padCount ? pixels.slice(0, -padCount) : pixels
  const pad = padCount ? pixels.slice(-padCount) : ''
  return pad === '='.repeat(padCount) && /^[A-Za-z0-9+/]+$/.test(body)
}

/** The recognizer's request for this body, or null when it is not valid. */
function recognizerRequest(rawBody) {
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return null
  }
  const { strokes, picture } = rawBody
  if (picture !== undefined) {
    if (strokes !== undefined || !isValidPicture(picture)) return null
    const { width, height, pixels } = picture
    return { picture: { width, height, pixels } }
  }
  if (!isValidStrokes(strokes)) return null
  return {
    strokes: strokes.map(stroke => stroke.map(({ x, y }) => ({ x, y }))),
  }
}

/** [start, end] of each doubtful part, in order and inside the LaTeX. */
function validUnsure(unsure, length) {
  if (!Array.isArray(unsure)) return []
  let last = 0
  return unsure.filter(part => {
    if (!Array.isArray(part) || !part.every(Number.isInteger)) return false
    const [start, end] = part
    if (part.length !== 2 || start < last || end <= start || end > length) {
      return false
    }
    last = end
    return true
  })
}

/**
 * Pass the visible strokes, or the pixels of a photo, to the recognizer
 * configured for the Institute and return its LaTeX. The recognizer answers
 * POST { strokes } or { picture } with { latex, confidence } and, when it can,
 * `unsure` ([start, end] of doubtful parts) and `others` (its next readings).
 */
async function recognize(req, res) {
  const recognizerUrl = Settings.handwriting?.recognizerUrl
  if (!Settings.handwriting?.enabled || !recognizerUrl) {
    return res.status(503).json({ error: 'unavailable' })
  }
  const request = recognizerRequest(req.body)
  if (!request) {
    return res.status(400).json({ error: 'invalid_strokes' })
  }
  const body = JSON.stringify(request)
  let data
  try {
    const response = await fetch(recognizerUrl, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'Content-Type': 'application/json' },
      body,
    })
    if (!response.ok) throw new Error(`recognizer status ${response.status}`)
    data = await response.json()
  } catch (err) {
    if (err.name === 'TimeoutError') {
      return res.status(504).json({ error: 'timeout' })
    }
    logger.warn({ err }, 'handwriting recognizer failed')
    return res.status(502).json({ error: 'unavailable' })
  }
  if (typeof data?.latex !== 'string') {
    return res.status(502).json({ error: 'unavailable' })
  }
  const latex = data.latex.slice(0, MAX_LATEX_LENGTH)
  const others = Array.isArray(data.others) ? data.others : []
  res.json({
    latex,
    confidence: Number.isFinite(data.confidence) ? data.confidence : null,
    unsure: validUnsure(data.unsure, latex.length),
    others: others
      .filter(o => typeof o === 'string' && o && o.length <= MAX_LATEX_LENGTH)
      .slice(0, MAX_OTHERS),
  })
}

export default {
  receiveInk,
  recognize: expressify(recognize),
}
