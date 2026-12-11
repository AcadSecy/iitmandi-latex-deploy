import { Folder } from '../../../../../types/folder'

export const normalizeFilter = (filter: string) => filter.trim().toLowerCase()

const nameMatches = (name: string, filter: string) =>
  name.toLowerCase().includes(filter)

/**
 * The part of a folder that matches a file name filter: the files and docs
 * whose names contain the filter, and the folders that contain one. A folder
 * whose own name matches is kept with everything in it, so that filtering by
 * a folder's name shows its contents. Returns null when nothing matches.
 * The filter is expected to be normalized (trimmed and lower case).
 */
export function filterFolder(folder: Folder, filter: string): Folder | null {
  if (!filter) {
    return folder
  }

  const folders: Folder[] = []
  for (const child of folder.folders) {
    if (nameMatches(child.name, filter)) {
      folders.push(child)
    } else {
      const filtered = filterFolder(child, filter)
      if (filtered) {
        folders.push(filtered)
      }
    }
  }

  const docs = folder.docs.filter(doc => nameMatches(doc.name, filter))
  const fileRefs = folder.fileRefs.filter(file =>
    nameMatches(file.name, filter)
  )

  if (folders.length === 0 && docs.length === 0 && fileRefs.length === 0) {
    return null
  }

  return { ...folder, folders, docs, fileRefs }
}

/** The ids of every doc, file and folder in a folder, the folder included */
export function entityIds(folder: Folder, ids = new Set<string>()) {
  ids.add(folder._id)
  for (const doc of folder.docs) {
    ids.add(doc._id)
  }
  for (const file of folder.fileRefs) {
    ids.add(file._id)
  }
  for (const child of folder.folders) {
    entityIds(child, ids)
  }
  return ids
}
