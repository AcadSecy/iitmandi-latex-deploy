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
import { useProjectContext } from '@/shared/context/project-context'
import { blockInsertion, hasPreamble } from '../block-insertion'
import { plotPreambleChanges } from '../plot-code'
import { listDataFiles, readDataFileStart } from '../project-data-files'
import InsertPlotModal from './insert-plot-modal'

export const INSERT_PLOT_COMMAND = 'insert-plot'

// Rendered inside the editor: "Insert > Plot" (and the command palette)
// opens a dialog that writes a pgfplots figure at the cursor and loads
// pgfplots in the preamble if needed.
function InsertPlotController() {
  const { t } = useTranslation()
  const view = useCodeMirrorViewContext()
  const state = useCodeMirrorStateContext()
  const { projectSnapshot } = useProjectContext()
  const { trackedWrite } = usePermissionsContext()
  const { view: layoutView } = useLayoutContext()
  const isTeXFile = state.facet(language)?.name === 'latex'
  const canInsert = layoutView === 'editor' && isTeXFile && trackedWrite
  // whether the open file had a preamble when the dialog opened
  const [open, setOpen] = useState<{ hasPreamble: boolean } | null>(null)

  // the dialog closes when the editor can no longer insert in this file
  useEffect(() => {
    if (!canInsert) setOpen(null)
  }, [canInsert])

  const listFiles = useCallback(
    () => listDataFiles(projectSnapshot),
    [projectSnapshot]
  )
  const readFile = useCallback(
    (path: string) => readDataFileStart(projectSnapshot, path),
    [projectSnapshot]
  )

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
        plotPreambleChanges(doc, code)
      )
      view.dispatch({
        changes,
        selection: { anchor: cursor },
        effects: EditorView.scrollIntoView(cursor, { y: 'center' }),
        annotations: isolateHistory.of('full'),
        userEvent: 'input.insert-plot',
      })
      close()
    },
    [close, view]
  )

  useCommandProvider(() => {
    if (!canInsert) return
    return [
      {
        id: INSERT_PLOT_COMMAND,
        label: t('insert_plot'),
        menuLabel: t('plot'),
        handler: () =>
          setOpen({ hasPreamble: hasPreamble(view.state.doc.toString()) }),
      },
    ]
  }, [canInsert, t, view])

  if (!open || !canInsert) return null
  return (
    <InsertPlotModal
      hasPreamble={open.hasPreamble}
      listFiles={listFiles}
      readFile={readFile}
      onInsert={insert}
      onCancel={close}
    />
  )
}

export default InsertPlotController
