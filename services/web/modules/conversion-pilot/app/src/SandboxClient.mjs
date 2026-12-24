// Sends a file to CLSI, which converts it in a container of its own
// (services/clsi/app/js/PdfToLatexSandbox.js), and hands back what the worker
// printed. The file is read nowhere else: when CLSI cannot make the container,
// the conversion fails.

import fs from 'node:fs'
import { fetchStream, RequestFailedError } from '@overleaf/fetch-utils'

const MAX_END_FRAME = 1000
const OUTCOMES = new Set([
  'exited',
  'timeout',
  'memory',
  'output-too-large',
  'cancelled',
  'failed',
])

export class SandboxError extends Error {
  /** @param {'busy' | 'sandbox-unavailable' | 'incomplete'} code */
  constructor(code, cause) {
    super(`PDF to LaTeX sandbox: ${code}`, { cause })
    this.name = 'SandboxError'
    this.code = code
  }
}

/** Splits CLSI's answer (see PdfToLatexController.js) into output and end */
export function createFrameReader(onOutput) {
  let header = Buffer.alloc(0)
  let type = ''
  let left = 0
  let end = null
  let endData = Buffer.alloc(0)
  return {
    write(chunk) {
      let offset = 0
      while (offset < chunk.length) {
        if (end) throw new SandboxError('incomplete')
        if (left === 0) {
          const wanted = chunk.subarray(offset, offset + 5 - header.length)
          header = Buffer.concat([header, wanted])
          offset += wanted.length
          if (header.length < 5) return
          type = String.fromCharCode(header[0])
          left = header.readUInt32BE(1)
          header = Buffer.alloc(0)
          if (type !== 'O' && (type !== 'E' || left > MAX_END_FRAME)) {
            throw new SandboxError('incomplete')
          }
          continue
        }
        const part = chunk.subarray(offset, offset + left)
        offset += part.length
        left -= part.length
        if (type === 'O') {
          onOutput(part)
        } else {
          endData = Buffer.concat([endData, part])
          if (left === 0) end = JSON.parse(endData.toString('utf8'))
        }
      }
    },
    end() {
      if (!OUTCOMES.has(end?.outcome)) throw new SandboxError('incomplete')
      return { outcome: end.outcome, exitCode: end.exitCode ?? null }
    },
  }
}

/**
 * @param {string} clsiUrl
 * @return {(job: { path: string, bytes: number, settings: object, signal: AbortSignal, onOutput: (chunk: Buffer) => void }) => Promise<{ outcome: string, exitCode: number | null }>}
 */
export function createSandboxClient(clsiUrl) {
  return async function convert({ path, bytes, settings, signal, onOutput }) {
    const url = new URL('/convert/pdf-to-latex', clsiUrl)
    url.search = new URLSearchParams({
      timeoutSeconds: String(settings.timeoutSeconds),
      memoryMb: String(settings.memoryMb),
      cpus: String(settings.cpus),
      maxPages: String(settings.maxPages),
      maxPixels: String(settings.maxPixels),
      maxOutputMb: String(settings.maxOutputMb),
    }).toString()
    const body = fs.createReadStream(path)
    try {
      const stream = await fetchStream(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(bytes),
        },
        body,
        signal,
      })
      const frames = createFrameReader(onOutput)
      try {
        for await (const chunk of stream) frames.write(chunk)
      } finally {
        stream.destroy()
      }
      return frames.end()
    } catch (error) {
      if (error instanceof RequestFailedError && error.response.status === 503) {
        const busy = /"busy"/.test(error.body ?? '')
        throw new SandboxError(busy ? 'busy' : 'sandbox-unavailable', error)
      }
      throw error
    } finally {
      body.destroy()
    }
  }
}
