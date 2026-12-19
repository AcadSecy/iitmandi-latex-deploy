import type { Folder } from '@ol-types/folder'
import getMeta from '@/utils/meta'
import { FetchError } from '@/infrastructure/fetch-json'
import { syncCreateEntity } from '@/features/file-tree/util/sync-mutation'
import {
  encodeUploadBlobIfNeeded,
  UPLOAD_ENCODING_BASE64,
  UPLOAD_ENCODING_HEADER,
} from '@/shared/utils/upload-encoding'
import {
  getUploadRefusal,
  uploadRequestHeaders,
} from '@/shared/utils/upload-refusal'
import { FIGURES_FOLDER } from './pasted-image'

/**
 * Why a pasted image was not uploaded. `code` is one of the error codes the
 * file tree upload shows a message for (see `paste-image-toasts.tsx`);
 * `serverMessage` is a message the server has already translated.
 */
export class PasteImageError extends Error {
  constructor(
    public code: string,
    public serverMessage?: string
  ) {
    super(code)
    this.name = 'PasteImageError'
  }
}

// A `figures` folder this editor has asked for, until the file tree has it
export type FiguresFolderCache = { pending: Promise<string> | null }

export const figuresFolderIn = (rootFolder: Folder) =>
  rootFolder.folders.find(folder => folder.name === FIGURES_FOLDER)

/** The names in `folder`, which a new file must not take */
export const namesIn = (folder: Folder | undefined): string[] =>
  folder
    ? [...folder.docs, ...folder.fileRefs, ...folder.folders].map(
        entity => entity.name
      )
    : []

/**
 * The id of the top-level `figures` folder, which is created, as the file
 * tree creates folders, if the project has none.
 */
export async function ensureFiguresFolder(
  projectId: string,
  rootFolder: Folder,
  cache: FiguresFolderCache
): Promise<string> {
  const existing = figuresFolderIn(rootFolder)
  if (existing) {
    return existing._id
  }
  if (
    [...rootFolder.docs, ...rootFolder.fileRefs].some(
      entity => entity.name === FIGURES_FOLDER
    )
  ) {
    throw new PasteImageError('figures-is-a-file')
  }

  // pastes made before the file tree shows the new folder share it
  if (!cache.pending) {
    const pending = syncCreateEntity(projectId, rootFolder._id, {
      endpoint: 'folder',
      name: FIGURES_FOLDER,
    }).then(folder => folder._id)
    cache.pending = pending
    pending.catch(() => {
      if (cache.pending === pending) {
        cache.pending = null
      }
    })
  }

  try {
    return await cache.pending
  } catch (error) {
    throw folderError(error)
  }
}

function folderError(error: unknown) {
  if (error instanceof FetchError) {
    const status = error.response?.status
    if (status === 401 || status === 403) {
      return new PasteImageError('not-logged-in')
    }
    if (status === 429) {
      return new PasteImageError('rate-limit-hit')
    }
    // the folder endpoint answers a refusal with a translated message
    if (typeof error.data === 'string' && error.data) {
      return new PasteImageError('folder-not-created', error.data)
    }
  }
  return new PasteImageError('folder-not-created')
}

/** Refuses a file over the size limit the file tree upload has */
export function checkUploadSize(file: Blob) {
  const { maxUploadSize } = getMeta('ol-ExposedSettings')
  if (maxUploadSize && file.size > maxUploadSize) {
    throw new PasteImageError('upload-too-large')
  }
}

/**
 * Uploads `file` as `name` into the folder, with the endpoint, form fields
 * and headers of the file tree upload. Check its size with `checkUploadSize`
 * first.
 */
export async function uploadPastedImage(
  projectId: string,
  folderId: string,
  file: Blob,
  name: string
): Promise<void> {
  let response: Response
  try {
    const { blob, encoded } = await encodeUploadBlobIfNeeded(file)
    const body = new FormData()
    body.append('name', name)
    body.append('type', file.type)
    // "qqfile" field inherited from FineUploader, as the file tree sends it
    body.append('qqfile', blob, name)

    const headers: Record<string, string> = uploadRequestHeaders()
    if (encoded) {
      headers[UPLOAD_ENCODING_HEADER] = UPLOAD_ENCODING_BASE64
    }

    response = await fetch(
      `/project/${projectId}/upload?folder_id=${encodeURIComponent(folderId)}`,
      { method: 'POST', body, headers }
    )
  } catch {
    throw new PasteImageError('generic')
  }

  // a 403 that is not the app's own and a 413 from any layer are explained
  // as the file tree explains them
  const refusal = getUploadRefusal(response.status, {
    getResponseHeader: (header: string) => response.headers.get(header),
  } as unknown as XMLHttpRequest)
  if (refusal) {
    throw new PasteImageError(refusal)
  }

  let data: { success?: boolean; error?: unknown } | undefined
  try {
    data = await response.json()
  } catch {
    data = undefined
  }
  if (!response.ok || !data || data.success === false) {
    throw new PasteImageError(
      typeof data?.error === 'string' ? data.error : 'generic'
    )
  }
}
