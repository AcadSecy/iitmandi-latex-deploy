import {
  UPLOAD_CHUNK_ENDPOINT,
  UPLOAD_CHUNK_FINALIZE_HEADER,
  UPLOAD_CHUNK_ID_HEADER,
  UPLOAD_CHUNK_INDEX_HEADER,
  UPLOAD_CHUNK_RAW_BYTES,
  UPLOAD_CHUNK_TOTAL_HEADER,
  UPLOAD_ENCODING_BASE64,
  UPLOAD_ENCODING_HEADER,
  UPLOAD_METADATA_ENCODING_HEADER,
} from '@shared/upload-bypass.mjs'

export {
  UPLOAD_CHUNK_ENDPOINT,
  UPLOAD_CHUNK_FINALIZE_HEADER,
  UPLOAD_CHUNK_ID_HEADER,
  UPLOAD_CHUNK_INDEX_HEADER,
  UPLOAD_CHUNK_RAW_BYTES,
  UPLOAD_CHUNK_TOTAL_HEADER,
  UPLOAD_ENCODING_BASE64,
  UPLOAD_ENCODING_HEADER,
  UPLOAD_METADATA_ENCODING_HEADER,
}

// Conservative threshold below every browser's multipart boundary length
// (Chrome/WebKit ~38-45 chars, Firefox ~57) for ModSecurity rule 200004.
export const BOUNDARY_LINE_MIN_LENGTH = 24

const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
// Multiple of 3 so intermediate chunks emit no '=' padding (~64 KiB output each).
const BASE64_CHUNK_BYTES = 49_152
const BASE64_TEXT_CHUNK_BYTES = 0x4000
const METADATA_ENCODED_FIELDS = new Set(['name', 'relativePath'])

export type EncodedUpload = {
  blob: Blob
  encoded: boolean
}

export type StageUploadChunksOptions = {
  blob: Blob
  chunkUrl?: string
  headers?: Record<string, string | number>
  credentials?: RequestCredentials
  signal?: AbortSignal
}

export type StageUploadChunksResult =
  | {
      ok: true
      uploadId: string
      total: number
    }
  | {
      ok: false
      response: Response
    }

export type UploadBlobWithBypassOptions = {
  url: string
  blob: Blob
  fileName: string
  fields?: Record<string, string | undefined>
  headers?: Record<string, string>
  credentials?: RequestCredentials
  signal?: AbortSignal
}

/**
 * Returns true when `bytes` would trigger the Institute proxy's 403 filters:
 * either `${` / `$(` anywhere, or a line starting with `--` at least
 * `BOUNDARY_LINE_MIN_LENGTH` bytes long (excluding `\r`/`\n`).
 */
export function needsUploadEncoding(bytes: Uint8Array): boolean {
  let prev = -1
  let lineLength = 0
  let leadingDashes = 0

  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]
    if (prev === 0x24 && (b === 0x7b || b === 0x28)) {
      return true
    }
    prev = b

    if (b === 0x0a || b === 0x0d) {
      lineLength = 0
      leadingDashes = 0
      continue
    }

    if (lineLength < 2) {
      if (b === 0x2d) {
        leadingDashes++
      } else {
        leadingDashes = 0
      }
    }
    lineLength++

    if (leadingDashes === 2 && lineLength >= BOUNDARY_LINE_MIN_LENGTH) {
      return true
    }
  }

  return false
}

export function readUploadBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer().then(buffer => new Uint8Array(buffer))
  }
  const FileReaderCtor =
    typeof FileReader !== 'undefined'
      ? FileReader
      : typeof window !== 'undefined'
        ? window.FileReader
        : undefined
  if (!FileReaderCtor) {
    return Promise.reject(
      new Error('Neither Blob.arrayBuffer nor FileReader is available')
    )
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReaderCtor()
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer))
    reader.onerror = () =>
      reject(reader.error ?? new Error('Failed to read upload bytes'))
    reader.readAsArrayBuffer(blob)
  })
}

