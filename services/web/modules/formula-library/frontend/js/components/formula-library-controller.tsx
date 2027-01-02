import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import { isolateHistory } from '@codemirror/commands'
import { EditorView } from '@codemirror/view'
import { useCodeMirrorViewContext } from '@/features/source-editor/components/codemirror-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useProjectContext } from '@/shared/context/project-context'
import { debugConsole } from '@/utils/debugging'
import { retryImport } from '@/utils/retry-import'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { afterMath } from '../../../../editor-toolbox/frontend/js/free-place'
import {
  preambleChanges,
  PreambleNeeds,
} from '../../../../editor-toolbox/frontend/js/preamble-needs'
import {
  OpenTool,
  useInsertTool,
} from '../../../../editor-toolbox/frontend/js/use-insert-tool'
import type { Look } from '../formula-code'

const FormulaLibraryModal = lazy(() =>
  retryImport(() => import('./formula-library-modal'))
)
// with the dialog, so that the editor does not start later
const loadCode = () => import('../formula-code')
type Code = Awaited<ReturnType<typeof loadCode>>

// Rendered inside the editor: "Insert > Formula library"
function FormulaLibraryController() {
  const { t } = useTranslation()
  const { open, insert, close } = useInsertTool({
    tool: 'formula-library',
    command: 'insert-formula',
    label: 'toolbox_formula_library',
    menuLabel: 'toolbox_formula_library',
    avoidBlocks: true,
  })
  if (!open) return null
  return (
    <DialogGuard
      tool="formula-library"
      title={t('toolbox_formula_library')}
      onClose={close}
    >
      <OpenFormulaLibrary open={open} insert={insert} close={close} />
    </DialogGuard>
  )
}

function OpenFormulaLibrary({
  open,
  insert,
  close,
}: {
  open: OpenTool
  insert: (code: string, needs: PreambleNeeds) => void
  close: () => void
}) {
  const view = useCodeMirrorViewContext()
  const { pathInFolder } = useFileTreePathContext()
  const { projectSnapshot, project } = useProjectContext()
  const rootDocId = project?.rootDocId
  const [texts, setTexts] = useState<Map<string, string>>(new Map())
  const [code, setCode] = useState<Code | null>(null)
  const [loadError, setLoadError] = useState<unknown>(null)

  useEffect(() => {
    let current = true
    loadCode().then(
      code => current && setCode(code),
      error => current && setLoadError(error)
    )
    // the other files: their labels are taken
    const read = async () => {
      await projectSnapshot.refresh()
      const result = new Map<string, string>()
      for (const path of projectSnapshot.getDocPaths()) {
        if (/\.(?:tex|ltx|rnw)$/i.test(path)) {
          result.set(path, projectSnapshot.getDocContents(path) ?? '')
        }
      }
      if (current) setTexts(result)
    }
    // the open file is enough to go on with
    read().catch(debugConsole.error)
    return () => {
      current = false
    }
  }, [projectSnapshot])

  const rootPath = rootDocId ? pathInFolder(rootDocId) : null
  const main = open.hasPreamble
    ? view.state.doc.toString()
    : (rootPath && texts.get(rootPath)) || null
  const labels = useMemo(
    () =>
      new Set(
        code
          ? [view.state.doc.toString(), ...texts.values()].flatMap(
              code.labelsIn
            )
          : []
      ),
    [code, texts, view]
  )

  const write = useCallback(
    (formula: string, needs: PreambleNeeds, look: Look) => {
      if (look !== 'inline' || !code) {
        insert(formula, needs)
        return
      }
      if (view.state.readOnly || !view.dom.isConnected) {
        close()
        return
      }
      const doc = view.state.doc.toString()
      const { changes, cursor } = code.inlineInsertion(
        doc,
        afterMath(view.state, view.state.selection.main.to),
        formula,
        preambleChanges(doc, needs)
      )
      view.dispatch({
        changes,
        selection: { anchor: cursor },
        effects: EditorView.scrollIntoView(cursor, { y: 'center' }),
        annotations: isolateHistory.of('full'),
        userEvent: 'input.formula-library',
      })
      close()
    },
    [close, code, insert, view]
  )

  // the guard around the dialog says that it could not be loaded
  if (loadError) throw loadError
  if (!code) return null
  return (
    <Suspense fallback={null}>
      <FormulaLibraryModal
        hasPreamble={open.hasPreamble}
        main={main}
        labels={labels}
        selection={open.selection}
        onInsert={write}
        onCancel={close}
      />
    </Suspense>
  )
}

export default FormulaLibraryController
