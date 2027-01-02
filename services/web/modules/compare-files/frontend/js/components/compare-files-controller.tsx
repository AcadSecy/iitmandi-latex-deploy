import { lazy, Suspense, useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { retryImport } from '@/utils/retry-import'
import getMeta from '@/utils/meta'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { isToolOn } from '../../../../editor-toolbox/frontend/js/tool-switch'

const CompareFilesModal = lazy(() =>
  retryImport(() => import('./compare-files-modal'))
)

export const COMPARE_FILES_COMMAND = 'compare-files'

// Beside the code editor, so that readers have it too, and it also opens next
// to a picture or the PDF. It only reads the project.
function CompareFiles() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)

  useCommandProvider(
    () => [
      {
        id: COMPARE_FILES_COMMAND,
        label: t('toolbox_compare_files'),
        handler: () => setOpen(true),
      },
    ],
    [t]
  )

  const close = useCallback(() => setOpen(false), [])
  if (!open) return null
  return (
    <DialogGuard
      tool="compare-files"
      title={t('toolbox_compare_files')}
      onClose={close}
    >
      <Suspense fallback={null}>
        <CompareFilesModal onClose={close} />
      </Suspense>
    </DialogGuard>
  )
}

export default function CompareFilesController() {
  // visitors with a read-only link may not read the texts of all files
  const canRead = !getMeta('ol-isRestrictedTokenMember')
  return isToolOn('compare-files') && canRead ? <CompareFiles /> : null
}