function bytesToBase64Chunks(bytes: Uint8Array): Uint8Array<ArrayBuffer>[] {
  if (bytes.length === 0) {
    return []
  }
  const chunks: Uint8Array<ArrayBuffer>[] = []
  for (let offset = 0; offset < bytes.length; offset += BASE64_CHUNK_BYTES) {
    const end = Math.min(offset + BASE64_CHUNK_BYTES, bytes.length)
    const sliceLength = end - offset
    const out = new Uint8Array(Math.ceil(sliceLength / 3) * 4)
    let outIndex = 0
    let i = offset

    for (; i + 2 < end; i += 3) {
      const triple = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2]
      out[outIndex++] = BASE64_ALPHABET.charCodeAt((triple >>> 18) & 0x3f)
      out[outIndex++] = BASE64_ALPHABET.charCodeAt((triple >>> 12) & 0x3f)
      out[outIndex++] = BASE64_ALPHABET.charCodeAt((triple >>> 6) & 0x3f)
      out[outIndex++] = BASE64_ALPHABET.charCodeAt(triple & 0x3f)
    }

    const remaining = end - i
    if (remaining === 1) {
      const b0 = bytes[i]
      out[outIndex++] = BASE64_ALPHABET.charCodeAt(b0 >>> 2)
      out[outIndex++] = BASE64_ALPHABET.charCodeAt((b0 & 0x03) << 4)
      out[outIndex++] = 0x3d
      out[outIndex++] = 0x3d
    } else if (remaining === 2) {
      const b0 = bytes[i]
      const b1 = bytes[i + 1]
      out[outIndex++] = BASE64_ALPHABET.charCodeAt(b0 >>> 2)
      out[outIndex++] = BASE64_ALPHABET.charCodeAt(
        ((b0 & 0x03) << 4) | (b1 >>> 4)
      )
      out[outIndex++] = BASE64_ALPHABET.charCodeAt((b1 & 0x0f) << 2)
      out[outIndex++] = 0x3d
    }

    chunks.push(out)
  }
  return chunks
}

/**
 * Encodes a UTF-8 metadata string as unpadded base64url (only A-Z, a-z, 0-9,
 * '-' and '_'), building the binary string in chunks to avoid call-stack
 * overflow.
 *
 * The value also becomes the multipart filename of `qqfile`, so it must not
 * contain:
 * - '=' (base64 padding): the proxy's ModSecurity rule 920120 refuses any
 *   multipart filename containing '=', ';', ' or " with an Apache 403, which
 *   refused every upload whose name was not a multiple of 3 bytes long;
 * - '/': busboy keeps only the part of a filename after its last '/'.
 * The app decodes both this form and padded standard base64.
 */
export function encodeUploadFieldValue(value: string): string {
  const bytes = new TextEncoder().encode(value)
  const chunks: string[] = []
  for (let i = 0; i < bytes.length; i += BASE64_TEXT_CHUNK_BYTES) {
    chunks.push(
      String.fromCharCode(...bytes.subarray(i, i + BASE64_TEXT_CHUNK_BYTES))
    )
  }
  return btoa(chunks.join(''))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

function wrapBase64Chunks(
  chunks: Uint8Array<ArrayBuffer>[],
  sourceBlob?: Blob,
  fileName?: string
): Blob {
  if (fileName !== undefined && typeof File !== 'undefined') {
    return new File(chunks, fileName, {
      type: 'application/octet-stream',
      lastModified:
        sourceBlob instanceof File ? sourceBlob.lastModified : Date.now(),
    })
  }
  if (typeof File !== 'undefined' && sourceBlob instanceof File) {
    return new File(chunks, sourceBlob.name, {
      type: 'application/octet-stream',
      lastModified: sourceBlob.lastModified,
    })
  }
  return new Blob(chunks, { type: 'application/octet-stream' })
}

/**
 * Unconditionally base64-encodes `blob` into an `application/octet-stream` Blob.
 */
export async function encodeBlobToBase64(
  blob: Blob,
  fileName?: string
): Promise<Blob> {
  const bytes = await readUploadBytes(blob)
  return wrapBase64Chunks(bytesToBase64Chunks(bytes), blob, fileName)
}

/**
 * Base64-encodes `blob` only when its bytes would trigger the proxy filters.
 * Returns a `File` with the same name when `blob` is a `File`, or a `Blob`
 * otherwise, with type `application/octet-stream`.
 */
export async function encodeUploadBlobIfNeeded(
  blob: Blob
): Promise<EncodedUpload> {
  const bytes = await readUploadBytes(blob)
  if (!needsUploadEncoding(bytes)) {
    return { blob, encoded: false }
  }
  return {
    blob: wrapBase64Chunks(bytesToBase64Chunks(bytes), blob),
    encoded: true,
  }
}

export function generateUploadId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID()
  }
  const bytes = new Uint8Array(16)
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256)
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

