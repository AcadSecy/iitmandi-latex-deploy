import { lazy, Suspense, useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { EditorState } from '@codemirror/state'
import { retryImport } from '@/utils/retry-import'
import { EditorView } from '@codemirror/view'
import { useCodeMirrorViewContext } from '@/features/source-editor/components/codemirror-context'
import { mathAncestorNode } from '@/features/source-editor/utils/tree-operations/math'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { useInsertTool } from '../../../../editor-toolbox/frontend/js/use-insert-tool'
import {
  preambleChanges,
  PreambleNeeds,
} from '../../../../editor-toolbox/frontend/js/preamble-needs'
import { findSource } from '../matrix-input'
import type { InsertedMatrix } from './matrix-modal'

const MatrixModal = lazy(() => retryImport(() => import('./matrix-modal')))
const TruthTableModal = lazy(() =>
  retryImport(() => import('./truth-table-modal'))
)

const AMSMATH: PreambleNeeds = {
  packages: [{ name: 'amsmath', alternatives: ['mathtools'] }],
}

/** The position, or the end of the math that it is in */
function afterMath(state: EditorState, position: number) {
  let node = mathAncestorNode(state, position)
  while (node && node.to > position) {
    position = node.to
    node = mathAncestorNode(state, position)
  }
  return position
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
        const from = source.from + replaces.from
        const to = source.from + replaces.to
        const doc = view.state.doc.toString()
        const old = source.text.slice(replaces.from, replaces.to)
        // somebody else may have changed the text in the meantime
        if (doc.slice(from, to) === old) {
          view.dispatch({
            changes: [
              ...preambleChanges(doc, AMSMATH),
              { from, to, insert: code },
            ],
            userEvent: 'input.matrix-tools',
            scrollIntoView: true,
          })
          close()
          return
        }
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
