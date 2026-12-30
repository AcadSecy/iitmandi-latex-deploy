import { expect } from 'chai'
import sinon from 'sinon'
import { ShareJsDoc } from '@/features/ide-react/editor/share-js-doc'
import EditorWatchdogManager from '@/features/ide-react/connection/editor-watchdog-manager'
import { Socket } from '@/features/ide-react/connection/types/socket'
import { IdeEventEmitter } from '@/features/ide-react/create-ide-event-emitter'
import { ShareJsOperation } from '@/features/ide-react/editor/types/document'
import { OfflineDocBackupRecord } from '@/features/ide-react/editor/offline-doc-backup'

const DOC_ID = 'doc-1'

function makeDoc(version = 5) {
  const socket = { emit: sinon.stub(), publicId: 'client-1' }
  const globalWatchdog = new EditorWatchdogManager({
    onTimeoutHandler: () => {},
  })
  const doc = new ShareJsDoc(
    DOC_ID,
    [],
    version,
    socket as unknown as Socket,
    globalWatchdog,
    { emit() {} } as unknown as IdeEventEmitter,
    'sharejs-text-ot'
  )
  return { doc, socket }
}

function makeBackup(
  overrides: Partial<OfflineDocBackupRecord> = {}
): OfflineDocBackupRecord {
  return {
    docId: DOC_ID,
    projectId: 'project-1',
    version: 5,
    snapshot: '',
    inflightOp: null,
    pendingOp: null,
    trackChanges: false,
    updatedAt: 0,
    inflightSubmittedIds: [],
    ...overrides,
  }
}

