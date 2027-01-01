import { useCallback, useEffect, useRef, useState } from 'react'
import pLimit from 'p-limit'
import type { Folder } from '@ol-types/folder'
import { FetchError } from '@/infrastructure/fetch-json'
import { useFileTreeData } from '@/shared/context/file-tree-data-context'
import { useProjectContext } from '@/shared/context/project-context'
import { useRootDoc } from '@/shared/hooks/use-root-doc'
import type { ProjectSnapshot } from '@/infrastructure/project-snapshot'
import { debugConsole } from '@/utils/debugging'
import { Notes, readProject } from './cards'

const LATEX_FILE = /\.(?:tex|ltx|latex|rnw|rtex|lhs|sty|cls|def)$/i

export type NotesState =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; notes: Notes }

type Files = Map<string, string>

export async function readSnapshot(snapshot: ProjectSnapshot): Promise<Files> {
  await snapshot.refresh()
  return new Map(
    snapshot
      .getDocPaths()
      .filter(path => LATEX_FILE.test(path))
      .map((path): [string, string] => [
        path,
        snapshot.getDocContents(path) ?? '',
      ])
  )
}

function docsIn(folder: Folder, path = ''): { id: string; path: string }[] {
  return [
    ...folder.docs.map(doc => ({ id: doc._id, path: path + doc.name })),
    ...folder.folders.flatMap(inner => docsIn(inner, `${path}${inner.name}/`)),
  ]
}

/** Reads the files one by one, as the download button of the editor does */
export async function downloadLatexFiles(
  projectId: string,
  rootFolder: Folder
): Promise<Files> {
  const limit = pLimit(5)
  const docs = docsIn(rootFolder).filter(({ path }) => LATEX_FILE.test(path))
  return new Map(
    await Promise.all(
      docs.map(({ id, path }) =>
        limit(async (): Promise<[string, string]> => {
          const response = await fetch(
            `/Project/${projectId}/doc/${id}/download`
          )
          if (!response.ok) throw new Error(`${path}: ${response.status}`)
          return [path, await response.text()]
        })
      )
    )
  )
}

export async function readLatexFiles(
  snapshot: ProjectSnapshot,
  projectId: string,
  rootFolder: Folder
) {
  try {
    return await readSnapshot(snapshot)
  } catch (error) {
    // The snapshot comes from the history, which people who opened a link to
    // read have no access to. They may read every file by itself.
    if (error instanceof FetchError && error.response?.status === 403) {
      return await downloadLatexFiles(projectId, rootFolder)
    }
    throw error
  }
}

/** The project's notes as they are now, read when the dialog opens */
export function useNotes(): [NotesState, () => void] {
  const { projectId, projectSnapshot } = useProjectContext()
  const { fileTreeData } = useFileTreeData()
  const fileTreeRef = useRef(fileTreeData)
  fileTreeRef.current = fileTreeData
  const getRootDoc = useRootDoc()
  const getRootDocRef = useRef(getRootDoc)
  getRootDocRef.current = getRootDoc
  const [state, setState] = useState<NotesState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let gone = false
    setState({ status: 'loading' })
    readLatexFiles(projectSnapshot, projectId, fileTreeRef.current)
      .then(files => {
        if (gone) return
        const { rootResourcePath } = getRootDocRef.current()
        setState({
          status: 'ready',
          notes: readProject(files, rootResourcePath),
        })
      })
      .catch(error => {
        debugConsole.error(error)
        if (!gone) setState({ status: 'failed' })
      })
    return () => {
      gone = true
    }
  }, [projectId, projectSnapshot, attempt])

  const reload = useCallback(() => setAttempt(attempt => attempt + 1), [])
  return [state, reload]
}
