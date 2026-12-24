// Reads what the worker prints (worker/convert.py): lines of JSON, each
// followed by the data it announces. The worker has read an untrusted file, so
// its output is untrusted too: anything unexpected ends the conversion.

const MIB = 1024 * 1024
const MAX_HEADER = 1024
const MAX_PREVIEW_BYTES = 6 * MIB
const MAX_PREVIEW_SIDE = 4000
const MAX_RESULT_BYTES = 32 * MIB
const MAX_FRAMES = 20_000
const STEPS = new Set(['reading', 'previews', 'formulas'])
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

export class WorkerOutputError extends Error {
  constructor(message) {
    super(`unexpected worker output: ${message}`)
    this.name = 'WorkerOutputError'
  }
}

const isCount = (value, max) =>
  Number.isInteger(value) && value >= 0 && value <= max

function checkPreview(header, data) {
  if (
    data.length < 33 ||
    !data.subarray(0, 8).equals(PNG) ||
    data.toString('latin1', 12, 16) !== 'IHDR' ||
    data.readUInt32BE(16) !== header.width ||
    data.readUInt32BE(20) !== header.height
  ) {
    throw new WorkerOutputError('a preview is not the PNG it says it is')
  }
}

/**
 * @param {object} options
 * @param {number} options.maxPages
 * @param {(progress: { step: string, done: number, total: number }) => void} options.onProgress
 * @param {(preview: { page: number, width: number, height: number, data: Buffer }) => void} options.onPreview
 */
export function createOutputReader({ maxPages, onProgress, onPreview }) {
  let line = []
  let lineBytes = 0
  let header = null
  let parts = []
  let left = 0
  let frames = 0
  let result = null
  const seen = new Set()

  function readHeader(text) {
    let value
    try {
      value = JSON.parse(text)
    } catch {
      throw new WorkerOutputError('a header is not JSON')
    }
    if (++frames > MAX_FRAMES) throw new WorkerOutputError('too many frames')
    switch (value?.type) {
      case 'progress':
        if (!STEPS.has(value.step) || !isCount(value.total, 100_000) || !isCount(value.done, value.total)) {
          throw new WorkerOutputError('progress')
        }
        onProgress({ step: value.step, done: value.done, total: value.total })
        return
      case 'preview':
        if (
          !isCount(value.page, maxPages) ||
          value.page < 1 ||
          seen.has(value.page) ||
          !isCount(value.width, MAX_PREVIEW_SIDE) ||
          !isCount(value.height, MAX_PREVIEW_SIDE) ||
          !isCount(value.bytes, MAX_PREVIEW_BYTES)
        ) {
          throw new WorkerOutputError('preview')
        }
        seen.add(value.page)
        break
      case 'result':
        if (!isCount(value.bytes, MAX_RESULT_BYTES) || value.bytes < 2) {
          throw new WorkerOutputError('result')
        }
        break
      default:
        throw new WorkerOutputError('frame type')
    }
    header = value
    left = value.bytes
    parts = []
    if (left === 0) finishData()
  }

  function finishData() {
    const data = Buffer.concat(parts)
    const { type, page, width, height } = header
    parts = []
    if (type === 'preview') {
      checkPreview(header, data)
      onPreview({ page, width, height, data })
    } else {
      try {
        result = JSON.parse(data.toString('utf8'))
      } catch {
        throw new WorkerOutputError('the result is not JSON')
      }
      if (result === null || typeof result !== 'object') {
        throw new WorkerOutputError('the result is not an object')
      }
    }
    header = null
  }

  return {
    write(chunk) {
      let offset = 0
      while (offset < chunk.length) {
        if (result) throw new WorkerOutputError('more after the result')
        if (header) {
          const part = chunk.subarray(offset, offset + left)
          parts.push(Buffer.from(part))
          offset += part.length
          left -= part.length
          if (left === 0) finishData()
          continue
        }
        const end = chunk.indexOf(0x0a, offset)
        const part = chunk.subarray(offset, end < 0 ? chunk.length : end)
        lineBytes += part.length
        if (lineBytes > MAX_HEADER) throw new WorkerOutputError('a header is too long')
        line.push(Buffer.from(part))
        offset += part.length
        if (end < 0) return
        offset++
        const text = Buffer.concat(line).toString('utf8')
        line = []
        lineBytes = 0
        readHeader(text)
      }
    },
    /** The worker's answer, or null if it ended before giving one */
    result: () => result,
  }
}
