// Has CLSI make a Word file of a draft (services/clsi/app/js/DraftToWordController.js).
// The draft and the original go there; the Word file comes back.

import fs from 'node:fs'
import { pipeline } from 'node:stream/promises'
import FormData from 'form-data'
import { fetchStream, RequestFailedError } from '@overleaf/fetch-utils'

// CLSI allows an export 60 seconds; starting and removing its container adds a few
export const WORD_SECONDS = 90

export class WordError extends Error {
  /** @param {'timeout' | 'memory' | 'busy' | 'worker-error'} code */
  constructor(code, cause) {
    super(`PDF to Word: ${code}`, { cause })
    this.name = 'WordError'
    this.code = code
  }
}

function parseErrorCode(body) {
  if (!body) return null
  try {
    const parsed = JSON.parse(body)
    return typeof parsed?.error === 'string' ? parsed.error : null
  } catch {
    return null
  }
}

/**
 * @param {string} clsiUrl
 * @return {(job: { draft: string, original: string, originalName: string, output: string, signal?: AbortSignal }) => Promise<void>}
 */
export function createWordClient(clsiUrl) {
  return async function makeWord({
    draft,
    original,
    originalName,
    output,
    signal,
  }) {
    const url = new URL('/convert/draft-to-word', clsiUrl)
    const form = new FormData()
    form.append('draft', Buffer.from(draft, 'utf8'), { filename: 'main.tex' })
    const file = fs.createReadStream(original)
    form.append('original', file, { filename: originalName })
    try {
      const stream = await fetchStream(url, {
        method: 'POST',
        body: form,
        signal,
      })
      await pipeline(stream, fs.createWriteStream(output, { mode: 0o600 }), {
        signal,
      })
      const { size } = await fs.promises.stat(output)
      if (size === 0) {
        throw new WordError('worker-error')
      }
    } catch (error) {
      await fs.promises.rm(output, { force: true }).catch(() => {})
      if (error instanceof RequestFailedError) {
        const code = parseErrorCode(error.body)
        if (error.response.status === 422) {
          throw new WordError(
            code === 'timeout' || code === 'memory' ? code : 'worker-error',
            error
          )
        }
        if (error.response.status === 503 && code === 'busy') {
          throw new WordError('busy', error)
        }
      }
      throw error
    } finally {
      file.destroy()
    }
  }
}
