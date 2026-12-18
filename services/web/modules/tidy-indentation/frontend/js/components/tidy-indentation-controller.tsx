import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { language } from '@codemirror/language'
import {
  useCodeMirrorStateContext,
  useCodeMirrorViewContext,
} from '@/features/source-editor/components/codemirror-context'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import { useLayoutContext } from '@/shared/context/layout-context'
import {
  TIDY_INDENTATION_COMMAND_ID,
  TidyPreview,
  applyTidy,
  previewTidy,
} from '../tidy-in-view'
import TidyIndentationModal from './tidy-indentation-modal'

// Rendered inside the editor (sourceEditorComponents). Offers "Tidy
// indentation" in the command palette and the Format menu for .tex files the
// user can edit, and shows the changes before applying them.
function TidyIndentationController() {
  const { t } = useTranslation()
  const view = useCodeMirrorViewContext()
  const state = useCodeMirrorStateContext()
  const { trackedWrite } = usePermissionsContext()
  const { view: layoutView } = useLayoutContext()
  const isTeXFile = state.facet(language)?.name === 'latex'
  const canTidy = layoutView === 'editor' && isTeXFile && trackedWrite
  const [preview, setPreview] = useState<TidyPreview | null>(null)

  const open = useCallback(() => {
    if (view.state.readOnly) return
    setPreview(previewTidy(view.state))
  }, [view])

  const close = useCallback(() => {
    setPreview(null)
    view.focus()
  }, [view])

  const apply = useCallback(() => {
    if (!preview) return
    if (applyTidy(view, preview)) {
      close()
    } else {
      // the file changed meanwhile and no longer matches: say why
      setPreview(previewTidy(view.state))
    }
  }, [close, preview, view])

  useCommandProvider(() => {
    if (!canTidy) return
    return [
      {
        id: TIDY_INDENTATION_COMMAND_ID,
        label: t('tidy_indentation'),
        handler: open,
      },
    ]
  }, [canTidy, open, t])

  if (!preview || !canTidy) return null
  return (
    <TidyIndentationModal preview={preview} onApply={apply} onHide={close} />
  )
}

export default TidyIndentationController
