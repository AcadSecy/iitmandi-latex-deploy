import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { isolateHistory } from '@codemirror/commands'
import { language } from '@codemirror/language'
import {
  useCodeMirrorStateContext,
  useCodeMirrorViewContext,
} from '@/features/source-editor/components/codemirror-context'
import { focusAfterDialog } from '@/features/source-editor/utils/focus-after-dialog'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { useEditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useDetachCompileContext } from '@/shared/context/detach-compile-context'
import { useLayoutContext } from '@/shared/context/layout-context'
import { useProjectContext } from '@/shared/context/project-context'
import { retryImport } from '@/utils/retry-import'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { isToolOn } from '../../../../editor-toolbox/frontend/js/tool-switch'
import {
  lineChanges,
  narrowChanges,
} from '../../../../page-setup/frontend/js/preamble'

const PrintSetupDialog = lazy(() =>
  retryImport(() => import('./print-setup-dialog'))
)

// Rendered inside the editor: changes how the open main file is printed
function PrintSetupController() {
  const { t } = useTranslation()
  const view = useCodeMirrorViewContext()
  const state = useCodeMirrorStateContext()
  const { trackedWrite } = usePermissionsContext()
  const { view: layoutView } = useLayoutContext()
  const { projectSnapshot, project } = useProjectContext()
  const { pathInFolder } = useFileTreePathContext()
  const { openDocWithId } = useEditorManagerContext()
  const { startCompile } = useDetachCompileContext()
  const canChange =
    isToolOn('print-setup') &&
    layoutView === 'editor' &&
    state.facet(language)?.name === 'latex' &&
    trackedWrite
  const [open, setOpen] = useState(false)
  const applied = useRef(false)

  useEffect(() => {
    if (!canChange) setOpen(false)
  }, [canChange])

  const show = useCallback(() => {
    applied.current = false
    setOpen(true)
  }, [])

  const close = useCallback(() => {
    setOpen(false)
    if (applied.current) {
      window.setTimeout(() => view.dom.isConnected && view.focus())
    } else {
      focusAfterDialog(view)
    }
  }, [view])

  const rootDocId = project?.rootDocId
  const readFiles = useCallback(async () => {
    await projectSnapshot.refresh()
    return {
      path: (rootDocId && pathInFolder(rootDocId)) || 'main.tex',
      read: (name: string) => projectSnapshot.getDocContents(name),
    }
  }, [pathInFolder, projectSnapshot, rootDocId])

  const openMain = useCallback(() => {
    if (!rootDocId) return
    setOpen(false)
    openDocWithId(rootDocId)
  }, [openDocWithId, rootDocId])

  const apply = useCallback(
    (change: (text: string) => string) => {
      if (view.state.readOnly || !view.dom.isConnected) {
        close()
        return
      }
      const before = view.state.doc.toString()
      const changes = narrowChanges(before, lineChanges(before, change(before)))
      if (changes.length > 0) {
        view.dispatch({
          changes,
          annotations: isolateHistory.of('full'),
          userEvent: 'input.print-setup',
        })
        applied.current = true
        startCompile()
      }
      close()
    },
    [close, startCompile, view]
  )

  useCommandProvider(() => {
    if (!canChange) return
    return [
      {
        id: 'print-setup',
        label: t('print_setup_title'),
        menuLabel: t('print_setup_title'),
        handler: show,
      },
    ]
  }, [canChange, show, t])

  if (!open || !canChange) return null
  return (
    <DialogGuard
      tool="print-setup"
      title={t('print_setup_title')}
      onClose={close}
    >
      <Suspense fallback={null}>
        <PrintSetupDialog
          text={state.doc}
          readFiles={readFiles}
          openMain={rootDocId ? openMain : null}
          onApply={apply}
          onCancel={close}
        />
      </Suspense>
    </DialogGuard>
  )
}

export default PrintSetupController
