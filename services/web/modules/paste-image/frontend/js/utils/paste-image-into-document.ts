import type { EditorView } from '@codemirror/view'
import type { Folder } from '@ol-types/folder'
import { debugConsole } from '@/utils/debugging'
import {
  holdPastePosition,
  insertPastedFigure,
  releasePastePosition,
} from '../extensions/paste-image'
import {
  dismissPasteImageToast,
  FAILED_TOAST,
  NOT_INSERTED_TOAST,
  showPasteImageToast,
  UPLOADING_TOAST,
} from '../components/paste-image-toasts'
import {
  FIGURES_FOLDER,
  PASTED_IMAGE_EXTENSIONS,
  pastedImageName,
} from './pasted-image'
import {
  checkUploadSize,
  ensureFiguresFolder,
  figuresFolderIn,
  FiguresFolderCache,
  namesIn,
  PasteImageError,
  uploadPastedImage,
} from './upload-pasted-image'

export type PastedImageContext = {
  view: EditorView
  file: File
  projectId: string
  // the file tree when the image was pasted
  rootFolder: Folder
  folderCache: FiguresFolderCache
  // names given to images pasted earlier, which the file tree may not show yet
  reservedNames: Set<string>
}

export type PastedImageResult = 'inserted' | 'uploaded' | 'failed'

/**
 * Uploads a pasted image to `figures/pasted-YYYYMMDD-HHMMSS.<ext>`, then
 * inserts a figure that shows it where it was pasted. A toast shows the
 * upload while it runs, and why it failed if it did.
 */
export async function pasteImageIntoDocument({
  view,
  file,
  projectId,
  rootFolder,
  folderCache,
  reservedNames,
}: PastedImageContext): Promise<PastedImageResult> {
  // synchronous, so that the position is the one pasted at
  const id = holdPastePosition(view)

  const extension = PASTED_IMAGE_EXTENSIONS.get(file.type) ?? 'png'
  const name = pastedImageName(new Date(), extension, [
    ...namesIn(figuresFolderIn(rootFolder)),
    ...reservedNames,
  ])
  reservedNames.add(name)

  const toast = `paste-image-${id}`
  try {
    checkUploadSize(file)
    showPasteImageToast(UPLOADING_TOAST, { handle: toast })
    const folderId = await ensureFiguresFolder(
      projectId,
      rootFolder,
      folderCache
    )
    await uploadPastedImage(projectId, folderId, file, name)
  } catch (error) {
    reservedNames.delete(name)
    dismissPasteImageToast(toast)
    releasePastePosition(view, id)
    if (!(error instanceof PasteImageError)) {
      debugConsole.error(error)
    }
    showPasteImageToast(FAILED_TOAST, {
      error: error instanceof PasteImageError ? error.code : 'generic',
      message:
        error instanceof PasteImageError ? error.serverMessage : undefined,
    })
    return 'failed'
  }

  dismissPasteImageToast(toast)
  if (insertPastedFigure(view, id, name)) {
    return 'inserted'
  }
  showPasteImageToast(NOT_INSERTED_TOAST, {
    path: `${FIGURES_FOLDER}/${name}`,
  })
  return 'uploaded'
}
