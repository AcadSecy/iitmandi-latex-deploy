import type Uppy from '@uppy/core'
import type { IndexedObject, UppyFile } from '@uppy/core'
import {
  BOUNDARY_LINE_MIN_LENGTH,
  type EncodedUpload,
  UPLOAD_CHUNK_ENDPOINT,
  UPLOAD_CHUNK_FINALIZE_HEADER,
  UPLOAD_CHUNK_ID_HEADER,
  UPLOAD_CHUNK_INDEX_HEADER,
  UPLOAD_CHUNK_RAW_BYTES,
  UPLOAD_CHUNK_TOTAL_HEADER,
  UPLOAD_ENCODING_BASE64,
  UPLOAD_ENCODING_HEADER,
  UPLOAD_METADATA_ENCODING_HEADER,
  encodeBlobToBase64,
  encodeUploadBlobIfNeeded,
  encodeUploadFieldValue,
  generateUploadId,
  needsUploadEncoding,
  readUploadBytes,
  resolveChunkEndpoint,
  stageUploadChunks,
} from './upload-transport'

export {
  BOUNDARY_LINE_MIN_LENGTH,
  type EncodedUpload,
  UPLOAD_CHUNK_ENDPOINT,
  UPLOAD_CHUNK_FINALIZE_HEADER,
  UPLOAD_CHUNK_ID_HEADER,
  UPLOAD_CHUNK_INDEX_HEADER,
  UPLOAD_CHUNK_RAW_BYTES,
  UPLOAD_CHUNK_TOTAL_HEADER,
  UPLOAD_ENCODING_BASE64,
  UPLOAD_ENCODING_HEADER,
  UPLOAD_METADATA_ENCODING_HEADER,
  encodeBlobToBase64,
  encodeUploadBlobIfNeeded,
  encodeUploadFieldValue,
  generateUploadId,
  needsUploadEncoding,
  readUploadBytes,
  stageUploadChunks,
}

type UppyFileWithXhr<
  TMeta extends IndexedObject<any>,
  TBody extends IndexedObject<any>,
> = UppyFile<TMeta, TBody> & {
  xhrUpload?: {
    endpoint?: string
    headers?: Record<string, string | number>
    withCredentials?: boolean
    [key: string]: unknown
  }
}

type XhrPluginOptions = {
  endpoint?: string
  headers?: Record<string, string | number>
  withCredentials?: boolean
}

type XhrPluginLike<
  TMeta extends IndexedObject<any>,
  TBody extends IndexedObject<any>,
> = {
  getOptions?: (file: UppyFileWithXhr<TMeta, TBody>) => XhrPluginOptions
}

type PreProcessorFileState = {
  encodedName: string
  encodedRelativePath?: string
  hadRelativePath: boolean
  rawData?: Blob
}

const trackedFilesByUppy = new WeakMap<
  Uppy<any, any>,
  Map<string, PreProcessorFileState>
>()

function getTrackedFiles<
  TMeta extends IndexedObject<any>,
  TBody extends IndexedObject<any>,
>(uppy: Uppy<TMeta, TBody>): Map<string, PreProcessorFileState> {
  let tracked = trackedFilesByUppy.get(uppy)
  if (!tracked) {
    tracked = new Map()
    trackedFilesByUppy.set(uppy, tracked)
    uppy.on('file-removed', file => {
      tracked!.delete(file.id)
    })
    uppy.on('upload-success', file => {
      if (file) {
        tracked!.delete(file.id)
      }
    })
  }
  return tracked
}

function getXhrOptions<
  TMeta extends IndexedObject<any>,
  TBody extends IndexedObject<any>,
>(
  uppy: Uppy<TMeta, TBody>,
  file: UppyFileWithXhr<TMeta, TBody>
): XhrPluginOptions {
  const plugin = uppy.getPlugin('XHRUpload') as unknown as
    | XhrPluginLike<TMeta, TBody>
    | undefined
  if (plugin && typeof plugin.getOptions === 'function') {
    return plugin.getOptions(file)
  }
  return {
    endpoint: file.xhrUpload?.endpoint,
    headers: file.xhrUpload?.headers,
    withCredentials: file.xhrUpload?.withCredentials,
  }
}

function withoutHeader(
  headers: Record<string, string | number> | undefined,
  headerName: string
): Record<string, string | number> {
  const next: Record<string, string | number> = {}
  if (!headers) return next
  const target = headerName.toLowerCase()
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== target) {
      next[key] = value
    }
  }
  return next
}

