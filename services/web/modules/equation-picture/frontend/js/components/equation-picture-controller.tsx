import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { language } from '@codemirror/language'
import {
  useCodeMirrorStateContext,
  useCodeMirrorViewContext,
} from '@/features/source-editor/components/codemirror-context'
import { focusAfterDialog } from '@/features/source-editor/utils/focus-after-dialog'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { useLayoutContext } from '@/shared/context/layout-context'
import { retryImport } from '@/utils/retry-import'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { isToolOn } from '../../../../editor-toolbox/frontend/js/tool-switch'
import { findFormula, projectDefinitions } from '../formula-source'

const EquationPictureModal = lazy(() =>
  retryImport(() => import('./equation-picture-modal'))
)

// Rendered inside the editor. It reads the formula and never writes, so that
// it is there for people without write access too.
function EquationPictureController() {
  const { t } = useTranslation()
  const view = useCodeMirrorViewContext()
  const state = useCodeMirrorStateContext()
  const { view: layoutView } = useLayoutContext()
  const isReady =
    isToolOn('equation-picture') &&
    layoutView === 'editor' &&
    state.facet(language)?.name === 'latex'
  const [open, setOpen] = useState<{
    latex: string
    definitions: string
  } | null>(null)

  useEffect(() => {
    if (!isReady) setOpen(null)
  }, [isReady])

  const show = useCallback(() => {
    setOpen({
      latex: findFormula(view.state),
      definitions: projectDefinitions(view.state),
    })
  }, [view])

  const close = useCallback(() => {
    setOpen(null)
    focusAfterDialog(view)
  }, [view])

  useCommandProvider(() => {
    if (!isReady) return
    return [
      {
        id: 'equation-picture',
        label: t('equation_picture_title'),
        handler: show,
      },
    ]
  }, [isReady, show, t])

  if (!open || !isReady) return null
  return (
    <DialogGuard
      tool="equation-picture"
      title={t('equation_picture_title')}
      onClose={close}
    >
      <Suspense fallback={null}>
        <EquationPictureModal
          initial={open.latex}
          definitions={open.definitions}
          onClose={close}
        />
      </Suspense>
    </DialogGuard>
  )
}

export default EquationPictureController
