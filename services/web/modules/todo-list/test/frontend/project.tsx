// A project with one file open in a real editor, for the tests of the windows
// that read the whole project
import { FC, PropsWithChildren, ReactElement } from 'react'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { history } from '@codemirror/commands'
import { renderWithEditorContext } from '../../../../test/frontend/helpers/render-with-context'
import { EditorViewContext } from '@/features/ide-react/context/editor-view-context'
import { EditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'

export const editorWith = (doc: string, cursor = 0) =>
  new EditorView({
    state: EditorState.create({
      doc,
      selection: { anchor: cursor },
      extensions: [history()],
    }),
  })

/** Shows a window in a project of main.tex, chapter.tex and pictures */
export function renderInProject(
  ui: ReactElement,
  { view, path = 'main.tex' }: { view: EditorView | null; path?: string },
  options: object = {}
) {
  const id = path.replace('.tex', '-id')
  const View: FC<PropsWithChildren> = ({ children }) => (
    <EditorViewContext.Provider value={{ view, setView: () => {} }}>
      {children}
    </EditorViewContext.Provider>
  )
  const OpenDoc: FC<PropsWithChildren> = ({ children }) => (
    <EditorOpenDocContext.Provider
      value={
        {
          currentDocumentId: view ? id : null,
          openDocName: path,
          currentDocument: view && {
            doc_id: id,
            getSnapshot: () => view.state.doc.toString(),
          },
          setCurrentDocumentId: () => {},
          setOpenDocName: () => {},
          setCurrentDocument: () => {},
        } as any
      }
    >
      {children}
    </EditorOpenDocContext.Provider>
  )
  return renderWithEditorContext(
    <View>
      <OpenDoc>{ui}</OpenDoc>
    </View>,
    {
      rootFolder: [
        {
          _id: 'root-folder-id',
          name: 'rootFolder',
          docs: [
            { _id: 'main-id', name: 'main.tex' },
            { _id: 'chapter-id', name: 'chapter.tex' },
          ],
          folders: [],
          fileRefs: [
            { _id: 'rig-id', name: 'rig.png', hash: 'abc' },
            { _id: 'plot-id', name: 'plot.pdf', hash: 'def' },
          ],
        },
      ],
      ...options,
    } as any
  )
}
