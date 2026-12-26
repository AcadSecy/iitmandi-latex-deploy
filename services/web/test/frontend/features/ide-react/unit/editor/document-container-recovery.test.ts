import { expect } from 'chai'
import sinon from 'sinon'
import { DocumentContainer } from '@/features/ide-react/editor/document-container'
import EditorWatchdogManager from '@/features/ide-react/connection/editor-watchdog-manager'
import { Socket } from '@/features/ide-react/connection/types/socket'
import { IdeEventEmitter } from '@/features/ide-react/create-ide-event-emitter'
import { OfflineDocBackup } from '@/features/ide-react/editor/offline-doc-backup'
import { applyOpsToSnapshot } from '@/features/ide-react/editor/share-js-doc'

const DOC_ID = 'doc-1'
const PROJECT_ID = 'project-1'
const USER_ID = 'user-1'
const KEY = `doc.offline-backup.${USER_ID}.${PROJECT_ID}.${DOC_ID}`

type JoinResponder = (fromVersion: number, cb: (...args: any[]) => void) => void

function writeRecord(overrides: Record<string, any> = {}) {
  const record = {
    docId: DOC_ID,
    projectId: PROJECT_ID,
    version: 5,
    snapshot: 'hello',
    inflightOp: null,
    pendingOp: [{ i: '!', p: 5 }],
    trackChanges: false,
    updatedAt: 1,
    inflightSubmittedIds: [],
    ...overrides,
  }
  window.sessionStorage.setItem(KEY, JSON.stringify(record))
}

function makeContainer(joinResponder: JoinResponder) {
  const sent: any[] = []
  const socket = {
    socket: { connected: true },
    publicId: 'client-1',
    on: sinon.stub(),
    removeListener: sinon.stub(),
    emit: sinon.stub().callsFake((event: string, ...args: any[]) => {
      if (event === 'joinDoc') {
        const cb = args[args.length - 1]
        const fromVersion = typeof args[1] === 'number' ? args[1] : -1
        joinResponder(fromVersion, cb)
      } else if (event === 'applyOtUpdate') {
        sent.push(args[1])
      }
    }),
  }
  const watchdog = new EditorWatchdogManager({ onTimeoutHandler: () => {} })
  const ideEmitter = { on: sinon.stub(), off: sinon.stub(), emit: sinon.stub() }
  const container = new DocumentContainer(
    DOC_ID,
    socket as unknown as Socket,
    watchdog,
    ideEmitter as unknown as IdeEventEmitter,
    sinon.stub()
  )
  return { container, socket, sent, ideEmitter }
}

function joinDocCalls(socket: { emit: sinon.SinonStub }) {
  return socket.emit.getCalls().filter(call => call.args[0] === 'joinDoc')
}

// call.args is [event, docId, fromVersion|options, ...]; a versioned join passes
// fromVersion (a number) there, a full join passes the options object.
const isVersioned = (call: sinon.SinonSpyCall) =>
  typeof call.args[2] === 'number'

function makeUpdate(v: number, p: number, i: string) {
  return { doc: DOC_ID, v, op: [{ p, i }], meta: { source: 'other' } }
}

