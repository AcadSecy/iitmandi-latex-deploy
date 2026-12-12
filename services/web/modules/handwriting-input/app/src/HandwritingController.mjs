import Settings from '@overleaf/settings'
import logger from '@overleaf/logger'
import { expressify } from '@overleaf/promise-utils'

const MAX_STROKES = 200
const MAX_POINTS = 20000
const MAX_LATEX_LENGTH = 2000
const TIMEOUT_MS = 10000

function isValidStrokes(strokes) {
  if (!Array.isArray(strokes) || strokes.length === 0) return false
  if (strokes.length > MAX_STROKES) return false
  let points = 0
  for (const stroke of strokes) {
    if (!Array.isArray(stroke) || stroke.length === 0) return false
    points += stroke.length
    if (points > MAX_POINTS) return false
    for (const point of stroke) {
      if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y)) return false
    }
  }
  return true
}

/**
 * Pass the visible strokes to the recognizer configured for the Institute
 * and return its LaTeX. The recognizer answers POST { strokes } with
 * { latex, confidence }.
 */
async function recognize(req, res) {
  const recognizerUrl = Settings.handwriting?.recognizerUrl
  if (!Settings.handwriting?.enabled || !recognizerUrl) {
    return res.status(503).json({ error: 'unavailable' })
  }
  const strokes = req.body?.strokes
  if (!isValidStrokes(strokes)) {
    return res.status(400).json({ error: 'invalid_strokes' })
  }
  const body = JSON.stringify({
    strokes: strokes.map(stroke => stroke.map(({ x, y }) => ({ x, y }))),
  })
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
  res.json({
    latex: data.latex.slice(0, MAX_LATEX_LENGTH),
    confidence: Number.isFinite(data.confidence) ? data.confidence : null,
  })
}

export default {
  recognize: expressify(recognize),
}