function pickHeader(
  headers: Record<string, string | number> | undefined,
  target: string
): string | undefined {
  if (!headers) return undefined
  const lower = target.toLowerCase()
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lower) {
      return String(value)
    }
  }
  return undefined
}

function deleteHeaderCaseInsensitive(
  headers: Record<string, string>,
  target: string
): void {
  const lower = target.toLowerCase()
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === lower) {
      delete headers[key]
    }
  }
}

export function resolveChunkEndpoint(uploadEndpoint?: string): string {
  if (uploadEndpoint && /^https?:\/\//i.test(uploadEndpoint)) {
    return new URL(UPLOAD_CHUNK_ENDPOINT, uploadEndpoint).toString()
  }
  return UPLOAD_CHUNK_ENDPOINT
}

const MAX_CHUNK_RETRIES = 2
const CHUNK_RETRY_DELAYS_MS = [1000, 2000]
const RETRYABLE_CHUNK_STATUSES = new Set([408, 502, 503, 504])

/**
 * Splits `blob` into `UPLOAD_CHUNK_RAW_BYTES` slices, base64-encodes each
 * slice, and POSTs them to `/upload-chunk` in order. Retries transient chunk
 * failures in place with the same `uploadId` and `index`.
 */
export async function stageUploadChunks({
  blob,
  chunkUrl = UPLOAD_CHUNK_ENDPOINT,
  headers,
  credentials = 'same-origin',
  signal,
}: StageUploadChunksOptions): Promise<StageUploadChunksResult> {
  const total = Math.ceil(blob.size / UPLOAD_CHUNK_RAW_BYTES)
  const uploadId = generateUploadId()
  const baseHeaders: Record<string, string> = {
    [UPLOAD_ENCODING_HEADER]: UPLOAD_ENCODING_BASE64,
    [UPLOAD_CHUNK_ID_HEADER]: uploadId,
    [UPLOAD_CHUNK_TOTAL_HEADER]: String(total),
  }
  const csrfToken = pickHeader(headers, 'X-CSRF-TOKEN')
  if (csrfToken !== undefined) {
    baseHeaders['X-CSRF-TOKEN'] = csrfToken
  }
  const accept = pickHeader(headers, 'Accept')
  if (accept !== undefined) {
    baseHeaders.Accept = accept
  }

  for (let index = 0; index < total; index++) {
    const start = index * UPLOAD_CHUNK_RAW_BYTES
    const end = Math.min(start + UPLOAD_CHUNK_RAW_BYTES, blob.size)
    const encodedChunk = await encodeBlobToBase64(blob.slice(start, end))
    for (let attempt = 0; ; attempt++) {
      const formData = new FormData()
      formData.append('qqfile', encodedChunk, 'chunk.bin')
      try {
        const response = await fetch(chunkUrl, {
          method: 'POST',
          body: formData,
          headers: { ...baseHeaders, [UPLOAD_CHUNK_INDEX_HEADER]: String(index) },
          credentials,
          signal,
        })
        if (response.ok) break
        if (
          signal?.aborted ||
          !RETRYABLE_CHUNK_STATUSES.has(response.status) ||
          attempt >= MAX_CHUNK_RETRIES
        ) {
          return { ok: false, response }
        }
        response.body?.cancel?.().catch(() => {})
      } catch (error) {
        if (signal?.aborted || attempt >= MAX_CHUNK_RETRIES) throw error
      }
      await new Promise<void>((resolve, reject) => {
        const onAbort = () => {
          clearTimeout(timer)
          reject(signal?.reason ?? Object.assign(new Error('Aborted'), { name: 'AbortError' }))
        }
        const timer = setTimeout(() => {
          signal?.removeEventListener('abort', onAbort)
          resolve()
        }, CHUNK_RETRY_DELAYS_MS[attempt])
        signal?.addEventListener('abort', onAbort, { once: true })
      })
    }
  }

  return { ok: true, uploadId, total }
}

