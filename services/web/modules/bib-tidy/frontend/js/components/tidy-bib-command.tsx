import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { useEditorViewContext } from '@/features/ide-react/context/editor-view-context'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import { useLayoutContext } from '@/shared/context/layout-context'
import { debugConsole } from '@/utils/debugging'
import { BibParseError } from '../bib-parser'
import { TIDY_BIB_COMMAND_ID, isBibFile, tidyBibInView } from '../tidy-bib'
import { showTidyBibFailed, showTidyBibSummary } from './tidy-bib-toasts'

// Offers "Tidy .bib file" in the command palette. It is registered for every
// file, and enabled only while a .bib file is open in the editor and the user
// can edit it.
function TidyBibCommand() {
  const { t } = useTranslation()
  const { view } = useEditorViewContext()
  const { openDocName } = useEditorOpenDocContext()
  const { trackedWrite } = usePermissionsContext()
  const { view: layoutView } = useLayoutContext()
  const enabled =
    view !== null &&
    layoutView === 'editor' &&
    trackedWrite &&
    isBibFile(openDocName)

  const tidy = useCallback(() => {
    if (!enabled || !view || view.state.readOnly) return
    try {
      showTidyBibSummary(tidyBibInView(view))
    } catch (error) {
      if (error instanceof BibParseError) {
        showTidyBibFailed(error)
      } else {
        debugConsole.error(error)
        showTidyBibFailed({ line: 1, reason: String(error) })
      }
    }
  }, [enabled, view])

  useCommandProvider(
    () => [
      {
        id: TIDY_BIB_COMMAND_ID,
        label: t('tidy_bib_file'),
        disabled: !enabled,
        handler: tidy,
      },
    ],
    [t, enabled, tidy]
  )

  return null
}

export default TidyBibCommand
