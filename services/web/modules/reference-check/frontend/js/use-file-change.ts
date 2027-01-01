import { useCallback, useRef } from 'react'
import { EditorView } from '@codemirror/view'
import { isolateHistory } from '@codemirror/commands'
import { useEditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { useEditorViewContext } from '@/features/ide-react/context/editor-view-context'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'

export type Change = { from: number; to: number; insert: string }
export type Outcome =
  | { status: 'done'; text: string }
  /** `gone`: the text is no longer there; `locked`: no file of the editor */
  | { status: 'gone' | 'locked' | 'failed' }

const WAIT = 10000
const STEP = 60

/**
 * Changes a file of the project in the editor, opening it first, as one step
 * of Undo. `changesFor` gets the text as it is at that moment.
 */
export function useFileChange() {
  const { view } = useEditorViewContext()
  const { currentDocument } = useEditorOpenDocContext()
  const { openDocWithId } = useEditorManagerContext()
  const { findEntityByPath } = useFileTreePathContext()
  const { trackedWrite } = usePermissionsContext()
  const latest = useRef({ view, currentDocument, trackedWrite })
  latest.current = { view, currentDocument, trackedWrite }

  return useCallback(
    async (
      path: string,
      changesFor: (text: string) => Change[] | null
    ): Promise<Outcome> => {
      const found = findEntityByPath(path)
      if (found?.type !== 'doc') return { status: 'locked' }
      const id = found.entity._id

      /** The editor once it shows this file, and not still the one before */
      const ready = () => {
        const { view, currentDocument, trackedWrite } = latest.current
        if (!view || !trackedWrite || view.state.readOnly) return null
        if (currentDocument?.doc_id !== id) return null
        return currentDocument.getSnapshot() === view.state.doc.toString()
          ? view
          : null
      }
      let editor = ready()
      if (!editor) {
        // opening also brings the editor back when only the PDF is shown
        await openDocWithId(id)
        for (let waited = 0; !editor && waited < WAIT; waited += STEP) {
          await new Promise(resolve => setTimeout(resolve, STEP))
          editor = ready()
        }
      }
      if (!editor) return { status: 'failed' }
      const changes = changesFor(editor.state.doc.toString())
      if (!changes || changes.length === 0) return { status: 'gone' }
      const set = editor.state.changes(
        [...changes].sort((a, b) => a.from - b.from)
      )
      editor.dispatch({
        changes: set,
        effects: EditorView.scrollIntoView(set.mapPos(changes[0].from), {
          y: 'center',
        }),
        userEvent: 'input.reference-check',
        // one step of its own for Undo
        annotations: isolateHistory.of('full'),
      })
      return { status: 'done', text: editor.state.doc.toString() }
    },
    [findEntityByPath, openDocWithId]
  )
}
