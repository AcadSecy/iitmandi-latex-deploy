import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { language } from '@codemirror/language'
import {
  useCodeMirrorStateContext,
  useCodeMirrorViewContext,
} from '@/features/source-editor/components/codemirror-context'
import { focusAfterDialog } from '@/features/source-editor/utils/focus-after-dialog'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useLayoutContext } from '@/shared/context/layout-context'
import { useProjectContext } from '@/shared/context/project-context'
import { debugConsole } from '@/utils/debugging'
import { retryImport } from '@/utils/retry-import'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { isToolOn } from '../../../../editor-toolbox/frontend/js/tool-switch'
import { hasPreamble } from '../../../../insert-plot/frontend/js/block-insertion'
import type { TableInFile } from '../../../../table-fit/frontend/js/table-target'
import type { FoundTable, LooksTarget } from '../find-table'
import type { Result } from '../looks'

const TableLooksModal = lazy(() =>
  retryImport(() => import('./table-looks-modal'))
)
// loaded with the dialog, so that the editor does not start later
const loadLogic = () =>
  Promise.all([
    import('../find-table'),
    import('../apply'),
    import('../../../../table-fit/frontend/js/table-target'),
  ])
type Logic = Awaited<ReturnType<typeof loadLogic>>

type Open = {
  found: FoundTable
  tables: TableInFile[]
  main: string | null
  hasPreamble: boolean
  failed: boolean
}

// Rendered inside the editor: works on the table at the cursor
function TableLooksController() {
  const { t } = useTranslation()
  const view = useCodeMirrorViewContext()
  const state = useCodeMirrorStateContext()
  const { trackedWrite } = usePermissionsContext()
  const { view: layoutView } = useLayoutContext()
  const { projectSnapshot, project } = useProjectContext()
  const { pathInFolder } = useFileTreePathContext()
  const isTeXFile = state.facet(language)?.name === 'latex'
  const canChange =
    isToolOn('table-looks') &&
    layoutView === 'editor' &&
    isTeXFile &&
    trackedWrite

  const [open, setOpen] = useState<Open | null>(null)
  const [loadError, setLoadError] = useState<unknown>(null)
  const logic = useRef<Logic | null>(null)
  // counts openings, so that what was loaded for an earlier one is dropped
  const opening = useRef(0)

  const close = useCallback(() => {
    opening.current++
    logic.current?.[1].followTable(view, null)
    setOpen(null)
    setLoadError(null)
    focusAfterDialog(view)
  }, [view])

  useEffect(() => {
    if (canChange) return
    opening.current++
    setOpen(null)
  }, [canChange])

  const look = useCallback(() => {
    if (!logic.current) return null
    const [{ findLooksTable }, { followTable }, { tablesOf }] = logic.current
    const found = findLooksTable(view.state)
    followTable(view, found.kind === 'table' ? found.target : null)
    return { found, tables: tablesOf(view.state) }
  }, [view])

  const rootDocId = project?.rootDocId
  const show = useCallback(async () => {
    const number = ++opening.current
    try {
      logic.current ??= await loadLogic()
    } catch (error) {
      debugConsole.error(error)
      if (number === opening.current) setLoadError(error)
      return
    }
    if (number !== opening.current) return
    const seen = look()
    if (!seen) return
    const text = view.state.doc.toString()
    const isMain = hasPreamble(text)
    setOpen({
      ...seen,
      main: isMain ? text : null,
      hasPreamble: isMain,
      failed: false,
    })
    const path = !isMain && rootDocId && pathInFolder(rootDocId)
    if (!path) return
    // what is loaded already stands in the main file
    try {
      await projectSnapshot.refresh()
      const main = projectSnapshot.getDocContents(path)
      if (number === opening.current && main && hasPreamble(main)) {
        setOpen(open => open && { ...open, main })
      }
    } catch (error) {
      debugConsole.error(error)
    }
  }, [look, pathInFolder, projectSnapshot, rootDocId, view])

  // the cursor stays in the table while others type
  const again = useCallback(() => {
    const seen = look()
    if (seen) setOpen(open => open && { ...open, ...seen, failed: false })
  }, [look])

  const select = useCallback(
    (at: number) => {
      const anchor = Math.min(at, view.state.doc.length)
      view.dispatch({ selection: { anchor }, scrollIntoView: true })
      again()
    },
    [again, view]
  )

  const apply = useCallback(
    (target: LooksTarget, result: Result) => {
      if (logic.current?.[1].applyResult(view, target, result)) {
        close()
      } else {
        setOpen(open => open && { ...open, failed: true })
      }
    },
    [close, view]
  )

  useCommandProvider(() => {
    if (!canChange) return
    return [
      {
        id: 'table-looks',
        label: t('toolbox_table_looks'),
        handler: () => show(),
      },
    ]
  }, [canChange, show, t])

  if (!canChange || (!open && !loadError)) return null
  return (
    <DialogGuard
      tool="table-looks"
      title={t('toolbox_table_looks')}
      onClose={close}
    >
      {loadError ? <Failed error={loadError} /> : null}
      {open && (
        <Suspense fallback={null}>
          <TableLooksModal
            {...open}
            onSelect={select}
            onAgain={again}
            onApply={apply}
            onCancel={close}
          />
        </Suspense>
      )}
    </DialogGuard>
  )
}

/** Lets the guard around the dialog say that it could not be loaded */
function Failed({ error }: { error: unknown }): null {
  throw error
}

export default TableLooksController
