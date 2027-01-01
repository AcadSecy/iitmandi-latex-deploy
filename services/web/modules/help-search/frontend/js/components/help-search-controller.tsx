import { lazy, Suspense, useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { retryImport } from '@/utils/retry-import'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { isToolOn } from '../../../../editor-toolbox/frontend/js/tool-switch'

const HelpSearchModal = lazy(() =>
  retryImport(
    () =>
      import(/* webpackChunkName: "help-search-modal" */ './help-search-modal')
  )
)

export const HELP_SEARCH_COMMAND = 'search-help'

// Anybody may read the guide, so there is nothing to check here
function HelpSearch() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)

  useCommandProvider(
    () => [
      {
        id: HELP_SEARCH_COMMAND,
        label: t('help_search'),
        handler: () => setOpen(true),
      },
    ],
    [t]
  )

  const close = useCallback(() => setOpen(false), [])
  if (!open) return null
  return (
    <DialogGuard tool="help-search" title={t('help_search')} onClose={close}>
      <Suspense fallback={null}>
        <HelpSearchModal onClose={close} />
      </Suspense>
    </DialogGuard>
  )
}

export default function HelpSearchController() {
  return isToolOn('help-search') ? <HelpSearch /> : null
}
