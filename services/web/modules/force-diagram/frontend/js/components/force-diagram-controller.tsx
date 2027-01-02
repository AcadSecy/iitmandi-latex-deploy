import { lazy, Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { retryImport } from '@/utils/retry-import'
import { isolateHistory } from '@codemirror/commands'
import { EditorView } from '@codemirror/view'
import { useCodeMirrorViewContext } from '@/features/source-editor/components/codemirror-context'
import { useInsertTool } from '../../../../editor-toolbox/frontend/js/use-insert-tool'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'

const ForceDialog = lazy(() => retryImport(() => import('./force-dialog')))

// "Insert > Force diagram" draws a mechanics picture and writes it at the cursor
// as TikZ. When the cursor is in one that was drawn here, that one is opened
// and replaced instead.
function ForceDiagramController() {
  const { t } = useTranslation()
  const view = useCodeMirrorViewContext()
  const { open, close } = useInsertTool({
    tool: 'force-diagram',
    command: 'insert-force-diagram',
    label: 'force_diagram_insert',
    menuLabel: 'force_diagram_title',
  })
  if (!open) return null
  return (
    <DialogGuard
      tool="force-diagram"
      title={t('force_diagram_title')}
      onClose={close}
    >
      <Suspense fallback={null}>
        <ForceDialog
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
                userEvent: 'input.force-diagram',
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

export default ForceDiagramController
