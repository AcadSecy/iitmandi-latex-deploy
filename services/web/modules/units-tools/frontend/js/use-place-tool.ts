import { useCallback, useEffect, useMemo, useRef } from 'react'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  useCodeMirrorStateContext,
  useCodeMirrorViewContext,
} from '@/features/source-editor/components/codemirror-context'
import { useInsertTool } from '../../../editor-toolbox/frontend/js/use-insert-tool'
import { afterMath } from '../../../editor-toolbox/frontend/js/free-place'
import { Code, placeCode } from './place-code'

export type PlaceStart = {
  hasPreamble: boolean
  selection: string
  /** Whether the cursor is in a formula, where the code can go too */
  inMath: boolean
  /** The text of the open file when the dialog opened */
  text: string
}

/**
 * useInsertTool for code that can go into a sentence or a formula as well.
 * That hook moves the cursor out of math and headings before its dialog
 * opens; this one puts it back.
 */
export function usePlaceTool(options: Parameters<typeof useInsertTool>[0]) {
  const view = useCodeMirrorViewContext()
  const state = useCodeMirrorStateContext()
  const { open, close } = useInsertTool(options)
  const before = useRef<EditorState | null>(null)
  useEffect(() => {
    if (!open) before.current = state
  }, [open, state])

  const start = useMemo<PlaceStart | null>(() => {
    if (!open) return null
    const last = before.current
    const { main } =
      last?.doc === view.state.doc ? last.selection : view.state.selection
    return {
      ...open,
      inMath: afterMath(view.state, main.to) !== main.to,
      text: view.state.doc.toString(),
    }
  }, [open, view])

  useEffect(() => {
    const last = before.current
    if (!open || !last || last.doc !== view.state.doc) return
    if (!last.selection.eq(view.state.selection)) {
      view.dispatch({ selection: last.selection })
    }
  }, [open, view])

  const insert = useCallback(
    (code: Code) => {
      const { changes, cursor } = placeCode(
        view.state,
        code,
        start?.selection ?? ''
      )
      view.dispatch({
        changes,
        selection: { anchor: cursor },
        effects: EditorView.scrollIntoView(cursor, { y: 'center' }),
        userEvent: `input.${options.tool}`,
      })
      close()
    },
    [close, options.tool, start, view]
  )

  return { start, insert, close }
}
