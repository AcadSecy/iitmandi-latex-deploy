import type { Folder } from '@ol-types/folder'
import {
  namesIn,
  uploadPastedImage,
} from '../../../paste-image/frontend/js/utils/upload-pasted-image'

export const SHEET_NAME = 'formula-sheet.tex'

/** formula-sheet.tex, or with a number when the folder has that name already */
export function freeSheetName(folder: Folder) {
  const taken = new Set(namesIn(folder).map(name => name.toLowerCase()))
  let name = SHEET_NAME
  for (let n = 2; taken.has(name); n++) {
    name = SHEET_NAME.replace('.tex', `-${n}.tex`)
  }
  return name
}

/**
 * Adds the sheet as a new file beside the main one, the way the file tree
 * uploads a file. It never takes the name of a file that is there.
 */
export async function addSheetToProject(
  projectId: string,
  rootFolder: Folder,
  code: string
) {
  const name = freeSheetName(rootFolder)
  await uploadPastedImage(
    projectId,
    rootFolder._id,
    new Blob([code], { type: 'text/plain' }),
    name
  )
  return name
}
