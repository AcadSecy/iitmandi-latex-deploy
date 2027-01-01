import { lazy, Suspense, useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { retryImport } from '@/utils/retry-import'
import getMeta from '@/utils/meta'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { isToolOn } from '../../../../editor-toolbox/frontend/js/tool-switch'

const WritingHintsModal = lazy(() =>
  retryImport(
    () =>
      import(
        /* webpackChunkName: "writing-hints-modal" */ './writing-hints-modal'
      )
  )
)

export const WRITING_HINTS_COMMAND = 'writing-hints'

// Beside the code editor, so that readers can see the hints too. They only
// have no buttons to change the text.
function WritingHints() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)

  useCommandProvider(
    () => [
      {
        id: WRITING_HINTS_COMMAND,
        label: t('writing_hints'),
        handler: () => setOpen(true),
      },
    ],
    [t]
  )

  const close = useCallback(() => setOpen(false), [])
  if (!open) return null
  return (
    <DialogGuard
      tool="writing-hints"
      title={t('writing_hints')}
      onClose={close}
    >
      <Suspense fallback={null}>
        <WritingHintsModal onClose={close} />
      </Suspense>
    </DialogGuard>
  )
}

export default function WritingHintsController() {
  const canRead = !getMeta('ol-isRestrictedTokenMember')
  return isToolOn('writing-hints') && canRead ? <WritingHints /> : null
}
