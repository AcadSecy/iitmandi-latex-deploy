import { lazy, Suspense, useCallback, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useCommandRegistry } from '@/features/ide-react/context/command-registry-context'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { useEditorViewContext } from '@/features/ide-react/context/editor-view-context'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import { useRailContext } from '@/features/ide-react/context/rail-context'
import { requestPresenterView } from '@/features/pdf-preview/util/presenter-view'
import { useLayoutContext } from '@/shared/context/layout-context'
import getMeta from '@/utils/meta'
import { retryImport } from '@/utils/retry-import'
import DialogGuard from './dialog-guard'
import { useAskAi } from '../../../../ask-ai/frontend/js/use-ask-ai'
import { captureSelection } from '../../../../ask-ai/frontend/js/selection-target'
import { isToolOn } from '../tool-switch'
import { TOOLBOX_TAB } from '../toolbox-tab'

const ToolboxDialog = lazy(() => retryImport(() => import('./toolbox-dialog')))

// Always there, in focus mode too (mainEditorLayoutModals). Offers "Open the toolbox", and gives
// a command to the tools that only have a button of their own.
function ToolboxCommands() {
  const { t } = useTranslation()
  const { registry } = useCommandRegistry()
  const { view: editor } = useEditorViewContext()
  const { write } = usePermissionsContext()
  const { openTab } = useRailContext()
  const { view: layoutView, mobilePane, focusMode } = useLayoutContext()
  const { settings: askAiSettings, ask, modal: askAiDialog } = useAskAi()
  const [showDialog, setShowDialog] = useState(false)
  const afterDialog = useRef<(() => void) | null>(null)

  const on = isToolOn('editor-toolbox')
  const railShows = mobilePane === null && !focusMode

  useCommandProvider(() => {
    if (!on || layoutView === 'history') return
    return [
      {
        id: 'open-toolbox',
        label: t('toolbox_open'),
        menuLabel: t('toolbox_open_menu'),
        handler: () => {
          if (railShows) {
            openTab(TOOLBOX_TAB)
          } else {
            setShowDialog(true)
          }
        },
      },
    ]
  }, [on, layoutView, railShows, openTab, t])

  const texFileOpen = registry.has('insert-inline-math')
  const canWriteByHand =
    on &&
    write &&
    texFileOpen &&
    Boolean(getMeta('ol-ExposedSettings')?.handwritingEnabled)
  useCommandProvider(() => {
    if (!canWriteByHand) return
    return [
      {
        id: 'toolbox-handwriting',
        label: t('handwriting_to_latex'),
        handler: () => {
          // modules/handwriting-input listens for it
          window.dispatchEvent(new CustomEvent('handwriting-input:open'))
        },
      },
    ]
  }, [canWriteByHand, t])

  const askAbout = on && layoutView === 'editor' ? editor : null
  useCommandProvider(() => {
    if (!askAiSettings || !askAbout) return
    return [
      {
        id: 'toolbox-ask-ai',
        label: t('ask_ai'),
        handler: () => {
          const target = captureSelection(askAbout)
          ask(
            target.text,
            write || !askAiSettings.managed ? 'selection' : 'error',
            write ? target : undefined
          )
        },
      },
    ]
  }, [askAbout, askAiSettings, ask, write, t])

  const canPresent = on && registry.has('view-pdf-presentation-mode')
  useCommandProvider(() => {
    if (!canPresent) return
    return [
      {
        id: 'toolbox-presenter-view',
        label: t('presenter_view'),
        handler: requestPresenterView,
      },
    ]
  }, [canPresent, t])

  const close = useCallback(() => setShowDialog(false), [])
  // one dialog at a time: the tool opens when this one has gone
  const onRun = useCallback((run: () => void) => {
    afterDialog.current = run
    setShowDialog(false)
  }, [])
  const onExited = useCallback(() => {
    const run = afterDialog.current
    afterDialog.current = null
    run?.()
  }, [])

  const [dialogUsed, setDialogUsed] = useState(false)
  if (showDialog && !dialogUsed) setDialogUsed(true)
  const closeFailed = useCallback(() => {
    setShowDialog(false)
    setDialogUsed(false)
  }, [])

  return (
    <>
      {dialogUsed && (
        <DialogGuard
          tool="editor-toolbox"
          title={t('toolbox')}
          onClose={closeFailed}
        >
          <Suspense fallback={null}>
            <ToolboxDialog
              show={showDialog}
              onHide={close}
              onRun={onRun}
              onExited={onExited}
            />
          </Suspense>
        </DialogGuard>
      )}
      {askAiDialog}
    </>
  )
}

export default ToolboxCommands
