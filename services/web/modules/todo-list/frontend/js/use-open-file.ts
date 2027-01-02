import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { useEditorViewContext } from '@/features/ide-react/context/editor-view-context'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import type { EditorView } from '@codemirror/view'

const TEX = /\.(?:tex|ltx|rnw|tikz|pgf|sty|cls)$/i

/** The LaTeX file that is open in the editor and may be changed, or null */
export function useOpenFile(): { path: string; view: EditorView } | null {
  const { view } = useEditorViewContext()
  const { currentDocumentId, currentDocument } = useEditorOpenDocContext()
  const { trackedWrite } = usePermissionsContext()
  const { pathInFolder } = useFileTreePathContext()
  const path = currentDocumentId ? pathInFolder(currentDocumentId) : null
  if (
    !path ||
    !view ||
    !trackedWrite ||
    view.state.readOnly ||
    currentDocument?.doc_id !== currentDocumentId ||
    !TEX.test(path)
  ) {
    return null
  }
  return { path, view }
}
