import { lazy, Suspense, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { isolateHistory } from '@codemirror/commands'
import { EditorView } from '@codemirror/view'
import { useCodeMirrorViewContext } from '@/features/source-editor/components/codemirror-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useProjectContext } from '@/shared/context/project-context'
import { retryImport } from '@/utils/retry-import'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { freePlace } from '../../../../editor-toolbox/frontend/js/free-place'
import { useInsertTool } from '../../../../editor-toolbox/frontend/js/use-insert-tool'
import type { PreambleNeeds } from '../../../../editor-toolbox/frontend/js/preamble-needs'
import { resultInsertion } from '../insertion'

const TextConverterDialog = lazy(() =>
  retryImport(() => import('./text-converter-dialog'))
)

// Rendered inside the editor: "Insert > Paste as LaTeX" turns notes, chat
// answers and text from a PDF or Word into LaTeX at the cursor
function TextConverterController() {
  const { t } = useTranslation()
  const view = useCodeMirrorViewContext()
  const { projectSnapshot, project } = useProjectContext()
  const { pathInFolder } = useFileTreePathContext()
  const { open, close } = useInsertTool({
    tool: 'text-converter',
    command: 'paste-as-latex',
    label: 'toolbox_text_converter',
    menuLabel: 'toolbox_text_converter',
    avoidBlocks: true,
  })

  const rootDocId = project?.rootDocId
  const readProject = useCallback(async () => {
    const path = rootDocId ? pathInFolder(rootDocId) : null
    if (!path) return null
    await projectSnapshot.refresh()
    const text = projectSnapshot.getDocContents(path)
    if (text === null) return null
    return {
      path,
      text,
      read: (name: string) => projectSnapshot.getDocContents(name),
    }
  }, [pathInFolder, projectSnapshot, rootDocId])

  const readFile = useCallback(() => view.state.doc.toString(), [view])

  const insert = useCallback(
    (latex: string, needs: PreambleNeeds, withHindi: boolean) => {
      if (view.state.readOnly || !view.dom.isConnected) {
        close()
        return
      }
      // the text and the cursor as they are now: others may have typed
      const { changes, cursor } = resultInsertion(
        view.state.doc.toString(),
        freePlace(view.state, view.state.selection.main.to),
        latex,
        needs,
        withHindi
      )
      view.dispatch({
        changes,
        selection: { anchor: cursor },
        effects: EditorView.scrollIntoView(cursor, { y: 'center' }),
        annotations: isolateHistory.of('full'),
        userEvent: 'input.text-converter',
      })
      close()
    },
    [close, view]
  )

  if (!open) return null
  return (
    <DialogGuard
      tool="text-converter"
      title={t('toolbox_text_converter')}
      onClose={close}
    >
      <Suspense fallback={null}>
        <TextConverterDialog
          hasPreamble={open.hasPreamble}
          compiler={project?.compiler}
          readFile={readFile}
          readProject={readProject}
          onInsert={insert}
          onCancel={close}
        />
      </Suspense>
    </DialogGuard>
  )
}

export default TextConverterController
