import { expect } from 'chai'
import sinon from 'sinon'
import fetchMock from 'fetch-mock'
import { act, cleanup, render, screen } from '@testing-library/react'
import { FC, PropsWithChildren, useCallback, useState } from 'react'
import { DocumentContainer } from '@/features/ide-react/editor/document-container'
import EditorWatchdogManager from '@/features/ide-react/connection/editor-watchdog-manager'
import { syncDocumentTrackChanges } from '@/features/ide-react/context/editor-manager-context'
import { EditorPropertiesContext } from '@/features/ide-react/context/editor-properties-context'
import { IdeReactContext } from '@/features/ide-react/context/ide-react-context'
import { ModalsContextProvider } from '@/features/ide-react/context/modals-context'
import { ConnectionContext } from '@/features/ide-react/context/connection-context'
import { PermissionsContext } from '@/features/ide-react/context/permissions-context'
import {
  TrackChangesStateProvider,
  useTrackChangesStateActionsContext,
  useTrackChangesStateContext,
} from '@/features/review-panel/context/track-changes-state-context'
import { ProjectContext } from '@/shared/context/project-context'
import { UserContext } from '@/shared/context/user-context'
import { SplitTestProvider } from '@/shared/context/split-test-context'
import { NestableDropdownContextProvider } from '@/shared/context/nestable-dropdown-context'
import { useTrackingChangesMode } from '@/shared/hooks/use-tracking-changes-mode'
import ReviewModeOptions from '@/features/ide-react/components/toolbar/review-mode-options'
import ReviewModeSwitcher from '@/features/review-panel/components/review-mode-switcher'
import { CodeMirrorViewContext } from '@/features/source-editor/components/codemirror-context'
import { EditorContext } from '@/shared/context/editor-context'
import sharejs from '@/vendor/libs/sharejs'
import { ProjectMetadata } from '@/shared/context/types/project-metadata'
import { PermissionsLevel } from '@/features/ide-react/types/permissions'
import { UserId } from '../../../../../../types/user'

const DOC_ID = 'doc-1'
const PROJECT_ID = 'project-1'
const USER_ID = '507f191e810c19729de860ea' as UserId

function createDoc({
  initialText = 'alphaone here',
  autoAckOnSend = false,
}: {
  initialText?: string
  autoAckOnSend?: boolean
} = {}) {
  const sent: Array<{ v: number; op: any[]; meta?: Record<string, any> }> = []
  const socketListeners = new Map<string, Array<(...args: any[]) => void>>()
  let serverVersion = 0

  const socket: any = {
    socket: { connected: true },
    publicId: 'client-1',
    on(event: string, fn: (...args: any[]) => void) {
      const list = socketListeners.get(event) ?? []
      list.push(fn)
      socketListeners.set(event, list)
    },
    removeListener(event: string, fn: (...args: any[]) => void) {
      const list = socketListeners.get(event) ?? []
      socketListeners.set(
        event,
        list.filter(item => item !== fn)
      )
    },
    emit(event: string, ...args: any[]) {
      if (event === 'joinDoc') {
        args[args.length - 1](
          null,
          [unescape(encodeURIComponent(initialText))],
          serverVersion,
          [],
          { changes: [], comments: [] },
          'sharejs-text-ot'
        )
      } else if (event === 'applyOtUpdate') {
        const update = args[1]
        sent.push(update)
        if (autoAckOnSend) {
          ack()
        }
      }
    },
  }

  const ideEmitter: any = { on() {}, off() {}, emit() {} }
  const doc = new DocumentContainer(
    DOC_ID,
    socket,
    new EditorWatchdogManager({ onTimeoutHandler: () => {} }),
    ideEmitter,
    () => {}
  )
  doc.join()

  const ack = () => {
    const v = serverVersion
    serverVersion += 1
    for (const fn of socketListeners.get('otUpdateApplied') ?? []) {
      fn({ doc: DOC_ID, v })
    }
  }

  return { doc, sent, ack, socketListeners }
}

