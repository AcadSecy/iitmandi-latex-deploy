import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { language } from '@codemirror/language'
import {
  useCodeMirrorStateContext,
  useCodeMirrorViewContext,
} from '@/features/source-editor/components/codemirror-context'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { useLayoutContext } from '@/shared/context/layout-context'
import { retryImport } from '@/utils/retry-import'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { isToolOn } from '../../../../editor-toolbox/frontend/js/tool-switch'

const ReadAloudPlayer = lazy(() =>
  retryImport(() => import('./read-aloud-player'))
)

// Rendered inside the editor: "Read aloud" speaks the selected text, or from
// the cursor to the end of the section. It only reads, so readers have it too.
function ReadAloudController() {
  const { t } = useTranslation()
  const view = useCodeMirrorViewContext()
  const state = useCodeMirrorStateContext()
  const { view: layoutView } = useLayoutContext()
  const isTeXFile = state.facet(language)?.name === 'latex'
  const canRead = isToolOn('read-aloud') && layoutView === 'editor' && isTeXFile
  // each opening has a new number, so that it starts again at the cursor
  const [opening, setOpening] = useState(0)

  useEffect(() => {
    if (!canRead) setOpening(0)
  }, [canRead])

  const open = useCallback(() => setOpening(Date.now()), [])
  const close = useCallback(() => {
    setOpening(0)
    window.setTimeout(() => view.dom.isConnected && view.focus())
  }, [view])
  const leave = useCallback(() => setOpening(0), [])

  useCommandProvider(() => {
    if (!canRead) return
    return [{ id: 'read-aloud', label: t('read_aloud'), handler: open }]
  }, [canRead, open, t])

  if (!opening || !canRead) return null
  return (
    <DialogGuard tool="read-aloud" title={t('read_aloud')} onClose={close}>
      <Suspense fallback={null}>
        <ReadAloudPlayer key={opening} onClose={close} onLeave={leave} />
      </Suspense>
    </DialogGuard>
  )
}

export default ReadAloudController
