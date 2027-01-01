import { lazy, Suspense, useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { retryImport } from '@/utils/retry-import'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { isToolOn } from '../../../../editor-toolbox/frontend/js/tool-switch'

export const LATEX_PRACTICE_COMMAND = 'latex-practice'

const LatexPracticeModal = lazy(() =>
  retryImport(() => import('./latex-practice-modal'))
)

// Outside the code editor: the game reads and writes nothing in the project,
// so it is there for every kind of file and for people who can only read.
function LatexPracticeController() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])

  useCommandProvider(() => {
    if (!isToolOn('latex-practice')) return
    return [
      {
        id: LATEX_PRACTICE_COMMAND,
        label: t('latex_practice_title'),
        handler: () => setOpen(true),
      },
    ]
  }, [t])

  if (!open) return null
  return (
    <DialogGuard
      tool="latex-practice"
      title={t('latex_practice_title')}
      onClose={close}
    >
      <Suspense fallback={null}>
        <LatexPracticeModal onHide={close} />
      </Suspense>
    </DialogGuard>
  )
}

export default LatexPracticeController
