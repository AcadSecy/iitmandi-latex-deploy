import { lazy, Suspense, useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import { retryImport } from '@/utils/retry-import'
import getMeta from '@/utils/meta'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { isToolOn } from '../../../../editor-toolbox/frontend/js/tool-switch'

const NotebookImportModal = lazy(() =>
  retryImport(() => import('./notebook-import-modal'))
)

export const NOTEBOOK_IMPORT_COMMAND = 'notebook-import'

// Beside the code editor, so that it also opens next to a picture or the PDF.
// It adds files, so it is only there for those who may write.
function NotebookImport() {
  const { t } = useTranslation()
  const { write } = usePermissionsContext()
  const [open, setOpen] = useState(false)

  useCommandProvider(() => {
    if (!write) return
    return [
      {
        id: NOTEBOOK_IMPORT_COMMAND,
        label: t('toolbox_notebook_import'),
        handler: () => setOpen(true),
      },
    ]
  }, [t, write])

  const close = useCallback(() => setOpen(false), [])
  if (!open || !write) return null
  return (
    <DialogGuard
      tool="notebook-import"
      title={t('toolbox_notebook_import')}
      onClose={close}
    >
      <Suspense fallback={null}>
        <NotebookImportModal onClose={close} />
      </Suspense>
    </DialogGuard>
  )
}

export default function NotebookImportController() {
  const canRead = !getMeta('ol-isRestrictedTokenMember')
  return isToolOn('notebook-import') && canRead ? <NotebookImport /> : null
}
