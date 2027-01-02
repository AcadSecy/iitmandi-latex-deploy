import { useCallback, useEffect, useState } from 'react'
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
import { mathAncestorNode } from '@/features/source-editor/utils/tree-operations/math'
import {
  blockInsertion,
  hasPreamble,
} from '../../../../insert-plot/frontend/js/block-insertion'
import { diagramPreambleChanges } from '../tikzcd-code'
import CommutativeDiagramModal from './commutative-diagram-modal'

export const INSERT_COMMUTATIVE_DIAGRAM_COMMAND = 'insert-commutative-diagram'

type OpenState = { hasPreamble: boolean; inMath: boolean }

// Rendered inside the editor: "Insert > Commutative diagram" (and the
// command palette) opens a grid editor that writes a tikzcd environment at
// the cursor and loads tikz-cd in the preamble if needed.
function CommutativeDiagramController() {
  const { t } = useTranslation()
  const view = useCodeMirrorViewContext()
  const state = useCodeMirrorStateContext()
  const { trackedWrite } = usePermissionsContext()
  const { view: layoutView } = useLayoutContext()
  const isTeXFile = state.facet(language)?.name === 'latex'
  const canInsert = layoutView === 'editor' && isTeXFile && trackedWrite
  const [open, setOpen] = useState<OpenState | null>(null)

  // the dialog closes when the editor can no longer insert in this file
  useEffect(() => {
    if (!canInsert) setOpen(null)
  }, [canInsert])

  const close = useCallback(() => {
    setOpen(null)
    focusAfterDialog(view)
  }, [view])

  const insert = useCallback(
    (code: string) => {
      if (view.state.readOnly || !view.dom.isConnected) {
        close()
        return
      }
      const doc = view.state.doc.toString()
      const { changes, cursor } = blockInsertion(
        doc,
        view.state.selection.main.head,
        code,
        diagramPreambleChanges(doc, code)
      )
      view.dispatch({
        changes,
        selection: { anchor: cursor },
        effects: EditorView.scrollIntoView(cursor, { y: 'center' }),
        annotations: isolateHistory.of('full'),
        userEvent: 'input.commutative-diagram',
      })
      close()
    },
    [close, view]
  )

  useCommandProvider(() => {
    if (!canInsert) return
    return [
      {
        id: INSERT_COMMUTATIVE_DIAGRAM_COMMAND,
        label: t('insert_commutative_diagram'),
        menuLabel: t('commutative_diagram'),
        handler: () =>
          setOpen({
            hasPreamble: hasPreamble(view.state.doc.toString()),
            // inside math the diagram needs no \[ \] of its own
            inMath: Boolean(
              mathAncestorNode(view.state, view.state.selection.main.head)
            ),
          }),
      },
    ]
  }, [canInsert, t, view])

  if (!open || !canInsert) return null
  return (
    <CommutativeDiagramModal
      hasPreamble={open.hasPreamble}
      inMath={open.inMath}
      onInsert={insert}
      onCancel={close}
    />
  )
}

export default CommutativeDiagramController
