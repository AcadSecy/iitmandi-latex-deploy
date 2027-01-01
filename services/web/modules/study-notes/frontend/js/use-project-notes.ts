import { useCallback, useEffect, useRef, useState } from 'react'
import { useEditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { useProjectContext } from '@/shared/context/project-context'
import { useRootDoc } from '@/shared/hooks/use-root-doc'
import { debugConsole } from '@/utils/debugging'
import { readSnapshot } from '../../../revision-cards/frontend/js/use-notes'
import { isBlanksCopy } from '../../../revision-cards/frontend/js/notes-reader'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { isCribSheet } from './crib'
import type { Files } from './lecture'

export type ProjectNotes =
  | { status: 'loading' | 'failed' }
  | { status: 'ready'; files: Files; main: string | null }

/** The LaTeX files of the project as they are when the dialog opens */
export function useProjectNotes(): [ProjectNotes, () => void] {
  const { projectSnapshot, project } = useProjectContext()
  const { pathInFolder } = useFileTreePathContext()
  const { openDocs } = useEditorManagerContext()
  const getRootDoc = useRootDoc()
  const [notes, setNotes] = useState<ProjectNotes>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const inputs = useRef({
    projectSnapshot,
    openDocs,
    getRootDoc,
    pathInFolder,
    rootDocId: project?.rootDocId,
  })

  useEffect(() => {
    let gone = false
    const { projectSnapshot, openDocs, getRootDoc, pathInFolder, rootDocId } =
      inputs.current
    setNotes({ status: 'loading' })
    const read = async () => {
      // what was typed just now belongs to the notes too
      await openDocs
        .awaitBufferedOps(AbortSignal.timeout(5000))
        .catch(debugConsole.warn)
      const files = await readSnapshot(projectSnapshot)
      const { rootResourcePath } = getRootDoc()
      // What this tool made is not the notes, also when it is the open file
      const made = [...files].filter(
        ([, text]) => isBlanksCopy(text) || isCribSheet(text)
      )
      for (const [path] of made) files.delete(path)
      const main = [
        rootResourcePath,
        rootDocId ? pathInFolder(rootDocId) : null,
      ].find(path => path && files.has(path))
      return { files, main: main ?? null }
    }
    read().then(
      result => !gone && setNotes({ status: 'ready', ...result }),
      error => {
        debugConsole.error(error)
        if (!gone) setNotes({ status: 'failed' })
      }
    )
    return () => {
      gone = true
    }
  }, [attempt])

  const again = useCallback(() => setAttempt(attempt => attempt + 1), [])
  return [notes, again]
}