describe('DocumentContainer offline recovery', function () {
  let clock: sinon.SinonFakeTimers

  beforeEach(function () {
    window.metaAttributesCache = new Map()
    window.metaAttributesCache.set('ol-user_id', USER_ID)
    window.metaAttributesCache.set('ol-project_id', PROJECT_ID)
    window.metaAttributesCache.set('ol-splitTestVariants', {
      'intermittent-connection-improvements': 'enabled',
    })
    window.sessionStorage.clear()
    clock = sinon.useFakeTimers()
  })

  afterEach(function () {
    clock.restore()
    window.sessionStorage.clear()
  })

  it('applies an edit broadcast between the fresh snapshot and its reply', function () {
    const reply = sinon.stub()
    const { container, socket } = makeContainer((_version, cb) => reply(cb))
    container.join()
    socket.on
      .withArgs('otUpdateApplied')
      .firstCall.args[1](makeUpdate(5, 5, '!'))
    reply.firstCall.args[0](null, ['hello'], 5, [], {
      changes: [],
      comments: [],
    })

    expect(container.getSnapshot()).to.equal('hello!')
    expect(container.doc?.getVersion()).to.equal(6)
  })

  it('finishes opening after a disconnect drops the first join reply', function () {
    const reply = sinon.stub()
    const { container, socket, ideEmitter } = makeContainer((_version, cb) =>
      reply(cb)
    )
    const opened = sinon.spy()
    container.join(opened)
    socket.on.withArgs('disconnect').firstCall.args[1]()
    ideEmitter.on.withArgs('project:joined').firstCall.args[1]()
    reply.secondCall.args[0](null, ['hello'], 5, [], {
      changes: [],
      comments: [],
    })

    sinon.assert.calledOnceWithExactly(opened)
    expect(container.getSnapshot()).to.equal('hello')
  })

  it('rebases offline typing once and keeps comment positions when a broadcast beats the rejoin reply', function () {
    const reply = sinon.stub()
    const { container, socket, ideEmitter, sent } = makeContainer(
      (version, cb) => {
        if (version === -1) {
          cb(null, ['hello'], 5, [], { changes: [], comments: [] })
        } else {
          reply(cb)
        }
      }
    )
    container.join()
    socket.on.withArgs('disconnect').firstCall.args[1]()
    container.submitOp({ p: 5, i: '!' })
    ideEmitter.on.withArgs('project:joined').firstCall.args[1]()

    const receive = socket.on.withArgs('otUpdateApplied').firstCall.args[1]
    const earlier = makeUpdate(5, 0, 'X')
    receive(earlier)
    receive(makeUpdate(6, 0, 'Y'))
    const comment = { id: 'thread-1', op: { p: 1, c: 'hello', t: 'thread-1' } }
    reply.firstCall.args[0](null, ['Xhello'], 6, [earlier], {
      changes: [],
      comments: [comment],
    })

    expect(container.getSnapshot()).to.equal('YXhello!')
    expect(container.ranges?.comments[0].op.p).to.equal(2)
    expect(sent[0]).to.include({ v: 7 })
    expect(sent[0].op).to.deep.equal([{ p: 7, i: '!' }])
  })

  it('finishes leaving when the rejoin reply acknowledges the last edit', async function () {
    const { container, socket, ideEmitter, sent } = makeContainer(
      (version, cb) => {
        const ranges = { changes: [], comments: [] }
        const options = { canSkipLeaveDoc: true }
        const type = 'sharejs-text-ot'
        if (version === -1) {
          cb(null, ['hello'], 5, [], ranges, type, options)
        } else {
          const ack = { ...sent[0], meta: { source: 'client-1' } }
          cb(null, ['hello!'], 6, [ack], ranges, type, options)
        }
      }
    )
    container.join()
    container.submitOp({ p: 5, i: '!' })
    const left = sinon.spy()
    const leaving = container.leaveAndCleanUpPromise().then(left)
    expect(sent[0].op).to.deep.equal([{ p: 5, i: '!' }])
    socket.on.withArgs('disconnect').firstCall.args[1]()
    socket.publicId = 'client-2'
    ideEmitter.on.withArgs('project:joined').firstCall.args[1]()

    await Promise.resolve()
    expect(left.calledOnce).to.equal(true)
    await leaving
    expect(container.joined).to.equal(false)
    expect(sent).to.have.length(1)
  })

  it('backs up buffered edits against the version they were moved to', function () {
    const { container, socket } = makeContainer((_version, cb) => {
      cb(null, ['hello'], 5, [], { changes: [], comments: [] })
    })
    container.join()
    container.submitOp({ p: 1, d: 'e' })
    container.flush()
    socket.on
      .withArgs('otUpdateApplied')
      .firstCall.args[1](makeUpdate(5, 0, 'X'))
    socket.on.withArgs('disconnect').firstCall.args[1]()
    container.submitOp({ p: 5, i: '!' })
    clock.tick(2000)

    const backup = OfflineDocBackup.read(PROJECT_ID, DOC_ID)!
    expect(backup).to.include({ version: 6, snapshot: 'Xhello' })
    expect(applyOpsToSnapshot(backup)).to.equal('Xhllo!')
  })

  it('backs up the last edit when the connection drops without further typing', function () {
    const { container, socket, sent } = makeContainer((_version, cb) => {
      cb(null, ['hello'], 5, [], { changes: [], comments: [] })
    })
    container.join()
    container.submitOp({ p: 5, i: '!' })
    container.flush()
    socket.on.withArgs('disconnect').firstCall.args[1]()
    clock.tick(2000)

    const backup = OfflineDocBackup.read(PROJECT_ID, DOC_ID)!
    expect(backup).to.include({ version: 5, snapshot: 'hello' })
    expect(applyOpsToSnapshot(backup)).to.equal('hello!')
    expect(backup.inflightSubmittedIds).to.deep.equal(['client-1'])
    expect(sent).to.have.length(1)
  })

  it('does not replay a saved insert whose acknowledgement was lost before reload', function () {
    const ranges = { changes: [], comments: [] }
    const original = makeContainer((_version, cb) => {
      cb(null, ['hello'], 5, [], ranges)
    })
    original.container.join()
    clock.tick(1)
    original.container.submitOp({ p: 5, i: '!' })
    original.container.flush()
    // The write stalled from the browser's point of view, but the server has it.
    clock.tick(10_001)
    original.container.submitOp({ p: 6, i: '?' })
    clock.tick(2000)

    const recovered = makeContainer((version, cb) => {
      expect(version).to.equal(5)
      const saved = { ...original.sent[0], meta: { source: 'client-1' } }
      cb(null, ['hello!'], 6, [saved], ranges)
    })
    recovered.socket.publicId = 'client-2'
    recovered.container.join()

    expect(recovered.container.getSnapshot()).to.equal('hello!?')
    expect(recovered.sent).to.have.length(1)
    expect(recovered.sent[0].op).to.deep.equal([{ p: 6, i: '?' }])
  })

  it('sends a recovered inflight edit after a disconnect interrupts recovery', function () {
    writeRecord({
      inflightOp: [{ p: 5, i: '!' }],
      pendingOp: null,
      inflightSubmittedIds: ['old-client'],
    })
    const reply = sinon.stub()
    const { container, socket, ideEmitter, sent } = makeContainer(
      (_version, cb) => reply(cb)
    )
    const opened = sinon.spy()
    container.join(opened)
    socket.on.withArgs('disconnect').firstCall.args[1]()
    socket.publicId = 'client-2'
    ideEmitter.on.withArgs('project:joined').firstCall.args[1]()
    reply.secondCall.args[0](null, ['hello'], 5, [], {
      changes: [],
      comments: [],
    })

    sinon.assert.calledOnceWithExactly(opened)
    expect(container.getSnapshot()).to.equal('hello!')
    expect(sent).to.have.length(1)
    expect(sent[0]).to.include({ v: 5 })
    expect(sent[0].op).to.deep.equal([{ p: 5, i: '!' }])
  })

  it('does not send a recovered edit from an abandoned open', function () {
    writeRecord()
    const reply = sinon.stub()
    const { container, sent } = makeContainer((_version, cb) => reply(cb))
    const opened = sinon.spy()
    container.join(opened)
    container.cleanUp()
    reply.firstCall.args[0](null, ['hello'], 5, [], {
      changes: [],
      comments: [],
    })

    expect(sent).to.have.length(0)
    sinon.assert.calledOnceWithExactly(opened, sinon.match.instanceOf(Error))
    expect(OfflineDocBackup.read(PROJECT_ID, DOC_ID)).not.to.equal(null)
  })

  it('replays the buffered edits onto the current server version', function () {
    // Offline we appended '!' to 'hello'; meanwhile a collaborator inserted 'X'
    // at the start, taking the server from v5 to v6.
    writeRecord()
    const { container, sent } = makeContainer((fromVersion, cb) => {
      expect(fromVersion).to.equal(5)
      cb(
        null,
        ['Xhello'],
        6,
        [{ op: [{ i: 'X', p: 0 }], meta: { source: 'other' } }],
        { changes: [], comments: [] },
        'sharejs-text-ot'
      )
    })

    container.join()

    // Our append is transformed past the collaborator's insert and sent.
    expect(sent).to.have.length(1)
    expect(sent[0].op).to.deep.equal([{ i: '!', p: 6 }])
    expect(container.getSnapshot()).to.equal('Xhello!')
  })

  it('loads normally (no recovery) when the split test is disabled', function () {
    window.metaAttributesCache.set('ol-splitTestVariants', {})
    writeRecord()
    const { container, socket, sent } = makeContainer((fromVersion, cb) => {
      cb(
        null,
        ['hello'],
        5,
        [],
        { changes: [], comments: [] },
        'sharejs-text-ot'
      )
    })

    container.join()

    const calls = joinDocCalls(socket)
    expect(calls).to.have.length(1)
    expect(isVersioned(calls[0])).to.equal(false)
    expect(sent).to.have.length(0)
    expect(container.getSnapshot()).to.equal('hello')
  })

  it('replays tracked offline edits as tracked', function () {
    writeRecord({ trackChanges: true })
    const { container, sent } = makeContainer((fromVersion, cb) => {
      cb(
        null,
        ['hello'],
        5,
        [],
        { changes: [], comments: [] },
        'sharejs-text-ot'
      )
    })

    container.join()

    expect(sent).to.have.length(1)
    // meta.tc is the id seed the server mints its own change ids from, and is
    // only attached when the batch is tracked.
    expect(sent[0].meta.tc).to.be.a('string')
    expect(container.ranges!.changes).to.have.length(1)
  })

  it('adopts the server ranges once the recovered tracked edits are acked', function () {
    writeRecord({ trackChanges: true })
    const serverChange = {
      id: 'server-minted-id',
      op: { i: '!', p: 5 },
      metadata: { user_id: USER_ID },
    }
    let joins = 0
    const { container } = makeContainer((fromVersion, cb) => {
      joins++
      if (joins === 1) {
        cb(
          null,
          ['hello'],
          5,
          [],
          { changes: [], comments: [] },
          'sharejs-text-ot'
        )
      } else {
        cb(
          null,
          ['hello!'],
          5,
          [],
          { changes: [serverChange], comments: [] },
          'sharejs-text-ot'
        )
      }
    })

    container.join()
    const guessedId = container.ranges!.changes[0].id
    expect(guessedId).to.not.equal(serverChange.id)

    // the server has stored our op under its own change id
    container.doc!.clearInflightAndPendingOps()
    container.doc!.trigger('saved')

    expect(container.ranges!.changes.map(change => change.id)).to.deep.equal([
      serverChange.id,
    ])
  })

  it('falls back to a normal load when the server cannot catch us up', function () {
    writeRecord()
    const { container, socket, sent } = makeContainer((fromVersion, cb) => {
      if (fromVersion >= 0) {
        cb(new Error('OpRangeNotAvailable')) // baseline aged out
      } else {
        cb(
          null,
          ['head'],
          9,
          [],
          { changes: [], comments: [] },
          'sharejs-text-ot'
        )
      }
    })

    container.join()

    const calls = joinDocCalls(socket)
    expect(calls).to.have.length(2)
    expect(isVersioned(calls[0])).to.equal(true)
    expect(isVersioned(calls[1])).to.equal(false)
    expect(sent).to.have.length(0)
    expect(container.getSnapshot()).to.equal('head')
  })

  it('falls back to a normal load when the doc is no longer sharejs-text-ot', function () {
    writeRecord()
    const { container, socket, sent } = makeContainer((fromVersion, cb) => {
      if (fromVersion >= 0) {
        cb(null, [], 6, [], { changes: [], comments: [] }, 'history-ot')
      } else {
        cb(
          null,
          ['head'],
          6,
          [],
          { changes: [], comments: [] },
          'sharejs-text-ot'
        )
      }
    })

    container.join()

    const calls = joinDocCalls(socket)
    expect(calls).to.have.length(2)
    expect(sent).to.have.length(0)
    expect(container.getSnapshot()).to.equal('head')
  })

  it('falls back to a normal load when the backup cannot be applied', function () {
    // A pending delete that does not match the baseline text throws during seeding.
    writeRecord({ pendingOp: [{ d: 'zzz', p: 0 }] })
    const { container, socket, sent } = makeContainer((fromVersion, cb) => {
      cb(
        null,
        ['head'],
        5,
        [],
        { changes: [], comments: [] },
        'sharejs-text-ot'
      )
    })

    container.join()

    // Seeding throws before the versioned join is emitted, so only the fallback
    // full join runs.
    const calls = joinDocCalls(socket)
    expect(calls).to.have.length(1)
    expect(isVersioned(calls[0])).to.equal(false)
    expect(sent).to.have.length(0)
    expect(container.getSnapshot()).to.equal('head')
  })
})
