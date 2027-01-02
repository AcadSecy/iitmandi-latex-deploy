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
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useProjectContext } from '@/shared/context/project-context'
import { debugConsole } from '@/utils/debugging'
import { retryImport } from '@/utils/retry-import'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { freePlace } from '../../../../editor-toolbox/frontend/js/free-place'
import {
  OpenTool,
  useInsertTool,
} from '../../../../editor-toolbox/frontend/js/use-insert-tool'
import { blockInsertion } from '../../../../insert-plot/frontend/js/block-insertion'
import { maskComments } from '../../../../page-setup/frontend/js/preamble'
import type { BoxInput } from '../box-code'

const BoxMakerModal = lazy(() => retryImport(() => import('./box-maker-modal')))
// with the dialog, so that the editor does not start later
const loadLogic = () =>
  Promise.all([import('../box-code'), import('../project-boxes')])
type Logic = Awaited<ReturnType<typeof loadLogic>>

// Rendered inside the editor: "Insert > Boxes and theorems"
function BoxMakerController() {
  const { t } = useTranslation()
  const { open, close } = useInsertTool({
    tool: 'box-maker',
    command: 'insert-box',
    label: 'toolbox_box_maker',
    menuLabel: 'toolbox_box_maker',
    avoidBlocks: true,
  })
  if (!open) return null
  return (
    <DialogGuard
      tool="box-maker"
      title={t('toolbox_box_maker')}
      onClose={close}
    >
      <OpenBoxMaker open={open} close={close} />
    </DialogGuard>
  )
}

function OpenBoxMaker({ open, close }: { open: OpenTool; close: () => void }) {
  const view = useCodeMirrorViewContext()
  const { pathInFolder } = useFileTreePathContext()
  const { currentDocumentId } = useEditorOpenDocContext()
  const { projectSnapshot, project } = useProjectContext()
  const rootDocId = project?.rootDocId
  const [files, setFiles] = useState<Map<string, string> | null>(null)
  const [isReading, setReading] = useState(true)
  const [logic, setLogic] = useState<Logic | null>(null)
  const [loadError, setLoadError] = useState<unknown>(null)

  useEffect(() => {
    let current = true
    loadLogic().then(
      logic => current && setLogic(logic),
      error => current && setLoadError(error)
    )
    const read = async () => {
      await projectSnapshot.refresh()
      const result = new Map<string, string>()
      for (const path of projectSnapshot.getDocPaths()) {
        if (/\.(?:tex|ltx|rnw|sty|cls)$/i.test(path)) {
          result.set(path, projectSnapshot.getDocContents(path) ?? '')
        }
      }
      if (current) setFiles(result)
    }
    read()
      // the open file is enough to go on with
      .catch(debugConsole.error)
      .finally(() => current && setReading(false))
    return () => {
      current = false
    }
  }, [projectSnapshot])

  const openPath = (currentDocumentId && pathInFolder(currentDocumentId)) || ''
  const rootPath = rootDocId ? pathInFolder(rootDocId) : null
  const mainPath = open.hasPreamble ? openPath : (rootPath ?? openPath)

  /** What the document has now, with the open file as it is in the editor */
  const readNow = useCallback(
    ([, { documentTexts, readBoxes }]: Logic) => {
      const text = view.state.doc.toString()
      const all = new Map([...(files ?? []), [openPath, text]])
      const texts = documentTexts(all, mainPath)
      return readBoxes(all.get(mainPath) ?? null, [
        ...texts,
        ...(open.hasPreamble ? [] : [maskComments(text)]),
      ])
    },
    [files, mainPath, open.hasPreamble, openPath, view]
  )

  // the selection when the dialog opened; its place follows what others type
  const start = useMemo(() => {
    if (!logic) return null
    const [{ trimmed, wrapProblem }, { isInFrame }] = logic
    const doc = view.state.doc.toString()
    const { from, to } = view.state.selection.main
    const range = trimmed(doc, from, to)
    const isSelected = open.selection.trim() !== ''
    const selection = isSelected ? open.selection.trim() : ''
    // the cursor has left the selection when it ended in a formula
    const isCut = isSelected && doc.slice(range.from, range.to) !== selection
    return {
      selection,
      problem: !isSelected
        ? null
        : isCut
          ? ('cut' as const)
          : wrapProblem(doc, range.from, range.to),
      isInFrame: isInFrame(doc, from),
    }
  }, [logic, open.selection, view])

  const projectNow = useMemo(() => logic && readNow(logic), [logic, readNow])
  const labels = useMemo(
    () =>
      new Set(
        [view.state.doc.toString(), ...(files?.values() ?? [])].flatMap(text =>
          [...text.matchAll(/\\label\s*\{([^{}]*)\}/g)].map(match =>
            match[1].trim()
          )
        )
      ),
    [files, view]
  )

  const write = useCallback(
    (input: BoxInput) => {
      if (!logic || !start) return false
      if (view.state.readOnly || !view.dom.isConnected) {
        close()
        return false
      }
      const [
        { losesFloat, planBox, preambleFor, trimmed, wrapChanges, wrapProblem },
      ] = logic
      const { state } = view
      const doc = state.doc.toString()
      const boxes = readNow(logic)
      const plan = planBox(input, boxes)
      const preamble = preambleFor(doc, plan)
      const { from, to } = state.selection.main
      const range = trimmed(doc, from, to)
      let result
      if (
        start.selection &&
        !start.problem &&
        !losesFloat(input.kind, start.selection, boxes)
      ) {
        if (
          doc.slice(range.from, range.to) !== start.selection ||
          wrapProblem(doc, range.from, range.to)
        ) {
          return false
        }
        result = wrapChanges(doc, range.from, range.to, plan.code, preamble)
      } else {
        result = blockInsertion(
          doc,
          freePlace(state, to),
          plan.code,
          preamble,
          true
        )
      }
      view.dispatch({
        changes: result.changes,
        selection: { anchor: result.cursor },
        effects: EditorView.scrollIntoView(result.cursor, { y: 'center' }),
        annotations: isolateHistory.of('full'),
        userEvent: 'input.box-maker',
      })
      close()
      return true
    },
    [close, logic, readNow, start, view]
  )

  // the guard around the dialog says that it could not be loaded
  if (loadError) throw loadError
  if (!start || !projectNow) return null
  return (
    <Suspense fallback={null}>
      <BoxMakerModal
        project={projectNow}
        isReading={isReading}
        hasPreamble={open.hasPreamble}
        selection={start.selection}
        problem={start.problem}
        needsFrame={projectNow.beamer && !start.isInFrame}
        labels={labels}
        onInsert={write}
        onCancel={close}
      />
    </Suspense>
  )
}

export default BoxMakerController
