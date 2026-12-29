import { createReadStream, createWriteStream } from 'node:fs'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import FormData from 'form-data'
import OError from '@overleaf/o-error'
import Settings from '@overleaf/settings'
import {
  fetchStreamWithResponse,
  RequestFailedError,
} from '@overleaf/fetch-utils'

const MAX_REPORT_BYTES = 512 * 1024

export class WordImportRefusedError extends OError {
  constructor(code, message) {
    super(message, { code })
    this.code = code
  }
}

/** Takes the first `length` bytes of a stream and lets the rest through */
class Head extends Transform {
  constructor(length) {
    super()
    this.missing = length
    this.parts = []
  }

  _transform(chunk, encoding, callback) {
    if (this.missing > 0) {
      const head = chunk.subarray(0, this.missing)
      this.parts.push(head)
      this.missing -= head.length
      chunk = chunk.subarray(head.length)
    }
    callback(null, chunk.length > 0 ? chunk : undefined)
  }

  text() {
    return Buffer.concat(this.parts).toString('utf8')
  }
}

/**
 * Has CLSI convert a Word file and writes the project to `archivePath`.
 *
 * @return {Promise<object>} the report
 * @throws {WordImportRefusedError} with a message for the user
 */
export async function convertWordFile(path, fileName, archivePath) {
  const url = new URL(Settings.apis.clsi.url)
  url.pathname = '/convert/word-to-project'
  url.searchParams.set('name', fileName)
  const form = new FormData()
  form.append('qqfile', createReadStream(path))

  let stream, response
  try {
    ;({ stream, response } = await fetchStreamWithResponse(url, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(12 * 60_000),
    }))
  } catch (err) {
    const refusal = readRefusal(err)
    if (refusal) {
      throw new WordImportRefusedError(refusal.code, refusal.message)
    }
    throw OError.tag(err, 'Word import failed in CLSI')
  }
  const length = parseInt(response.headers.get('X-Report-Length'), 10)
  if (!(length > 0 && length <= MAX_REPORT_BYTES)) {
    stream.destroy()
    throw new OError('Word import without a report', { length })
  }
  const head = new Head(length)
  const archive = createWriteStream(archivePath, { mode: 0o600 })
  await pipeline(stream, head, archive)
  const expected = parseInt(response.headers.get('Content-Length'), 10)
  if (length + archive.bytesWritten !== expected) {
    throw new OError('Word import broke off', { length, expected })
  }
  return JSON.parse(head.text())
}

function readRefusal(err) {
  if (
    !(err instanceof RequestFailedError) ||
    ![422, 503].includes(err.response.status)
  ) {
    return null
  }
  try {
    const { code, message } = JSON.parse(err.body)
    if (typeof code === 'string' && typeof message === 'string') {
      return { code, message }
    }
  } catch {
    // not from the converter
  }
  return null
}
