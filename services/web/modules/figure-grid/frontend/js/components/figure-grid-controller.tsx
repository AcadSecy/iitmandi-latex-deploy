import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import { useCodeMirrorViewContext } from '@/features/source-editor/components/codemirror-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useFileTreeData } from '@/shared/context/file-tree-data-context'
import { useProjectContext } from '@/shared/context/project-context'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { debugConsole } from '@/utils/debugging'
import { retryImport } from '@/utils/retry-import'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { useInsertTool } from '../../../../editor-toolbox/frontend/js/use-insert-tool'
import type { OpenTool } from '../../../../editor-toolbox/frontend/js/use-insert-tool'
import type { PreambleNeeds } from '../../../../editor-toolbox/frontend/js/preamble-needs'
import {
  documentEnd,
  outsideBlocks,
} from '../../../../iitmandi-logo/frontend/js/logo-insertion'
import { documentBodyStart } from '../../../../page-setup/frontend/js/preamble'

const FigureGridModal = lazy(() =>
  retryImport(() => import('./figure-grid-modal'))
)

const LISTS = /^(?:itemize|enumerate|description)$/

// Rendered inside the editor: "Insert > Pictures side by side"
function FigureGridController() {
  const { t } = useTranslation()
  const view = useCodeMirrorViewContext()
  const { open, insert, close } = useInsertTool({
    tool: 'figure-grid',
    command: 'insert-figure-grid',
    label: 'toolbox_figure_grid',
    menuLabel: 'toolbox_figure_grid',
    avoidBlocks: true,
  })

  const insertFigure = useCallback(
    (code: string, needs: PreambleNeeds) => {
      if (view.state.readOnly || !view.dom.isConnected) {
        close()
        return
      }
      // a figure can't go into another one; the shared insertion only moves
      // out of it for a figure of one column
      const doc = view.state.doc.toString()
      const bodyStart = documentBodyStart(doc)
      const at = view.state.selection.main.to
      if (bodyStart === -1 || at > bodyStart) {
        const end = bodyStart === -1 ? -1 : documentEnd(doc, bodyStart)
        const free = outsideBlocks(
          end === -1 ? doc : doc.slice(0, end),
          bodyStart === -1 ? 0 : doc.indexOf('}', bodyStart) + 1,
          at,
          LISTS
        )
        if (free !== at) view.dispatch({ selection: { anchor: free } })
      }
      insert(code, needs)
    },
    [close, insert, view]
  )

  if (!open) return null
  return (
    <DialogGuard
      tool="figure-grid"
      title={t('toolbox_figure_grid')}
      onClose={close}
    >
      <OpenFigureGrid open={open} onInsert={insertFigure} onCancel={close} />
    </DialogGuard>
  )
}

// Reads what the dialog needs of the project, once it is open
function OpenFigureGrid({
  open,
  onInsert,
  onCancel,
}: {
  open: OpenTool
  onInsert: (code: string, needs: PreambleNeeds) => void
  onCancel: () => void
}) {
  const view = useCodeMirrorViewContext()
  const { fileTreeData } = useFileTreeData()
  const { previewByPath, pathInFolder } = useFileTreePathContext()
  const { currentDocumentId } = useEditorOpenDocContext()
  const { projectSnapshot, project } = useProjectContext()
  const rootDocId = project?.rootDocId
  const [texts, setTexts] = useState<Map<string, string> | null>(null)

  useEffect(() => {
    let current = true
    const read = async () => {
      const result = new Map<string, string>()
      try {
        await projectSnapshot.refresh()
        for (const path of projectSnapshot.getDocPaths()) {
          if (/\.(?:tex|ltx|rnw|tikz)$/i.test(path)) {
            result.set(path, projectSnapshot.getDocContents(path) ?? '')
          }
        }
      } catch (error) {
        // the open file is enough to go on with
        debugConsole.error(error)
      }
      if (current) setTexts(result)
    }
    read()
    return () => {
      current = false
    }
  }, [projectSnapshot])

  const openPath = currentDocumentId ? pathInFolder(currentDocumentId) : null
  const rootPath = rootDocId ? pathInFolder(rootDocId) : null
  const main = useMemo(
    () =>
      open.hasPreamble
        ? { path: openPath ?? '', text: view.state.doc.toString() }
        : {
            path: rootPath ?? '',
            text: (rootPath && texts?.get(rootPath)) || null,
          },
    [open.hasPreamble, openPath, rootPath, texts, view]
  )
  const texFiles = useMemo(
    () =>
      [...(texts ?? [])]
        .filter(([path]) => path !== openPath)
        .map(([, text]) => text),
    [openPath, texts]
  )
  const editor = useMemo(
    () => ({
      text: () => view.state.doc.toString(),
      before: () => view.state.sliceDoc(0, view.state.selection.main.to),
    }),
    [view]
  )
  // the tree is there before the editor is
  if (!fileTreeData) return null
  return (
    <Suspense fallback={null}>
      <FigureGridModal
        files={fileTreeData}
        previewByPath={previewByPath}
        mainPath={main.path}
        main={main.text}
        hasPreamble={open.hasPreamble}
        otherTexts={texFiles}
        editor={editor}
        selection={open.selection}
        onInsert={onInsert}
        onCancel={onCancel}
      />
    </Suspense>
  )
}

export default FigureGridController
