import type Uppy from '@uppy/core'
import type { IndexedObject, UppyFile } from '@uppy/core'

export const UPLOAD_ENCODING_HEADER = 'X-Overleaf-Upload-Encoding'
export const UPLOAD_ENCODING_BASE64 = 'base64'

// Conservative threshold below every browser's multipart boundary length
// (Chrome/WebKit ~38-45 chars, Firefox ~57) for ModSecurity rule 200004.
export const BOUNDARY_LINE_MIN_LENGTH = 24

const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
// Multiple of 3 so intermediate chunks emit no '=' padding (~64 KiB output each).
const BASE64_CHUNK_BYTES = 49_152

export type EncodedUpload = {
  blob: Blob
  encoded: boolean
}

type UppyFileWithXhr<
  TMeta extends IndexedObject<any>,
  TBody extends IndexedObject<any>,
> = UppyFile<TMeta, TBody> & {
  xhrUpload?: {
    headers?: Record<string, string | number>
    [key: string]: unknown
  }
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
  const chunks = bytesToBase64Chunks(bytes)
  const encodedBlob =
    typeof File !== 'undefined' && blob instanceof File
      ? new File(chunks, blob.name, {
          type: 'application/octet-stream',
          lastModified: blob.lastModified,
        })
      : new Blob(chunks, { type: 'application/octet-stream' })
  return { blob: encodedBlob, encoded: true }
}

/**
 * Registers an idempotent Uppy preprocessor that base64-encodes local file data
 * when needed and sets `X-Overleaf-Upload-Encoding: base64` in `file.xhrUpload.headers`.
 */
export function registerUploadEncodingPreProcessor<
  TMeta extends IndexedObject<any>,
  TBody extends IndexedObject<any>,
>(uppy: Uppy<TMeta, TBody>): void {
  uppy.addPreProcessor(async (fileIDs: string[]) => {
    for (const id of fileIDs) {
      const file = uppy.getFile(id) as
        | UppyFileWithXhr<TMeta, TBody>
        | undefined
      if (!file || file.isRemote || !(file.data instanceof Blob)) {
        continue
      }
      if (
        file.xhrUpload?.headers?.[UPLOAD_ENCODING_HEADER] ===
        UPLOAD_ENCODING_BASE64
      ) {
        continue
      }
      const { blob, encoded } = await encodeUploadBlobIfNeeded(file.data)
      if (!encoded) {
        continue
      }
      // Re-fetch in case the file was removed while reading bytes.
      const currentFile = uppy.getFile(id) as
        | UppyFileWithXhr<TMeta, TBody>
        | undefined
      if (!currentFile) {
        continue
      }
      uppy.setFileState(id, {
        data: blob,
        size: blob.size,
        xhrUpload: {
          ...(currentFile.xhrUpload || {}),
          headers: {
            ...(currentFile.xhrUpload?.headers || {}),
            [UPLOAD_ENCODING_HEADER]: UPLOAD_ENCODING_BASE64,
          },
        },
      })
    }
  })
}
