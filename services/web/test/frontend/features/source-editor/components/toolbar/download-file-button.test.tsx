import { expect } from 'chai'
import sinon from 'sinon'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { EditorState } from '@codemirror/state'
import { ToolbarLayout } from '@/features/source-editor/components/toolbar/toolbar-layout'
import DownloadFileButton from '@/features/source-editor/components/toolbar/download-file-button'
import {
  CodeMirrorStateContext,
  CodeMirrorViewContext,
} from '@/features/source-editor/components/codemirror-context'
import { ConnectionContext } from '@/features/ide-react/context/connection-context'
import { IdeReactContext } from '@/features/ide-react/context/ide-react-context'
import { UnsavedDocsContext } from '@/features/ide-react/context/unsaved-docs-context'
import { EditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { EditorPropertiesContext } from '@/features/ide-react/context/editor-properties-context'
import { ProjectContext } from '@/shared/context/project-context'
import { SplitTestProvider } from '@/shared/context/split-test-context'
import { LayoutContext } from '@/shared/context/layout-context'

function createMockSocket() {
  const listeners = new Map<string, Set<(...args: any[]) => void>>()
  return {
    socket: { transport: { name: 'websocket' } },
    on(event: string, listener: (...args: any[]) => void) {
      if (!listeners.has(event)) listeners.set(event, new Set())
      listeners.get(event)!.add(listener)
    },
    removeListener(event: string, listener: (...args: any[]) => void) {
      listeners.get(event)?.delete(listener)
    },
    receive(event: string, ...args: any[]) {
      listeners.get(event)?.forEach(listener => listener(...args))
    },
  }
}

type HarnessProps = {
  isSavingStalled?: boolean
  isConnected?: boolean
  error?: string
  socket?: ReturnType<typeof createMockSocket>
  standalone?: boolean
}

function Harness({
  isSavingStalled = true,
  isConnected = false,
  error = '',
  socket = createMockSocket(),
  standalone = false,
}: HarnessProps) {
  const state = EditorState.create({ doc: 'unsaved toolbar text' })
  const view = { state } as any

  return (
    <SplitTestProvider>
      <ConnectionContext.Provider
        value={
          {
            socket,
            isConnected,
            connectionState: {
              readyState: isConnected ? WebSocket.OPEN : WebSocket.CLOSED,
              forceDisconnected: error !== '',
              inactiveDisconnect: false,
              reconnectAt: null,
              forcedDisconnectDelay: 0,
              lastConnectionAttempt: 0,
              error,
            },
          } as any
        }
      >
        <IdeReactContext.Provider value={{ outOfSync: false } as any}>
          <UnsavedDocsContext.Provider
            value={{
              unsavedDocs: new Map(),
              isSavingStalled,
              isLocked: false,
            }}
          >
            <ProjectContext.Provider
              value={{ features: { trackChangesVisible: false } } as any}
            >
              <EditorOpenDocContext.Provider
                value={{ openDocName: 'main.tex' } as any}
              >
                <EditorPropertiesContext.Provider
                  value={{ showVisual: false, setShowVisual: () => {} } as any}
                >
                  <LayoutContext.Provider
                    value={
                      {
                        view: 'editor',
                        setView: () => {},
                        pdfPreviewOpen: false,
                        pdfLayout: 'sideBySide',
                      } as any
                    }
                  >
                    <CodeMirrorStateContext.Provider value={state}>
                      <CodeMirrorViewContext.Provider value={view}>
                        {standalone ? (
                          <DownloadFileButton />
                        ) : (
                          <ToolbarLayout.Right
                            canSearchInFile={false}
                            canUseWritefull={false}
                          />
                        )}
                      </CodeMirrorViewContext.Provider>
                    </CodeMirrorStateContext.Provider>
                  </LayoutContext.Provider>
                </EditorPropertiesContext.Provider>
              </EditorOpenDocContext.Provider>
            </ProjectContext.Provider>
          </UnsavedDocsContext.Provider>
        </IdeReactContext.Provider>
      </ConnectionContext.Provider>
    </SplitTestProvider>
  )
}

describe('Toolbar download during stalled connection', function () {
  let originalCreateObjectURL: typeof URL.createObjectURL
  let originalRevokeObjectURL: typeof URL.revokeObjectURL
  let createObjectURL: sinon.SinonStub
  let clickLink: sinon.SinonStub

  beforeEach(function () {
    window.metaAttributesCache = new Map()
    window.metaAttributesCache.set('ol-splitTestVariants', {
      'intermittent-connection-improvements': 'enabled',
    })
    window.metaAttributesCache.set('ol-ExposedSettings', {
      validRootDocExtensions: ['.tex'],
    })
    originalCreateObjectURL = window.URL.createObjectURL
    originalRevokeObjectURL = window.URL.revokeObjectURL
    createObjectURL = sinon.stub().returns('blob:toolbar')
    window.URL.createObjectURL = createObjectURL
    window.URL.revokeObjectURL = sinon.stub()
    clickLink = sinon.stub(window.HTMLAnchorElement.prototype, 'click')
  })

  afterEach(function () {
    clickLink.restore()
    window.URL.createObjectURL = originalCreateObjectURL
    window.URL.revokeObjectURL = originalRevokeObjectURL
  })

  it('offers the download while stalled with access and downloads the text', async function () {
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'Download file' }))
    expect(clickLink).to.have.been.calledOnce
    expect(createObjectURL).to.have.been.calledOnce
    await new Promise(resolve => setTimeout(resolve, 0))
  })

  it('keeps the download during a maintenance forced disconnect', function () {
    render(<Harness error="maintenance" />)
    screen.getByRole('button', { name: 'Download file' })
  })

  for (const error of ['not-logged-in', 'project-deleted']) {
    it(`hides the toolbar download after ${error}`, function () {
      render(<Harness error={error} />)
      expect(screen.queryByRole('button', { name: 'Download file' })).to.equal(
        null
      )
    })

    it(`hides standalone DownloadFileButton after ${error}`, function () {
      render(<Harness error={error} standalone />)
      expect(screen.queryByRole('button', { name: 'Download file' })).to.equal(
        null
      )
    })
  }

  it('hides the download when project:access:revoked arrives before stalling', function () {
    const socket = createMockSocket()
    const { rerender } = render(
      <Harness socket={socket} isSavingStalled={false} isConnected />
    )
    act(() => {
      socket.receive('project:access:revoked')
    })
    rerender(<Harness socket={socket} isSavingStalled isConnected={false} />)
    expect(screen.queryByRole('button', { name: 'Download file' })).to.equal(
      null
    )
  })
})
