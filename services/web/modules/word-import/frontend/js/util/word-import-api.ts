// Requests of the Word import. The upload is a multipart POST that goes
// through the same transport as the project upload dialogs, so it passes the
// Institute's proxy and can be sent in parts.
import { postJSON } from '@/infrastructure/fetch-json'
import { uploadBlobWithBypass } from '@/shared/utils/upload-transport'
import {
  getUploadRefusal,
  type UploadRefusal,
  uploadRequestHeaders,
} from '@/shared/utils/upload-refusal'

export type WordImportItem = {
  kind: 'left-out' | 'check' | 'changed'
  text: string
  details: string[]
}

export type WordImport = {
  id: string
  fileName: string
  engine: 'pdflatex' | 'lualatex'
  counts: Record<string, number>
  items: WordImportItem[]
}

export type ConvertResult =
  | { ok: true; wordImport: WordImport }
  | {
      ok: false
      status: number
      refusal: UploadRefusal | null
      message?: string
    }

export async function convertWordFile(
  file: File,
  signal?: AbortSignal
): Promise<ConvertResult> {
  let response: Response
  try {
    response = await uploadBlobWithBypass({
      url: '/word-import',
      blob: file,
      fileName: file.name,
      fields: { name: file.name },
      credentials: 'same-origin',
      headers: uploadRequestHeaders(),
      signal,
    })
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') throw error
    return { ok: false, status: 0, refusal: null }
  }
  const isJSON = /application\/json/.test(
    response.headers.get('Content-Type') ?? ''
  )
  const data = isJSON ? await response.json().catch(() => ({})) : {}
  if (response.ok && data.import) {
    return { ok: true, wordImport: data.import }
  }
  // getUploadRefusal reads the content type from the request, as Uppy gives it
  const request = {
    getResponseHeader: (name: string) => response.headers.get(name),
  } as unknown as XMLHttpRequest
  // The app's own refusals of an upload put the text for the user in `error`
  const message =
    typeof data.message === 'string' && data.message.trim()
      ? data.message.trim()
      : data.success === false &&
          typeof data.error === 'string' &&
          / /.test(data.error)
        ? data.error
        : undefined
  return {
    ok: false,
    status: response.status,
    refusal: getUploadRefusal(response.status, request),
    message,
  }
}

const importUrl = (id: string) => `/word-import/${encodeURIComponent(id)}`

export function createProject(id: string, name: string) {
  return postJSON<{ project_id: string }>(`${importUrl(id)}/project`, {
    body: { name },
  })
}

// Nothing is kept of a discarded import
export function discardImport(id: string, keepalive = false) {
  return postJSON(`${importUrl(id)}/discard`, { keepalive })
}

// The project's name: the file's name without its extension
export function projectName(fileName: string) {
  const base = fileName
    .replace(/^.*[\\/]/, '')
    .replace(/\.(docx|docm|dotx|dotm)$/i, '')
    .trim()
  return base.slice(0, 150)
}
