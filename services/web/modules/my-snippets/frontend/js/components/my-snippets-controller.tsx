import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { language } from '@codemirror/language'
import {
  useCodeMirrorStateContext,
  useCodeMirrorViewContext,
} from '@/features/source-editor/components/codemirror-context'
import { focusAfterDialog } from '@/features/source-editor/utils/focus-after-dialog'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import { useLayoutContext } from '@/shared/context/layout-context'
import getMeta from '@/utils/meta'
import { debugConsole } from '@/utils/debugging'
import { manager } from '../completions'
import { loadSnippets } from '../snippet-store'
import { UserSnippet, insertUserSnippet } from '../snippet-template'
import MySnippetsModal from './my-snippets-modal'

// Rendered inside the editor (sourceEditorComponents). Loads the user's
// snippets for completion, and offers the "My snippets" dialog in the
// command palette, the Insert menu and the slash menu.
function MySnippetsController() {
  const { t } = useTranslation()
  const view = useCodeMirrorViewContext()
  const state = useCodeMirrorStateContext()
  const { trackedWrite } = usePermissionsContext()
  const { view: layoutView } = useLayoutContext()
  const loggedIn = !getMeta('ol-anonymous')
  const isTeXFile = state.facet(language)?.name === 'latex'
  const canInsert =
    layoutView === 'editor' && isTeXFile && trackedWrite && !state.readOnly
  const [show, setShow] = useState(false)

  useEffect(() => {
    loadSnippets().catch(debugConsole.error)
  }, [])

  const open = useCallback(() => setShow(true), [])
  const close = useCallback(() => {
    setShow(false)
    focusAfterDialog(view)
  }, [view])

  useEffect(() => {
    if (!loggedIn) return
    manager.open = open
    return () => {
      if (manager.open === open) manager.open = null
    }
  }, [loggedIn, open])

  useCommandProvider(() => {
    if (!loggedIn) return
    return [
      {
        id: 'my-snippets',
        label: t('my_snippets'),
        menuLabel: t('my_snippets_menu'),
        handler: open,
      },
    ]
  }, [loggedIn, open, t])

  const insert = useCallback(
    (snippet: UserSnippet) => {
      setShow(false)
      focusAfterDialog(view)
      if (!view.state.readOnly) insertUserSnippet(view, snippet.body)
    },
    [view]
  )

  if (!show || !loggedIn) return null
  return (
    <MySnippetsModal onHide={close} onInsert={canInsert ? insert : undefined} />
  )
}

export default MySnippetsController
