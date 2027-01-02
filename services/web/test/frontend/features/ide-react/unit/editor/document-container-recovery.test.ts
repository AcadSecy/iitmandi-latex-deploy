import { expect } from 'chai'
import sinon from 'sinon'
import { DocumentContainer } from '@/features/ide-react/editor/document-container'
import EditorWatchdogManager from '@/features/ide-react/connection/editor-watchdog-manager'
import { Socket } from '@/features/ide-react/connection/types/socket'
import { IdeEventEmitter } from '@/features/ide-react/create-ide-event-emitter'
import { OfflineDocBackup } from '@/features/ide-react/editor/offline-doc-backup'
import { settleBackupOwner } from '@/features/ide-react/editor/offline-backup-owner'
import { applyOpsToSnapshot } from '@/features/ide-react/editor/share-js-doc'
import sharejs from '@/vendor/libs/sharejs'
import { resetMeta } from '../../../../helpers/reset-meta'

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
  let containers: DocumentContainer[]

  function openContainer(respond: JoinResponder, publicId: string) {
    const client = makeContainer(respond)
    client.socket.publicId = publicId
    containers.push(client.container)
    client.container.join()
    return client
  }

  function discard(container: DocumentContainer) {
    container.doc?.clearInflightAndPendingOps()
    container.cleanUp()
  }

  // Only the first editor of a page has to wait for the owner of its backups.
  before(async function () {
    await settleBackupOwner('doc.offline-backup.')
  })

  beforeEach(function () {
    window.metaAttributesCache = new Map()
    window.metaAttributesCache.set('ol-user_id', USER_ID)
    window.metaAttributesCache.set('ol-project_id', PROJECT_ID)
    window.metaAttributesCache.set('ol-splitTestVariants', {
      'intermittent-connection-improvements': 'enabled',
    })
    window.sessionStorage.clear()
    clock = sinon.useFakeTimers()
    containers = []
  })

  afterEach(function () {
    for (const container of containers) discard(container)
    clock.restore()
    sinon.restore()
    window.sessionStorage.clear()
    resetMeta()
  })

  function putStorageAtQuota() {
    const stored = window.sessionStorage.getItem(KEY)!
    expect(stored).to.be.a('string')

    const setItem = window.Storage.prototype.setItem
    sinon.stub(window.Storage.prototype, 'setItem').callsFake(function (
      this: Storage,
      key,
      value
    ) {
      if (key === KEY && value.length > stored.length) {
        throw new window.DOMException('Storage is full', 'QuotaExceededError')
      }
      setItem.call(this, key, value)
    })
  }

  for (const { extra, forRecovery } of [
    { extra: '', forRecovery: null },
    { extra: ' some more unsaved text', forRecovery: 'latest text' },
    { extra: 'x'.repeat(50), forRecovery: 'latest snapshot' },
    {
      extra: 'x'.repeat(130),
      forRecovery: 'latest text without metadata',
    },
    {
      extra: 'x'.repeat(300),
      forRecovery: 'previous text',
    },
  ]) {
    it(
      forRecovery === null
        ? 'keeps the submission IDs when the backup can be made smaller at quota'
        : `offers the ${forRecovery} for manual recovery at quota`,
      function () {
        const ranges = { changes: [], comments: [] }
        const original = openContainer((_version, cb) => {
          cb(null, ['hello'], 5, [], ranges)
        }, 'client-1')
        original.container.submitOp({ p: 5, i: '!' })
        window.dispatchEvent(new Event('pagehide'))
        putStorageAtQuota()

        if (extra) original.container.submitOp({ p: 6, i: extra })
        original.container.flush()
        const latest = forRecovery?.startsWith('latest')
        const saved = latest
          ? []
          : [{ ...original.sent[0], meta: { source: 'client-1' } }]
        const serverText = saved.length ? 'hello!' + extra : 'hello'
        discard(original.container)

        const reopened = openContainer((version, cb) => {
          cb(
            null,
            [serverText],
            5 + saved.length,
            version === -1 ? [] : saved,
            ranges
          )
        }, 'client-2')

        expect(reopened.container.getSnapshot()).to.equal(serverText)
        expect(reopened.sent).to.be.empty
        const canCopy = reopened.ideEmitter.emit.calledWith(
          'ide:unableToSyncOfflineChanges',
          sinon.match({
            editorContent: latest ? 'hello!' + extra : 'hello!',
            baseContent: 'hello',
          })
        )
        expect(canCopy).to.equal(forRecovery !== null)
      }
    )
  }

  it('keeps a copy for manual recovery when a second submission ID does not fit', function () {
    const ranges = { changes: [], comments: [] }
    const original = openContainer((_version, cb) => {
      cb(null, ['hello'], 5, [], ranges)
    }, 'client-1')
    original.container.submitOp({ p: 5, i: '!' })
    window.dispatchEvent(new Event('pagehide'))
    putStorageAtQuota()
    original.container.flush()
    expect(OfflineDocBackup.read(PROJECT_ID, DOC_ID)?.updatedAt).to.be.undefined
    original.socket.on.withArgs('disconnect').firstCall.args[1]()
    original.socket.publicId = 'client-2'
    original.ideEmitter.on.withArgs('project:joined').firstCall.args[1]()
    expect(original.sent).to.have.length(2)
    const saved = { ...original.sent[1], meta: { source: 'client-2' } }
    discard(original.container)

    const reopened = openContainer((version, cb) => {
      cb(null, ['hello!'], 6, version === -1 ? [] : [saved], ranges)
    }, 'client-3')

    expect(reopened.container.getSnapshot()).to.equal('hello!')
    expect(reopened.sent).to.be.empty
    sinon.assert.calledWith(
      reopened.ideEmitter.emit,
      'ide:unableToSyncOfflineChanges',
      sinon.match({ editorContent: 'hello!', baseContent: 'hello' })
    )
  })

  it('keeps the manual recovery copy across reloads until the dialog is resolved', function () {
    writeRecord({ inflightSubmittedIds: undefined })
    const stored = window.sessionStorage.getItem(KEY)
    const reply: JoinResponder = (_from, cb) =>
      cb(null, ['hello'], 5, [], { changes: [], comments: [] })

    const first = openContainer(reply, 'client-1')
    expect(first.sent).to.be.empty
    expect(window.sessionStorage.getItem(KEY)).to.equal(stored)
    discard(first.container)

    const second = openContainer(reply, 'client-2')
    expect(second.sent).to.be.empty
    const recovery = second.ideEmitter.emit.withArgs(
      'ide:unableToSyncOfflineChanges'
    ).firstCall.args[1]
    expect(recovery.editorContent).to.equal('hello!')
    recovery.onResolved()
    expect(window.sessionStorage.getItem(KEY)).to.be.null
  })

  it('keeps a manual recovery copy when opening the server text saves a line ending change', function () {
    writeRecord({ inflightSubmittedIds: undefined })
    const stored = window.sessionStorage.getItem(KEY)
    const client = openContainer((_from, cb) => {
      cb(null, ['hello\r'], 5, [], { changes: [], comments: [] })
    }, 'client-1')
    expect(client.sent[0].op).to.deep.equal([{ p: 5, d: '\r' }])
    client.socket.on.withArgs('otUpdateApplied').firstCall.args[1]({
      doc: DOC_ID,
      v: 5,
    })
    expect(client.container.hasBufferedOps()).to.equal(false)
    expect(window.sessionStorage.getItem(KEY)).to.equal(stored)
  })

  it('sends the last edit when the page is hidden, so that a replay cannot repeat it', function () {
    const ranges = { changes: [], comments: [] }
    const original = openContainer(
      (_version, cb) => cb(null, ['hello'], 5, [], ranges),
      'client-1'
    )
    original.container.submitOp({ p: 5, i: '!' })
    const visibility = sinon.stub(document, 'visibilityState').value('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    visibility.restore()
    expect(original.sent).to.have.length(1)
    expect(OfflineDocBackup.read(PROJECT_ID, DOC_ID)).to.deep.include({
      inflightOp: [{ p: 5, i: '!' }],
      pendingOp: null,
      inflightSubmittedIds: ['client-1'],
    })
    discard(original.container)

    const saved = { ...original.sent[0], meta: { source: 'client-1' } }
    const reopened = openContainer(
      (_version, cb) => cb(null, ['hello!'], 6, [saved], ranges),
      'client-2'
    )
    expect(reopened.container.getSnapshot()).to.equal('hello!')
    expect(reopened.sent).to.be.empty
  })

  it('recovers an edit made after the page was already hidden', function () {
    const ranges = { changes: [], comments: [] }
    const original = openContainer((_from, cb) => {
      cb(null, ['hello'], 5, [], ranges)
    }, 'client-1')
    original.container.submitOp({ p: 5, i: '!' })
    original.container.flush()

    sinon.stub(document, 'visibilityState').get(() => 'hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    original.container.submitOp({ p: 6, i: '?' })

    const saved = { ...original.sent[0], meta: { source: 'client-1' } }
    discard(original.container)
    const reopened = openContainer((_from, cb) => {
      cb(null, ['hello!'], 6, [saved], ranges)
    }, 'client-2')
    expect(reopened.container.getSnapshot()).to.equal('hello!?')
    expect(reopened.sent.map(({ op }) => op)).to.deep.equal([
      [{ p: 6, i: '?' }],
    ])
  })

  it('recovers seeded pending and sent edits after backgrounding, rejoin and reload', function () {
    const ranges = { changes: [], comments: [] }
    const textOT = sharejs.types.text
    let seed = 20270102
    const pick = (count: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return Math.floor((seed / 0x100000000) * count)
    }

    for (let round = 0; round < 48; round++) {
      let text = 'abc'
      const updates: ReturnType<typeof makeUpdate>[] = []
      const respond: JoinResponder = (from, cb) => {
        cb(
          null,
          [text],
          updates.length,
          from < 0 ? [] : updates.slice(from),
          ranges
        )
      }
      const save = (update: (typeof updates)[number]) => {
        text = textOT.apply(text, update.op)
        updates.push(update)
      }
      const original = openContainer(respond, 'client-1')
      const marker = '!'
      const localPos = pick(text.length + 1)
      original.container.submitOp({ p: localPos, i: marker })
      const dropConnection = pick(3) === 0
      const sentBeforeHide = pick(2) === 0
      const sentAfterHide = pick(2) === 0
      const resumes = pick(2) === 0
      if (sentBeforeHide) original.container.flush()
      if (dropConnection) {
        original.socket.on.withArgs('disconnect').firstCall.args[1]()
      }
      window.dispatchEvent(new Event('pagehide'))
      if (sentAfterHide) original.container.flush()
      const hasPending = original.sent.length > 0
      if (hasPending) {
        original.container.submitOp({ p: localPos + 1, i: '+' })
        window.dispatchEvent(new Event('pagehide'))
      }
      if (original.sent.length && pick(2) === 0) {
        save({ ...original.sent[0], meta: { source: 'client-1' } })
        if (pick(2) === 0 && !dropConnection) {
          original.socket.on.withArgs('otUpdateApplied').firstCall.args[1]({
            doc: DOC_ID,
            v: 0,
          })
        }
      }
      const savedBeforeRemote = updates.length > 0
      const remotePos = pick(text.length + 1)
      save(makeUpdate(updates.length, remotePos, '?'))
      const expectedPos = savedBeforeRemote
        ? text.indexOf(marker) + 1
        : localPos + Number(remotePos < localPos)
      const expectedInsert =
        (savedBeforeRemote ? '' : marker) + (hasPending ? '+' : '')
      const expectedText =
        text.slice(0, expectedPos) + expectedInsert + text.slice(expectedPos)

      let client: typeof original
      if (resumes) {
        client = original
        if (dropConnection) {
          client.socket.publicId = 'client-2'
          client.ideEmitter.on.withArgs('project:joined').firstCall.args[1]()
        } else {
          const receive =
            client.socket.on.withArgs('otUpdateApplied').firstCall.args[1]
          updates.forEach(receive)
          client.container.flush()
        }
      } else {
        discard(original.container)
        client = openContainer(respond, 'client-2')
      }

      for (const sent of client.sent) {
        if (
          updates
            .slice(sent.v)
            .some(({ meta }) => sent.dupIfSource.includes(meta.source))
        ) {
          continue
        }
        let op = sent.op
        for (const update of updates.slice(sent.v)) {
          op = textOT.transform(op, update.op, 'left')
        }
        const v = updates.length
        save({ doc: DOC_ID, v, op, meta: { source: client.socket.publicId } })
        client.socket.on.withArgs('otUpdateApplied').firstCall.args[1]({
          doc: DOC_ID,
          v,
        })
        client.container.flush()
      }

      expect(text, `round ${round}`).to.equal(expectedText)
      expect(client.container.getSnapshot(), `round ${round}`).to.equal(text)
      expect(client.container.hasBufferedOps(), `round ${round}`).to.equal(
        false
      )
      expect(window.sessionStorage.getItem(KEY), `round ${round}`).to.be.null
      discard(client.container)
    }
  })

  it('recovers two tabs of the same document with separate backups', function () {
    const ranges = { changes: [], comments: [] }
    const addListener = sinon.spy(window, 'addEventListener')
    const storage = window.sessionStorage
    const open: JoinResponder = (_version, cb) =>
      cb(null, ['hello'], 5, [], ranges)
    const first = openContainer(open, 'client-1')
    const second = openContainer(open, 'client-2')
    first.container.submitOp({ p: 5, i: '!' })
    second.container.submitOp({ p: 0, i: '?' })

    // Each tab has its own page events and session storage.
    const [hideFirst, hideSecond] = addListener
      .getCalls()
      .filter(call => (call.args[0] as string) === 'pagehide')
      .map(call => call.args[1] as EventListener)
    hideFirst?.(new Event('pagehide'))
    first.container.flush()
    const firstBackup = storage.getItem(KEY)!
    expect(firstBackup).to.be.a('string')
    discard(first.container)
    storage.removeItem(KEY)
    hideSecond?.(new Event('pagehide'))
    const secondBackup = storage.getItem(KEY)!
    expect(secondBackup).to.be.a('string')
    discard(second.container)

    const saved = { ...first.sent[0], meta: { source: 'client-1' } }
    const reply: JoinResponder = (from, cb) =>
      cb(null, ['hello!'], 6, from < 0 ? [] : [saved], ranges)
    storage.setItem(KEY, firstBackup)
    const reopenedFirst = openContainer(reply, 'client-3')
    expect(reopenedFirst.container.getSnapshot()).to.equal('hello!')
    expect(reopenedFirst.sent).to.be.empty

    storage.setItem(KEY, secondBackup)
    const reopenedSecond = openContainer(reply, 'client-4')
    expect(reopenedSecond.sent).to.have.length(1)
    expect(reopenedSecond.sent[0].op).to.deep.equal([{ p: 0, i: '?' }])
    const merged = {
      ...reopenedSecond.sent[0],
      meta: { source: 'client-4' },
    }
    reopenedFirst.socket.on
      .withArgs('otUpdateApplied')
      .firstCall.args[1](merged)
    reopenedSecond.socket.on
      .withArgs('otUpdateApplied')
      .firstCall.args[1](merged)
    expect(reopenedFirst.container.getSnapshot()).to.equal('?hello!')
    expect(reopenedSecond.container.getSnapshot()).to.equal('?hello!')
    expect(storage.getItem(KEY)).to.be.null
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

  describe('lost write access and expired backups', function () {
    function openWithPermissions(
      respond: JoinResponder,
      permissionsLevel: 'readOnly' | 'review' | 'readAndWrite' | 'owner',
      publicId = 'client-1'
    ) {
      const sent: any[] = []
      const handlers = new Map<string, (...args: any[]) => void>()
      const ideHandlers = new Map<string, (...args: any[]) => void>()
      const socket = {
        socket: { connected: true },
        publicId,
        on: sinon
          .stub()
          .callsFake((event: string, cb: (...args: any[]) => void) => {
            handlers.set(event, cb)
          }),
        removeListener: sinon.stub(),
        emit: sinon.stub().callsFake((event: string, ...args: any[]) => {
          if (event === 'joinDoc') {
            const cb = args[args.length - 1]
            const fromVersion = typeof args[1] === 'number' ? args[1] : -1
            respond(fromVersion, cb)
          } else if (event === 'applyOtUpdate') {
            sent.push(args[1])
          }
        }),
      }
      const ideEmitter = {
        on: sinon
          .stub()
          .callsFake((event: string, cb: (...args: any[]) => void) => {
            ideHandlers.set(event, cb)
          }),
        off: sinon.stub(),
        emit: sinon.stub(),
      }
      let currentPermissions: typeof permissionsLevel = permissionsLevel
      const container = new DocumentContainer(
        DOC_ID,
        socket as unknown as Socket,
        new EditorWatchdogManager({ onTimeoutHandler: () => {} }),
        ideEmitter as unknown as IdeEventEmitter,
        sinon.stub(),
        () => currentPermissions
      )
      containers.push(container)
      container.join()
      return {
        container,
        socket,
        sent,
        ideEmitter,
        disconnect: () => handlers.get('disconnect')?.(),
        reconnect: (nextPermissions: typeof permissionsLevel) => {
          currentPermissions = nextPermissions
          ideHandlers.get('project:joined')?.({
            detail: [
              {
                project: { _id: PROJECT_ID },
                permissionsLevel: nextPermissions,
              },
            ],
          })
        },
      }
    }

    it('sends nothing and offers manual copy/download when reloaded as readOnly', function () {
      writeRecord({ updatedAt: Date.now() })
      const reply: JoinResponder = (_from, cb) =>
        cb(null, ['hello'], 5, [], { changes: [], comments: [] })

      const first = openWithPermissions(reply, 'readOnly', 'client-1')

      expect(first.sent).to.be.empty
      expect(first.container.getSnapshot()).to.equal('hello')
      sinon.assert.calledWith(
        first.ideEmitter.emit,
        'ide:unableToSyncOfflineChanges',
        sinon.match({
          docId: DOC_ID,
          editorContent: 'hello!',
          baseContent: 'hello',
          reason: 'read-only',
        })
      )
      // Backup was converted to manual so a second reload still sends nothing.
      const stored = OfflineDocBackup.read(PROJECT_ID, DOC_ID)
      expect(stored).to.not.equal(null)
      expect(stored?.inflightSubmittedIds).to.equal(undefined)
      const recovery = first.ideEmitter.emit.withArgs(
        'ide:unableToSyncOfflineChanges'
      ).firstCall.args[1]
      discard(first.container)

      const second = openWithPermissions(reply, 'readOnly', 'client-2')
      expect(second.sent).to.be.empty
      recovery.onResolved()
      expect(OfflineDocBackup.read(PROJECT_ID, DOC_ID)).to.equal(null)
    })

    it('sends nothing when downgraded to review with an untracked edit backup', function () {
      writeRecord({ trackChanges: false, updatedAt: Date.now() })
      const client = openWithPermissions(
        (_from, cb) =>
          cb(null, ['hello'], 5, [], { changes: [], comments: [] }),
        'review'
      )

      expect(client.sent).to.be.empty
      sinon.assert.calledWith(
        client.ideEmitter.emit,
        'ide:unableToSyncOfflineChanges',
        sinon.match({ editorContent: 'hello!', reason: 'read-only' })
      )
    })

    it('replays a tracked edit backup when the user still has review permission', function () {
      writeRecord({ trackChanges: true, updatedAt: Date.now() })
      const client = openWithPermissions(
        (_from, cb) =>
          cb(null, ['hello'], 5, [], { changes: [], comments: [] }),
        'review'
      )

      expect(client.sent).to.have.length(1)
      expect(client.sent[0].op).to.deep.equal([{ i: '!', p: 5 }])
      expect(client.sent[0].meta.tc).to.be.a('string')
    })

    it('replays comment-only ops when readOnly', function () {
      writeRecord({
        inflightOp: null,
        pendingOp: [{ p: 0, c: 'hell', t: 'thread-1' }],
        updatedAt: Date.now(),
      })
      const client = openWithPermissions(
        (_from, cb) =>
          cb(null, ['hello'], 5, [], { changes: [], comments: [] }),
        'readOnly'
      )

      expect(client.sent).to.have.length(1)
      expect(client.sent[0].op).to.deep.equal([
        { p: 0, c: 'hell', t: 'thread-1' },
      ])
    })

    it('sends nothing and reloads server text when downgraded to readOnly before reconnect', function () {
      const serverText = 'hello'
      const client = openWithPermissions(
        (_from, cb) =>
          cb(null, [serverText], 5, [], { changes: [], comments: [] }),
        'readAndWrite'
      )
      client.disconnect()
      client.container.submitOp({ p: 5, i: ' offline' })
      expect(client.container.getSnapshot()).to.equal('hello offline')
      // Exercise baseline inversion even with no stored backup in sessionStorage.
      window.sessionStorage.clear()

      client.reconnect('readOnly')

      expect(client.sent).to.be.empty
      expect(client.container.getSnapshot()).to.equal('hello')
      expect(client.container.hasBufferedOps()).to.equal(false)
      sinon.assert.calledWith(
        client.ideEmitter.emit,
        'ide:unableToSyncOfflineChanges',
        sinon.match({
          editorContent: 'hello offline',
          baseContent: 'hello',
          reason: 'read-only',
        })
      )
    })

    it('ignores and removes a backup older than 24 hours on reload', function () {
      clock.tick(25 * 60 * 60 * 1000)
      writeRecord({ updatedAt: Date.now() - (24 * 60 * 60 * 1000 + 1) })
      const client = openContainer((_from, cb) => {
        cb(null, ['server head'], 9, [], { changes: [], comments: [] })
      }, 'client-1')

      expect(client.sent).to.be.empty
      expect(client.container.getSnapshot()).to.equal('server head')
      expect(window.sessionStorage.getItem(KEY)).to.equal(null)
      expect(
        client.ideEmitter.emit.calledWith('ide:unableToSyncOfflineChanges')
      ).to.equal(false)
    })
  })

  it('converges with every marker from two devices exactly once across seeded hide, drop and reload', function () {
    const ranges = { changes: [], comments: [] }
    const textOT = sharejs.types.text
    let seed = 918273645
    const next = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 0x100000000
    }
    const pick = (count: number) => Math.floor(next() * count)
    const countOccurrences = (haystack: string, needle: string) =>
      haystack.split(needle).length - 1

    type ServerUpdate = {
      doc: string
      v: number
      op: any[]
      meta: { source: string }
      dupIfSource?: string[]
    }
    type QueuedSend = {
      device: 1 | 2
      source: string
      update: any
    }

    for (let round = 0; round < 60; round++) {
      let serverText = 'START END'
      const updates: ServerUpdate[] = []
      const pendingNetwork: QueuedSend[] = []
      const markers: string[] = []
      let d1Online = true
      let d1Connected = true
      let d1PublicId = `d1-r${round}-0`
      let d2PublicId = `d2-r${round}-0`
      let nextClientNum = 1
      let d1MarkerSeq = 0
      let d2MarkerSeq = 0
      window.sessionStorage.clear()

      const makeDevice = (device: 1 | 2, publicId: string) => {
        const socketHandlers = new Map<string, (...args: any[]) => void>()
        const ideHandlers = new Map<string, (...args: any[]) => void>()
        const socket = {
          socket: { connected: true },
          publicId,
          on: sinon
            .stub()
            .callsFake((event: string, cb: (...args: any[]) => void) => {
              socketHandlers.set(event, cb)
            }),
          removeListener: sinon.stub(),
          emit: sinon.stub().callsFake((event: string, ...args: any[]) => {
            if (event === 'joinDoc') {
              const cb = args[args.length - 1]
              const fromVersion = typeof args[1] === 'number' ? args[1] : -1
              cb(
                null,
                [serverText],
                updates.length,
                fromVersion < 0 ? [] : updates.slice(fromVersion),
                ranges
              )
            } else if (event === 'applyOtUpdate') {
              pendingNetwork.push({
                device,
                source: socket.publicId,
                update: structuredClone(args[1]),
              })
            }
          }),
        }
        const ideEmitter = {
          on: sinon
            .stub()
            .callsFake((event: string, cb: (...args: any[]) => void) => {
              ideHandlers.set(event, cb)
            }),
          off: sinon.stub(),
          emit: sinon.stub(),
        }
        // Separate device 2 from device 1's tab sessionStorage in jsdom.
        window.metaAttributesCache.set('ol-splitTestVariants', {
          'intermittent-connection-improvements':
            device === 1 ? 'enabled' : 'default',
        })
        const container = new DocumentContainer(
          DOC_ID,
          socket as unknown as Socket,
          new EditorWatchdogManager({ onTimeoutHandler: () => {} }),
          ideEmitter as unknown as IdeEventEmitter,
          sinon.stub()
        )
        containers.push(container)
        container.join()
        window.metaAttributesCache.set('ol-splitTestVariants', {
          'intermittent-connection-improvements': 'enabled',
        })
        return {
          container,
          socket,
          receive: (msg: any) => socketHandlers.get('otUpdateApplied')?.(msg),
          drop: () => socketHandlers.get('disconnect')?.(),
          rejoin: (newPublicId: string) => {
            socket.publicId = newPublicId
            ideHandlers.get('project:joined')?.({
              detail: [
                { project: { _id: PROJECT_ID }, permissionsLevel: 'owner' },
              ],
            })
          },
        }
      }

      let dev1 = makeDevice(1, d1PublicId)
      const dev2 = makeDevice(2, d2PublicId)

      const deliverOne = (entry: QueuedSend, deliverAck: boolean) => {
        const dupIds: string[] = entry.update.dupIfSource ?? [entry.source]
        // Matches services/document-updater/app/js/sharejs/server/model.js:
        // reject if any op at or after entry.update.v shares a submitted source id.
        if (
          updates
            .slice(entry.update.v)
            .some(
              u =>
                dupIds.includes(u.meta.source) ||
                u.dupIfSource?.includes(entry.source)
            )
        ) {
          return
        }
        let op = entry.update.op
        for (const existing of updates.slice(entry.update.v)) {
          op = textOT.transform(op, existing.op, 'left')
        }
        const msg: ServerUpdate = {
          doc: DOC_ID,
          v: updates.length,
          op,
          meta: { source: entry.source },
          dupIfSource: dupIds,
        }
        serverText = textOT.apply(serverText, op)
        updates.push(msg)
        if (entry.device === 1) {
          if (deliverAck && d1Connected) {
            dev1.receive(
              entry.source === dev1.socket.publicId
                ? { doc: DOC_ID, v: msg.v }
                : msg
            )
          }
          dev2.receive(msg)
        } else {
          if (deliverAck) {
            dev2.receive({ doc: DOC_ID, v: msg.v })
          }
          if (d1Connected) {
            dev1.receive(msg)
          }
        }
      }

      const pickSafePos = (text: string) => {
        // Avoid inserting inside an existing [A#]/[B#] marker token so exact
        // substring counts match the number of times each marker was applied.
        let depth = 0
        const positions: number[] = []
        for (let i = 0; i <= text.length; i++) {
          if (depth === 0) positions.push(i)
          if (text[i] === '[') depth++
          else if (text[i] === ']') depth = Math.max(0, depth - 1)
        }
        return positions[pick(positions.length)] ?? text.length
      }

      const typeOn = (who: 1 | 2) => {
        const dev = who === 1 ? dev1 : dev2
        const seq = who === 1 ? d1MarkerSeq++ : d2MarkerSeq++
        const marker = who === 1 ? `[A${seq}]` : `[B${seq}]`
        markers.push(marker)
        const snap = dev.container.getSnapshot() ?? ''
        const pos = pickSafePos(snap)
        dev.container.submitOp({ p: pos, i: marker })
      }

      const hidePage = () => {
        const visibility = sinon
          .stub(document, 'visibilityState')
          .get(() => 'hidden')
        try {
          if (pick(2) === 0) {
            document.dispatchEvent(new Event('visibilitychange'))
          } else {
            window.dispatchEvent(new Event('pagehide'))
          }
        } finally {
          visibility.restore()
        }
      }

      const steps = 12 + pick(10)
      for (let step = 0; step < steps; step++) {
        const action = pick(10)
        if (action < 3) {
          typeOn(1)
        } else if (action < 5) {
          typeOn(2)
        } else if (action === 5) {
          hidePage()
        } else if (action === 6) {
          if (d1Connected) {
            d1Online = false
            d1Connected = false
            dev1.drop()
          } else {
            d1Online = true
            d1Connected = true
            d1PublicId = `d1-r${round}-${nextClientNum++}`
            dev1.rejoin(d1PublicId)
          }
        } else if (action === 7) {
          // A browser reload fires pagehide/visibilitychange before teardown.
          hidePage()
          discard(dev1.container)
          // Device 2 may type while device 1 is reloading.
          if (pick(2) === 0) {
            typeOn(2)
          }
          // Process any in-flight messages on the server before reload finishes.
          while (pendingNetwork.length > 0 && pick(2) === 0) {
            const entry = pendingNetwork.shift()!
            if (entry.device === 1) {
              // Simulate ack lost during reload.
              deliverOne(entry, false)
            } else {
              deliverOne(entry, true)
            }
          }
          d1Online = true
          d1Connected = true
          d1PublicId = `d1-r${round}-${nextClientNum++}`
          dev1 = makeDevice(1, d1PublicId)
        } else if (action === 8) {
          dev1.container.flush()
          dev2.container.flush()
        } else {
          if (pendingNetwork.length > 0) {
            const entry = pendingNetwork.shift()!
            deliverOne(entry, pick(2) === 0)
          } else {
            clock.tick(2000)
          }
        }
      }

      // Final convergence: reconnect device 1, flush both, drain server queue,
      // and catch up any missed updates on both devices.
      if (!d1Connected || !d1Online) {
        d1Online = true
        d1Connected = true
        d1PublicId = `d1-r${round}-${nextClientNum++}`
        dev1.rejoin(d1PublicId)
      }
      for (let guard = 0; guard < 100; guard++) {
        dev1.container.flush()
        dev2.container.flush()
        if (pendingNetwork.length === 0) break
        const entry = pendingNetwork.shift()!
        deliverOne(entry, true)
      }
      if (
        dev1.container.doc &&
        dev1.container.doc.getVersion() < updates.length
      ) {
        dev1.container.doc.catchUp(
          updates.slice(dev1.container.doc.getVersion()),
          { fromVersion: dev1.container.doc.getVersion() }
        )
      }
      if (
        dev2.container.doc &&
        dev2.container.doc.getVersion() < updates.length
      ) {
        dev2.container.doc.catchUp(
          updates.slice(dev2.container.doc.getVersion()),
          { fromVersion: dev2.container.doc.getVersion() }
        )
      }
      // Flush again in case catch-up promoted a pending op.
      for (let guard = 0; guard < 50; guard++) {
        dev1.container.flush()
        dev2.container.flush()
        if (pendingNetwork.length === 0) break
        const entry = pendingNetwork.shift()!
        deliverOne(entry, true)
      }

      for (const marker of markers) {
        expect(
          countOccurrences(serverText, marker),
          `round ${round} server marker ${marker} in ${serverText}`
        ).to.equal(1)
        expect(
          countOccurrences(dev1.container.getSnapshot() ?? '', marker),
          `round ${round} dev1 marker ${marker}`
        ).to.equal(1)
        expect(
          countOccurrences(dev2.container.getSnapshot() ?? '', marker),
          `round ${round} dev2 marker ${marker}`
        ).to.equal(1)
      }
      expect(dev1.container.getSnapshot(), `round ${round} dev1`).to.equal(
        serverText
      )
      expect(dev2.container.getSnapshot(), `round ${round} dev2`).to.equal(
        serverText
      )
      expect(
        dev1.container.hasBufferedOps(),
        `round ${round} dev1 buffered`
      ).to.equal(false)
      expect(
        dev2.container.hasBufferedOps(),
        `round ${round} dev2 buffered`
      ).to.equal(false)
      expect(
        window.sessionStorage.getItem(KEY),
        `round ${round} backup`
      ).to.equal(null)

      discard(dev1.container)
      discard(dev2.container)
    }
  })
})