function makeSocketMock() {
  const listeners = new Map<string, Array<(...args: any[]) => void>>()
  return {
    socket: {
      socket: { connected: true },
      publicId: 'client-1',
      on(event: string, fn: (...args: any[]) => void) {
        const list = listeners.get(event) ?? []
        list.push(fn)
        listeners.set(event, list)
      },
      removeListener(event: string, fn: (...args: any[]) => void) {
        const list = listeners.get(event) ?? []
        listeners.set(
          event,
          list.filter(item => item !== fn)
        )
      },
    } as any,
    emit(event: string, ...args: any[]) {
      for (const fn of listeners.get(event) ?? []) {
        fn(...args)
      }
    },
  }
}

describe('syncDocumentTrackChanges', function () {
  let clock: sinon.SinonFakeTimers

  beforeEach(function () {
    window.metaAttributesCache.set('ol-user_id', USER_ID)
    window.metaAttributesCache.set('ol-project_id', PROJECT_ID)
    clock = sinon.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'Date'],
    })
  })

  afterEach(function () {
    clock.restore()
    window.metaAttributesCache.delete('ol-user_id')
    window.metaAttributesCache.delete('ol-project_id')
  })

  it('keeps editing mode until a pending edit flushes and saves, then tracks the next deletion', function () {
    const { doc, sent, ack } = createDoc({ initialText: 'word alphaone here' })
    const reported: boolean[] = []
    const setTrackChanges = (value: boolean) => {
      reported.push(value)
    }

    // Typing left an untracked op pending (would normally wait 2000ms to flush)
    doc.submitOp({ p: 0, i: '% ' })
    expect(sent).to.have.length(0)

    const cancel = syncDocumentTrackChanges(doc, true, USER_ID, setTrackChanges)

    // Still editing while the earlier untracked op is being flushed immediately
    expect(doc.getTrackingChanges()).to.be.false
    expect(reported).to.deep.equal([false])
    expect(sent).to.have.length(1)
    expect(sent[0].meta?.tc).to.be.undefined

    // Server acks the earlier edit: mode switches synchronously on saved
    ack()
    expect(doc.getTrackingChanges()).to.be.true
    expect(doc.track_changes_as).to.equal(USER_ID)
    expect(reported).to.deep.equal([false, true])

    // Deleting right after the switch is tracked locally and sent with meta.tc
    doc.submitOp({ p: 7, d: 'alphaone' })
    expect(doc.ranges?.changes).to.have.length(1)
    expect(doc.ranges?.changes[0].op).to.include({ p: 7, d: 'alphaone' })
    doc.flush()
    expect(sent).to.have.length(2)
    expect(sent[1].meta?.tc).to.be.a('string')
    cancel()
  })

  it('keeps reviewing mode until a pending suggestion saves, then leaves the next edit untracked', function () {
    const { doc, sent, ack } = createDoc({ initialText: 'hello world' })
    doc.setTrackChangesUserId(USER_ID)
    const reported: boolean[] = []

    doc.submitOp({ p: 5, i: '!' })
    expect(doc.ranges?.changes).to.have.length(1)

    const cancel = syncDocumentTrackChanges(doc, false, USER_ID, value => {
      reported.push(value)
    })

    // Prior suggestion is flushed immediately with meta.tc while UI stays Reviewing
    expect(doc.getTrackingChanges()).to.be.true
    expect(reported).to.deep.equal([true])
    expect(sent).to.have.length(1)
    expect(sent[0].meta?.tc).to.be.a('string')

    ack()
    expect(doc.getTrackingChanges()).to.be.false
    expect(doc.track_changes_as).to.be.null
    expect(reported).to.deep.equal([true, false])

    // Typing right after switching back to Editing is not a suggestion
    doc.submitOp({ p: 0, i: 'x' })
    expect(doc.ranges?.changes).to.have.length(1)
    doc.flush()
    expect(sent).to.have.length(2)
    expect(sent[1].meta?.tc).to.be.undefined
    cancel()
  })

  it('flushes a second pending edit on retry without waiting for the 2000ms single-user delay', function () {
    const { doc, sent, ack } = createDoc({ initialText: 'abc' })
    const reported: boolean[] = []

    doc.submitOp({ p: 0, i: '1' })
    const cancel = syncDocumentTrackChanges(doc, true, USER_ID, value => {
      reported.push(value)
    })
    expect(sent).to.have.length(1)

    // User types again before the first op is acked
    doc.submitOp({ p: 1, i: '2' })
    ack()
    expect(doc.getTrackingChanges()).to.be.false
    expect(reported).to.deep.equal([false])

    // 100ms retry flushes immediately instead of waiting 2000ms
    clock.tick(100)
    expect(sent).to.have.length(2)
    expect(sent[1].meta?.tc).to.be.undefined

    ack()
    expect(doc.getTrackingChanges()).to.be.true
    expect(reported).to.deep.equal([false, true])
    cancel()
  })

  it('stays in the old mode while disconnected and switches once reconnected edits are saved', function () {
    const { doc, sent, ack } = createDoc({ initialText: 'abc' })
    const reported: boolean[] = []

    doc.submitOp({ p: 0, i: '1' })
    doc.doc?.updateConnectionState('disconnected')

    const cancel = syncDocumentTrackChanges(doc, true, USER_ID, value => {
      reported.push(value)
    })
    clock.tick(500)
    expect(sent).to.have.length(0)
    expect(doc.getTrackingChanges()).to.be.false
    expect(reported).to.deep.equal([false])

    doc.doc?.updateConnectionState('ok')
    doc.flush()
    expect(sent).to.have.length(1)
    expect(sent[0].meta?.tc).to.be.undefined

    ack()
    expect(doc.getTrackingChanges()).to.be.true
    expect(reported).to.deep.equal([false, true])
    cancel()
  })

  it('cancels a pending switch cleanly when called off before acknowledgement', function () {
    const { doc, ack } = createDoc({ initialText: 'abc' })
    const reported: boolean[] = []

    doc.submitOp({ p: 0, i: '1' })
    const cancel = syncDocumentTrackChanges(doc, true, USER_ID, value => {
      reported.push(value)
    })
    cancel()

    ack()
    clock.tick(500)
    expect(doc.getTrackingChanges()).to.be.false
    expect(reported).to.deep.equal([false])
  })

  it('does not leave a stray timer when flush acknowledges synchronously', function () {
    const { doc } = createDoc({ initialText: 'abc', autoAckOnSend: true })
    const setTrackChanges = sinon.spy()
    const setTimeoutSpy = sinon.spy(window, 'setTimeout')

    try {
      doc.submitOp({ p: 0, i: '1' })
      setTimeoutSpy.resetHistory()
      syncDocumentTrackChanges(doc, true, USER_ID, setTrackChanges)

      expect(doc.getTrackingChanges()).to.be.true
      expect(setTrackChanges.args).to.deep.equal([[false], [true]])
      expect(
        setTimeoutSpy.getCalls().filter(call => call.args[1] === 100)
      ).to.have.length(0)
      clock.tick(500)
      expect(setTrackChanges.args).to.deep.equal([[false], [true]])
    } finally {
      setTimeoutSpy.restore()
    }
  })

  it('resets reported mode to the document mode when switching to a doc with unsaved untracked ops', function () {
    const { doc } = createDoc({ initialText: 'abc' })
    const reported: boolean[] = []

    // Recovered untracked op is pending while doc.track_changes is false
    doc.submitOp({ p: 0, i: '1' })
    const cancel = syncDocumentTrackChanges(doc, true, USER_ID, value => {
      reported.push(value)
    })

    expect(doc.getTrackingChanges()).to.be.false
    expect(reported).to.deep.equal([false])
    cancel()
  })

  it('uses anonymous when enabling tracking for a guest user', function () {
    const { doc } = createDoc({ initialText: 'abc' })
    const setTrackChanges = sinon.spy()

    syncDocumentTrackChanges(doc, true, null, setTrackChanges)
    expect(doc.getTrackingChanges()).to.be.true
    expect(doc.track_changes_as).to.equal('anonymous')
    expect(setTrackChanges.calledOnceWithExactly(true)).to.be.true
  })

  it('handles an empty document when toggling modes around edits', function () {
    const { doc, sent, ack } = createDoc({ initialText: '' })
    const reported: boolean[] = []

    const cancel1 = syncDocumentTrackChanges(doc, true, USER_ID, v => {
      reported.push(v)
    })
    expect(doc.getTrackingChanges()).to.be.true
    expect(sent).to.have.length(0)

    doc.submitOp({ p: 0, i: 'first' })
    const cancel2 = syncDocumentTrackChanges(doc, false, USER_ID, v => {
      reported.push(v)
    })
    expect(doc.getTrackingChanges()).to.be.true
    expect(sent).to.have.length(1)
    expect(sent[0].meta?.tc).to.be.a('string')

    ack()
    expect(doc.getTrackingChanges()).to.be.false
    expect(reported).to.deep.equal([true, true, false])
    cancel1()
    cancel2()
  })

  it('preserves Hindi text and combining marks across mode switches', function () {
    const initial = 'नमस्ते दुनिया हिन्दी किताब'
    const word = 'हिन्दी'
    const { doc, sent, ack } = createDoc({ initialText: initial })
    const reported: boolean[] = []

    // Pending untracked Hindi insertion before switching to Reviewing
    doc.submitOp({ p: initial.length, i: ' आज' })
    const cancel1 = syncDocumentTrackChanges(doc, true, USER_ID, v => {
      reported.push(v)
    })
    expect(doc.getTrackingChanges()).to.be.false
    expect(sent[0].meta?.tc).to.be.undefined

    ack()
    expect(doc.getTrackingChanges()).to.be.true

    // Immediate Hindi deletion after switching is tracked verbatim
    const from = doc.getSnapshot()!.indexOf(word)
    doc.submitOp({ p: from, d: word })
    expect(doc.ranges?.changes).to.have.length(1)
    expect(doc.ranges?.changes[0].op).to.include({ p: from, d: word })

    // Switching back to Editing flushes the Hindi deletion with meta.tc
    const cancel2 = syncDocumentTrackChanges(doc, false, USER_ID, v => {
      reported.push(v)
    })
    expect(doc.getTrackingChanges()).to.be.true
    expect(sent).to.have.length(2)
    expect(sent[1].meta?.tc).to.be.a('string')

    ack()
    expect(doc.getTrackingChanges()).to.be.false

    // Immediate Hindi insertion in Editing is not tracked
    doc.submitOp({ p: 0, i: 'नया ' })
    expect(doc.ranges?.changes).to.have.length(1)
    doc.flush()
    expect(sent).to.have.length(3)
    expect(sent[2].meta?.tc).to.be.undefined
    expect(reported).to.deep.equal([false, true, true, false])
    cancel1()
    cancel2()
  })

  it('handles a very long pending edit before switching and tracking a deletion', function () {
    const longInsert = 'x'.repeat(100_000)
    const { doc, sent, ack } = createDoc({ initialText: 'tail' })
    const reported: boolean[] = []

    doc.submitOp({ p: 0, i: longInsert })
    const cancel = syncDocumentTrackChanges(doc, true, USER_ID, v => {
      reported.push(v)
    })
    expect(doc.getTrackingChanges()).to.be.false
    expect(sent).to.have.length(1)
    expect(sent[0].meta?.tc).to.be.undefined

    ack()
    expect(doc.getTrackingChanges()).to.be.true
    expect(reported).to.deep.equal([false, true])

    doc.submitOp({ p: longInsert.length, d: 'tail' })
    expect(doc.ranges?.changes).to.have.length(1)
    expect(doc.ranges?.changes[0].op).to.include({
      p: longInsert.length,
      d: 'tail',
    })
    doc.flush()
    expect(sent).to.have.length(2)
    expect(sent[1].meta?.tc).to.be.a('string')
    cancel()
  })

  it('keeps UI mode, doc mode, meta.tc and server snapshot consistent under random interleaved edits and toggles', function () {
    const initial = 'start हिन्दी end'
    const { doc, sent, ack } = createDoc({ initialText: initial })
    let serverSnapshot = initial
    let sentCursor = 0
    let reportedMode = doc.getTrackingChanges()
    let batchMode: boolean | null = null
    let want = false
    let connected = true
    let cancel = () => {}

    // Simple deterministic LCG so failures are reproducible
    let seed = 0x12345678
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 0x100000000
    }

    const drainNewSent = () => {
      while (sentCursor < sent.length) {
        const update = sent[sentCursor++]
        expect(Boolean(update.meta?.tc)).to.equal(batchMode)
        serverSnapshot = sharejs.types.text.apply(serverSnapshot, update.op)
      }
    }

    const tokens = ['a', 'word ', 'किताब ', 'नमस्ते', '\n']

    for (let step = 0; step < 150; step++) {
      const action = rand()
      if (action < 0.25) {
        want = !want
        cancel()
        cancel = syncDocumentTrackChanges(doc, want, USER_ID, value => {
          reportedMode = value
        })
      } else if (action < 0.55) {
        const snap = doc.getSnapshot()!
        const pos = Math.floor(rand() * (snap.length + 1))
        const text = tokens[Math.floor(rand() * tokens.length)]
        if (batchMode === null) {
          batchMode = reportedMode
        } else {
          // Mode must never flip while a batch with earlier edits is unsaved
          expect(reportedMode).to.equal(batchMode)
        }
        doc.submitOp({ p: pos, i: text })
      } else if (action < 0.72) {
        const snap = doc.getSnapshot()!
        if (snap.length > 0) {
          const from = Math.floor(rand() * snap.length)
          const len = 1 + Math.floor(rand() * Math.min(5, snap.length - from))
          if (batchMode === null) {
            batchMode = reportedMode
          } else {
            expect(reportedMode).to.equal(batchMode)
          }
          doc.submitOp({ p: from, d: snap.slice(from, from + len) })
        }
      } else if (action < 0.84) {
        if (connected && doc.getInflightOp() != null) {
          drainNewSent()
          ack()
          if (doc.getPendingOp() == null && doc.getInflightOp() == null) {
            batchMode = null
          }
        }
      } else if (action < 0.92) {
        clock.tick(100)
        drainNewSent()
      } else {
        connected = !connected
        doc.doc?.updateConnectionState(connected ? 'ok' : 'disconnected')
        if (connected) {
          doc.flush()
          drainNewSent()
        }
      }

      expect(reportedMode).to.equal(doc.getTrackingChanges())
    }

    // Finish draining everything and verify both sides converge to the same text
    if (!connected) {
      doc.doc?.updateConnectionState('ok')
    }
    for (
      let i = 0;
      i < 10 && (doc.getInflightOp() || doc.getPendingOp());
      i++
    ) {
      doc.flush()
      drainNewSent()
      if (doc.getInflightOp() != null) {
        ack()
      }
      if (doc.getPendingOp() == null && doc.getInflightOp() == null) {
        batchMode = null
      }
    }
    clock.tick(200)
    expect(doc.getTrackingChanges()).to.equal(want)
    expect(reportedMode).to.equal(want)
    expect(serverSnapshot).to.equal(doc.getSnapshot())
    cancel()
  })
})

