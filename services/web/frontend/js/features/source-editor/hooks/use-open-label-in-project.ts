import { useCallback } from 'react'
import { useProjectContext } from '@/shared/context/project-context'
import { useEditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import '@/utils/abortsignal-polyfill'
import { debugConsole } from '@/utils/debugging'
import { findLabelInProject } from '../utils/find-label-in-project'

/**
 * Open the document that defines a label in another file, with the label text
 * selected. Resolves to false when no other document has the label.
 */
export const useOpenLabelInProject = () => {
  const { projectSnapshot } = useProjectContext()
  const { openDocs, openDocWithId } = useEditorManagerContext()
  const { currentDocumentId } = useEditorOpenDocContext()
  const { findEntityByPath, pathInFolder } = useFileTreePathContext()

  return useCallback(
    async (label: string): Promise<boolean> => {
      try {
        // make sure the snapshot has the latest edits to every document
        await openDocs.awaitBufferedOps(AbortSignal.timeout(5000))
        await projectSnapshot.refresh()
      } catch (error) {
        debugConsole.error(error)
      }

      const currentPath = currentDocumentId
        ? pathInFolder(currentDocumentId)
        : null

      const location = findLabelInProject(projectSnapshot, label, currentPath)
      if (!location) {
        return false
      }

      const result = findEntityByPath(location.path)
      if (result?.type !== 'doc') {
        return false
      }

      await openDocWithId(result.entity._id, {
        gotoLine: location.line,
        gotoColumn: location.column,
        selectText: label,
      })

      return true
    },
    [
      currentDocumentId,
      findEntityByPath,
      openDocWithId,
      openDocs,
      pathInFolder,
      projectSnapshot,
    ]
  )
}
