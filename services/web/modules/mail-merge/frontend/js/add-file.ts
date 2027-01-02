import type { Folder } from '@ol-types/folder'
import { FetchError } from '@/infrastructure/fetch-json'
import { syncRename } from '@/features/file-tree/util/sync-mutation'
import { uploadBlobWithBypass } from '@/shared/utils/upload-transport'
import { uploadRequestHeaders } from '@/shared/utils/upload-refusal'
import { namesIn } from '../../../paste-image/frontend/js/utils/upload-pasted-image'
import { folderAt } from '../../../slides-maker/frontend/js/add-slides'

/** handout.tex, or handout-2.tex and so on when that name is taken */
export function freeName(names: string[], wanted: string) {
  const taken = new Set(names.map(name => name.toLowerCase()))
  const dot = wanted.lastIndexOf('.')
  const base = dot > 0 ? wanted.slice(0, dot) : wanted
  const extension = dot > 0 ? wanted.slice(dot) : ''
  let name = wanted
  for (let n = 2; taken.has(name.toLowerCase()); n++) {
    name = `${base}-${n}${extension}`
  }
  return name
}

export const freeNameAt = (root: Folder, path: string, wanted: string) =>
  freeName(namesIn(folderAt(root, path) ?? undefined), wanted)

/** A name that nobody has, for the moment before the file gets its own */
export const draftName = (wanted: string) => {
  const mark = `-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
  const dot = wanted.lastIndexOf('.')
  return dot > 0
    ? `${wanted.slice(0, dot)}${mark}${wanted.slice(dot)}`
    : `${wanted}${mark}`
}

/**
 * Adds a new file to the folder at `path` ('' or 'paper/') and returns its
 * name. An upload replaces a file of the same name, and somebody else may have
 * made one just now. So the file comes in under a name that nobody has, and is
 * renamed then, which the server refuses for a name that is taken. `draft` is
 * the same when the same file is sent again after a failure.
 */
export async function addFile({
  projectId,
  root,
  path,
  wanted,
  draft,
  code,
}: {
  projectId: string
  root: Folder
  path: string
  wanted: string
  draft: string
  code: string
}) {
  const folder = folderAt(root, path)
  if (!folder) throw new Error(`no folder ${path}`)
  const response = await uploadBlobWithBypass({
    url: `/project/${projectId}/upload?folder_id=${encodeURIComponent(folder._id)}`,
    blob: new Blob([code], { type: 'text/plain' }),
    fileName: draft,
    fields: { name: draft, type: 'text/plain', noOverwrite: 'true' },
    headers: uploadRequestHeaders(),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok || !data?.success || !data.entity_id) {
    throw new Error(`file not added: ${response.status}`)
  }
  const taken = namesIn(folder)
  const most = taken.length + 20
  for (let failures = 0; failures < 3 && taken.length < most; ) {
    const name = freeName(taken, wanted)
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
  // the file is there all the same
  return draft
}
