import { lazy, Suspense, useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import { retryImport } from '@/utils/retry-import'
import getMeta from '@/utils/meta'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { isToolOn } from '../../../../editor-toolbox/frontend/js/tool-switch'

const StudyNotesModal = lazy(() =>
  retryImport(
    () =>
      import(/* webpackChunkName: "study-notes-modal" */ './study-notes-modal')
  )
)

export const STUDY_NOTES_COMMAND = 'study-notes'

// Beside the code editor, so that it also opens next to the PDF. All its parts
// add files, so it is only there for those who may write.
function StudyNotes() {
  const { t } = useTranslation()
  const { write } = usePermissionsContext()
  const [open, setOpen] = useState(false)

  useCommandProvider(() => {
    if (!write) return
    return [
      {
        id: STUDY_NOTES_COMMAND,
        label: t('toolbox_study_notes'),
        handler: () => setOpen(true),
      },
    ]
  }, [t, write])

  const close = useCallback(() => setOpen(false), [])
  if (!open || !write) return null
  return (
    <DialogGuard
      tool="study-notes"
      title={t('toolbox_study_notes')}
      onClose={close}
    >
      <Suspense fallback={null}>
        <StudyNotesModal onClose={close} />
      </Suspense>
    </DialogGuard>
  )
}

export default function StudyNotesController() {
  const canRead = !getMeta('ol-isRestrictedTokenMember')
  return isToolOn('study-notes') && canRead ? <StudyNotes /> : null
}
