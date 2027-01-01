import { lazy, Suspense, useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { useEditorViewContext } from '@/features/ide-react/context/editor-view-context'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import { useLayoutContext } from '@/shared/context/layout-context'
import { retryImport } from '@/utils/retry-import'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { isToolOn } from '../../../../editor-toolbox/frontend/js/tool-switch'

const FirstStepsCard = lazy(() =>
  retryImport(
    () =>
      import(/* webpackChunkName: "first-steps-card" */ './first-steps-card')
  )
)

export const FIRST_STEPS_COMMAND = 'first-steps'

// A card beside the editor, not a dialog: people write in the text while it
// is there. It comes only when somebody opens it.
function FirstSteps() {
  const { t } = useTranslation()
  const { trackedWrite } = usePermissionsContext()
  const { view: layoutView } = useLayoutContext()
  const { view } = useEditorViewContext()
  // a new number brings the card that is open already back to the front
  const [opened, setOpened] = useState(0)

  useCommandProvider(() => {
    if (!trackedWrite || layoutView === 'history') return
    return [
      {
        id: FIRST_STEPS_COMMAND,
        label: t('toolbox_first_steps'),
        handler: () => setOpened(opened => opened + 1),
      },
    ]
  }, [layoutView, t, trackedWrite])

  const close = useCallback(() => {
    setOpened(0)
    if (view?.dom.isConnected) view.focus()
  }, [view])

  if (!opened || !trackedWrite || layoutView === 'history') return null
  return (
    <DialogGuard
      tool="first-steps"
      title={t('toolbox_first_steps')}
      onClose={close}
    >
      <Suspense fallback={null}>
        <FirstStepsCard opened={opened} onClose={close} />
      </Suspense>
    </DialogGuard>
  )
}

export default function FirstStepsController() {
  return isToolOn('first-steps') ? <FirstSteps /> : null
}
