import { lazy, Suspense, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { retryImport } from '@/utils/retry-import'
import { isolateHistory } from '@codemirror/commands'
import { EditorView } from '@codemirror/view'
import { useCodeMirrorViewContext } from '@/features/source-editor/components/codemirror-context'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import {
  OpenTool,
  useInsertTool,
} from '../../../../editor-toolbox/frontend/js/use-insert-tool'
import { flowchartInsertion } from '../insertion'
import { findFlowchart, freeFigureLabel, pageArea, placeOf } from '../read-code'
import type { PreambleNeeds } from '../../../../editor-toolbox/frontend/js/preamble-needs'

const FlowchartModal = lazy(() =>
  retryImport(() => import('./flowchart-modal'))
)

// "Insert > Flowchart" draws a flowchart and writes it at the cursor. When the
// cursor is in one that was made here, it is opened and replaced instead.
function FlowchartController() {
  const { open, close } = useInsertTool({
    tool: 'flowchart-maker',
    command: 'insert-flowchart',
    label: 'insert_flowchart',
    menuLabel: 'flowchart',
  })
  if (!open) return null
  return <OpenFlowchart open={open} onClose={close} />
}

function OpenFlowchart({
  open,
  onClose,
}: {
  open: OpenTool
  onClose: () => void
}) {
  const { t } = useTranslation()
  const view = useCodeMirrorViewContext()
  // the document as it was when the dialog opened
  const [found, original, area, figureLabel, place] = useMemo(() => {
    const doc = view.state.doc.toString()
    const selection = view.state.selection.main
    const found = findFlowchart(doc, selection)
    return [
      found,
      found?.status === 'chart' ? doc.slice(found.from, found.to) : null,
      pageArea(doc),
      freeFigureLabel(doc),
      found ? 'text' : placeOf(doc, selection.to),
    ] as const
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const insert = (code: string, needs: PreambleNeeds) => {
    if (view.state.readOnly || !view.dom.isConnected) {
      onClose()
      return
    }
    const { changes, cursor } = flowchartInsertion(
      view.state.doc.toString(),
      view.state.selection.main,
      code,
      original,
      needs
    )
    view.dispatch({
      changes,
      selection: { anchor: cursor },
      effects: EditorView.scrollIntoView(cursor, { y: 'center' }),
      annotations: isolateHistory.of('full'),
      userEvent: 'input.flowchart-maker',
    })
    onClose()
  }

  return (
    <DialogGuard
      tool="flowchart-maker"
      title={t('flowchart')}
      onClose={onClose}
    >
      <Suspense fallback={null}>
        <FlowchartModal
          initial={
            found?.status === 'chart'
              ? { chart: found.chart, frame: found.frame }
              : null
          }
          wasChanged={found?.status === 'changed'}
          hasPreamble={open.hasPreamble}
          area={area}
          figureLabel={figureLabel}
          place={place}
          onInsert={insert}
          onCancel={onClose}
        />
      </Suspense>
    </DialogGuard>
  )
}

export default FlowchartController
