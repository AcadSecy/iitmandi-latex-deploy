import { useCallback, useEffect, useMemo, useRef } from 'react'
import { isolateHistory } from '@codemirror/commands'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  useCodeMirrorStateContext,
  useCodeMirrorViewContext,
} from '@/features/source-editor/components/codemirror-context'
import { useInsertTool } from '../../../editor-toolbox/frontend/js/use-insert-tool'
import { Code, isInFormula, placeCode } from './place-code'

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
    return {
      ...open,
      inMath: isInFormula(
        last?.doc === view.state.doc
          ? view.state.update({ selection: last.selection }).state
          : view.state
      ),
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
      if (view.state.readOnly || !view.dom.isConnected) {
        close()
        return
      }
      const { changes, cursor } = placeCode(
        view.state,
        code,
        start?.selection ?? ''
      )
      view.dispatch({
        changes,
        selection: { anchor: cursor },
        effects: EditorView.scrollIntoView(cursor, { y: 'center' }),
        annotations: isolateHistory.of('full'),
        userEvent: `input.${options.tool}`,
      })
      close()
    },
    [close, options.tool, start, view]
  )

  return { start, insert, close }
}