async function emitChunkStagingFailure<
  TMeta extends IndexedObject<any>,
  TBody extends IndexedObject<any>,
>(
  uppy: Uppy<TMeta, TBody>,
  file: UppyFileWithXhr<TMeta, TBody>,
  response: Response
): Promise<void> {
  const contentType = response.headers.get('Content-Type') ?? ''
  const body = /application\/json/i.test(contentType)
    ? await response.json().catch(() => ({}))
    : {}
  const errorMessage =
    typeof body?.error === 'string'
      ? body.error
      : `Upload failed with status ${response.status}`
  const requestShim = {
    getResponseHeader: (name: string) => response.headers.get(name),
  } as unknown as XMLHttpRequest
  const error = Object.assign(new Error(errorMessage), {
    request: requestShim,
  })
  uppy.emit('upload-error', file, error, {
    status: response.status,
    body,
  })
}

/**
 * Registers an idempotent Uppy preprocessor that:
 * - base64-encodes `file.meta.name` and `file.meta.relativePath` (when string)
 *   and sets `X-Overleaf-Upload-Metadata-Encoding: base64` while keeping `file.name`
 * - stages chunks via `/upload-chunk` and replaces `file.data` with a 1-byte
 *   placeholder when `file.data.size > UPLOAD_CHUNK_RAW_BYTES`
 * - otherwise base64-encodes `file.data` only when `needsUploadEncoding` is true
 */
export function registerUploadEncodingPreProcessor<
  TMeta extends IndexedObject<any>,
  TBody extends IndexedObject<any>,