describe('track changes mode UI and state provider', function () {
  afterEach(function () {
    cleanup()
    fetchMock.removeRoutes().clearHistory()
    sinon.restore()
  })

  function renderWithState({
    permissionsLevel = 'owner',
    initialTrackChanges = false,
    initialWantTrackChanges = false,
    initialProjectTrackChangesState = false,
    write = true,
    onReady,
    children,
  }: {
    permissionsLevel?: PermissionsLevel
    initialTrackChanges?: boolean
    initialWantTrackChanges?: boolean
    initialProjectTrackChangesState?: ProjectMetadata['trackChangesState']
    write?: boolean
    onReady?: (api: {
      setTrackChanges: (value: boolean) => void
      setWantTrackChanges: (value: boolean) => void
      emitSocket: (event: string, ...args: any[]) => void
      getState: () => {
        wantTrackChanges: boolean
        trackChanges: boolean
        onForGuests: boolean | undefined
        mode: string
      }
      saveTrackChangesForCurrentUser: (value: boolean) => void
    }) => void
    children?: React.ReactNode
  }) {
    const socketMock = makeSocketMock()
    let latestState = {
      wantTrackChanges: initialWantTrackChanges,
      trackChanges: initialTrackChanges,
      onForGuests: undefined as boolean | undefined,
      mode: '',
    }

    const Probe: FC = () => {
      const mode = useTrackingChangesMode()
      const state = useTrackChangesStateContext()
      const { saveTrackChangesForCurrentUser } =
        useTrackChangesStateActionsContext()
      latestState = {
        wantTrackChanges: latestState.wantTrackChanges,
        trackChanges: latestState.trackChanges,
        onForGuests: state?.onForGuests,
        mode,
      }
      onReady?.({
        setTrackChanges: (value: boolean) => {
          stateRef.setTrackChanges(value)
        },
        setWantTrackChanges: (value: boolean) => {
          stateRef.setWantTrackChanges(value)
        },
        emitSocket: socketMock.emit,
        getState: () => latestState,
        saveTrackChangesForCurrentUser,
      })
      return <span data-testid="mode">{mode}</span>
    }

    const stateRef = {
      setTrackChanges: (_value: boolean) => {},
      setWantTrackChanges: (_value: boolean) => {},
    }

    const Wrapper: FC<PropsWithChildren> = ({ children: inner }) => {
      const [trackChanges, setTrackChanges] = useState(initialTrackChanges)
      const [wantTrackChanges, setWantTrackChanges] = useState(
        initialWantTrackChanges
      )
      const [project, setProject] = useState<ProjectMetadata>({
        _id: PROJECT_ID,
        name: 'test',
        owner: { _id: USER_ID } as any,
        features: { trackChanges: true, trackChangesVisible: true },
        members: [],
        invites: [],
        trackChangesState: initialProjectTrackChangesState,
      } as unknown as ProjectMetadata)

      stateRef.setTrackChanges = setTrackChanges
      stateRef.setWantTrackChanges = setWantTrackChanges
      latestState.trackChanges = trackChanges
      latestState.wantTrackChanges = wantTrackChanges

      const updateProject = useCallback((update: any) => {
        setProject(prev =>
          Object.assign(
            {},
            prev,
            typeof update === 'function' ? update(prev) : update
          )
        )
      }, [])

      return (
        <SplitTestProvider>
          <ModalsContextProvider>
            <ConnectionContext.Provider
              value={
                {
                  socket: socketMock.socket,
                  isConnected: true,
                  connectionState: {},
                } as any
              }
            >
              <ProjectContext.Provider
                value={
                  {
                    projectId: PROJECT_ID,
                    project,
                    joinProject: () => {},
                    updateProject,
                    joinedOnce: true,
                    projectSnapshot: {} as any,
                    tags: [],
                    features: project.features,
                    name: project.name,
                  } as any
                }
              >
                <IdeReactContext.Provider
                  value={
                    {
                      projectId: PROJECT_ID,
                      permissionsLevel,
                      eventEmitter: { on() {}, off() {}, emit() {} },
                    } as any
                  }
                >
                  <UserContext.Provider
                    value={{ id: USER_ID, email: 'test@example.test' } as any}
                  >
                    <EditorPropertiesContext.Provider
                      value={
                        {
                          trackChanges,
                          setTrackChanges,
                          wantTrackChanges,
                          setWantTrackChanges,
                        } as any
                      }
                    >
                      <EditorContext.Provider
                        value={{ setUpgradeTrackChangesModal: () => {} } as any}
                      >
                        <PermissionsContext.Provider
                          value={
                            {
                              read: true,
                              write,
                              trackedWrite: permissionsLevel !== 'readOnly',
                              comment: true,
                              resolveOwnComments: false,
                              resolveAllComments: false,
                              admin: permissionsLevel === 'owner',
                              labelVersion: false,
                            } as any
                          }
                        >
                          <TrackChangesStateProvider>
                            <Probe />
                            {inner}
                          </TrackChangesStateProvider>
                        </PermissionsContext.Provider>
                      </EditorContext.Provider>
                    </EditorPropertiesContext.Provider>
                  </UserContext.Provider>
                </IdeReactContext.Provider>
              </ProjectContext.Provider>
            </ConnectionContext.Provider>
          </ModalsContextProvider>
        </SplitTestProvider>
      )
    }

    render(<Wrapper>{children}</Wrapper>)
  }

  it('shows edit mode until the document has switched, even when server state already says review', function () {
    let api: any
    renderWithState({
      initialTrackChanges: false,
      initialProjectTrackChangesState: { [USER_ID]: true },
      onReady: value => {
        api = value
      },
    })

    expect(screen.getByTestId('mode').textContent).to.equal('edit')
    expect(api.getState().wantTrackChanges).to.be.true

    act(() => {
      api.setTrackChanges(true)
    })
    expect(screen.getByTestId('mode').textContent).to.equal('review')
  })

  it('always shows review for reviewers and view for read-only users', function () {
    renderWithState({
      permissionsLevel: 'review',
      write: false,
      initialTrackChanges: false,
    })
    expect(screen.getByTestId('mode').textContent).to.equal('review')

    cleanup()
    renderWithState({
      permissionsLevel: 'readOnly',
      write: false,
      initialTrackChanges: true,
    })
    expect(screen.getByTestId('mode').textContent).to.equal('view')
  })

  it('updates wantTrackChanges and onForGuests when another user turns tracking on for everybody', function () {
    let api: any
    renderWithState({
      initialTrackChanges: false,
      initialProjectTrackChangesState: false,
      onReady: value => {
        api = value
      },
    })

    act(() => {
      api.emitSocket('toggle-track-changes', true)
    })
    expect(api.getState().wantTrackChanges).to.be.true
    expect(api.getState().onForGuests).to.be.true
    // UI stays on edit until the document itself switches
    expect(screen.getByTestId('mode').textContent).to.equal('edit')

    act(() => {
      api.emitSocket('toggle-track-changes', false)
    })
    expect(api.getState().wantTrackChanges).to.be.false
    expect(api.getState().onForGuests).to.be.false
  })

  it('shows an error modal and leaves mode unchanged on 403 or network failure', async function () {
    fetchMock.post(`/project/${PROJECT_ID}/track_changes`, 403)
    let api: any
    renderWithState({
      initialTrackChanges: false,
      initialProjectTrackChangesState: false,
      onReady: value => {
        api = value
      },
    })

    await act(async () => {
      await api.saveTrackChangesForCurrentUser(true)
    })

    expect(api.getState().wantTrackChanges).to.be.false
    expect(screen.getByTestId('mode').textContent).to.equal('edit')
    expect(await screen.findByText('Sorry, something went wrong')).to.exist

    cleanup()
    fetchMock.removeRoutes().clearHistory()
    fetchMock.post(`/project/${PROJECT_ID}/track_changes`, {
      throws: new TypeError('Failed to fetch'),
    })
    renderWithState({
      initialTrackChanges: true,
      initialWantTrackChanges: true,
      initialProjectTrackChangesState: { [USER_ID]: true },
      onReady: value => {
        api = value
      },
    })

    await act(async () => {
      await api.saveTrackChangesForCurrentUser(false)
    })

    expect(api.getState().wantTrackChanges).to.be.true
    expect(screen.getByTestId('mode').textContent).to.equal('review')
    expect(await screen.findByText('Sorry, something went wrong')).to.exist
  })

  it('ReviewModeSwitcher keeps the old button label while draining, cancels pending switches, and skips duplicate requests', async function () {
    fetchMock.post(`/project/${PROJECT_ID}/track_changes`, 204)
    const sentBodies = () =>
      fetchMock.callHistory
        .calls()
        .map(call => JSON.parse(String(call.options.body)))
    const focus = sinon.spy()
    let api: any

    renderWithState({
      initialTrackChanges: false,
      initialProjectTrackChangesState: { [USER_ID]: true },
      onReady: value => {
        api = value
      },
      children: (
        <CodeMirrorViewContext.Provider value={{ focus } as any}>
          <ReviewModeSwitcher />
        </CodeMirrorViewContext.Provider>
      ),
    })

    // Button stays Editing even though server state is already Reviewing
    const button = screen.getByRole('button', { name: 'Editing' })
    act(() => {
      button.click()
    })

    const menuItems = screen.getAllByRole('menuitem')
    const editingItem = menuItems.find(el =>
      el.textContent?.includes('Editing')
    )!
    const reviewingItem = menuItems.find(el =>
      el.textContent?.includes('Reviewing')
    )!

    // Clicking Reviewing while Reviewing is already pending sends no duplicate POST
    expect(editingItem.className).to.include('active')
    expect(reviewingItem.className).to.not.include('active')
    await act(async () => {
      reviewingItem.click()
    })
    expect(sentBodies()).to.have.length(0)

    // Reopen the dropdown (clicking a menu item closes it) and cancel via Editing
    act(() => {
      button.click()
    })
    const reopenedEditing = screen
      .getAllByRole('menuitem')
      .find(el => el.textContent?.includes('Editing'))!
    await act(async () => {
      reopenedEditing.click()
    })
    expect(sentBodies()).to.deep.equal([{ on_for: { [USER_ID]: false } }])
    expect(screen.queryByText('Sorry, something went wrong')).to.be.null

    // Once the document finishes switching, the button shows Reviewing
    act(() => {
      api.setTrackChanges(true)
    })
    expect(screen.getByRole('button', { name: 'Reviewing' })).to.exist
  })

  it('ReviewModeSwitcher keeps a reviewer locked in Reviewing even when trackChanges is false', async function () {
    fetchMock.post(`/project/${PROJECT_ID}/track_changes`, 204)
    const focus = sinon.spy()

    renderWithState({
      permissionsLevel: 'review',
      write: false,
      initialTrackChanges: false,
      initialProjectTrackChangesState: false,
      children: (
        <CodeMirrorViewContext.Provider value={{ focus } as any}>
          <ReviewModeSwitcher />
        </CodeMirrorViewContext.Provider>
      ),
    })

    const button = screen.getByRole('button', { name: 'Reviewing' })
    act(() => {
      button.click()
    })

    const menuItems = screen.getAllByRole('menuitem')
    const editingItem = menuItems.find(el =>
      el.textContent?.includes('Editing')
    )!
    const reviewingItem = menuItems.find(el =>
      el.textContent?.includes('Reviewing')
    )!
    expect(editingItem.className).to.include('disabled')
    await act(async () => {
      reviewingItem.click()
    })
    expect(fetchMock.callHistory.calls()).to.have.length(0)
  })

  it('does not toggle a pending Reviewing request back off from ReviewModeOptions', function () {
    fetchMock.post(`/project/${PROJECT_ID}/track_changes`, 204)
    let toggled = 0
    const onToggle = () => {
      toggled += 1
    }
    window.addEventListener('toggle-track-changes', onToggle)
    try {
      renderWithState({
        initialTrackChanges: false,
        initialProjectTrackChangesState: { [USER_ID]: true },
        children: (
          <NestableDropdownContextProvider id="menu">
            <ReviewModeOptions />
          </NestableDropdownContextProvider>
        ),
      })

      // Open the nested Editing mode menu before reading its items
      act(() => {
        screen.getByText('Editing mode').click()
      })

      // Editing menu item lets the user cancel the pending Reviewing request
      const editingItem = screen
        .getByText('Editing')
        .closest('[role="menuitem"]') as HTMLElement | null
      const reviewingItem = screen
        .getByText('Reviewing')
        .closest('[role="menuitem"]') as HTMLElement | null
      expect(editingItem).to.exist
      expect(reviewingItem).to.exist
      expect(editingItem!.className).to.include('active')
      expect(reviewingItem!.className).to.not.include('active')

      act(() => {
        reviewingItem!.click()
      })
      expect(toggled).to.equal(0)

      act(() => {
        editingItem!.click()
      })
      expect(toggled).to.equal(1)
    } finally {
      window.removeEventListener('toggle-track-changes', onToggle)
    }
  })
})
