import { lazy, Suspense, useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { retryImport } from '@/utils/retry-import'
import { isolateHistory } from '@codemirror/commands'
import { EditorView } from '@codemirror/view'
import { useCodeMirrorViewContext } from '@/features/source-editor/components/codemirror-context'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { useInsertTool } from '../../../../editor-toolbox/frontend/js/use-insert-tool'
import {
  preambleChanges,
  PreambleNeeds,
} from '../../../../editor-toolbox/frontend/js/preamble-needs'
import { afterMath } from '../../../../editor-toolbox/frontend/js/free-place'
import { findSource, findSourceAgain } from '../matrix-input'
import type { InsertedMatrix } from './matrix-modal'

const MatrixModal = lazy(() => retryImport(() => import('./matrix-modal')))
const TruthTableModal = lazy(() =>
  retryImport(() => import('./truth-table-modal'))
)

const AMSMATH: PreambleNeeds = {
  packages: [{ name: 'amsmath', alternatives: ['mathtools'] }],
}

// a table or display math can't go inside math
function leaveMath(view: EditorView) {
  const { to } = view.state.selection.main
  const after = afterMath(view.state, to)
  if (after !== to) view.dispatch({ selection: { anchor: after } })
}

// Rendered inside the editor: "Insert > Matrix" and "Insert > Truth table"
function MatrixToolsController() {
  const { t } = useTranslation()
  const view = useCodeMirrorViewContext()
  const matrix = useInsertTool({
    tool: 'matrix-tools',
    command: 'insert-matrix',
    label: 'matrix_tools_insert_matrix',
    menuLabel: 'matrix_tools_matrix',
  })
  const table = useInsertTool({
    tool: 'matrix-tools',
    command: 'insert-truth-table',
    label: 'matrix_tools_insert_truth_table',
    menuLabel: 'matrix_tools_truth_table',
  })

  // what was at the cursor when the matrix dialog opened
  const start = useMemo(() => {
    if (!matrix.open) return null
    const { state } = view
    const { from, to } = state.selection.main
    return {
      source: findSource(state.doc.toString(), from, to),
      inMath: afterMath(state, to) !== to,
    }
  }, [matrix.open, view])

  const { insert: insertBlock, close } = matrix
  const insertMatrix = useCallback(
    ({ code, replaces, inMath }: InsertedMatrix) => {
      const source = start?.source
      if (replaces && source) {
        if (view.state.readOnly || !view.dom.isConnected) {
          close()
          return
        }
        const doc = view.state.doc.toString()
        const { main } = view.state.selection
        // somebody else may have typed in the meantime
        const place = findSourceAgain(doc, main.from, main.to, source.text)
        if (place !== null) {
          view.dispatch({
            changes: [
              ...preambleChanges(doc, AMSMATH),
              {
                from: place + replaces.from,
                to: place + replaces.to,
                insert: code,
              },
            ],
            annotations: isolateHistory.of('full'),
            userEvent: 'input.matrix-tools',
            scrollIntoView: true,
          })
          close()
          return
        }
        // the matrix was changed: it stays, and this one goes after the math
        leaveMath(view)
        insertBlock(`\\[\n${code}\n\\]`, AMSMATH)
        return
      }
      if (!inMath) leaveMath(view)
      insertBlock(code, AMSMATH)
    },
    [close, insertBlock, start, view]
  )

  const { insert: insertTable } = table
  const insertTruthTable = useCallback(
    (code: string, packages: string[]) => {
      leaveMath(view)
      insertTable(code, {
        packages: packages.map(name =>
          name === 'amsmath' ? AMSMATH.packages![0] : { name }
        ),
      })
    },
    [insertTable, view]
  )

  if (matrix.open && start) {
    return (
      <DialogGuard
        tool="matrix-tools"
        title={t('matrix_tools_matrix')}
        onClose={close}
      >
        <Suspense fallback={null}>
          <MatrixModal
            hasPreamble={matrix.open.hasPreamble}
            source={start.source?.text ?? null}
            inMath={start.inMath}
            onInsert={insertMatrix}
            onCancel={close}
          />
        </Suspense>
      </DialogGuard>
    )
  }
  if (table.open) {
    return (
      <DialogGuard
        tool="matrix-tools"
        title={t('matrix_tools_truth_table')}
        onClose={table.close}
      >
        <Suspense fallback={null}>
          <TruthTableModal
            hasPreamble={table.open.hasPreamble}
            selection={table.open.selection}
            onInsert={insertTruthTable}
            onCancel={table.close}
          />
        </Suspense>
      </DialogGuard>
    )
  }
  return null
}

export default MatrixToolsController
