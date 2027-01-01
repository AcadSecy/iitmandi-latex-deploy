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
import type { Watched } from '../apply'
import type { Formula } from '../find-formulas'
import type { Result } from '../tidy'

const EquationToolsModal = lazy(() =>
  retryImport(() => import('./equation-tools-modal'))
)
// loaded with the dialog, so that the editor does not start later
const loadLogic = () =>
  Promise.all([
    import('../find-formulas'),
    import('../apply'),
    import('../worth-tidying'),
    import('../../../../equation-picture/frontend/js/formula-source'),
  ])
type Logic = Awaited<ReturnType<typeof loadLogic>>

type Open = {
  /** Counts the times that the formulas were read */
  number: number
  formulas: Formula[]
  watched: Watched | null
  /** Whether the whole file was looked through */
  wholeFile: boolean
  doc: string
  definitions: string
  main: string | null
  hasPreamble: boolean
  failed: boolean
}

// Rendered inside the editor: works on the formula at the cursor or on those
// that are selected
function EquationToolsController() {
  const { t } = useTranslation()
  const view = useCodeMirrorViewContext()
  const state = useCodeMirrorStateContext()
  const { trackedWrite } = usePermissionsContext()
  const { view: layoutView } = useLayoutContext()
  const { projectSnapshot, project } = useProjectContext()
  const { pathInFolder } = useFileTreePathContext()
  const isTeXFile = state.facet(language)?.name === 'latex'
  const canChange =
    isToolOn('equation-tools') &&
    layoutView === 'editor' &&
    isTeXFile &&
    trackedWrite

  const [open, setOpen] = useState<Open | null>(null)
  const [loadError, setLoadError] = useState<unknown>(null)
  const logic = useRef<Logic | null>(null)
  // counts openings, so that what was loaded for an earlier one is dropped
  const opening = useRef(0)
  const readings = useRef(0)

  const close = useCallback(() => {
    opening.current++
    logic.current?.[1].watch(view, [])
    setOpen(null)
    setLoadError(null)
    focusAfterDialog(view)
  }, [view])

  useEffect(() => {
    if (canChange) return
    opening.current++
    setOpen(null)
  }, [canChange])

  const look = useCallback(
    (wholeFile: boolean) => {
      const [find, { watch }, { isWorthTidying }, source] = logic.current!
      const formulas = wholeFile
        ? find.formulasBetween(
            view.state,
            0,
            view.state.doc.length,
            isWorthTidying
          )
        : find.findFormulas(view.state)
      const doc = view.state.doc.toString()
      return {
        number: ++readings.current,
        formulas,
        watched: watch(view, formulas),
        wholeFile,
        doc,
        definitions: source.projectDefinitions(view.state),
        hasPreamble: hasPreamble(doc),
        failed: false,
      }
    },
    [view]
  )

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
    const seen = look(false)
    setOpen({ ...seen, main: seen.hasPreamble ? seen.doc : null })
    const path = !seen.hasPreamble && rootDocId && pathInFolder(rootDocId)
    if (!path) return
    // the size of the page is in the main file
    try {
      await projectSnapshot.refresh()
      const main = projectSnapshot.getDocContents(path)
      if (number === opening.current && main && hasPreamble(main)) {
        setOpen(open => open && { ...open, main })
      }
    } catch (error) {
      debugConsole.error(error)
    }
  }, [look, pathInFolder, projectSnapshot, rootDocId])

  const again = useCallback(
    (wholeFile: boolean) =>
      setOpen(
        open =>
          open && {
            ...look(wholeFile),
            main: open.hasPreamble ? view.state.doc.toString() : open.main,
          }
      ),
    [look, view]
  )

  const watched = open?.watched
  const apply = useCallback(
    (results: { formula: Formula; result: Result }[]) => {
      if (watched && logic.current?.[1].applyResults(view, watched, results)) {
        close()
      } else {
        setOpen(open => open && { ...open, failed: true })
      }
    },
    [close, view, watched]
  )

  useCommandProvider(() => {
    if (!canChange) return
    return [
      {
        id: 'tidy-equation',
        label: t('toolbox_equation_tools'),
        handler: () => show(),
      },
    ]
  }, [canChange, show, t])

  if (!canChange || (!open && !loadError)) return null
  return (
    <DialogGuard
      tool="equation-tools"
      title={t('toolbox_equation_tools')}
      onClose={close}
    >
      {loadError ? <Failed error={loadError} /> : null}
      {open && (
        <Suspense fallback={null}>
          <EquationToolsModal
            {...open}
            onAgain={() => again(open.wholeFile)}
            onWholeFile={() => again(true)}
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

export default EquationToolsController