describe('ShareJsDoc offline recovery', function () {
  let clock: sinon.SinonFakeTimers

  beforeEach(function () {
    window.metaAttributesCache = new Map()
    clock = sinon.useFakeTimers()
  })

  afterEach(function () {
    clock.restore()
  })

  it('orders broadcasts that arrive out of order for a new document', function () {
    const { doc } = makeDoc(0)
    doc.processUpdateFromServerInOrder({
      doc: DOC_ID,
      v: 1,
      op: [{ p: 1, i: 'b' }],
      meta: {},
    })
    doc.processUpdateFromServerInOrder({
      doc: DOC_ID,
      v: 0,
      op: [{ p: 0, i: 'a' }],
      meta: {},
    })

    expect(doc.getSnapshot()).to.equal('ab')
    expect(doc.getVersion()).to.equal(2)
  })

  it('lets the rejoin fetch a missing update after a disconnect', function () {
    const { doc } = makeDoc()
    const onError = sinon.spy()
    doc.on('error', onError)
    const later = {
      doc: DOC_ID,
      v: 6,
      op: [{ p: 1, i: 'b' }],
      meta: {},
    }
    doc.processUpdateFromServerInOrder(later)

    doc.updateConnectionState('disconnected')
    clock.tick(5000)
    expect(onError.called).to.equal(false)
    doc.catchUp([
      { doc: DOC_ID, v: 5, op: [{ p: 0, i: 'a' }], meta: {} },
      later,
    ])

    expect(doc.getSnapshot()).to.equal('ab')
    expect(doc.getVersion()).to.equal(7)
  })

  describe('restoreFromOfflineBackup', function () {
    it('rebuilds the local view from the baseline plus the buffered ops', function () {
      const { doc } = makeDoc(5)
      doc.restoreFromOfflineBackup(
        makeBackup({
          snapshot: 'ab',
          inflightOp: [{ i: 'X', p: 0 }] as ShareJsOperation,
          pendingOp: [{ i: 'Y', p: 3 }] as ShareJsOperation,
          inflightSubmittedIds: ['old-client'],
        })
      )

      // baseline 'ab' -> inflight inserts 'X' at 0 -> 'Xab' -> pending inserts
      // 'Y' at 3 -> 'XabY'
      expect(doc.getSnapshot()).to.equal('XabY')
      expect(doc.getVersion()).to.equal(5)
      expect(doc.getInflightOp()).to.deep.equal([{ i: 'X', p: 0 }])
      expect(doc.getPendingOp()).to.deep.equal([{ i: 'Y', p: 3 }])
      expect(Array.from(doc.getInflightSubmittedIds())).to.deep.equal([
        'old-client',
      ])
    })

    it('keeps the baseline snapshot when there are no buffered ops', function () {
      const { doc } = makeDoc()
      doc.restoreFromOfflineBackup(makeBackup({ snapshot: 'ab' }))

      expect(doc.getSnapshot()).to.equal('ab')
      expect(doc.getInflightOp()).to.equal(null)
      expect(doc.getPendingOp()).to.equal(null)
    })

    it('applies a lone inflight or pending op', function () {
      const inflightOnly = makeDoc()
      inflightOnly.doc.restoreFromOfflineBackup(
        makeBackup({
          snapshot: 'ab',
          inflightOp: [{ i: 'X', p: 0 }] as ShareJsOperation,
        })
      )
      expect(inflightOnly.doc.getSnapshot()).to.equal('Xab')

      const pendingOnly = makeDoc()
      pendingOnly.doc.restoreFromOfflineBackup(
        makeBackup({
          snapshot: 'ab',
          pendingOp: [{ i: 'Y', p: 2 }] as ShareJsOperation,
        })
      )
      expect(pendingOnly.doc.getSnapshot()).to.equal('abY')
    })
  })

  describe('resumeAfterJoin', function () {
    it('resends a surviving inflight op with dupIfSource', function () {
      const { doc, socket } = makeDoc(5)
      doc.restoreFromOfflineBackup(
        makeBackup({
          snapshot: 'ab',
          inflightOp: [{ i: 'X', p: 0 }] as ShareJsOperation,
          pendingOp: [{ i: 'Y', p: 3 }] as ShareJsOperation,
          inflightSubmittedIds: ['old-client'],
        })
      )
      socket.emit.resetHistory()

      doc.resumeAfterJoin()

      expect(socket.emit).to.have.been.calledOnce
      const [event, docId, update] = socket.emit.getCall(0).args
      expect(event).to.equal('applyOtUpdate')
      expect(docId).to.equal(DOC_ID)
      expect(update.op).to.deep.equal([{ i: 'X', p: 0 }])
      expect(update.v).to.equal(5)
      expect(update.dupIfSource).to.deep.equal(['client-1', 'old-client'])
    })

    it('flushes the pending op when nothing is inflight', function () {
      const { doc, socket } = makeDoc()
      doc.restoreFromOfflineBackup(
        makeBackup({
          snapshot: 'ab',
          pendingOp: [{ i: 'Y', p: 2 }] as ShareJsOperation,
        })
      )
      socket.emit.resetHistory()

      doc.resumeAfterJoin()

      expect(socket.emit).to.have.been.calledOnce
      const [event, , update] = socket.emit.getCall(0).args
      expect(event).to.equal('applyOtUpdate')
      expect(update.op).to.deep.equal([{ i: 'Y', p: 2 }])
    })

    it('drops an inflight op that cancelled out and flushes the pending op instead', function () {
      const { doc, socket } = makeDoc(5)
      // An inflight op that transformed away during catch-up is left as an empty
      // op list rather than null.
      doc.restoreFromOfflineBackup(
        makeBackup({
          snapshot: 'ab',
          inflightOp: [] as unknown as ShareJsOperation,
          pendingOp: [{ i: 'Y', p: 2 }] as ShareJsOperation,
          inflightSubmittedIds: ['old-client'],
        })
      )
      socket.emit.resetHistory()

      doc.resumeAfterJoin()

      // The empty inflight op is never sent (the server rejects zero-length
      // ops); the pending op is flushed instead.
      expect(socket.emit).to.have.been.calledOnce
      const [event, , update] = socket.emit.getCall(0).args
      expect(event).to.equal('applyOtUpdate')
      expect(update.op).to.deep.equal([{ i: 'Y', p: 2 }])
      // The cancelled op's stale dedup ids are cleared so they don't leak onto
      // the flushed pending op.
      expect(Array.from(doc.getInflightSubmittedIds())).to.deep.equal([
        'client-1',
      ])
    })

    it('sends nothing when there are no buffered ops', function () {
      const { doc, socket } = makeDoc()
      doc.restoreFromOfflineBackup(makeBackup({ snapshot: 'ab' }))
      socket.emit.resetHistory()

      doc.resumeAfterJoin()

      expect(socket.emit).to.not.have.been.called
    })
  })

  describe('catchUp', function () {
    // A remote delete that doesn't match the snapshot throws when applied; this
    // stands in for any replay failure during catch-up. catchUp overwrites `v`,
    // and `meta` just needs to be present so the op isn't mistaken for an ack.
    const failingUpdate = {
      v: 0,
      op: [{ d: 'ZZ', p: 0 }],
      meta: {},
    }

    function makeRestoredDoc() {
      const { doc } = makeDoc(5)
      doc.restoreFromOfflineBackup(makeBackup({ snapshot: 'ab' }))
      return doc
    }

    it('skips the part of a reply already applied since the requested version', function () {
      const { doc } = makeDoc(5)
      const first = { doc: DOC_ID, v: 5, op: [{ p: 0, i: 'a' }], meta: {} }
      const second = { doc: DOC_ID, v: 6, op: [{ p: 1, i: 'b' }], meta: {} }
      doc.processUpdateFromServer(first)
      doc.catchUp([first, second], { fromVersion: 5 })

      expect(doc.getSnapshot()).to.equal('ab')
      expect(doc.getVersion()).to.equal(7)
    })

    it('rethrows a replay failure when asked, so recovery can fall back', function () {
      const doc = makeRestoredDoc()

      expect(() => doc.catchUp([failingUpdate], { rethrow: true })).to.throw()
    })

    it('reports a replay failure via the error event and swallows it by default', function () {
      const doc = makeRestoredDoc()
      const onError = sinon.stub()
      doc.on('error', onError)

      expect(() => doc.catchUp([failingUpdate])).to.not.throw()
      expect(onError).to.have.been.called
    })
  })

  describe('inflight op retry timer', function () {
    it('does not re-send an already acked op from an offline retry timer after a new op starts', function () {
      const { doc, socket } = makeDoc(5)
      doc.updateConnectionState('ok')
      doc.processUpdateFromServer({ open: true, v: 5, snapshot: 'ab' })
      socket.emit.resetHistory()

      // User types Edit 1 while online, then disconnects before ack.
      doc.submitOp([{ i: 'X', p: 0 }])
      doc.flushPendingOps()
      expect(socket.emit).to.have.been.calledOnce
      doc.updateConnectionState('disconnected')

      // Let the old retry deadline pass while offline.
      clock.tick(5000)

      // The join confirms Edit 1 landed.
      ;(socket as any).publicId = 'client-2'
      doc.catchUp([
        { v: 5, op: [{ i: 'X', p: 0 }], meta: { source: 'client-1' } as any },
      ])
      doc.updateConnectionState('ok')
      expect(doc.hasBufferedOps()).to.equal(false)

      // User types Edit 2.
      socket.emit.resetHistory()
      doc.submitOp([{ i: 'Y', p: 3 }])
      doc.flushPendingOps()
      expect(socket.emit).to.have.been.calledOnce
      expect(socket.emit.getCall(0).args[2].op).to.deep.equal([
        { i: 'Y', p: 3 },
      ])

      // No retry of Edit 1 can run after Edit 2 has started.
      clock.tick(1000)
      expect(socket.emit).to.have.been.calledOnce
    })

    it('cancels an offline retry timer when clearInflightAndPendingOps is called', function () {
      const { doc, socket } = makeDoc(5)
      doc.updateConnectionState('ok')
      doc.processUpdateFromServer({ open: true, v: 5, snapshot: 'ab' })
      socket.emit.resetHistory()

      doc.submitOp([{ i: 'X', p: 0 }])
      doc.flushPendingOps()
      doc.updateConnectionState('disconnected')
      clock.tick(5000)

      doc.clearInflightAndPendingOps()
      ;(socket as any).publicId = 'client-2'
      doc.updateConnectionState('ok')
      socket.emit.resetHistory()

      // Start a fresh op so inflightOp is non-null again.
      doc.submitOp([{ i: 'Y', p: 0 }])
      doc.flushPendingOps()
      expect(socket.emit).to.have.been.calledOnce

      clock.tick(1000)
      expect(socket.emit).to.have.been.calledOnce
    })

    it('retries with the caught-up inflight op and version after remote edits', function () {
      const { doc, socket } = makeDoc(5)
      doc.updateConnectionState('ok')
      doc.processUpdateFromServer({ open: true, v: 5, snapshot: 'ab' })
      socket.emit.resetHistory()

      doc.submitOp([{ i: 'X', p: 2 }])
      doc.flushPendingOps()
      expect(socket.emit).to.have.been.calledOnce
      doc.updateConnectionState('disconnected')

      // 85 remote edits land while offline (within Redis 100-op window, past server MAX_AGE_OF_OP=80).
      ;(socket as any).publicId = 'client-2'
      const remoteUpdates = Array.from({ length: 85 }, (_, idx) => ({
        v: 5 + idx,
        op: [{ i: 'z', p: 0 }],
        meta: { source: 'other' } as any,
      }))
      doc.catchUp(remoteUpdates)
      socket.emit.resetHistory()
      doc.resumeAfterJoin()
      expect(socket.emit).to.have.been.calledOnce
      const [, , retryUpdate] = socket.emit.getCall(0).args
      expect(retryUpdate.v).to.equal(90)
      expect(retryUpdate.op).to.deep.equal([{ i: 'X', p: 87 }])
      expect(retryUpdate.dupIfSource).to.deep.equal(['client-2', 'client-1'])
    })

    it('leaves an op that came out empty and sends the edits behind it over the new connection', function () {
      const { doc, socket } = makeDoc(5)
      doc.updateConnectionState('ok')
      doc.processUpdateFromServer({ open: true, v: 5, snapshot: 'ab' })
      socket.emit.resetHistory()

      doc.submitOp([{ d: 'ab', p: 0 }])
      doc.flushPendingOps()
      doc.updateConnectionState('disconnected')
      doc.submitOp([{ i: 'new', p: 0 }])

      // Somebody else deleted the same text
      ;(socket as any).publicId = 'client-2'
      doc.catchUp([
        { v: 5, op: [{ d: 'ab', p: 0 }], meta: { source: 'other' } as any },
      ])
      expect(doc.getInflightOp()).to.deep.equal([])
      socket.emit.resetHistory()

      const saved = sinon.stub()
      ;(doc as any)._doc.on('saved', saved)
      doc.resumeAfterJoin()
      expect(socket.emit).to.have.been.calledOnce
      const [, , update] = socket.emit.getCall(0).args
      expect(update.op).to.deep.equal([{ i: 'new', p: 0 }])
      expect(update.v).to.equal(6)
      expect(update.dupIfSource).to.deep.equal(['client-2'])
      expect(saved).not.to.have.been.called // the new text is still on its way
      clock.tick(2000)
      expect(socket.emit).to.have.been.calledOnce
    })

    it('asks again over the same connection, where an answer can still come', function () {
      const { doc, socket } = makeDoc(5)
      doc.updateConnectionState('ok')
      doc.processUpdateFromServer({ open: true, v: 5, snapshot: 'ab' })
      doc.submitOp([{ d: 'ab', p: 0 }])
      doc.flushPendingOps()
      doc.updateConnectionState('disconnected')
      doc.catchUp([
        { v: 5, op: [{ d: 'ab', p: 0 }], meta: { source: 'other' } as any },
      ])
      socket.emit.resetHistory()
      doc.resumeAfterJoin()
      const [, , retryUpdate] = socket.emit.getCall(0).args
      expect(retryUpdate.v).to.equal(5)
      expect(retryUpdate.op).to.deep.equal([{ d: 'ab', p: 0 }])
    })

    it('drops a cancelled inflight op once it is older than the server transform window so pending edits still flush', function () {
      const { doc, socket } = makeDoc(5)
      doc.updateConnectionState('ok')
      doc.processUpdateFromServer({ open: true, v: 5, snapshot: 'ab' })
      socket.emit.resetHistory()

      doc.submitOp([{ d: 'ab', p: 0 }])
      doc.flushPendingOps()
      doc.updateConnectionState('disconnected')
      doc.submitOp([{ i: 'new', p: 0 }])
      ;(socket as any).publicId = 'client-2'
      // Another editor deletes 'ab', then 81 more edits push v=5 past MAX_AGE_OF_OP=80.
      const remoteUpdates = [
        { v: 5, op: [{ d: 'ab', p: 0 }], meta: { source: 'other' } as any },
        ...Array.from({ length: 81 }, (_, idx) => ({
          v: 6 + idx,
          op: [{ i: 'z', p: idx }],
          meta: { source: 'other' } as any,
        })),
      ]
      doc.catchUp(remoteUpdates)
      expect(doc.getInflightOp()).to.deep.equal([])
      socket.emit.resetHistory()

      doc.resumeAfterJoin()
      expect(socket.emit).to.have.been.calledOnce
      const [, , flushed] = socket.emit.getCall(0).args
      expect(flushed.v).to.equal(87)
      expect(flushed.op).to.deep.equal([{ i: 'new', p: 0 }])
      expect(flushed.dupIfSource).to.deep.equal(['client-2'])
    })
  })
})
