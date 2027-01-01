import { useCallback, useState } from 'react'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { useEditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useProjectContext } from '@/shared/context/project-context'
import { isMainFile } from '@/features/pdf-preview/util/editor-files'
import { retryImport } from '@/utils/retry-import'
import type { Place } from '../../../project-map/frontend/js/read-document'

export type Loaded = { files: Map<string, string>; root: string | null }

/**
 * A window about the whole project: its command, whether it is open, the texts
 * of the project, and the way to a place in it and back.
 */
export function useProjectReader(command: string, label: string) {
  const { projectSnapshot, project } = useProjectContext()
  const { pathInFolder, findEntityByPath } = useFileTreePathContext()
  const { openDocWithId, openFileWithId, openDocs } = useEditorManagerContext()
  const { currentDocument } = useEditorOpenDocContext()
  const [open, setOpen] = useState(false)
  // while a place from the window is shown in the editor
  const [isAway, setIsAway] = useState(false)

  const show = useCallback(() => {
    setIsAway(false)
    setOpen(true)
  }, [])
  const close = useCallback(() => setOpen(false), [])
  const stay = useCallback(() => setIsAway(false), [])

  const rootDocId = project?.rootDocId
  const load = useCallback(async (): Promise<Loaded> => {
    const { readProjectFiles } = await retryImport(
      () => import('../../../project-map/frontend/js/project-files')
    )
    // what was typed a moment ago counts too
    await openDocs.awaitBufferedOps(AbortSignal.timeout(5000)).catch(() => {})
    const files = await readProjectFiles(projectSnapshot)
    // the open file as the editor has it, when it is a document of its own
    const mainId = isMainFile(currentDocument?.getSnapshot())
      ? currentDocument!.doc_id
      : rootDocId
    return { files, root: mainId ? pathInFolder(mainId) : null }
  }, [currentDocument, openDocs, pathInFolder, projectSnapshot, rootDocId])

  const openPlace = useCallback(
    (place: Place) => {
      const found = findEntityByPath(place.path)
      if (!found || found.type === 'folder') return
      setOpen(false)
      setIsAway(true)
      if (found.type === 'doc') {
        openDocWithId(found.entity._id, { gotoLine: place.line, gotoColumn: 0 })
      } else {
        openFileWithId(found.entity._id)
      }
    },
    [findEntityByPath, openDocWithId, openFileWithId]
  )

  useCommandProvider(
    () => [{ id: command, label, handler: show }],
    [command, label, show]
  )

  return { open, show, close, isAway, stay, load, openPlace }
}
