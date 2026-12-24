import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { debounce } from 'lodash'
import { useProjectContext } from '@/shared/context/project-context'
import { useEditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useFileTreeData } from '@/shared/context/file-tree-data-context'
import useEventListener from '@/shared/hooks/use-event-listener'
import '@/utils/abortsignal-polyfill'
import { debugConsole } from '@/utils/debugging'
import {
  buildWholeDocumentOutline,
  WholeDocumentOutlineCache,
  WholeDocumentOutlineItem,
} from '../util/whole-document-outline'

// how long to wait after an edit to the open file before rebuilding
const EDIT_DELAY = 500
// how long to wait at most, as there may be no pause while several people type
const EDIT_MAX_DELAY = 2000

/**
 * The headings of the main document and every file it includes, while
 * `enabled` is true. Other files are read from the project snapshot, which is
 * refreshed when this is switched on, when another file is opened and when
 * files change; the open file is read as it is being edited.
 */
export default function useWholeDocumentOutline(enabled: boolean) {
  const { projectSnapshot, project } = useProjectContext()
  const rootDocId = project?.rootDocId
  const { openDocs } = useEditorManagerContext()
  const { currentDocumentId, currentDocument } = useEditorOpenDocContext()
  const { pathInFolder } = useFileTreePathContext()
  const { fileTreeData } = useFileTreeData()

  const [items, setItems] = useState<WholeDocumentOutlineItem[]>()
  const [snapshotVersion, setSnapshotVersion] = useState(0)
  const [editVersion, setEditVersion] = useState(0)
  const cacheRef = useRef<WholeDocumentOutlineCache>(new Map())

  // bring the snapshot up to date
  useEffect(() => {
    if (!enabled) {
      return
    }

    let cancelled = false

    const refresh = async () => {
      try {
        await openDocs.awaitBufferedOps(AbortSignal.timeout(5000))
        await projectSnapshot.refresh()
      } catch (error) {
        debugConsole.error(error)
      }
      if (!cancelled) {
        setSnapshotVersion(version => version + 1)
      }
    }

    refresh()

    return () => {
      cancelled = true
    }
  }, [enabled, currentDocumentId, fileTreeData, openDocs, projectSnapshot])

  // rebuild shortly after the open file is edited
  const documentEdited = useMemo(
    () =>
      debounce(() => setEditVersion(version => version + 1), EDIT_DELAY, {
        maxWait: EDIT_MAX_DELAY,
      }),
    []
  )
  useEventListener(
    'doc:changed',
    useCallback(() => {
      if (enabled) {
        documentEdited()
      }
    }, [enabled, documentEdited])
  )
  useEffect(() => () => documentEdited.cancel(), [documentEdited])

  useEffect(() => {
    if (!enabled) {
      setItems(undefined)
      cacheRef.current.clear()
      return
    }

    // wait for the first refresh
    if (snapshotVersion === 0) {
      return
    }

    const rootPath = rootDocId ? pathInFolder(rootDocId) : null
    if (!rootPath) {
      setItems([])
      return
    }

    // the open file as it is now, which may be ahead of the snapshot
    const openPath = currentDocument
      ? pathInFolder(currentDocument.doc_id)
      : null

    const snapshot = {
      locateFile: (filePath: string, basePath?: string) =>
        projectSnapshot.locateFile(filePath, basePath),
      getDocContents: (docPath: string) =>
        (docPath === openPath ? currentDocument?.getSnapshot() : null) ??
        projectSnapshot.getDocContents(docPath),
    }

    try {
      setItems(buildWholeDocumentOutline(snapshot, rootPath, cacheRef.current))
    } catch (error) {
      debugConsole.error(error)
      setItems([])
    }
  }, [
    enabled,
    snapshotVersion,
    editVersion,
    rootDocId,
    currentDocument,
    pathInFolder,
    projectSnapshot,
  ])

  return items
}
