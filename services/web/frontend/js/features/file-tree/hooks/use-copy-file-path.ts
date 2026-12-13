import { useCallback } from 'react'
import { useFileTreeData } from '@/shared/context/file-tree-data-context'
import { useProjectContext } from '@/shared/context/project-context'
import { findInTree } from '../util/find-in-tree'
import { isFolderResult } from '@/features/ide-react/types/file-tree'
import { pathInFolder } from '../util/path'
import {
  figureLine,
  graphicsPath,
  isFigureFile,
  writeToClipboard,
} from '../util/copy-path'
import {
  showCopiedToast,
  showCopyBlockedToast,
} from '../components/file-tree-copy-toasts'

// copies the text and says so; when the browser refuses (no clipboard access,
// or a page served without HTTPS) the text is shown for the user to copy
const copyText = async (text: string) => {
  if (await writeToClipboard(text)) {
    showCopiedToast(text)
  } else {
    showCopyBlockedToast(text)
  }
}

/** Copies the path of a file or folder, or a line that includes an image */
export function useCopyFilePath() {
  const { fileTreeData } = useFileTreeData()
  const { project } = useProjectContext()

  const pathOf = useCallback(
    (id: string) => (fileTreeData ? pathInFolder(fileTreeData, id) : null),
    [fileTreeData]
  )

  // an uploaded image that \includegraphics can include
  const isFigure = useCallback(
    (id: string) => {
      const found = fileTreeData ? findInTree(fileTreeData, id) : null
      return found?.type === 'fileRef' && isFigureFile(found.entity.name)
    },
    [fileTreeData]
  )

  const copyPath = useCallback(
    async (id: string) => {
      const path = pathOf(id)
      if (path) {
        await copyText(path)
      }
    },
    [pathOf]
  )

  const copyAsFigure = useCallback(
    async (id: string) => {
      if (!fileTreeData || !isFigure(id)) {
        return
      }
      const found = findInTree(fileTreeData, id)
      const path = pathInFolder(fileTreeData, id)
      if (!found || !path) {
        return
      }
      const parentResult =
        found.parentFolderId === fileTreeData._id
          ? null
          : findInTree(fileTreeData, found.parentFolderId)
      const parent =
        found.parentFolderId === fileTreeData._id
          ? fileTreeData
          : parentResult && isFolderResult(parentResult)
            ? parentResult.entity
            : null
      const siblingNames = parent
        ? [...parent.docs, ...parent.fileRefs, ...parent.folders].map(
            entity => entity.name
          )
        : []
      await copyText(
        figureLine(graphicsPath(path, siblingNames, project?.compiler))
      )
    },
    [fileTreeData, isFigure, project?.compiler]
  )

  return { pathOf, isFigure, copyPath, copyAsFigure }
}
