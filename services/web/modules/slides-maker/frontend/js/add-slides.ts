import type { Folder } from '@ol-types/folder'
import { FetchError } from '@/infrastructure/fetch-json'
import { syncRename } from '@/features/file-tree/util/sync-mutation'
import { uploadBlobWithBypass } from '@/shared/utils/upload-transport'
import { uploadRequestHeaders } from '@/shared/utils/upload-refusal'
import { namesIn } from '../../../paste-image/frontend/js/utils/upload-pasted-image'

export const SLIDES_NAME = 'slides.tex'

/** The folder at a path such as 'paper/', from the root of the project */
export function folderAt(root: Folder, path: string): Folder | null {
  let folder: Folder | undefined = root
  for (const name of path.split('/').filter(Boolean)) {
    folder = folder?.folders.find(inner => inner.name === name)
  }
  return folder ?? null
}

/** slides.tex, or slides-2.tex and so on when that name is taken */
export function freeSlidesName(names: string[]) {
  const taken = new Set(names.map(name => name.toLowerCase()))
  let name = SLIDES_NAME
  for (let n = 2; taken.has(name); n++) {
    name = SLIDES_NAME.replace('.tex', `-${n}.tex`)
  }
  return name
}

/** A name that nobody has, for the moment before the file gets its own */
export const draftName = () =>
  `slides-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}.tex`

/**
 * Adds the slides as a new file beside the main one. An upload replaces a file
 * of the same name, and somebody else may have made slides.tex just now, which
 * this editor may not know yet. So the file comes in under a name that nobody
 * has, and is renamed then, which the server refuses for a name that is taken.
 * `draft` is the same when the same slides are sent again after a failure.
 */
export async function addSlides(
  projectId: string,
  root: Folder,
  path: string,
  code: string,
  draft = draftName()
) {
  const folder = folderAt(root, path)
  if (!folder) throw new Error('no folder for the slides')
  const response = await uploadBlobWithBypass({
    url: `/project/${projectId}/upload?folder_id=${encodeURIComponent(folder._id)}`,
    blob: new Blob([code], { type: 'text/plain' }),
    fileName: draft,
    fields: { name: draft, type: 'text/plain', noOverwrite: 'true' },
    headers: uploadRequestHeaders(),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok || !data?.success || !data.entity_id) {
    throw new Error(`slides not added: ${response.status}`)
  }
  const taken = namesIn(folder)
  for (let failures = 0; failures < 3; ) {
    const name = freeSlidesName(taken)
    try {
      await syncRename(projectId, 'doc', data.entity_id, name)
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
  // the slides are there all the same
  return draft
}
