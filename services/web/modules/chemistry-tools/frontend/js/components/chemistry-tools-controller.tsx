import { lazy, Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { retryImport } from '@/utils/retry-import'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { usePlaceTool } from '../../../../units-tools/frontend/js/use-place-tool'

const ReactionDialog = lazy(() =>
  retryImport(() => import('./reaction-dialog'))
)

// Rendered inside the editor: "Insert > Chemical equation" writes a \ce{...}
// at the cursor, in the place of the formula that is selected
export default function ChemistryToolsController() {
  const { t } = useTranslation()
  const { start, insert, close } = usePlaceTool({
    tool: 'chemistry-tools',
    command: 'insert-reaction',
    label: 'chemistry_insert',
    menuLabel: 'toolbox_reaction',
  })
  if (!start) return null
  return (
    <DialogGuard
      tool="chemistry-tools"
      title={t('toolbox_reaction')}
      onClose={close}
    >
      <Suspense fallback={null}>
        <ReactionDialog start={start} onInsert={insert} onCancel={close} />
      </Suspense>
    </DialogGuard>
  )
}
