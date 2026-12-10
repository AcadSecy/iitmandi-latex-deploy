import { expect } from 'chai'
import sinon from 'sinon'
import { FC, useCallback, useMemo, useState } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { UnsavedDocs } from '@/features/ide-react/components/unsaved-docs/unsaved-docs'
import { UnsavedDocsProvider } from '@/features/ide-react/context/unsaved-docs-context'
import { GlobalAlertsProvider } from '@/features/ide-react/context/global-alerts-context'
import { FileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { ConnectionContext } from '@/features/ide-react/context/connection-context'
import { EditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { IdeReactContext } from '@/features/ide-react/context/ide-react-context'
import { SplitTestProvider } from '@/shared/context/split-test-context'
import type { PermissionsLevel } from '@/features/ide-react/types/permissions'

// The unsaved-change provider and alerts together, with the editor's open
// documents replaced by a stand-in that holds each document's local text and
// the age of its oldest unsaved edit. The provider polls once a second, so
// the clock is faked and moved forward by whole seconds.

const MULTI_BYTE =
  '\\section{नमस्ते}\nCafe\u0301 and caf\u00e9, 数学 \u{1d4b3}.\tend\n'

type FakeDoc = { name: string; path: string; text: string; since: number }

class FakeOpenDocs {
  docs = new Map<string, FakeDoc>()

  edit(docId: string, name: string, text: string, path = name) {
    this.docs.set(docId, { name, path, text, since: performance.now() })
  }

  // the server acknowledged everything for this document
  acknowledge(docId: string) {
    this.docs.delete(docId)
  }

  unsavedDocs() {
    return [...this.docs.entries()].map(([docId, doc]) => ({
      doc_id: docId,
      getInflightOpCreatedAt: () => undefined,
      getPendingOpCreatedAt: () => doc.since,
    }))
  }

  hasUnsavedChanges() {
    return this.docs.size > 0
  }

  getUnsavedSnapshot(docId: string) {
    return this.docs.get(docId)?.text
  }

  getUnsavedOpsSize() {
    return { pendingOpsLength: this.docs.size, inflightOpsLength: 0 }
  }
}

function makeSocket() {
  const listeners = new Map<string, Set<(...args: any[]) => void>>()
  return {
    socket: { transport: { name: 'websocket' } },
    emit: sinon.stub(),
    on(event: string, listener: (...args: any[]) => void) {
      if (!listeners.has(event)) listeners.set(event, new Set())
      listeners.get(event)!.add(listener)
    },
    removeListener(event: string, listener: (...args: any[]) => void) {
      listeners.get(event)?.delete(listener)
    },
  }
}

type HarnessProps = {
  openDocs: FakeOpenDocs
  socket: ReturnType<typeof makeSocket>
  isConnected: boolean
  error?: string
  onSetPermissionsLevel: (level: PermissionsLevel) => void
}

const Harness: FC<HarnessProps> = ({
  openDocs,
  socket,
  isConnected,
  error = '',
  onSetPermissionsLevel,
}) => {
  const [permissionsLevel, setPermissionsLevelState] =
    useState<PermissionsLevel>('owner')
  const [debugTimers] = useState(() => ({ current: {} }))

  // stable, like the state setter the real IdeReactContext provides
  const setPermissionsLevel = useCallback(
    (level: PermissionsLevel) => {
      onSetPermissionsLevel(level)
      setPermissionsLevelState(level)
    },
    [onSetPermissionsLevel]
  )

  const ideReactContextValue = useMemo(
    () =>
      ({
        permissionsLevel,
        setPermissionsLevel,
        reportError: () => {},
      }) as any,
    [permissionsLevel, setPermissionsLevel]
  )

  const connectionContextValue = {
    socket,
    isConnected,
    connectionState: {
      readyState: isConnected ? WebSocket.OPEN : WebSocket.CLOSED,
      forceDisconnected: error !== '',
      forcedDisconnectDelay: 0,
      error,
    },
    isStillReconnecting: false,
    secondsUntilReconnect: () => 0,
    tryReconnectNow: () => {},
    registerUserActivity: () => {},
    closeConnection: () => {},
    getSocketDebuggingInfo: () => ({}),
  } as any

  const fileTreePathContextValue = {
    dirname: () => '',
    pathInFolder: (docId: string) => openDocs.docs.get(docId)?.path ?? null,
    findEntityByPath: (path: string) => {
      for (const [docId, doc] of openDocs.docs) {
        if (doc.path === path) {
          return {
            entity: { _id: docId, name: doc.name },
            type: 'doc' as const,
          } as any
        }
      }
      return null
    },
    previewByPath: () => null,
  }

  return (
    <SplitTestProvider>
      <GlobalAlertsProvider>
        <ConnectionContext.Provider value={connectionContextValue}>
          <IdeReactContext.Provider value={ideReactContextValue}>
            <EditorManagerContext.Provider
              value={{ openDocs, debugTimers } as any}
            >
              <FileTreePathContext.Provider value={fileTreePathContextValue}>
                <UnsavedDocsProvider>
                  <UnsavedDocs />
                </UnsavedDocsProvider>
              </FileTreePathContext.Provider>
            </EditorManagerContext.Provider>
          </IdeReactContext.Provider>
        </ConnectionContext.Provider>
      </GlobalAlertsProvider>
    </SplitTestProvider>
  )
}

const downloadButton = (name: string) =>
  screen.queryByRole('button', { name: `Download local copy of ${name}` })

// jsdom's Blob has no arrayBuffer()
const readBytes = (blob: Blob) =>
  new Promise<Uint8Array>((resolve, reject) => {
    const reader = new window.FileReader()
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer))
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(blob)
  })

