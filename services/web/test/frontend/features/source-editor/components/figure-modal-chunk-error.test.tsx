import Module from 'node:module'
import { expect } from 'chai'
import sinon from 'sinon'
import { act, cleanup, render, screen } from '@testing-library/react'
import { ErrorBoundary } from 'react-error-boundary'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { FigureModalSource } from '@/features/source-editor/components/figure-modal/figure-modal-context'
import { CodeMirrorViewContext } from '@/features/source-editor/components/codemirror-context'
import { SplitTestProvider } from '@/shared/context/split-test-context'
import { UserSettingsProvider } from '@/shared/context/user-settings-context'
import { FileTreeDataContext } from '@/shared/context/file-tree-data-context'
import { ProjectContext } from '@/shared/context/project-context'
import { PermissionsContext } from '@/features/ide-react/context/permissions-context'

function chunkLoadError(chunk: string) {
  const err = new Error(`Loading chunk ${chunk} failed.`)
  err.name = 'ChunkLoadError'
  return err
}

function stubModuleLoadError(match: string, error: Error) {
  const originalLoad = (Module as any)._load
  return sinon.stub(Module as any, '_load').callsFake(function (
    this: unknown,
    ...args: unknown[]
  ) {
    const [request, parent, isMain] = args
    if (typeof request === 'string' && request.includes(match)) {
      throw error
    }
    return originalLoad.call(this, request, parent, isMain)
  })
}

function loadFresh(specifier: string) {
  const resolved = require.resolve(specifier)
  const previous = require.cache[resolved]
  delete require.cache[resolved]
  return {
    exports: require(resolved),
    restore() {
      if (previous) {
        require.cache[resolved] = previous
      } else {
        delete require.cache[resolved]
      }
    },
  }
}

describe('FigureModal missing chunk', function () {
  let view: EditorView | undefined

  afterEach(function () {
    cleanup()
    view?.destroy()
    view = undefined
    sinon.restore()
  })

  it('keeps the source editor alive and asks to refresh when the modal chunk is missing', async function () {
    const clock = sinon.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout'],
    })
    const consoleError = sinon.stub(console, 'error')
    stubModuleLoadError(
      'figure-modal-body',
      chunkLoadError('figure-modal-body')
    )
    const fresh = loadFresh(
      '../../../../../frontend/js/features/source-editor/components/figure-modal/figure-modal'
    )
    const { FigureModal } = fresh.exports
    view = new EditorView({ state: EditorState.create({ doc: 'hello' }) })

    try {
      render(
        <ErrorBoundary
          fallback={<div data-testid="editor-crashed">Editor crashed</div>}
        >
          <ProjectContext.Provider value={{ projectId: 'proj-1' } as any}>
            <PermissionsContext.Provider
              value={{
                read: true,
                write: true,
                admin: false,
                comment: true,
                resolveOwnComments: false,
                resolveAllComments: false,
                trackedWrite: true,
                labelVersion: false,
              }}
            >
              <FileTreeDataContext.Provider
                value={
                  {
                    fileTreeData: {
                      _id: 'root',
                      name: 'root',
                      docs: [],
                      fileRefs: [],
                      folders: [],
                    },
                    fileCount: 0,
                    fileTreeReadOnly: false,
                  } as any
                }
              >
                <CodeMirrorViewContext.Provider value={view}>
                  <SplitTestProvider>
                    <UserSettingsProvider>
                      <FigureModal />
                      <div data-testid="editor-alive">Editor alive</div>
                    </UserSettingsProvider>
                  </SplitTestProvider>
                </CodeMirrorViewContext.Provider>
              </FileTreeDataContext.Provider>
            </PermissionsContext.Provider>
          </ProjectContext.Provider>
        </ErrorBoundary>
      )

      act(() => {
        window.dispatchEvent(
          new CustomEvent('figure-modal:open', {
            detail: { source: FigureModalSource.FILE_UPLOAD },
          })
        )
      })

      const flush = () => new Promise<void>(resolve => setImmediate(resolve))
      for (const ms of [1000, 2000, 4000, 8000, 8000, 8000]) {
        await act(async () => {
          await flush()
          clock.tick(ms)
          await flush()
        })
      }
      for (let i = 0; i < 5; i++) {
        await act(async () => {
          await flush()
        })
      }

      expect(screen.getByText('Please refresh the page to continue.')).to.exist
      expect(screen.getByRole('button', { name: 'Refresh' })).to.exist
      expect(screen.queryByTestId('editor-crashed')).to.equal(null)
      expect(screen.getByTestId('editor-alive')).to.exist
    } finally {
      cleanup()
      clock.restore()
      fresh.restore()
      consoleError.restore()
    }
  })
})
