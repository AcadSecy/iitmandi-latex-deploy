import { useCallback, useEffect, useRef } from 'react'
import { useCodeMirrorViewContext } from '@/features/source-editor/components/codemirror-context'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import { useFileTreeData } from '@/shared/context/file-tree-data-context'
import { useProjectContext } from '@/shared/context/project-context'
import useEventListener from '@/shared/hooks/use-event-listener'
import { debugConsole } from '@/utils/debugging'
import { PASTE_IMAGE_EVENT, PasteImageRequest } from '../extensions/paste-image'
import { pasteImageIntoDocument } from '../utils/paste-image-into-document'
import {
  figuresFolderIn,
  FiguresFolderCache,
} from '../utils/upload-pasted-image'

// Rendered inside the editor: takes on the image pastes the paste-image
// extension offers, when the user may add files to the project.
function PasteImageController() {
  const view = useCodeMirrorViewContext()
  const { projectId } = useProjectContext()
  const { write } = usePermissionsContext()
  const { fileTreeData } = useFileTreeData()
  const folderCache = useRef<FiguresFolderCache>({ pending: null }).current
  const reservedNames = useRef(new Set<string>()).current

  // once the file tree shows the new folder, it is looked up there, so that
  // a folder deleted later is created again
  useEffect(() => {
    if (fileTreeData && figuresFolderIn(fileTreeData)) {
      folderCache.pending = null
    }
  }, [fileTreeData, folderCache])

  const onPaste = useCallback(
    (event: Event) => {
      const request = (event as CustomEvent<PasteImageRequest>).detail
      if (request.handled || request.view !== view) {
        return
      }
      // uploading needs write access, not only the review (tracked) access
      // that can edit the text
      if (!write || !fileTreeData) {
        return
      }
      request.handled = true
      pasteImageIntoDocument({
        view,
        file: request.file,
        projectId,
        rootFolder: fileTreeData,
        folderCache,
        reservedNames,
      }).catch(debugConsole.error)
    },
    [view, write, fileTreeData, projectId, folderCache, reservedNames]
  )

  useEventListener(PASTE_IMAGE_EVENT, onPaste)

  return null
}

export default PasteImageController
