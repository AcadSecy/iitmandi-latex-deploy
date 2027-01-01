import type { Folder } from '@ol-types/folder'
import {
  namesIn,
  uploadPastedImage,
} from '../../../paste-image/frontend/js/utils/upload-pasted-image'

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
export function freeSlidesName(folder: Folder | null) {
  const taken = new Set(
    namesIn(folder ?? undefined).map(name => name.toLowerCase())
  )
  let name = SLIDES_NAME
  for (let n = 2; taken.has(name); n++) {
    name = SLIDES_NAME.replace('.tex', `-${n}.tex`)
  }
  return name
}

/**
 * Adds the slides as a new file beside the main one, the way the file tree
 * uploads a file. It never takes the name of a file that is there.
 */
export async function addSlides(
  projectId: string,
  root: Folder,
  path: string,
  code: string
) {
  const folder = folderAt(root, path)
  if (!folder) throw new Error('no folder for the slides')
  const name = freeSlidesName(folder)
  await uploadPastedImage(
    projectId,
    folder._id,
    new Blob([code], { type: 'text/plain' }),
    name
  )
  return name
}
