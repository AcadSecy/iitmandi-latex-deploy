import { lazy, Suspense, useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import { retryImport } from '@/utils/retry-import'
import getMeta from '@/utils/meta'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { isToolOn } from '../../../../editor-toolbox/frontend/js/tool-switch'

const MailMergeModal = lazy(() =>
  retryImport(() => import('./mail-merge-modal'))
)

export const MAIL_MERGE_COMMAND = 'mail-merge'

// Beside the code editor, so that it also opens next to the PDF. It adds a
// file, so it is only there for those who may write.
function MailMerge() {
  const { t } = useTranslation()
  const { write } = usePermissionsContext()
  const [open, setOpen] = useState(false)

  useCommandProvider(() => {
    if (!write) return
    return [
      {
        id: MAIL_MERGE_COMMAND,
        label: t('toolbox_mail_merge'),
        handler: () => setOpen(true),
      },
    ]
  }, [t, write])

  const close = useCallback(() => setOpen(false), [])
  if (!open || !write) return null
  return (
    <DialogGuard
      tool="mail-merge"
      title={t('toolbox_mail_merge')}
      onClose={close}
    >
      <Suspense fallback={null}>
        <MailMergeModal onClose={close} />
      </Suspense>
    </DialogGuard>
  )
}

export default function MailMergeController() {
  const canRead = !getMeta('ol-isRestrictedTokenMember')
  return isToolOn('mail-merge') && canRead ? <MailMerge /> : null
}
