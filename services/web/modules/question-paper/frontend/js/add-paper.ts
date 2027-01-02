import type { Folder } from '@ol-types/folder'
import { FetchError } from '@/infrastructure/fetch-json'
import { syncRename } from '@/features/file-tree/util/sync-mutation'
import { uploadBlobWithBypass } from '@/shared/utils/upload-transport'
import { uploadRequestHeaders } from '@/shared/utils/upload-refusal'
import { namesIn } from '../../../paste-image/frontend/js/utils/upload-pasted-image'
import { folderAt } from '../../../slides-maker/frontend/js/add-slides'

const NAME = 'question-paper'

/** question-paper.tex, or question-paper-2.tex when that name is taken */
export function freeName(names: string[]) {
  const taken = new Set(names.map(name => name.toLowerCase()))
  let name = `${NAME}.tex`
  for (let n = 2; taken.has(name); n++) name = `${NAME}-${n}.tex`
  return name
}

export const draftName = () =>
  `${NAME}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}.tex`

/**
 * Adds the paper as a new file. An upload replaces a file of the same name,
 * so it comes in under a name that nobody has, and is renamed then, which the
 * server refuses for a name that is taken.
 */
export async function addPaper(
  projectId: string,
  root: Folder,
  path: string,
  code: string,
  draft: string
) {
  const folder = folderAt(root, path)
  if (!folder) throw new Error('no folder for the paper')
  const response = await uploadBlobWithBypass({
    url: `/project/${projectId}/upload?folder_id=${encodeURIComponent(folder._id)}`,
    blob: new Blob([code], { type: 'text/plain' }),
    fileName: draft,
    fields: { name: draft, type: 'text/plain', noOverwrite: 'true' },
    headers: uploadRequestHeaders(),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok || !data?.success || !data.entity_id) {
    throw new Error(`paper not added: ${response.status}`)
  }
  const taken = namesIn(folder)
  const most = taken.length + 20
  for (let failures = 0; failures < 3 && taken.length < most; ) {
    const name = freeName(taken)
    try {
      await syncRename(projectId, 'doc', data.entity_id, name)
      return name
    } catch (error) {
      if (error instanceof FetchError && error.response?.status === 400) {
        taken.push(name)
      } else {
        failures++
        await new Promise(resolve => setTimeout(resolve, 700 * failures))
      }
    }
  }
  // the paper is there all the same
  return draft
}
