import { useCallback, useEffect, useRef, useState } from 'react'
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
import useEventListener from '@/shared/hooks/use-event-listener'
import type { ModalInsertion } from '../../../../slash-insert/frontend/completions/transactions'
import { MathStyle } from '../equation-target'
import {
  applyEquation,
  EquationSession,
  endEquationSession,
  startEquationSession,
} from '../equation-session'
import {
  EQUATION_EDITOR_AVAILABLE_EVENT,
  OPEN_EQUATION_EDITOR_EVENT,
  OpenEquationEditorDetail,
} from '../events'
import EquationEditorModal from './equation-editor-modal'

type OpenSession = EquationSession & { key: number; failed: boolean }

// Rendered inside the editor (sourceEditorComponents). Offers "Equation
// editor" in the Insert menu and the command palette, and opens the dialog
// for the toolbar button and the slash menu.
function EquationEditorController() {
  const { t } = useTranslation()
  const view = useCodeMirrorViewContext()
  const state = useCodeMirrorStateContext()
  const { trackedWrite } = usePermissionsContext()
  const { view: layoutView } = useLayoutContext()
  const isTeXFile = state.facet(language)?.name === 'latex'
  const canInsert = layoutView === 'editor' && isTeXFile && trackedWrite

  const [session, setSession] = useState<OpenSession | null>(null)
  const sessionRef = useRef<OpenSession | null>(null)
  const nextKey = useRef(0)
  const update = useCallback((next: OpenSession | null) => {
    sessionRef.current = next
    setSession(next)
  }, [])

  const open = useCallback(
    (insert?: ModalInsertion) => {
      if (sessionRef.current) endEquationSession(view, sessionRef.current)
      if (!canInsert) {
        insert?.cancel()
        update(null)
        return
      }
      // cancels the slash menu's insertion by itself when read-only
      const started = startEquationSession(view, insert)
      update(started && { ...started, key: nextKey.current++, failed: false })
    },
    [canInsert, update, view]
  )

  const close = useCallback(() => {
    if (sessionRef.current) endEquationSession(view, sessionRef.current)
    update(null)
    focusAfterDialog(view)
  }, [update, view])

  const insert = useCallback(
    (latex: string, style: MathStyle) => {
      const current = sessionRef.current
      if (!current) return
      if (applyEquation(view, current, latex, style)) {
        update(null)
        focusAfterDialog(view)
      } else {
        update({ ...current, failed: true })
      }
    },
    [update, view]
  )

  // A slash menu insertion that is still open when the editor goes away
  useEffect(() => () => sessionRef.current?.insert?.cancel(), [])

  useCommandProvider(() => {
    if (!canInsert) return
    return [
      {
        id: 'insert-equation-editor',
        label: t('equation_editor'),
        handler: () => open(),
      },
    ]
  }, [canInsert, open, t])

  const onOpen = useCallback(
    (event: Event) =>
      open((event as CustomEvent<OpenEquationEditorDetail>).detail?.insert),
    [open]
  )
  useEventListener(OPEN_EQUATION_EDITOR_EVENT, onOpen)

  const onAvailable = useCallback(
    (event: Event) => {
      if (canInsert) event.preventDefault()
    },
    [canInsert]
  )
  useEventListener(EQUATION_EDITOR_AVAILABLE_EVENT, onAvailable)

  if (!session) return null
  return (
    <EquationEditorModal
      key={session.key}
      target={session.target}
      failed={session.failed}
      onInsert={insert}
      onCancel={close}
    />
  )
}

export default EquationEditorController
