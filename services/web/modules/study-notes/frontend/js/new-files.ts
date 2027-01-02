import type { Folder } from '@ol-types/folder'
import { syncCreateEntity } from '@/features/file-tree/util/sync-mutation'

/**
 * The folder at `path` ('lectures/'), which is made when it is not there. A
 * file with that name is never touched: the server refuses the folder then.
 */
export async function folderFor(
  projectId: string,
  root: Folder,
  path: string
): Promise<Folder> {
  let folder = root
  for (const name of path.split('/').filter(Boolean)) {
    const inner = folder.folders.find(inner => inner.name === name)
    if (inner) {
      folder = inner
      continue
    }
    const { _id } = await syncCreateEntity(projectId, folder._id, {
      endpoint: 'folder',
      name,
    })
    folder = { _id, name, docs: [], folders: [], fileRefs: [] }
  }
  return folder
}