const leavingIsBlocked = () => {
  const event = new window.Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

describe('Unsaved changes: local copy, leave warning and lock', function () {
  let clock: sinon.SinonFakeTimers
  let openDocs: FakeOpenDocs
  let socket: ReturnType<typeof makeSocket>
  let setPermissionsLevel: sinon.SinonSpy
  let storageWrites: sinon.SinonSpy
  let createObjectURL: sinon.SinonStub
  let clickLink: sinon.SinonStub
  let originalCreateObjectURL: typeof URL.createObjectURL
  let originalRevokeObjectURL: typeof URL.revokeObjectURL
  let props: HarnessProps

  const tick = (seconds = 1) => {
    for (let i = 0; i < seconds; i++) {
      act(() => {
        clock.tick(1000)
      })
    }
  }

  const mount = (overrides: Partial<HarnessProps> = {}) => {
    props = {
      openDocs,
      socket,
      isConnected: false,
      onSetPermissionsLevel: setPermissionsLevel,
      ...overrides,
    }
    const result = render(<Harness {...props} />)
    const update = (changes: Partial<HarnessProps>) => {
      props = { ...props, ...changes }
      result.rerender(<Harness {...props} />)
    }
    return { update }
  }

  // what the browser receives when the button is clicked
  const download = async (name: string) => {
    createObjectURL.resetHistory()
    clickLink.resetHistory()
    fireEvent.click(downloadButton(name)!)
    expect(clickLink).to.have.been.calledOnce
    expect(createObjectURL).to.have.been.calledOnce
    const link: HTMLAnchorElement = clickLink.firstCall.thisValue
    const blob: Blob = createObjectURL.firstCall.args[0]
    return { filename: link.download, bytes: await readBytes(blob) }
  }

  beforeEach(function () {
    window.metaAttributesCache.set('ol-user', { features: {} })
    window.metaAttributesCache.set('ol-splitTestVariants', {})
    window.localStorage.clear()
    window.sessionStorage.clear()
    // setImmediate stays real: jsdom's FileReader reads blobs with it
    clock = sinon.useFakeTimers({
      toFake: [
        'setTimeout',
        'clearTimeout',
        'setInterval',
        'clearInterval',
        'Date',
        'performance',
      ],
    })
    // the page has been open a while: the provider ignores an edit time of 0
    clock.tick(60_000)
    openDocs = new FakeOpenDocs()
    socket = makeSocket()
    setPermissionsLevel = sinon.spy()
    storageWrites = sinon.spy(window.Storage.prototype, 'setItem')
    // jsdom has no object URLs
    originalCreateObjectURL = window.URL.createObjectURL
    originalRevokeObjectURL = window.URL.revokeObjectURL
    createObjectURL = sinon.stub().returns('blob:local-copy')
    window.URL.createObjectURL = createObjectURL
    window.URL.revokeObjectURL = sinon.stub()
    clickLink = sinon.stub(window.HTMLAnchorElement.prototype, 'click')
  })

  afterEach(function () {
    clickLink.restore()
    window.URL.createObjectURL = originalCreateObjectURL
    window.URL.revokeObjectURL = originalRevokeObjectURL
    storageWrites.restore()
    clock.restore()
  })

  it('downloads the buffered text byte for byte as UTF-8 while offline', async function () {
    openDocs.edit('doc1', 'main.tex', MULTI_BYTE)
    mount()
    tick()

    screen.getByText('Changes to main.tex are waiting to sync.')
    const { filename, bytes } = await download('main.tex')

    expect(filename).to.equal('unsaved-main.tex')
    expect(Array.from(bytes)).to.deep.equal(
      Array.from(new TextEncoder().encode(MULTI_BYTE))
    )
    // no byte-order mark, and the combining accent was not normalised away
    expect(Array.from(bytes.slice(0, 3))).to.not.deep.equal([0xef, 0xbb, 0xbf])
    expect(new TextDecoder().decode(bytes)).to.include('Cafe\u0301')
    // the copy goes only to the user's browser: nothing is stored or sent
    expect(storageWrites).to.not.have.been.called
    expect(socket.emit).to.not.have.been.called
  })

  it('offers no warning, download or leave prompt once everything is acknowledged', function () {
    openDocs.edit('doc1', 'main.tex', 'typed offline')
    mount()
    tick()
    expect(downloadButton('main.tex')).to.exist
    expect(leavingIsBlocked()).to.equal(true)

    openDocs.acknowledge('doc1')
    tick()

    expect(screen.queryByRole('alert')).to.equal(null)
    expect(downloadButton('main.tex')).to.equal(null)
    expect(leavingIsBlocked()).to.equal(false)
  })

  it('shows nothing while offline when there is nothing to save', function () {
    mount()
    tick(20)

    expect(screen.queryByRole('alert')).to.equal(null)
    expect(screen.queryByRole('button')).to.equal(null)
    expect(leavingIsBlocked()).to.equal(false)
  })

  it('keeps the copy while the editor is locked in a longer outage, then unlocks once saved', async function () {
    openDocs.edit('doc1', 'main.tex', MULTI_BYTE)
    const { update } = mount()

    tick(30)
    expect(setPermissionsLevel).to.not.have.been.called

    tick(1)
    expect(setPermissionsLevel).to.have.been.calledOnceWith('readOnly')
    screen.getByText('Connection lost with unsaved changes.')

    tick(44) // 75 seconds offline
    expect(leavingIsBlocked()).to.equal(true)
    const { bytes } = await download('main.tex')
    expect(Array.from(bytes)).to.deep.equal(
      Array.from(new TextEncoder().encode(MULTI_BYTE))
    )

    // reconnected and acknowledged
    update({ isConnected: true })
    openDocs.acknowledge('doc1')
    tick()

    expect(setPermissionsLevel).to.have.been.calledWith('owner')
    expect(screen.queryByRole('alert')).to.equal(null)
    expect(downloadButton('main.tex')).to.equal(null)
  })

  it('gives each document a file with only its own text', async function () {
    openDocs.edit('doc1', 'main.tex', 'main text')
    openDocs.edit('doc2', 'intro.tex', 'chapter text', 'chapters/intro.tex')
    mount()
    tick()

    const intro = await download('intro.tex')
    expect(intro.filename).to.equal('unsaved-intro.tex')
    expect(new TextDecoder().decode(intro.bytes)).to.equal('chapter text')

    const main = await download('main.tex')
    expect(main.filename).to.equal('unsaved-main.tex')
    expect(new TextDecoder().decode(main.bytes)).to.equal('main text')
  })

  it('withdraws the copy when the server turns the session away', function () {
    openDocs.edit('doc1', 'main.tex', 'typed offline')
    const { update } = mount()
    tick()
    expect(downloadButton('main.tex')).to.exist

    // what the editor records when the real-time service refuses the session:
    // signed out, or another account signed in on this browser
    update({ error: 'not-logged-in' })

    expect(downloadButton('main.tex')).to.equal(null)
    screen.getByText('Changes to main.tex are waiting to sync.')
  })
})
