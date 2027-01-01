import { lazy, Suspense, useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import { retryImport } from '@/utils/retry-import'
import getMeta from '@/utils/meta'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { isToolOn } from '../../../../editor-toolbox/frontend/js/tool-switch'

const SlidesMakerModal = lazy(() =>
  retryImport(
    () =>
      import(
        /* webpackChunkName: "slides-maker-modal" */ './slides-maker-modal'
      )
  )
)

export const SLIDES_MAKER_COMMAND = 'slides-from-report'

// Beside the code editor, so that it also opens next to a picture or the PDF.
// It adds a file, so it is only there for those who may write.
function SlidesMaker() {
  const { t } = useTranslation()
  const { write } = usePermissionsContext()
  const [open, setOpen] = useState(false)

  useCommandProvider(() => {
    if (!write) return
    return [
      {
        id: SLIDES_MAKER_COMMAND,
        label: t('slides_maker'),
        handler: () => setOpen(true),
      },
    ]
  }, [t, write])

  const close = useCallback(() => setOpen(false), [])
  if (!open || !write) return null
  return (
    <DialogGuard tool="slides-maker" title={t('slides_maker')} onClose={close}>
      <Suspense fallback={null}>
        <SlidesMakerModal onClose={close} />
      </Suspense>
    </DialogGuard>
  )
}

export default function SlidesMakerController() {
  const canRead = !getMeta('ol-isRestrictedTokenMember')
  return isToolOn('slides-maker') && canRead ? <SlidesMaker /> : null
}