>(uppy: Uppy<TMeta, TBody>): void {
  const tracked = getTrackedFiles(uppy)

  uppy.addPreProcessor(async (fileIDs: string[]) => {
    for (const id of fileIDs) {
      const file = uppy.getFile(id) as
        | UppyFileWithXhr<TMeta, TBody>
        | undefined
      if (!file || file.isRemote || !(file.data instanceof Blob)) {
        continue
      }

      const existingState = tracked.get(id)
      const existingHeaders = file.xhrUpload?.headers || {}
      const hasMetadataHeader =
        existingHeaders[UPLOAD_METADATA_ENCODING_HEADER] ===
        UPLOAD_ENCODING_BASE64
      const hasUploadEncodingHeader =
        existingHeaders[UPLOAD_ENCODING_HEADER] === UPLOAD_ENCODING_BASE64
      const hasFinalizeHeader =
        typeof existingHeaders[UPLOAD_CHUNK_FINALIZE_HEADER] === 'string' &&
        existingHeaders[UPLOAD_CHUNK_FINALIZE_HEADER].length > 0

      // Re-encode metadata if not yet encoded, or if a caller (e.g. figure modal)
      // replaced file.meta.name / relativePath since our previous pass.
      const metadataChanged =
        existingState !== undefined &&
        (file.meta.name !== existingState.encodedName ||
          (existingState.hadRelativePath
            ? file.meta.relativePath !== existingState.encodedRelativePath
            : typeof file.meta.relativePath === 'string'))
      const shouldEncodeMetadata = !hasMetadataHeader || metadataChanged

      let nextMeta: Record<string, unknown> = { ...file.meta }
      let encodedName =
        existingState?.encodedName ??
        (typeof file.meta.name === 'string' ? file.meta.name : file.name)
      let encodedRelativePath = existingState?.encodedRelativePath
      let hadRelativePath = existingState?.hadRelativePath ?? false

      if (shouldEncodeMetadata) {
        const rawName =
          typeof file.meta.name === 'string' ? file.meta.name : file.name
        encodedName = encodeUploadFieldValue(rawName)
        nextMeta = {
          ...file.meta,
          name: encodedName,
        }
        hadRelativePath = typeof file.meta.relativePath === 'string'
        if (hadRelativePath) {
          encodedRelativePath = encodeUploadFieldValue(
            file.meta.relativePath as string
          )
          nextMeta.relativePath = encodedRelativePath
        } else if ('relativePath' in nextMeta) {
          // Uppy Dashboard defaults relativePath to null; omit it rather than
          // sending unencoded "null" under the metadata encoding header.
          delete nextMeta.relativePath
          encodedRelativePath = undefined
        }
      }

      const bodyAlreadyHandled =
        hasUploadEncodingHeader || (hasFinalizeHeader && !existingState?.rawData)

      if (bodyAlreadyHandled) {
        if (shouldEncodeMetadata) {
          uppy.setFileState(id, {
            meta: nextMeta,
            xhrUpload: {
              ...(file.xhrUpload || {}),
              headers: {
                ...existingHeaders,
                [UPLOAD_METADATA_ENCODING_HEADER]: UPLOAD_ENCODING_BASE64,
              },
            },
          })
          tracked.set(id, {
            encodedName,
            encodedRelativePath,
            hadRelativePath,
            rawData: existingState?.rawData,
          })
        }
        continue
      }

      const sourceBlob = existingState?.rawData ?? file.data

      if (sourceBlob.size > UPLOAD_CHUNK_RAW_BYTES) {
        const xhrOptions = getXhrOptions(uppy, file)
        const chunkUrl = resolveChunkEndpoint(xhrOptions.endpoint)
        const abortController = new AbortController()
        const onRemoved = (removed: UppyFile<TMeta, TBody>) => {
          if (removed.id === id) {
            abortController.abort()
          }
        }
        const onCancelAll = ({ reason }: { reason?: string } = {}) => {
          if (reason === 'user') {
            abortController.abort()
          }
        }
        uppy.on('file-removed', onRemoved)
        uppy.on('cancel-all', onCancelAll)

        let staged
        try {
          staged = await stageUploadChunks({
            blob: sourceBlob,
            chunkUrl,
            headers: xhrOptions.headers,
            credentials: xhrOptions.withCredentials ? 'include' : 'same-origin',
            signal: abortController.signal,
          })
        } catch (err) {
          if (abortController.signal.aborted || !uppy.getFile(id)) {
            continue
          }
          const currentFile = uppy.getFile(id) as
            | UppyFileWithXhr<TMeta, TBody>
            | undefined
          if (currentFile) {
            const error = err instanceof Error ? err : new Error(String(err))
            uppy.emit('upload-error', currentFile, error, undefined)
          }
          continue
        } finally {
          uppy.off('file-removed', onRemoved)
          uppy.off('cancel-all', onCancelAll)
        }

        const currentFile = uppy.getFile(id) as
          | UppyFileWithXhr<TMeta, TBody>
          | undefined
        if (abortController.signal.aborted || !currentFile) {
          continue
        }

        if (!staged.ok) {
          await emitChunkStagingFailure(uppy, currentFile, staged.response)
          continue
        }

        const placeholder = new Blob([new Uint8Array([0])], {
          type: 'application/octet-stream',
        })
        const nextHeaders = withoutHeader(
          currentFile.xhrUpload?.headers,
          UPLOAD_ENCODING_HEADER
        )
        nextHeaders[UPLOAD_METADATA_ENCODING_HEADER] = UPLOAD_ENCODING_BASE64
        nextHeaders[UPLOAD_CHUNK_FINALIZE_HEADER] = staged.uploadId
        nextHeaders[UPLOAD_CHUNK_TOTAL_HEADER] = String(staged.total)

        uppy.setFileState(id, {
          data: placeholder,
          size: 1,
          meta: nextMeta,
          xhrUpload: {
            ...(currentFile.xhrUpload || {}),
            headers: nextHeaders,
          },
        })
        tracked.set(id, {
          encodedName,
          encodedRelativePath,
          hadRelativePath,
          rawData: sourceBlob,
        })
        continue
      }

      const { blob, encoded } = await encodeUploadBlobIfNeeded(sourceBlob)
      // Re-fetch in case the file was removed while reading bytes.
      const currentFile = uppy.getFile(id) as
        | UppyFileWithXhr<TMeta, TBody>
        | undefined
      if (!currentFile) {
        continue
      }

      const nextHeaders: Record<string, string | number> = {
        ...(currentFile.xhrUpload?.headers || {}),
        [UPLOAD_METADATA_ENCODING_HEADER]: UPLOAD_ENCODING_BASE64,
      }
      if (encoded) {
        nextHeaders[UPLOAD_ENCODING_HEADER] = UPLOAD_ENCODING_BASE64
      }

      uppy.setFileState(id, {
        ...(encoded ? { data: blob, size: blob.size } : {}),
        meta: nextMeta,
        xhrUpload: {
          ...(currentFile.xhrUpload || {}),
          headers: nextHeaders,
        },
      })
      tracked.set(id, {
        encodedName,
        encodedRelativePath,
        hadRelativePath,
      })
    }
  })
}

export const registerUploadTransportPreProcessor =
  registerUploadEncodingPreProcessor
