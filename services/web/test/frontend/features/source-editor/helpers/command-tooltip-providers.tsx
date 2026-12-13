import { FC, PropsWithChildren, ReactNode } from 'react'
import { render } from '@testing-library/react'
import sinon from 'sinon'
import { EditorSelection, EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { LanguageSupport } from '@codemirror/language'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import { commandTooltip } from '@/features/source-editor/extensions/command-tooltip'
import {
  CodeMirrorStateContext,
  CodeMirrorViewContext,
} from '@/features/source-editor/components/codemirror-context'
import { ProjectContext } from '@/shared/context/project-context'
import { EditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { EditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { FileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { ReferencesContext } from '@/features/ide-react/context/references-context'
import { AdvancedReferenceSearchResult } from '@/features/ide-react/references/types'

// jsdom has no layout, but CodeMirror measures text when placing a tooltip
const RangePrototype = window.Range.prototype
if (typeof RangePrototype.getClientRects !== 'function') {
  RangePrototype.getClientRects = () => [] as unknown as DOMRectList
  RangePrototype.getBoundingClientRect = () =>
    ({ left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 }) as DOMRect
}

export type MockFile = { id: string; path: string; content: string }

// A project snapshot that holds the given files as editable docs
export const mockSnapshot = (files: MockFile[]) => ({
  refresh: sinon.stub().resolves(),
  getDocPaths: () => files.map(file => file.path),
  getDocContents: (path: string) =>
    files.find(file => file.path === path)?.content ?? null,
})

// An editor showing `doc` with the cursor at the first `|`
export const createView = (docWithCursor: string) => {
  const anchor = docWithCursor.indexOf('|')
  const doc = docWithCursor.replace('|', '')
  return new EditorView({
    state: EditorState.create({
      doc,
      selection: EditorSelection.cursor(anchor),
      extensions: [new LanguageSupport(LaTeXLanguage), commandTooltip],
    }),
  })
}

export const renderInTooltipProviders = (
  view: EditorView,
  content: ReactNode,
  {
    files,
    currentDocId,
    search = async () => ({ hits: [] }),
  }: {
    files: MockFile[]
    currentDocId: string
    search?: (query: string) => Promise<AdvancedReferenceSearchResult>
  }
) => {
  const snapshot = mockSnapshot(files)
  const openDocWithId = sinon.stub().resolves()
  const searchLocalReferences = sinon.spy(search)

  const Providers: FC<PropsWithChildren> = ({ children }) => (
    <ProjectContext.Provider
      value={{ projectSnapshot: snapshot, projectId: 'project-1' } as any}
    >
      <EditorOpenDocContext.Provider
        value={{ currentDocumentId: currentDocId } as any}
      >
        <EditorManagerContext.Provider
          value={
            {
              openDocs: { awaitBufferedOps: sinon.stub().resolves() },
              openDocWithId,
            } as any
          }
        >
          <FileTreePathContext.Provider
            value={
              {
                findEntityByPath: (path: string) => {
                  const file = files.find(file => file.path === path)
                  return file
                    ? { type: 'doc', entity: { _id: file.id, name: path } }
                    : null
                },
                pathInFolder: (id: string) =>
                  files.find(file => file.id === id)?.path ?? null,
              } as any
            }
          >
            <ReferencesContext.Provider
              value={{
                referenceKeys: new Set(),
                indexAllReferences: async () => {},
                searchLocalReferences,
              }}
            >
              <CodeMirrorViewContext.Provider value={view}>
                <CodeMirrorStateContext.Provider value={view.state}>
                  {children}
                </CodeMirrorStateContext.Provider>
              </CodeMirrorViewContext.Provider>
            </ReferencesContext.Provider>
          </FileTreePathContext.Provider>
        </EditorManagerContext.Provider>
      </EditorOpenDocContext.Provider>
    </ProjectContext.Provider>
  )

  const result = render(<Providers>{content}</Providers>)

  return {
    ...result,
    snapshot,
    openDocWithId,
    searchLocalReferences,
    // re-render after the editor state changes
    update: () => result.rerender(<Providers>{content}</Providers>),
  }
}
