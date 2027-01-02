import { lazy, Suspense, useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { useEditorViewContext } from '@/features/ide-react/context/editor-view-context'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useLayoutContext } from '@/shared/context/layout-context'
import { retryImport } from '@/utils/retry-import'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { isToolOn } from '../../../../editor-toolbox/frontend/js/tool-switch'

const WritingGuidePanel = lazy(() =>
  retryImport(() => import('./writing-guide-panel'))
)

const TEX = /\.(?:tex|ltx|rnw)$/i

// A panel beside the text, not a dialog: people write while it is open
function WritingGuide() {
  const { t } = useTranslation()
  const { trackedWrite } = usePermissionsContext()
  const { view: layoutView } = useLayoutContext()
  const { view } = useEditorViewContext()
  const { currentDocumentId, currentDocument } = useEditorOpenDocContext()
  const { pathInFolder } = useFileTreePathContext()
  // a new number shows the part at the cursor again
  const [opened, setOpened] = useState(0)
  const canOpen = trackedWrite && layoutView !== 'history'

  useCommandProvider(() => {
    if (!canOpen) return
    return [
      {
        id: 'writing-guide',
        label: t('writing_guide_title'),
        handler: () => setOpened(opened => opened + 1),
      },
    ]
  }, [canOpen, t])

  const close = useCallback(() => {
    setOpened(0)
    if (view?.dom.isConnected) view.focus()
  }, [view])

  if (!opened || !canOpen) return null
  const path = (currentDocumentId && pathInFolder(currentDocumentId)) || ''
  const isReady =
    layoutView === 'editor' &&
    view !== null &&
    !view.state.readOnly &&
    currentDocument?.doc_id === currentDocumentId &&
    TEX.test(path)
  return (
    <DialogGuard
      tool="writing-guide"
      title={t('writing_guide_title')}
      onClose={close}
    >
      <Suspense fallback={null}>
        <WritingGuidePanel
          opened={opened}
          view={isReady ? view : null}
          path={path}
          onClose={close}
        />
      </Suspense>
    </DialogGuard>
  )
}

export default function WritingGuideController() {
  return isToolOn('writing-guide') ? <WritingGuide /> : null
}
