import { lazy, Suspense, useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { useEditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useDetachCompileContext } from '@/shared/context/detach-compile-context'
import { useProjectContext } from '@/shared/context/project-context'
import { retryImport } from '@/utils/retry-import'
import getMeta from '@/utils/meta'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { isToolOn } from '../../../../editor-toolbox/frontend/js/tool-switch'
import type { Place } from '../../../../project-map/frontend/js/read-document'
import type { CompileInput } from '../compile-facts'

export const SUBMIT_CHECK_COMMAND = 'submit-check'

const SubmitCheckModal = lazy(() =>
  retryImport(() => import('./submit-check-modal'))
)
const BackButton = lazy(() => retryImport(() => import('./back-button')))

// Outside the code editor, so that it also opens for readers and beside the
// PDF. It only reads the project.
function SubmitCheck() {
  const { t } = useTranslation()
  const { projectId, projectSnapshot, project } = useProjectContext()
  const { pathInFolder, findEntityByPath } = useFileTreePathContext()
  const { openDocWithId, openFileWithId, openDocs } = useEditorManagerContext()
  const {
    compiling,
    error,
    lastCompileOptions,
    logEntries,
    pdfFile,
    rawLog,
    startCompile,
    stoppedOnFirstError,
    uncompiled,
  } = useDetachCompileContext()
  const [open, setOpen] = useState(false)
  // how many things are left, while a place from the list is open
  const [left, setLeft] = useState<number | null>(null)

  const show = useCallback(() => {
    setLeft(null)
    setOpen(true)
  }, [])
  const close = useCallback(() => setOpen(false), [])

  const rootDocId = project?.rootDocId
  const load = useCallback(
    async (signal: AbortSignal) => {
      const [{ pauser, readProjectFiles }, { readReport }] = await Promise.all([
        import('../../../../project-map/frontend/js/project-files'),
        import('../read-report'),
      ])
      // What was typed a moment ago counts too
      await openDocs.awaitBufferedOps(AbortSignal.timeout(5000)).catch(() => {})
      const files = await readProjectFiles(projectSnapshot)
      const allPaths = new Set([
        ...projectSnapshot.getDocPaths(),
        ...projectSnapshot.getBinaryFilePathsWithHash().map(({ path }) => path),
      ])
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
      const root = rootDocId ? pathInFolder(rootDocId) : null
      return await readReport(files, allPaths, root, pauser(), signal)
    },
    [openDocs, pathInFolder, projectSnapshot, rootDocId]
  )

  const openPlace = useCallback(
    (place: Place, count: number) => {
      const found = findEntityByPath(place.path)
      if (!found || found.type === 'folder') return
      setOpen(false)
      setLeft(count)
      if (found.type === 'doc') {
        openDocWithId(found.entity._id, { gotoLine: place.line, gotoColumn: 0 })
      } else {
        openFileWithId(found.entity._id)
      }
    },
    [findEntityByPath, openDocWithId, openFileWithId]
  )

  const exists = useCallback(
    (path: string) => findEntityByPath(path)?.type === 'doc',
    [findEntityByPath]
  )

  useCommandProvider(
    () => [
      { id: SUBMIT_CHECK_COMMAND, label: t('submit_check'), handler: show },
    ],
    [show, t]
  )

  if (open) {
    const compile: Omit<CompileInput, 'rootPath'> = {
      compiling,
      hasPdf: Boolean(pdfFile),
      isPartial: Boolean(pdfFile?.partial),
      uncompiled,
      error,
      stoppedOnFirstError,
      includeOnly: lastCompileOptions?.includeOnly,
      draft: lastCompileOptions?.draft,
      rawLog,
      logEntries,
      exists,
    }
    return (
      <DialogGuard
        tool="submit-check"
        title={t('submit_check')}
        onClose={close}
      >
        <Suspense fallback={null}>
          <SubmitCheckModal
            projectId={projectId}
            load={load}
            compile={compile}
            compiledPath={lastCompileOptions?.rootResourcePath}
            onCompile={startCompile}
            openPlace={openPlace}
            onClose={close}
          />
        </Suspense>
      </DialogGuard>
    )
  }
  if (left != null) {
    return (
      <Suspense fallback={null}>
        <BackButton count={left} onBack={show} onHide={() => setLeft(null)} />
      </Suspense>
    )
  }
  return null
}

export default function SubmitCheckController() {
  // Visitors with a read-only link may not read the project's history, which
  // the texts of all files come from (as in the word count)
  const canRead = !getMeta('ol-isRestrictedTokenMember')
  return isToolOn('submit-check') && canRead ? <SubmitCheck /> : null
}
