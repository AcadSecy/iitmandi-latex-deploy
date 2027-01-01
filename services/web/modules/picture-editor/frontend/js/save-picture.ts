import type { Folder } from '@ol-types/folder'
import { FetchError } from '@/infrastructure/fetch-json'
import { syncRename } from '@/features/file-tree/util/sync-mutation'
import { uploadBlobWithBypass } from '@/shared/utils/upload-transport'
import {
  getUploadRefusal,
  uploadRequestHeaders,
} from '@/shared/utils/upload-refusal'
import {
  checkUploadSize,
  namesIn,
  PasteImageError,
} from '../../../paste-image/frontend/js/utils/upload-pasted-image'

/**
 * photo-edited.jpg for photo.jpg, with a number when that is taken. Signs that
 * LaTeX can't read in a name become -.
 */
export function editedName(
  name: string,
  extension: 'jpg' | 'png',
  taken: string[]
) {
  const names = new Set(taken.map(name => name.toLowerCase()))
  const base =
    name
      .replace(/\.[^.]*$/, '')
      .replace(/-edited(?:-\d+)?$/, '')
      .replace(/["%#{}\\~$&^\s]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'picture'
  for (let n = 1; ; n++) {
    const result = `${base}-edited${n > 1 ? `-${n}` : ''}.${extension}`
    if (!names.has(result.toLowerCase())) return result
  }
}

/** A name that nobody has, for the moment before the file gets its own */
const draftName = (extension: string) =>
  `picture-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}.${extension}`

/**
 * Adds the new picture beside the old one. An upload replaces a file of the
 * same name, and somebody else may have taken the name just now. So the file
 * comes in under a name that nobody has, and is renamed then, which the server
 * refuses for a name that is taken. Gives the name that it has in the end.
 */
export async function savePicture(
  projectId: string,
  folder: Folder,
  file: Blob,
  oldName: string,
  extension: 'jpg' | 'png'
): Promise<string> {
  checkUploadSize(file)
  const draft = draftName(extension)
  let response: Response
  try {
    response = await uploadBlobWithBypass({
      url: `/project/${projectId}/upload?folder_id=${encodeURIComponent(folder._id)}`,
      blob: file,
      fileName: draft,
      fields: { name: draft, type: file.type, noOverwrite: 'true' },
      headers: uploadRequestHeaders(),
    })
  } catch {
    throw new PasteImageError('generic')
  }
  const refusal = getUploadRefusal(response.status, {
    getResponseHeader: (header: string) => response.headers.get(header),
  } as unknown as XMLHttpRequest)
  if (refusal) throw new PasteImageError(refusal)
  const data = await response.json().catch(() => null)
  if (!response.ok || !data?.success || !data.entity_id) {
    throw new PasteImageError(
      typeof data?.error === 'string' ? data.error : 'generic'
    )
  }
  const taken = namesIn(folder)
  const most = taken.length + 20
  // each refused name is one more that is taken
  for (let failures = 0; failures < 3 && taken.length < most; ) {
    const name = editedName(oldName, extension, taken)
    try {
      await syncRename(projectId, 'fileRef', data.entity_id, name)
      return name
    } catch (error) {
      if (error instanceof FetchError && error.response?.status === 400) {
        // somebody has this name already
        taken.push(name)
      } else {
        failures++
        await new Promise(resolve => setTimeout(resolve, 700 * failures))
      }
    }
  }
  // the picture is there all the same
  return draft
}
