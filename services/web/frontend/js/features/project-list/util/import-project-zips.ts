import {
  getUploadRefusal,
  UploadRefusal,
  uploadRequestHeaders,
} from '@/shared/utils/upload-refusal'
import { uploadBlobWithBypass } from '@/shared/utils/upload-transport'
import getMeta from '@/utils/meta'
import { checkImportedProject, ImportCheck } from './check-imported-project'
import { extractProjectZip, ProjectZip } from './project-zips'

// The app's limits on uploads reset after 1 minute (projects) and 15 minutes
// (parts of large files)
const RATE_LIMIT_WAIT_MS = 60 * 1000
const MAX_RATE_LIMIT_WAITS = 15

export type ImportFailure = UploadRefusal | 'invalid-zip' | 'upload-failed'

export type ImportResult =
  | { status: 'waiting' | 'importing' | 'rate-limited' }
  | {
      status: 'created'
      projectId: string
      mainFile?: string
      compiler?: string
      check?: ImportCheck | 'running'
    }
  // the user still has the project from an earlier import of the same files
  | { status: 'unchanged'; projectId: string }
  // message is the app's own explanation, already translated
  | { status: 'failed'; failure: ImportFailure; message?: string }

type CreatedResult = Extract<ImportResult, { status: 'created' }>

// Uploads the projects in turn, each as if the user had uploaded its .zip
// file, so that every check on an upload applies to each of them. Meanwhile
// compiles the new ones, also in turn, as the server runs only a few compiles
// at a time. A slow or failed compile does not hold up the uploads.
export async function importProjectZips(
  file: Blob,
  zips: ProjectZip[],
  onResult: (index: number, result: ImportResult) => void,
  signal: AbortSignal,
  copyZips?: ReadonlySet<ProjectZip>
) {
  let loggedOut = false
  const imported: string[] = []
  let checks = Promise.resolve()
  for (const [index, zip] of zips.entries()) {
    if (loggedOut) {
      onResult(index, { status: 'failed', failure: 'not-logged-in' })
      continue
    }
    onResult(index, { status: 'importing' })
    const fields = {
      name: `${zip.name}.zip`,
      keepName: 'true',
      importedProjectIds: imported.join(','),
      ...(copyZips?.has(zip) && { importAsCopy: 'true' }),
    }
    const result = await importProjectZip(file, zip, fields, signal, () =>
      onResult(index, { status: 'rate-limited' })
    )
    if (signal.aborted) return
    onResult(index, result)
    loggedOut = result.status === 'failed' && result.failure === 'not-logged-in'
    if ('projectId' in result) imported.push(result.projectId)
    if (result.status === 'created') {
      checks = checks.then(() => checkProject(index, result))
    }
  }
  await checks

  async function checkProject(index: number, result: CreatedResult) {
    if (signal.aborted) return
    onResult(index, { ...result, check: 'running' })
    const check = await checkImportedProject(result.projectId, signal)
    if (signal.aborted) return
    onResult(index, { ...result, check })
  }
}

async function importProjectZip(
  file: Blob,
  zip: ProjectZip,
  fields: { name: string; [key: string]: string | undefined },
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
      const response = await uploadBlobWithBypass({
        url: '/project/new/upload',
        blob,
        fileName: fields.name,
        fields,
        headers: uploadRequestHeaders(),
        credentials: 'same-origin',
        signal,
      })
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

async function readResult(response: Response): Promise<ImportResult> {
  const refusal = getUploadRefusal(response.status, {
    getResponseHeader: (name: string) => response.headers.get(name),
  })
  if (refusal) {
    return { status: 'failed', failure: refusal }
  }
  const body = await response.json().catch(() => null)
  if (response.ok && body?.project_id) {
    if (body.unchanged) {
      return { status: 'unchanged', projectId: body.project_id }
    }
    return {
      status: 'created',
      projectId: body.project_id,
      mainFile: body.mainFile,
      compiler: body.compiler,
    }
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
