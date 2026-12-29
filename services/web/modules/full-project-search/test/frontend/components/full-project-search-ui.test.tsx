import { expect } from 'chai'
import sinon from 'sinon'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { ProjectContext } from '@/shared/context/project-context'
import { LayoutContext } from '@/shared/context/layout-context'
import { UserSettingsContext } from '@/shared/context/user-settings-context'
import { UserContext } from '@/shared/context/user-context'
import { SplitTestProvider } from '@/shared/context/split-test-context'
import { EditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { EditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { PermissionsContext } from '@/features/ide-react/context/permissions-context'
import { EditorPropertiesContext } from '@/features/ide-react/context/editor-properties-context'
import { RailProvider } from '@/features/ide-react/context/rail-context'
import { FileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import FullProjectSearchUI from '../../../frontend/js/components/full-project-search-ui'
import type { ReplaceableDoc } from '../../../frontend/js/util/replace-all'
import type { ShareJsTextOp } from '../../../frontend/js/util/replace'

class FakeDoc implements ReplaceableDoc {
  content: string
  submitted: ShareJsTextOp[][] = []
  buffered = false
  listeners: Record<string, ((...args: any[]) => void)[]> = {}

  constructor(content: string) {
    this.content = content
  }

  join(callback: (error?: Error) => void) {
    callback()
  }

  isHistoryOT() {
    return false
  }

  getSnapshot() {
    return this.content
  }

  setTrackChangesUserId() {}

  submitOp(...ops: ShareJsTextOp[]) {
    this.submitted.push(ops)
    for (const op of ops) {
      if ('d' in op) {
        this.content =
          this.content.slice(0, op.p) + this.content.slice(op.p + op.d.length)
      } else {
        this.content =
          this.content.slice(0, op.p) + op.i + this.content.slice(op.p)
      }
    }
    this.buffered = true
  }

  flush() {
    this.buffered = false
  }

  hasBufferedOps() {
    return this.buffered
  }

  leaveAndCleanUpPromise() {
    return Promise.resolve()
  }

  on(event: string, callback: (...args: any[]) => void) {
    ;(this.listeners[event] ??= []).push(callback)
  }

  off(event: string, callback: (...args: any[]) => void) {
    this.listeners[event] = (this.listeners[event] ?? []).filter(
      listener => listener !== callback
    )
  }
}

describe('<FullProjectSearchUI /> replace all with concurrent file changes', function () {
  beforeEach(function () {
    // Node's AbortSignal.any() refuses the signals of jsdom
    sinon.stub(AbortSignal, 'any').callsFake(signals => signals[0])
  })

  afterEach(function () {
    cleanup()
    sinon.restore()
  })

  const renderSearch = (
    contents: Record<string, string>,
    entities: Record<string, { _id: string; name: string }>,
    docs: Record<string, FakeDoc>
  ) => {
    const projectSnapshot = {
      refresh: sinon.stub().resolves(),
      getDocPaths: () => Object.keys(contents),
      getDocContents: (path: string) => contents[path] ?? null,
    }
    const openDocs = {
      awaitBufferedOps: sinon.stub().resolves(),
      has: () => false,
      getDocument: (docId: string) => docs[docId],
      isCurrentInstance: () => true,
    }
    return render(
      <SplitTestProvider>
        <ProjectContext.Provider
          value={{ projectId: 'project-1', projectSnapshot } as any}
        >
          <LayoutContext.Provider
            value={{ setProjectSearchIsOpen: sinon.stub() } as any}
          >
            <UserSettingsContext.Provider
              value={
                {
                  userSettings: {
                    fontFamily: 'monaco',
                    fontSize: 12,
                    overallTheme: 'light-',
                  },
                } as any
              }
            >
              <UserContext.Provider value={{ id: 'user-1' } as any}>
                <PermissionsContext.Provider
                  value={{ write: true, trackedWrite: true } as any}
                >
                  <EditorPropertiesContext.Provider
                    value={{ wantTrackChanges: false } as any}
                  >
                    <EditorOpenDocContext.Provider
                      value={{ currentDocument: null } as any}
                    >
                      <EditorManagerContext.Provider
                        value={
                          {
                            openDocs,
                            openDocWithId: sinon.stub(),
                            openFileWithId: sinon.stub(),
                          } as any
                        }
                      >
                        <FileTreePathContext.Provider
                          value={
                            {
                              pathInFolder: () => null,
                              findEntityByPath: (path: string) =>
                                entities[path]
                                  ? { type: 'doc', entity: entities[path] }
                                  : undefined,
                            } as any
                          }
                        >
                          <RailProvider>
                            <FullProjectSearchUI />
                          </RailProvider>
                        </FileTreePathContext.Provider>
                      </EditorManagerContext.Provider>
                    </EditorOpenDocContext.Provider>
                  </EditorPropertiesContext.Provider>
                </PermissionsContext.Provider>
              </UserContext.Provider>
            </UserSettingsContext.Provider>
          </LayoutContext.Provider>
        </ProjectContext.Provider>
      </SplitTestProvider>
    )
  }

  it('reports a file that was deleted or renamed before Replace All is confirmed', async function () {
    const contents = {
      'main.tex': 'oldword',
      'chapters/gone.tex': 'oldword',
    }
    const entities: Record<string, { _id: string; name: string }> = {
      'main.tex': { _id: 'doc-main', name: 'main.tex' },
      'chapters/gone.tex': { _id: 'doc-gone', name: 'gone.tex' },
    }
    const docs = {
      'doc-main': new FakeDoc('oldword'),
      'doc-gone': new FakeDoc('oldword'),
    }

    renderSearch(contents, entities, docs)

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search' }), {
      target: { value: 'oldword' },
    })
    fireEvent.change(screen.getByRole('textbox', { name: 'Replace with' }), {
      target: { value: 'newword' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Replace All' }))

    const dialog = await screen.findByRole('alertdialog')
    expect(dialog.textContent).to.include('Replace 2 results in 2 files?')

    // Collaborator deletes chapters/gone.tex before the user confirms
    delete entities['chapters/gone.tex']
    delete (contents as Record<string, string>)['chapters/gone.tex']

    fireEvent.click(
      dialog.querySelector('button.btn-danger') as HTMLButtonElement
    )

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).to.include(
        'Not changed: chapters/gone.tex'
      )
    )
    expect(docs['doc-main'].content).to.equal('newword')
    expect(docs['doc-gone'].submitted).to.have.length(0)
  })

  it('refuses to replace a different file moved onto the same path before confirmation', async function () {
    const contents: Record<string, string> = {
      'chapter.tex': 'oldword',
    }
    const entities: Record<string, { _id: string; name: string }> = {
      'chapter.tex': { _id: 'doc-original', name: 'chapter.tex' },
    }
    const docs = {
      'doc-original': new FakeDoc('oldword'),
      'doc-other': new FakeDoc('oldword'),
    }

    renderSearch(contents, entities, docs)

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search' }), {
      target: { value: 'oldword' },
    })
    fireEvent.change(screen.getByRole('textbox', { name: 'Replace with' }), {
      target: { value: 'newword' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Replace All' }))

    const dialog = await screen.findByRole('alertdialog')
    expect(dialog.textContent).to.include('Replace 1 result in 1 file?')

    // Collaborator deletes the original file and moves a different file to its path
    entities['chapter.tex'] = { _id: 'doc-other', name: 'chapter.tex' }

    fireEvent.click(
      dialog.querySelector('button.btn-danger') as HTMLButtonElement
    )

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).to.include(
        'Not changed: chapter.tex'
      )
    )
    expect(docs['doc-other'].submitted).to.have.length(0)
    expect(docs['doc-original'].submitted).to.have.length(0)
  })
})
