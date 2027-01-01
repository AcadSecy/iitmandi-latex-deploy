import type { Folder } from '@ol-types/folder'
import { FetchError } from '@/infrastructure/fetch-json'
import {
  syncCreateEntity,
  syncDelete,
} from '@/features/file-tree/util/sync-mutation'
import { debugConsole } from '@/utils/debugging'
import {
  checkUploadSize,
  namesIn,
  PasteImageError,
  uploadPastedImage,
} from '../../../paste-image/frontend/js/utils/upload-pasted-image'
import { folderAt } from '../../../slides-maker/frontend/js/add-slides'
import { addFile, draftName } from '../../../mail-merge/frontend/js/add-file'
import type { UsedPicture } from './write-notebook'

/** A folder name that is free, as far as this editor knows */
export function freeFolderName(names: string[], wanted: string) {
  const taken = new Set(names.map(name => name.toLowerCase()))
  let name = wanted
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${wanted}-${n}`
  return name
}

export type Progress = { done: number; all: number }

export type AddProblem =
  | 'stopped'
  | 'not-logged-in'
  | 'too-large'
  | 'busy'
  | 'failed'

/** Nothing of the notebook was added; `leftFolder` is what could not go away */
export class AddError extends Error {
  constructor(
    public problem: AddProblem,
    public leftFolder: string | null
  ) {
    super(problem)
  }
}

const AT_ONCE = 3
const TRIES = 3
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

function problemOf(error: unknown): AddProblem {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return 'stopped'
  }
  const code = error instanceof PasteImageError ? error.code : ''
  const status = error instanceof FetchError ? error.response?.status : 0
  if (code === 'not-logged-in' || status === 401 || status === 403) {
    return 'not-logged-in'
  }
  if (code === 'upload-too-large') return 'too-large'
  if (code === 'rate-limit-hit' || status === 429) return 'busy'
  return 'failed'
}

/**
 * Adds the pictures in a new folder of their own, and then the LaTeX as a new
 * file. The server refuses a folder whose name is taken, so nothing that is in
 * the project can be replaced. When something fails, the new folder goes away
 * again, so that the project is as it was.
 */
export async function addNotebook({
  projectId,
  root,
  path,
  stem,
  write,
  signal,
  onProgress,
  pause = wait,
}: {
  projectId: string
  root: Folder
  /** The folder of the main file: '' or 'paper/' */
  path: string
  stem: string
  /** The LaTeX and its pictures, for the name of the folder */
  write: (folder: string) => { latex: string; pictures: UsedPicture[] }
  signal: AbortSignal
  onProgress: (progress: Progress) => void
  pause?: (ms: number) => Promise<unknown>
}) {
  const parent = folderAt(root, path)
  if (!parent) throw new AddError('failed', null)
  let folder: { id: string; name: string } | null = null
  const stopWhenAsked = () => {
    if (signal.aborted) throw new DOMException('Stopped', 'AbortError')
  }
  try {
    const taken = namesIn(parent)
    let name = freeFolderName(taken, `${stem}-pictures`)
    const count = write(name).pictures.length
    const all = count + 1
    onProgress({ done: 0, all })
    for (const picture of write(name).pictures)
      checkUploadSize(picture.picture.blob)
    while (count > 0 && !folder) {
      stopWhenAsked()
      try {
        const made = await syncCreateEntity(projectId, parent._id, {
          endpoint: 'folder',
          name,
        })
        folder = { id: made._id, name }
      } catch (error) {
        // somebody has made one with this name just now
        const isTaken =
          error instanceof FetchError && error.response?.status === 400
        if (!isTaken || taken.length > 1000) throw error
        taken.push(name)
        name = freeFolderName(taken, `${stem}-pictures`)
        if (name.endsWith('-20')) throw error
      }
    }
    const { latex, pictures } = write(name)
    let next = 0
    let done = 0
    let failed = false
    const worker = async () => {
      while (next < pictures.length && !failed) {
        stopWhenAsked()
        const { name, picture } = pictures[next++]
        for (let attempt = 1; ; attempt++) {
          try {
            await uploadPastedImage(projectId, folder!.id, picture.blob, name)
            break
          } catch (error) {
            const problem = problemOf(error)
            if (attempt >= TRIES || !/^(?:busy|failed)$/.test(problem)) {
              failed = true
              throw error
            }
            await pause(1200 * attempt)
            stopWhenAsked()
          }
        }
        onProgress({ done: ++done, all })
      }
    }
    // all have come to an end before anything is taken away again
    const results = await Promise.allSettled(
      Array.from({ length: Math.min(AT_ONCE, pictures.length) }, worker)
    )
    const bad = results.find(({ status }) => status === 'rejected')
    if (bad) throw (bad as PromiseRejectedResult).reason
    stopWhenAsked()
    const wanted = `${stem}.tex`
    const file = await addFile({
      projectId,
      root,
      path,
      wanted,
      draft: draftName(wanted),
      code: latex,
    })
    onProgress({ done: all, all })
    return { file, folder: folder?.name ?? null }
  } catch (error) {
    debugConsole.error(error)
    let leftFolder: string | null = null
    if (folder) {
      const { id, name } = folder
      await syncDelete(projectId, 'folder', id).catch(() => {
        leftFolder = path + name
      })
    }
    throw new AddError(problemOf(error), leftFolder)
  }
}
