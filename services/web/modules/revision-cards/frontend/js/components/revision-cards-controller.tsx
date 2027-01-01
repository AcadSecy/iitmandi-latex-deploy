import { lazy, Suspense, useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { useDetachCompileContext } from '@/shared/context/detach-compile-context'
import { retryImport } from '@/utils/retry-import'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { isToolOn } from '../../../../editor-toolbox/frontend/js/tool-switch'

const RevisionCardsModal = lazy(() =>
  retryImport(
    () =>
      import(
        /* webpackChunkName: "revision-cards-modal" */ './revision-cards-modal'
      )
  )
)
const FormulaSheetModal = lazy(() =>
  retryImport(
    () =>
      import(
        /* webpackChunkName: "formula-sheet-modal" */ './formula-sheet-modal'
      )
  )
)

// Rendered beside the editor, so that people who may only read the project
// can learn with it too. Neither dialog is loaded before it is opened.
function RevisionCardsController() {
  const { t } = useTranslation()
  const { syncToEntry } = useDetachCompileContext()
  const [open, setOpen] = useState<'cards' | 'formulas' | null>(null)
  const isOn = isToolOn('revision-cards')

  useCommandProvider(() => {
    if (!isOn) return
    return [
      {
        id: 'revision-cards',
        label: t('revision_cards'),
        handler: () => setOpen('cards'),
      },
      {
        id: 'formula-sheet',
        label: t('formula_sheet'),
        handler: () => setOpen('formulas'),
      },
    ]
  }, [isOn, t])

  const close = useCallback(() => setOpen(null), [])
  const showInNotes = useCallback(
    (file: string, line?: number) => {
      setOpen(null)
      // after the dialog has given the focus back
      window.setTimeout(() => syncToEntry({ file, line }))
    },
    [syncToEntry]
  )

  if (!isOn || !open) return null
  const Dialog = open === 'cards' ? RevisionCardsModal : FormulaSheetModal
  return (
    <DialogGuard
      tool="revision-cards"
      title={t(open === 'cards' ? 'revision_cards' : 'formula_sheet')}
      onClose={close}
    >
      <Suspense fallback={null}>
        <Dialog onClose={close} onShowInNotes={showInNotes} />
      </Suspense>
    </DialogGuard>
  )
}

export default RevisionCardsController
