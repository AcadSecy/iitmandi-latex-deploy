// Requests of the conversion pilot. Reading and discarding a job go through
// the fetch-json helpers, so that DELETE is sent as POST with `_method` where
// a proxy refuses DELETE (METHOD_OVERRIDE). The two uploads are multipart
// POSTs, which fetch-json cannot send; they carry the same headers as the
// project upload dialogs and report refusals the same way.
import { deleteJSON, getJSON } from '@/infrastructure/fetch-json'
import { uploadBlobWithBypass } from '@/shared/utils/upload-transport'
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

export type ConversionProgress = {
  step: 'reading' | 'previews' | 'formulas' | 'word'
  done: number
  total: number
}

export type ConversionTarget = 'latex' | 'word'

export type ConversionJob = {
  id: string
  target?: ConversionTarget
  status: 'running' | 'done' | 'refused' | 'failed' | 'unavailable'
  fileName: string
  // while it runs, once the first page is being read
  progress?: ConversionProgress
  code?: string
  kind?: 'pdf' | 'image'
  pages?: ConversionPage[]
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
  {
    blob,
    fileName,
    fields,
    signal,
  }: {
    blob: Blob
    fileName: string
    fields?: Record<string, string>
    signal?: AbortSignal
  }
): Promise<UploadResult<T>> {
  let response: Response
  try {
    response = await uploadBlobWithBypass({
      url,
      blob,
      fileName,
      fields,
      credentials: 'same-origin',
      headers: uploadRequestHeaders(),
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

export function startConversion(
  file: File,
  target: ConversionTarget,
  signal?: AbortSignal
) {
  const query = target === 'word' ? '?target=word' : ''
  return upload<{ job: ConversionJob }>(`/conversion-pilot/jobs${query}`, {
    blob: file,
    fileName: file.name,
    signal,
  })
}

export function wordUrl(jobId: string) {
  return `/conversion-pilot/jobs/${encodeURIComponent(jobId)}/word`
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
  const fileName = `${name}.zip`
  return upload<{ success?: boolean; project_id?: string }>(
    '/project/new/upload',
    {
      blob: zip,
      fileName,
      fields: { name: fileName },
    }
  )
}