/**
 * Uploads `blob` to `url` while bypassing proxy filename/body/size limits:
 * - base64-encodes `name`, `relativePath`, and `qqfile`'s filename with
 *   `X-Overleaf-Upload-Metadata-Encoding: base64`
 * - for `blob.size <= UPLOAD_CHUNK_RAW_BYTES`, sends a single request (base64
 *   encoding `qqfile` only when `needsUploadEncoding` is true)
 * - for `blob.size > UPLOAD_CHUNK_RAW_BYTES`, stages encoded chunks via
 *   `/upload-chunk` and sends a finalize request with a 1-byte placeholder
 */
export async function uploadBlobWithBypass({
  url,
  blob,
  fileName,
  fields,
  headers,
  credentials,
  signal,
}: UploadBlobWithBypassOptions): Promise<Response> {
  const encodedFileName = encodeUploadFieldValue(fileName)
  const requestHeaders: Record<string, string> = {
    ...(headers ?? {}),
    [UPLOAD_METADATA_ENCODING_HEADER]: UPLOAD_ENCODING_BASE64,
  }

  const buildFormData = (payloadBlob: Blob) => {
    const formData = new FormData()
    if (fields) {
      for (const [key, value] of Object.entries(fields)) {
        if (value === undefined) continue
        formData.append(
          key,
          METADATA_ENCODED_FIELDS.has(key) ? encodeUploadFieldValue(value) : value
        )
      }
    }
    formData.append('qqfile', payloadBlob, encodedFileName)
    return formData
  }

  if (blob.size <= UPLOAD_CHUNK_RAW_BYTES) {
    const { blob: payloadBlob, encoded } = await encodeUploadBlobIfNeeded(blob)
    if (encoded) {
      requestHeaders[UPLOAD_ENCODING_HEADER] = UPLOAD_ENCODING_BASE64
    }
    const init: RequestInit = {
      method: 'POST',
      body: buildFormData(payloadBlob),
      headers: requestHeaders,
      signal,
    }
    if (credentials !== undefined) {
      init.credentials = credentials
    }
    return fetch(url, init)
  }

  const staged = await stageUploadChunks({
    blob,
    chunkUrl: resolveChunkEndpoint(url),
    headers: requestHeaders,
    credentials: credentials ?? 'same-origin',
    signal,
  })
  if (!staged.ok) {
    return staged.response
  }

  deleteHeaderCaseInsensitive(requestHeaders, UPLOAD_ENCODING_HEADER)
  requestHeaders[UPLOAD_CHUNK_FINALIZE_HEADER] = staged.uploadId
  requestHeaders[UPLOAD_CHUNK_TOTAL_HEADER] = String(staged.total)

  const placeholder = new Blob([new Uint8Array([0])], {
    type: 'application/octet-stream',
  })
  const init: RequestInit = {
    method: 'POST',
    body: buildFormData(placeholder),
    headers: requestHeaders,
    signal,
  }
  if (credentials !== undefined) {
    init.credentials = credentials
  }
  return fetch(url, init)
}
