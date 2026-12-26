import {
  getUploadRefusal,
  UploadRefusal,
  uploadRequestHeaders,
} from '@/shared/utils/upload-refusal'
import { uploadBlobWithBypass } from '@/shared/utils/upload-transport'
import getMeta from '@/utils/meta'
import { extractProjectZip, ProjectZip } from './project-zips'

// The app's limits on uploads reset after 1 minute (projects) and 15 minutes
// (parts of large files)
const RATE_LIMIT_WAIT_MS = 60 * 1000
const MAX_RATE_LIMIT_WAITS = 15

export type ImportFailure = UploadRefusal | 'invalid-zip' | 'upload-failed'

export type ImportResult =
  | { status: 'waiting' | 'importing' | 'rate-limited' }
  | { status: 'created'; projectId: string }
  // message is the app's own explanation, already translated
  | { status: 'failed'; failure: ImportFailure; message?: string }

// Uploads the projects in turn, each as if the user had uploaded its .zip
// file, so that every check on an upload applies to each of them.
export async function importProjectZips(
  file: Blob,
  zips: ProjectZip[],
  onResult: (index: number, result: ImportResult) => void,
  signal: AbortSignal
) {
  let loggedOut = false
  for (const [index, zip] of zips.entries()) {
    if (loggedOut) {
      onResult(index, { status: 'failed', failure: 'not-logged-in' })
      continue
    }
    onResult(index, { status: 'importing' })
    const result = await importProjectZip(file, zip, signal, () =>
      onResult(index, { status: 'rate-limited' })
    )
    if (signal.aborted) return
    onResult(index, result)
    loggedOut = result.status === 'failed' && result.failure === 'not-logged-in'
  }
}

async function importProjectZip(
  file: Blob,
  zip: ProjectZip,
  signal: AbortSignal,
  onRateLimited: () => void
): Promise<ImportResult> {
  const { maxUploadSize } = getMeta('ol-ExposedSettings')
  if (maxUploadSize && zip.size > maxUploadSize) {
    return { status: 'failed', failure: 'upload-too-large' }
  }

  let blob: Blob
  try {
    blob = await extractProjectZip(file, zip)
  } catch {
    return { status: 'failed', failure: 'invalid-zip' }
  }

  try {
    for (let waits = 0; ; waits++) {
      const response = await uploadProjectZip(blob, `${zip.name}.zip`, signal)
      if (response.status !== 429 || waits === MAX_RATE_LIMIT_WAITS) {
        return await readResult(response)
      }
      onRateLimited()
      await wait(RATE_LIMIT_WAIT_MS, signal)
    }
  } catch {
    return { status: 'failed', failure: 'upload-failed' }
  }
}

function uploadProjectZip(blob: Blob, fileName: string, signal: AbortSignal) {
  return uploadBlobWithBypass({
    url: '/project/new/upload',
    blob,
    fileName,
    // Named as in the download, so that importing the same file again finds it
    fields: { name: fileName, keepName: 'true' },
    headers: uploadRequestHeaders(),
    credentials: 'same-origin',
    signal,
  })
}

async function readResult(response: Response): Promise<ImportResult> {
  const refusal = getUploadRefusal(response.status, {
    getResponseHeader: (name: string) => response.headers.get(name),
  })
  if (refusal) {
    return { status: 'failed', failure: refusal }
  }
  const body = await response.json().catch(() => null)
  if (response.ok && body?.project_id) {
    return { status: 'created', projectId: body.project_id }
  }
  return {
    status: 'failed',
    failure: 'upload-failed',
    message: typeof body?.error === 'string' ? body.error : undefined,
  }
}

function wait(ms: number, signal: AbortSignal) {
  if (signal.aborted) {
    return Promise.reject(signal.reason)
  }
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}
