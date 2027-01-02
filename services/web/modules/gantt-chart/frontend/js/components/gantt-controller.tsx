import { lazy, Suspense, useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { retryImport } from '@/utils/retry-import'
import { isolateHistory } from '@codemirror/commands'
import { EditorView } from '@codemirror/view'
import { useCodeMirrorViewContext } from '@/features/source-editor/components/codemirror-context'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { preambleChanges } from '../../../../editor-toolbox/frontend/js/preamble-needs'
import { useInsertTool } from '../../../../editor-toolbox/frontend/js/use-insert-tool'
import { blockInsertion } from '../../../../insert-plot/frontend/js/block-insertion'
import { chartReplacement } from '../chart-replacement'
import { chartSetting } from '../chart-setting'
import { GANTT_NEEDS } from '../gantt-code'
import { chartAt, parseGantt } from '../gantt-parse'
import type { ExistingChart } from './gantt-modal'

const GanttModal = lazy(() => retryImport(() => import('./gantt-modal')))

// Rendered inside the editor: "Insert > Gantt chart" opens the work plan
// dialog; with the cursor in a chart that it wrote, it loads that chart again
function GanttController() {
  const { t } = useTranslation()
  const view = useCodeMirrorViewContext()
  const { open, close } = useInsertTool({
    tool: 'gantt-chart',
    command: 'insert-gantt-chart',
    label: 'gantt_insert',
    menuLabel: 'gantt_chart',
    avoidBlocks: true,
  })

  const found = useMemo(() => {
    if (!open) return null
    const doc = view.state.doc.toString()
    const block = chartAt(doc, view.state.selection.main.head)
    const read = block && parseGantt(block.code)
    const existing: ExistingChart | null = read
      ? { status: 'readable', ...read }
      : block && { status: 'unreadable' }
    return { existing, code: block?.code, setting: chartSetting(doc) }
  }, [open, view])

  const write = useCallback(
    (code: string, replace: boolean) => {
      if (view.state.readOnly || !view.dom.isConnected) {
        close()
        return
      }
      // others may have typed in the meantime, so look for the chart again
      const doc = view.state.doc.toString()
      const block = chartAt(doc, view.state.selection.main.head)
      if (block && replace && block.code === found?.code) {
        const { changes, cursor } = chartReplacement(
          doc,
          block,
          code,
          GANTT_NEEDS
        )
        view.dispatch({
          changes,
          selection: { anchor: cursor },
          effects: EditorView.scrollIntoView(cursor, { y: 'center' }),
          annotations: isolateHistory.of('full'),
          userEvent: 'input.gantt-chart',
        })
        close()
        return
      }
      // never into the middle of another chart, and always in one undo step
      const { changes, cursor } = blockInsertion(
        doc,
        block ? block.to : view.state.selection.main.to,
        code,
        preambleChanges(doc, GANTT_NEEDS),
        true
      )
      view.dispatch({
        changes,
        selection: { anchor: cursor },
        effects: EditorView.scrollIntoView(cursor, { y: 'center' }),
        annotations: isolateHistory.of('full'),
        userEvent: 'input.gantt-chart',
      })
      close()
    },
    [close, found, view]
  )

  if (!open || !found) return null
  return (
    <DialogGuard tool="gantt-chart" title={t('gantt_chart')} onClose={close}>
      <Suspense fallback={null}>
        <GanttModal
          hasPreamble={open.hasPreamble}
          existing={found.existing}
          setting={found.setting}
          onInsert={write}
          onCancel={close}
        />
      </Suspense>
    </DialogGuard>
  )
}

export default GanttController
