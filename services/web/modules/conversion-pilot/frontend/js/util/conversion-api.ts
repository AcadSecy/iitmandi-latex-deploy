// Requests of the conversion pilot. Reading and discarding a job go through
// the fetch-json helpers, so that DELETE is sent as POST with `_method` where
// a proxy refuses DELETE (METHOD_OVERRIDE). The two uploads are multipart
// POSTs, which fetch-json cannot send; they carry the same headers as the
// project upload dialogs and report refusals the same way.
import { deleteJSON, getJSON } from '@/infrastructure/fetch-json'
import {
  encodeUploadBlobIfNeeded,
  UPLOAD_ENCODING_BASE64,
  UPLOAD_ENCODING_HEADER,
} from '@/shared/utils/upload-encoding'
import {
  getUploadRefusal,
  type UploadRefusal,
  uploadRequestHeaders,
} from '@/shared/utils/upload-refusal'

export type ConversionNotice = {
  code: string
  page: number
  message: string
  count?: number
  characters?: string
}

export type ConversionPage = {
  page: number
  route: string
  preview: { width: number; height: number } | null
  notices: ConversionNotice[]
}

export type ConversionJob = {
  id: string
  status: 'running' | 'done' | 'refused' | 'failed' | 'unavailable'
  fileName: string
  code?: string
  kind?: 'pdf' | 'image'
  pages?: ConversionPage[]
  recognizer?: boolean
  draft?: string
  original?: string
}

export type UploadResult<T> =
  | { ok: true; data: T }
  | {
      ok: false
      status: number
      refusal: UploadRefusal | null
      error?: string
    }

async function upload<T>(
  url: string,
  fields: [string, string | Blob, string?][],
  signal?: AbortSignal
): Promise<UploadResult<T>> {
  const body = new FormData()
  const headers: Record<string, string> = uploadRequestHeaders()
  let response: Response
  try {
    for (const [name, value, fileName] of fields) {
      if (typeof value === 'string') {
        body.append(name, value)
      } else {
        const { blob, encoded } = await encodeUploadBlobIfNeeded(value)
        if (encoded) {
          headers[UPLOAD_ENCODING_HEADER] = UPLOAD_ENCODING_BASE64
        }
        if (fileName !== undefined) {
          body.append(name, blob, fileName)
        } else {
          body.append(name, blob)
        }
      }
    }
    response = await fetch(url, {
      method: 'POST',
      body,
      credentials: 'same-origin',
      headers,
      signal,
    })
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') throw error
    return { ok: false, status: 0, refusal: null }
  }
  const contentType = response.headers.get('Content-Type') ?? ''
  const data = /application\/json/.test(contentType)
    ? await response.json().catch(() => ({}))
    : {}
  if (response.ok) {
    return { ok: true, data }
  }
  // getUploadRefusal reads the content type from the request, as Uppy gives it
  const request = {
    getResponseHeader: (name: string) => response.headers.get(name),
  } as unknown as XMLHttpRequest
  return {
    ok: false,
    status: response.status,
    refusal: getUploadRefusal(response.status, request),
    error: typeof data?.error === 'string' ? data.error : undefined,
  }
}

export function startConversion(file: File, signal?: AbortSignal) {
  return upload<{ job: ConversionJob }>(
    '/conversion-pilot/jobs',
    [['qqfile', file, file.name]],
    signal
  )
}

export function getConversion(jobId: string) {
  return getJSON<{ job: ConversionJob }>(
    `/conversion-pilot/jobs/${encodeURIComponent(jobId)}`
  )
}

// Cancels a running job or discards a finished one; nothing is kept
export function discardConversion(jobId: string, keepalive = false) {
  return deleteJSON(`/conversion-pilot/jobs/${encodeURIComponent(jobId)}`, {
    keepalive,
  })
}

export function previewUrl(jobId: string, page: number) {
  return `/conversion-pilot/jobs/${encodeURIComponent(jobId)}/pages/${page}`
}

export function originalUrl(jobId: string) {
  return `/conversion-pilot/jobs/${encodeURIComponent(jobId)}/original`
}

// The same request as "Upload a zipped project"
export function createProjectFromZip(name: string, zip: Blob) {
  return upload<{ success?: boolean; project_id?: string }>(
    '/project/new/upload',
    [
      ['name', `${name}.zip`],
      ['qqfile', zip, `${name}.zip`],
    ]
  )
}
