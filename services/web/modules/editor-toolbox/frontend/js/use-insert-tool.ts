import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { isolateHistory } from '@codemirror/commands'
import { language } from '@codemirror/language'
import { EditorView } from '@codemirror/view'
import {
  useCodeMirrorStateContext,
  useCodeMirrorViewContext,
} from '@/features/source-editor/components/codemirror-context'
import { focusAfterDialog } from '@/features/source-editor/utils/focus-after-dialog'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import { useLayoutContext } from '@/shared/context/layout-context'
import {
  blockInsertion,
  hasPreamble,
} from '../../../insert-plot/frontend/js/block-insertion'
import { PreambleNeeds, preambleChanges } from './preamble-needs'
import { isToolOn, ToolName } from './tool-switch'
import { afterMath, freePlace } from './free-place'
import { offerInSlashMenu } from './slash-tools'

/** What was in the editor when the dialog opened */
export type OpenTool = {
  /** Whether the open file has a preamble that packages can be added to */
  hasPreamble: boolean
  /** The selected text, or an empty string */
  selection: string
}

/**
 * A dialog that writes a block of LaTeX at the cursor. Registers the command
 * (Insert menu, command palette, toolbox and "/" menu), keeps the open state,
 * and inserts the finished block as one change that one undo takes back.
 * Render it inside the editor (sourceEditorComponents).
 */
export function useInsertTool({
  tool,
  command,
  label,
  menuLabel,
  avoidBlocks = false,
}: {
  tool: ToolName
  /** The command's id, such as insert-flowchart */
  command: string
  /** Translation keys */
  label: string
  menuLabel: string
  /** Whether to move out of comments, figures, verbatim and similar blocks */
  avoidBlocks?: boolean
}) {
  const { t } = useTranslation()
  const view = useCodeMirrorViewContext()
  const state = useCodeMirrorStateContext()
  const { trackedWrite } = usePermissionsContext()
  const { view: layoutView } = useLayoutContext()
  const isTeXFile = state.facet(language)?.name === 'latex'
  const canInsert =
    isToolOn(tool) &&
    layoutView === 'editor' &&
    isTeXFile &&
    trackedWrite &&
    !state.readOnly
  const [open, setOpen] = useState<OpenTool | null>(null)

  // the dialog closes when the editor can no longer insert in this file
  useEffect(() => {
    if (!canInsert) setOpen(null)
  }, [canInsert])

  const textBefore = useRef(view.state.doc)
  const show = useCallback(() => {
    textBefore.current = view.state.doc
    const { from, to } = view.state.selection.main
    const selection = view.state.sliceDoc(from, to)
    // a matrix may go into math, and its dialog reads the one at the cursor
    const place = tool === 'matrix-tools' ? to : freePlace(view.state, to)
    if (place !== to) view.dispatch({ selection: { anchor: place } })
    setOpen({
      hasPreamble: hasPreamble(view.state.doc.toString()),
      selection,
    })
  }, [tool, view])

  const close = useCallback(() => {
    setOpen(null)
    if (view.state.doc === textBefore.current) {
      focusAfterDialog(view)
    } else {
      // The dialog gives the focus back to the tile of the toolbox. After
      // something was inserted, the next key belongs to the text.
      window.setTimeout(() => view.dom.isConnected && view.focus())
    }
  }, [view])

  const insert = useCallback(
    (code: string, needs: PreambleNeeds = {}) => {
      if (view.state.readOnly || !view.dom.isConnected) {
        close()
        return
      }
      const doc = view.state.doc.toString()
      const { to } = view.state.selection.main
      const inMath = tool === 'matrix-tools' && afterMath(view.state, to) !== to
      const { changes, cursor } = blockInsertion(
        doc,
        inMath ? to : freePlace(view.state, to),
        code,
        preambleChanges(doc, needs),
        avoidBlocks,
        inMath
      )
      view.dispatch({
        changes,
        annotations: isolateHistory.of('full'),
        selection: { anchor: cursor },
        effects: EditorView.scrollIntoView(cursor, { y: 'center' }),
        userEvent: `input.${tool}`,
      })
      close()
    },
    [avoidBlocks, close, tool, view]
  )

  useCommandProvider(() => {
    if (!canInsert) return
    return [
      { id: command, label: t(label), menuLabel: t(menuLabel), handler: show },
    ]
  }, [canInsert, command, label, menuLabel, show, t])

  useEffect(() => {
    if (!canInsert) return
    return offerInSlashMenu(command, { label: t(menuLabel), open: show })
  }, [canInsert, command, menuLabel, show, t])

  return { open: canInsert ? open : null, insert, close }
}
