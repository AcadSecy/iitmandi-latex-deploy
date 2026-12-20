import { useCallback, useEffect, useRef } from 'react'
import localStorage from '@/infrastructure/local-storage'
import usePersistedState from '@/shared/hooks/use-persisted-state'
import { useProjectContext } from '@/shared/context/project-context'
import { useUserContext } from '@/shared/context/user-context'
import { useDetachCompileContext as useCompileContext } from '@/shared/context/detach-compile-context'
import { getJSON } from '@/infrastructure/fetch-json'
import { debugConsole } from '@/utils/debugging'
import { useRootDoc } from '@/shared/hooks/use-root-doc'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'

// The chapters of the root that Recompile compiles: the main document, or an
// open file with \documentclass that use-root-doc.ts picks in its place
export function chaptersUrl(projectId: string, rootDocId: string | null) {
  const query = rootDocId ? `?rootDocId=${encodeURIComponent(rootDocId)}` : ''
  return `/project/${projectId}/chapters${query}`
}

// The chapter a user compiles alone, per user and project, in the browser
// rather than in the project. local-compile-context.tsx builds the same key.
const chapterKey = (userId: string | null, projectId: string) =>
  `chapter_compile:${userId}:${projectId}`

export function useChapterChoice(): [string, (chapter: string) => void] {
  const { projectId } = useProjectContext()
  const { id: userId } = useUserContext()
  const key = chapterKey(userId, projectId)
  const [chapter] = usePersistedState<string>(key, '', { listen: true })

  const setChapter = useCallback(
    (value: string) => {
      if (value) {
        localStorage.setItem(key, value)
      } else {
        localStorage.removeItem(key)
      }
      // usePersistedState hears writes from other windows only; the compile
      // context in this window must hear this one too
      window.dispatchEvent(new StorageEvent('storage', { key }))
    },
    [key]
  )

  return [chapter, setChapter]
}

// Keeps the stored choice valid while the project is open.
export function useChapterChoiceCheck() {
  const { projectId } = useProjectContext()
  const getRootDoc = useRootDoc()
  const { currentDocument } = useEditorOpenDocContext()
  const { compiling, error, startCompile } = useCompileContext()
  const [chapter, setChapter] = useChapterChoice()

  // On opening the project, and when the main document or the open file
  // changes, forget a chapter the compiled root does not load; the menu then
  // shows "Whole document". The server compiles everything for it either way.
  // Wait for the open file: until it loads, the root is always the main
  // document, which may not be the one compiled.
  // Opening a file that is not a root keeps the same root: no check then.
  const chapterRef = useRef(chapter)
  chapterRef.current = chapter
  const checkedRoot = useRef<string | null>()
  useEffect(() => {
    if (!chapterRef.current || !currentDocument) return
    const { rootDocId } = getRootDoc()
    if (rootDocId === checkedRoot.current) return
    checkedRoot.current = rootDocId
    getJSON(chaptersUrl(projectId, rootDocId))
      .then(data => {
        if (
          checkedRoot.current === rootDocId &&
          !data.chapters.includes(chapterRef.current)
        ) {
          setChapter('')
        }
      })
      .catch(debugConsole.error)
  }, [projectId, currentDocument, getRootDoc, setChapter])

  // Upstream refuses a compile that starts within a second of the last one
  // ("too-recently-compiled", no PDF), which a quick chapter switch can hit.
  // Try once more a little later, with the choice as it is then.
  const retried = useRef(false)
  useEffect(() => {
    if (compiling) return
    if (error !== 'too-recently-compiled') {
      retried.current = false
      return
    }
    if (retried.current) return
    retried.current = true
    const timer = window.setTimeout(
      () => startCompile({ includeOnly: chapterRef.current }),
      1100
    )
    return () => window.clearTimeout(timer)
  }, [compiling, error, startCompile])
}
