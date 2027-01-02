import { lazy, Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { retryImport } from '@/utils/retry-import'
import { isolateHistory } from '@codemirror/commands'
import { EditorView } from '@codemirror/view'
import { useCodeMirrorViewContext } from '@/features/source-editor/components/codemirror-context'
import { useInsertTool } from '../../../../editor-toolbox/frontend/js/use-insert-tool'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'

const CircuitDialog = lazy(() => retryImport(() => import('./circuit-dialog')))

// "Insert > Circuit" draws a circuit and writes it at the cursor as
// circuitikz. When the cursor is in one that was drawn here, that one is
// opened and replaced instead.
function CircuitController() {
  const { t } = useTranslation()
  const view = useCodeMirrorViewContext()
  const { open, close } = useInsertTool({
    tool: 'circuit-maker',
    command: 'insert-circuit',
    label: 'circuit_maker_insert',
    menuLabel: 'circuit_maker_title',
  })
  if (!open) return null
  return (
    <DialogGuard
      tool="circuit-maker"
      title={t('circuit_maker_title')}
      onClose={close}
    >
      <Suspense fallback={null}>
        <CircuitDialog
          readDocument={() => ({
            doc: view.state.doc.toString(),
            cursor: view.state.selection.main.to,
          })}
          hasPreamble={open.hasPreamble}
          onInsert={(changes, cursor) => {
            if (!view.state.readOnly && view.dom.isConnected) {
              view.dispatch({
                changes,
                selection: { anchor: cursor },
                effects: EditorView.scrollIntoView(cursor, { y: 'center' }),
                annotations: isolateHistory.of('full'),
                userEvent: 'input.circuit-maker',
              })
            }
            close()
          }}
          onCancel={close}
        />
      </Suspense>
    </DialogGuard>
  )
}

export default CircuitController
