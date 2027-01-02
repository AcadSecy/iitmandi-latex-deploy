import { expect } from 'chai'
import { rejects } from 'node:assert/strict'
import sinon from 'sinon'
import EventEmitter from '@/utils/EventEmitter'
import { settleBackupOwner } from '@/features/ide-react/editor/offline-backup-owner'
import { DocumentContainer } from '@/features/ide-react/editor/document-container'
import { OpenDocuments } from '@/features/ide-react/editor/open-documents'
import { ShareJsDoc } from '@/features/ide-react/editor/share-js-doc'
import EditorWatchdogManager from '@/features/ide-react/connection/editor-watchdog-manager'
import { Socket } from '@/features/ide-react/connection/types/socket'
import { IdeEventEmitter } from '@/features/ide-react/create-ide-event-emitter'
import { ShareJsOperation } from '@/features/ide-react/editor/types/document'
import { OfflineDocBackup } from '@/features/ide-react/editor/offline-doc-backup'

const DOC_ID = '507f1f77bcf86cd799439011'
const PROJECT_ID = '507f1f77bcf86cd799439012'

function makeFakeSocket(initialPublicId = 'client-1') {
  const emitter = new EventEmitter()
  const sent: Array<{ event: string; args: any[] }> = []
  const socket: any = {
    publicId: initialPublicId,
    reconnectAfter: sinon.spy(() => emitter.emit('disconnect')),
    socket: { connected: true, connecting: false },
    on(event: string, cb: (...args: any[]) => void) {
      emitter.on(event, cb)
    },
    removeListener(event: string, cb: (...args: any[]) => void) {
      emitter.off(event, cb)
    },
    emit(event: string, ...args: any[]) {
      sent.push({ event, args })
    },
    trigger(event: string, ...args: any[]) {
      emitter.emit(event, ...args)
    },
  }
  return { socket, sent }
}

function makeDoc(
  initialSnapshot = 'hello',
  version = 0,
  publicId = 'client-1'
) {
  const { socket, sent } = makeFakeSocket(publicId)
  const doc = new ShareJsDoc(
    DOC_ID,
    initialSnapshot.split('\n'),
    version,
    socket as unknown as Socket,
    new EditorWatchdogManager({ onTimeoutHandler: () => {} }),
    { emit() {}, on() {}, off() {} } as unknown as IdeEventEmitter,
    'sharejs-text-ot'
  )
  doc.updateConnectionState('ok')
  return { doc, socket, sent }
}

function makeContainer(initialPublicId = 'client-1') {
  const { socket, sent } = makeFakeSocket(initialPublicId)
  const ideEmitter = new EventEmitter()
  const errors: unknown[] = []
  const container = new DocumentContainer(
    DOC_ID,
    socket as unknown as Socket,
    new EditorWatchdogManager({ onTimeoutHandler: () => {} }),
    ideEmitter as unknown as IdeEventEmitter,
    () => {}
  )
  container.on('error', (err: unknown) => errors.push(err))
  return { container, socket, sent, ideEmitter, errors }
}

function joinContainer(
  container: DocumentContainer,
  sent: Array<{ event: string; args: any[] }>,
  snapshot = 'hello',
  version = 0
) {
  container.join()
  const joinCall = sent.find(call => call.event === 'joinDoc')!
  const cb = joinCall.args[joinCall.args.length - 1]
  cb(
    null,
    snapshot.split('\n'),
    version,
    [],
    { changes: [], comments: [] },
    'sharejs-text-ot',
    { canSkipLeaveDoc: true }
  )
  sent.length = 0
}

describe('Bad connection regressions', function () {
  let clock: sinon.SinonFakeTimers

  before(async function () {
    await settleBackupOwner('doc.offline-backup.')
  })

  beforeEach(function () {
    window.metaAttributesCache = new Map()
    window.metaAttributesCache.set('ol-project_id', PROJECT_ID)
    window.metaAttributesCache.set('ol-user_id', 'user-1')
    window.sessionStorage.clear()
    clock = sinon.useFakeTimers()
  })

  afterEach(function () {
    clock.restore()
    window.sessionStorage.clear()
  })

  it('shares a fresh join so a second response cannot replace local edits', function () {
    const { socket, sent } = makeFakeSocket()
    const openDocs = new OpenDocuments(
      socket,
      new EditorWatchdogManager({ onTimeoutHandler: () => {} }),
      new EventEmitter() as unknown as IdeEventEmitter
    )
    const container = openDocs.getDocument(DOC_ID)!
    const secondJoin = sinon.spy()
    container.join(() => container.submitOp({ p: 0, i: 'A' }))
    openDocs.getDocument(DOC_ID)!.join(secondJoin)

    expect(sent.filter(call => call.event === 'joinDoc')).to.have.length(1)
    sent[0].args.at(-1)(null, ['hello'], 0, [], { changes: [], comments: [] })

    expect(secondJoin.calledOnce).to.equal(true)
    expect(container.getSnapshot()).to.equal('Ahello')
  })

  it('applies a broadcast included in the join reply only once', function () {
    const { container, socket, sent, ideEmitter, errors } = makeContainer()
    joinContainer(container, sent, 'hello', 0)

    socket.trigger('disconnect')
    socket.publicId = 'client-2'
    ideEmitter.emit('project:joined', {
      project: { _id: PROJECT_ID },
      permissionsLevel: 'owner',
    })
    const joined = sinon.spy()
    container.join(joined)
    const joinCall = sent.find(call => call.event === 'joinDoc')!
    const joinCb = joinCall.args[joinCall.args.length - 1]

    const remoteOp = {
      doc: DOC_ID,
      v: 0,
      op: [{ p: 0, i: 'X' }],
      meta: { source: 'other', user_id: 'other-user' },
    }
    socket.trigger('otUpdateApplied', remoteOp)
    joinCb(
      null,
      ['XYhello'],
      2,
      [
        remoteOp,
        {
          doc: DOC_ID,
          v: 1,
          op: [{ p: 1, i: 'Y' }],
          meta: { source: 'other', user_id: 'other-user' },
        },
      ],
      { changes: [], comments: [] },
      'sharejs-text-ot',
      { canSkipLeaveDoc: true }
    )

    expect(errors).to.have.length(0)
    expect(joined.calledOnce).to.equal(true)
    expect(container.getSnapshot()).to.equal('XYhello')
    expect(container.doc!.getVersion()).to.equal(2)
  })

  it('stops joinDoc without marking joined when catchUp hits an error', function () {
    const { container, socket, sent, ideEmitter, errors } = makeContainer()
    joinContainer(container, sent, 'hello', 0)

    socket.trigger('disconnect')
    socket.socket.connected = true
    ideEmitter.emit('project:joined', {
      project: { _id: PROJECT_ID },
      permissionsLevel: 'owner',
    })
    const joined = sinon.spy()
    container.join(joined)
    const joinCall = sent.find(call => call.event === 'joinDoc')!
    const joinCb = joinCall.args[joinCall.args.length - 1]

    joinCb(
      null,
      ['hello'],
      2,
      [
        {
          doc: DOC_ID,
          v: 0,
          op: [{ p: 0, d: 'ZZ' }],
          meta: { source: 'other', user_id: 'other-user' },
        },
        {
          doc: DOC_ID,
          v: 1,
          op: [{ p: 0, d: 'YY' }],
          meta: { source: 'other', user_id: 'other-user' },
        },
      ],
      { changes: [], comments: [] },
      'sharejs-text-ot',
      { canSkipLeaveDoc: true }
    )

    expect(errors).to.have.length(1)
    expect(joined.calledOnceWithExactly(errors[0])).to.equal(true)
    expect(container.joined).to.equal(false)
    expect(container.doc!.connection.state).to.equal('disconnected')
  })

  it('clears a recovered backup when the server already deleted the same text', function () {
    window.metaAttributesCache.set('ol-splitTestVariants', {
      'intermittent-connection-improvements': 'enabled',
    })
    window.sessionStorage.setItem(
      OfflineDocBackup.buildKey(PROJECT_ID, DOC_ID),
      JSON.stringify({
        docId: DOC_ID,
        projectId: PROJECT_ID,
        version: 0,
        snapshot: 'hello',
        inflightOp: [{ p: 0, d: 'h' }],
        pendingOp: null,
        inflightSubmittedIds: ['old-client'],
      })
    )
    const { container, sent } = makeContainer()
    container.join()
    sent[0].args.at(-1)(
      null,
      ['ello'],
      1,
      [{ op: [{ p: 0, d: 'h' }], meta: { source: 'other' } }],
      { changes: [], comments: [] }
    )

    expect(container.getSnapshot()).to.equal('ello')
    expect(container.hasBufferedOps()).to.equal(false)
    expect(sent.map(call => call.event)).to.deep.equal(['joinDoc'])
    expect(OfflineDocBackup.read(PROJECT_ID, DOC_ID)).to.equal(null)
  })

  it('discards queued updates when a ShareJS message is invalid', function () {
    const { doc } = makeDoc('hello', 0)
    const errors: unknown[] = []
    const catchUp = sinon.spy()
    doc.on('error', (err: unknown) => errors.push(err))
    doc.on('catch-up needed', catchUp)

    doc.processUpdateFromServerInOrder({
      doc: DOC_ID,
      v: 2,
      op: [{ p: 0, i: 'X' }],
      meta: { source: 'other', user_id: 'other-user' },
    } as any)
    doc.processUpdateFromServerInOrder({
      doc: 'wrong-doc',
      v: 0,
      op: [{ p: 0, i: 'Y' }],
      meta: { source: 'other', user_id: 'other-user' },
    } as any)

    expect(errors).to.have.length(1)
    clock.tick(10_000)
    expect(catchUp).to.not.have.been.called
    expect(errors).to.have.length(1)

    // Catch-up callers handle the error themselves.
    expect(() =>
      doc.processUpdateFromServer(
        {
          doc: 'wrong-doc',
          v: 0,
          op: [{ p: 0, i: 'Z' }],
          meta: { source: 'other', user_id: 'other-user' },
        } as any,
        { rethrow: true }
      )
    ).to.throw('Expected docName')
    expect(errors).to.have.length(1)
  })

  it('recognizes an inflight op after a silent reconnect without a disconnect event', function () {
    const { container, socket, sent, ideEmitter, errors } =
      makeContainer('client-1')
    joinContainer(container, sent, 'hello', 0)

    container.submitOp({ p: 0, i: 'A' })
    container.flush()
    expect(container.getSnapshot()).to.equal('Ahello')

    // Silent reconnect: publicId changes with no disconnect event
    socket.publicId = 'client-2'
    ideEmitter.emit('project:joined', {
      project: { _id: PROJECT_ID },
      permissionsLevel: 'owner',
    })

    // Broadcast of our own op arrives on client-2 before joinDoc completes
    const ourOp = {
      doc: DOC_ID,
      v: 0,
      op: [{ p: 0, i: 'A' }],
      meta: { source: 'client-1', user_id: 'user-1' },
    }
    socket.trigger('otUpdateApplied', ourOp)

    const joinCall = sent.find(call => call.event === 'joinDoc')!
    const joinCb = joinCall.args[joinCall.args.length - 1]
    joinCb(
      null,
      ['Ahello'],
      1,
      [ourOp],
      { changes: [], comments: [] },
      'sharejs-text-ot',
      { canSkipLeaveDoc: true }
    )

    expect(errors).to.have.length(0)
    expect(container.getSnapshot()).to.equal('Ahello')
    expect(container.doc!.getVersion()).to.equal(1)
    expect(container.hasBufferedOps()).to.equal(false)
  })

  it('tracks socket id across back-to-back silent reconnects while joinDoc is in flight', function () {
    const { container, socket, sent, ideEmitter, errors } =
      makeContainer('client-1')
    joinContainer(container, sent, 'hello', 0)

    container.submitOp({ p: 0, i: 'A' })
    container.flush()

    socket.publicId = 'client-2'
    ideEmitter.emit('project:joined', {
      project: { _id: PROJECT_ID },
      permissionsLevel: 'owner',
    })
    sent.length = 0

    // The retry waits while joinDoc is still returning the missing edits.
    clock.tick(5000)
    expect(sent.some(call => call.event === 'applyOtUpdate')).to.be.false

    // Second silent reconnect to client-3 before joinDoc returns
    socket.publicId = 'client-3'
    ideEmitter.emit('project:joined', {
      project: { _id: PROJECT_ID },
      permissionsLevel: 'owner',
    })
    const joinCall = sent.find(call => call.event === 'joinDoc')!
    joinCall.args.at(-1)(null, ['hello'], 0, [], {
      changes: [],
      comments: [],
    })
    clock.tick(500)
    const retry = sent.find(call => call.event === 'applyOtUpdate')!
    expect(retry.args[1].dupIfSource).to.deep.equal(['client-3', 'client-1'])

    socket.trigger('otUpdateApplied', { doc: DOC_ID, v: 0 })

    expect(errors).to.have.length(0)
    expect(container.getSnapshot()).to.equal('Ahello')
    expect(container.hasBufferedOps()).to.equal(false)
  })

  it('ignores an old join response and a late acknowledgement after the next edit is sent', function () {
    const { container, socket, sent, ideEmitter, errors } = makeContainer()
    joinContainer(container, sent)
    container.submitOp({ p: 0, i: 'A' })
    container.flush()
    const firstSend = sent.find(call => call.event === 'applyOtUpdate')!

    socket.publicId = 'client-2'
    ideEmitter.emit('project:joined')
    const oldJoin = sent.find(call => call.event === 'joinDoc')!
    socket.publicId = 'client-3'
    ideEmitter.emit('project:joined')
    oldJoin.args.at(-1)(new Error('old join failed'))
    expect(container.joined).to.equal(false)
    expect(container.hasBufferedOps()).to.equal(true)

    const newJoin = sent.filter(call => call.event === 'joinDoc').at(-1)!
    newJoin.args.at(-1)(
      null,
      ['Ahello'],
      1,
      [{ op: [{ p: 0, i: 'A' }], meta: { source: 'client-1' } }],
      { changes: [], comments: [] }
    )
    container.submitOp({ p: 6, i: '!' })
    container.flush()
    firstSend.args.at(-1)(new Error('old send failed'))
    socket.trigger('otUpdateApplied', { doc: DOC_ID, v: 0 })

    expect(errors).to.have.length(0)
    expect(container.getSnapshot()).to.equal('Ahello!')
    expect(container.doc!.getVersion()).to.equal(1)
    expect(container.hasBufferedOps()).to.equal(true)
    socket.trigger('otUpdateApplied', { doc: DOC_ID, v: 1 })
    expect(container.hasBufferedOps()).to.equal(false)
  })

  it('fetches a missing broadcast and rebases typing while still connected', function () {
    const { container, socket, sent, errors } = makeContainer()
    joinContainer(container, sent, '', 0)
    const missing = {
      doc: DOC_ID,
      v: 0,
      op: [{ p: 0, i: 'a' }],
      meta: { source: 'other' },
    }
    const later = { ...missing, v: 1, op: [{ p: 1, i: 'b' }] }
    socket.trigger('otUpdateApplied', later)
    clock.tick(5000)

    expect(sent.map(call => call.event)).to.deep.equal(['joinDoc'])
    expect(sent[0].args[1]).to.equal(0)
    container.submitOp({ p: 0, i: '!' })
    container.flush()
    expect(sent).to.have.length(1)

    sent[0].args.at(-1)(null, ['ab'], 2, [missing, later], {})
    expect(sent[1].args[1]).to.include({ v: 2 })
    expect(sent[1].args[1].op).to.deep.equal([{ p: 0, i: '!' }])
    socket.trigger('otUpdateApplied', { doc: DOC_ID, v: 2 })
    expect(container.getSnapshot()).to.equal('!ab')
    expect(container.hasBufferedOps()).to.equal(false)
    expect(errors).to.be.empty
    expect(socket.reconnectAfter).to.not.have.been.called
  })

  it('catches up before resending when its own edit has no acknowledgement', function () {
    const { container, socket, sent, errors } = makeContainer()
    joinContainer(container, sent, 'hello')
    container.submitOp({ p: 5, i: '!' })
    container.flush()
    clock.tick(5000)
    expect(sent.map(call => call.event)).to.deep.equal([
      'applyOtUpdate',
      'joinDoc',
    ])
    const join = sent[1]
    expect(join.args[1]).to.equal(0)
    join.args.at(-1)(
      null,
      ['Xhello'],
      1,
      [{ op: [{ p: 0, i: 'X' }], meta: { source: 'other' } }],
      {}
    )
    expect(sent[2].args[1]).to.include({ v: 1 })
    expect(sent[2].args[1].op).to.deep.equal([{ p: 6, i: '!' }])
    socket.trigger('otUpdateApplied', { doc: DOC_ID, v: 1 })
    expect(container.getSnapshot()).to.equal('Xhello!')
    expect(container.hasBufferedOps()).to.equal(false)
    expect(errors).to.be.empty
    expect(socket.reconnectAfter).to.not.have.been.called
  })

  it('uses catch-up to acknowledge an edit saved before its reply was lost', function () {
    const { container, socket, sent, errors } = makeContainer()
    joinContainer(container, sent, 'hello')
    container.submitOp({ p: 5, i: '!' })
    container.flush()
    container.submitOp({ p: 6, i: '?' })
    clock.tick(5000)

    const sentOp = sent[0].args[1].op
    sent[1].args.at(-1)(
      null,
      ['hello!'],
      1,
      [{ op: sentOp, meta: { source: socket.publicId } }],
      {}
    )
    const writes = sent.filter(call => call.event === 'applyOtUpdate')
    expect(writes.map(call => call.args[1].op)).to.deep.equal([
      [{ p: 5, i: '!' }],
      [{ p: 6, i: '?' }],
    ])
    writes[0].args.at(-1)(new Error('old send failed'))
    socket.trigger('otUpdateApplied', { doc: DOC_ID, v: 1 })
    expect(container.getSnapshot()).to.equal('hello!?')
    expect(container.hasBufferedOps()).to.equal(false)
    expect(errors).to.be.empty
  })

  it('keeps the save deadline if successful catch-ups never find the edit', function () {
    const { container, sent, errors } = makeContainer()
    joinContainer(container, sent)
    container.submitOp({ p: 5, i: '!' })
    container.flush()

    for (let attempt = 0; attempt < 8; attempt++) {
      clock.tick(5000)
      expect(sent.at(-1)!.event).to.equal('joinDoc')
      sent.at(-1)!.args.at(-1)(null, ['hello'], 0, [], {})
    }

    expect(errors).to.be.empty
    clock.tick(5000)
    expect(errors.map(error => (error as Error).message)).to.deep.equal([
      'op timed out',
    ])
  })

  it('keeps the edit when a catch-up is still awaiting a reply at the save deadline', function () {
    const { container, socket, sent, errors } = makeContainer()
    joinContainer(container, sent)
    container.submitOp({ p: 5, i: '!' })
    container.flush()

    for (let attempt = 0; attempt < 4; attempt++) {
      clock.tick(5000)
      sent.at(-1)!.args.at(-1)(null, ['hello'], 0, [], {})
    }
    clock.tick(25_000)

    expect(errors).to.be.empty
    expect(container.hasBufferedOps()).to.equal(true)
    clock.tick(10_000)
    expect(socket.reconnectAfter).to.have.been.calledOnceWithExactly(1000)
    expect(container.getSnapshot()).to.equal('hello!')
  })

  it('keeps typing and retries with growing pauses after a refused join or no reply', function () {
    const { container, socket, sent, ideEmitter, errors } = makeContainer()
    joinContainer(container, sent)
    socket.trigger('disconnect')
    container.submitOp({ p: 5, i: '!' })

    ideEmitter.emit('project:joined')
    sent[0].args.at(-1)({
      message: 'Something went wrong in real-time service',
    })
    expect(socket.reconnectAfter).to.have.been.calledOnceWithExactly(1000)
    expect(container.doc!.connection.state).to.equal('disconnected')
    container.submitOp({ p: 6, i: '?' })

    ideEmitter.emit('project:joined')
    clock.tick(30_000)
    expect(socket.reconnectAfter.secondCall.args).to.deep.equal([2000])
    expect(sent.map(call => call.event)).to.deep.equal(['joinDoc', 'joinDoc'])

    ideEmitter.emit('project:joined')
    sent[1].args.at(-1)(null, ['old reply'], 0, [], {})
    expect(container.joined).to.equal(false)
    sent[2].args.at(-1)(null, ['hello'], 0, [], {})
    expect(sent[3].args[1].op).to.deep.equal([{ p: 5, i: '!?' }])
    socket.trigger('otUpdateApplied', { doc: DOC_ID, v: 0 })
    expect(container.getSnapshot()).to.equal('hello!?')
    expect(container.hasBufferedOps()).to.equal(false)
    expect(errors).to.be.empty
  })

  it('reports a file that was never open after some refused joins', function () {
    const { container, socket, sent, ideEmitter } = makeContainer()
    const joined = sinon.spy()
    const refuse = () =>
      sent.at(-1)!.args.at(-1)({
        message: 'Something went wrong in real-time service',
      })
    container.join(joined)

    for (const delay of [1000, 2000, 4000, 8000, 16000]) {
      refuse()
      expect(socket.reconnectAfter.lastCall.args).to.deep.equal([delay])
      ideEmitter.emit('project:joined')
    }
    expect(joined).to.not.have.been.called
    refuse()

    expect(socket.reconnectAfter).to.have.callCount(5)
    expect(joined).to.have.been.calledOnce
    expect(joined.firstCall.args[0].message).to.equal(
      'Something went wrong in real-time service'
    )
  })

  it('reports a join that cannot get the requested versions as out of sync', function () {
    const { container, socket, sent, ideEmitter, errors } = makeContainer()
    joinContainer(container, sent)
    socket.trigger('disconnect')
    container.submitOp({ p: 5, i: '!' })
    ideEmitter.emit('project:joined')
    const error = { message: 'doc updater could not load requested ops' }
    sent[0].args.at(-1)(error)
    clock.tick(60_000)

    expect(errors).to.deep.equal([error])
    expect(container.joined).to.equal(false)
    expect(socket.reconnectAfter).to.not.have.been.called
    expect(sent.map(call => call.event)).to.deep.equal(['joinDoc'])
  })

  it('finishes closing a file when the server cannot take its last edit', async function () {
    const { container, socket, sent, ideEmitter } = makeContainer()
    joinContainer(container, sent)
    container.submitOp({ p: 5, i: '!' })
    const closing = container.leaveAndCleanUpPromise()
    socket.trigger('disconnect')
    ideEmitter.emit('project:joined')
    const join = sent.find(call => call.event === 'joinDoc')!
    const error = new Error('doc updater could not load requested ops')
    join.args.at(-1)(error)

    await rejects(closing, error)
  })

  it('treats edits from a second tab of the same user as remote', function () {
    const { container, socket, sent } = makeContainer()
    joinContainer(container, sent)
    container.submitOp({ p: 5, i: '!' })
    container.flush()
    socket.trigger('otUpdateApplied', {
      doc: DOC_ID,
      v: 0,
      op: [{ p: 0, i: 'X' }],
      meta: { source: 'second-tab', user_id: 'user-1' },
    })

    expect(container.getSnapshot()).to.equal('Xhello!')
    expect(container.hasBufferedOps()).to.equal(true)
    socket.trigger('otUpdateApplied', { doc: DOC_ID, v: 1 })
    expect(container.hasBufferedOps()).to.equal(false)
  })

  it('includes dupIfSource on the initial send using the current socket id', function () {
    const { doc, socket, sent } = makeDoc('hello', 0, 'client-1')

    doc.submitOp([{ p: 5, i: '!' }] as ShareJsOperation)
    doc.flushPendingOps()

    expect(sent).to.have.length(1)
    expect(sent[0].args[1].dupIfSource).to.deep.equal(['client-1'])

    socket.publicId = 'client-2'
    doc.processUpdateFromServer({ v: 0, doc: DOC_ID } as any)
    sent.length = 0

    doc.submitOp([{ p: 6, i: '?' }] as ShareJsOperation)
    doc.flushPendingOps()
    expect(sent[0].args[1].dupIfSource).to.deep.equal(['client-2'])
  })

  it('ignores an outdated self-op instead of clearing a newer inflight op', function () {
    const { doc } = makeDoc('hello', 5)
    doc.submitOp([{ p: 5, i: '!' }])
    doc.flushPendingOps()
    const saved = sinon.spy()
    doc.on('saved', saved)

    doc.processUpdateFromServer({
      doc: DOC_ID,
      v: 3,
      op: [{ p: 0, i: 'old' }],
      meta: { source: 'client-1', user_id: 'user-1' },
    })

    expect(doc.getInflightOp()).to.deep.equal([{ p: 5, i: '!' }])
    expect(saved).to.not.have.been.called
  })

  it('resolves leave() when a buffered op cancels out during catchUp on reconnect', function () {
    const { container, socket, sent, ideEmitter } = makeContainer('client-1')
    joinContainer(container, sent, 'hello', 0)

    socket.trigger('disconnect')
    container.submitOp({ p: 0, d: 'he' })
    const leaveCb = sinon.spy()
    container.leave(leaveCb)

    expect(leaveCb).to.not.have.been.called

    socket.socket.connected = true
    socket.publicId = 'client-2'
    ideEmitter.emit('project:joined', {
      project: { _id: PROJECT_ID },
      permissionsLevel: 'owner',
    })
    const joinCall = sent.find(call => call.event === 'joinDoc')!
    const joinCb = joinCall.args[joinCall.args.length - 1]
    joinCb(
      null,
      ['llo'],
      1,
      [
        {
          doc: DOC_ID,
          v: 0,
          op: [{ p: 0, d: 'he' }],
          meta: { source: 'other', user_id: 'other-user' },
        },
      ],
      { changes: [], comments: [] },
      'sharejs-text-ot',
      { canSkipLeaveDoc: true }
    )

    expect(container.hasBufferedOps()).to.equal(false)
    expect(leaveCb).to.have.been.calledOnce
  })

  it('queues an out-of-order update at version 0 and drains queued updates after catchUp', function () {
    const { doc } = makeDoc('', 0)
    const errors: unknown[] = []
    doc.on('error', (err: unknown) => errors.push(err))

    doc.processUpdateFromServerInOrder({
      doc: DOC_ID,
      v: 1,
      op: [{ p: 1, i: 'b' }],
      meta: { source: 'other', user_id: 'other-user' },
    } as any)

    expect(errors).to.have.length(0)
    expect(doc.getVersion()).to.equal(0)

    doc.catchUp(
      [
        {
          doc: DOC_ID,
          v: 0,
          op: [{ p: 0, i: 'a' }],
          meta: { source: 'other', user_id: 'other-user' },
        } as any,
      ],
      { fromVersion: 0 }
    )

    expect(errors).to.have.length(0)
    expect(doc.getSnapshot()).to.equal('ab')
    expect(doc.getVersion()).to.equal(2)

    clock.tick(10_000)
    expect(errors).to.have.length(0)
  })

  it('catches up a remaining gap after draining earlier queued updates', function () {
    const { doc } = makeDoc('', 0)
    const errors: unknown[] = []
    doc.on('error', (err: unknown) => errors.push(err))
    const catchUp = sinon.spy(() => {
      doc.catchUp([{ v: 2, op: [{ p: 2, i: 'c' }], meta: { source: 'other' } }])
    })
    doc.on('catch-up needed', catchUp)

    doc.processUpdateFromServerInOrder({
      doc: DOC_ID,
      v: 1,
      op: [{ p: 1, i: 'b' }],
      meta: { source: 'other', user_id: 'other-user' },
    } as any)
    doc.processUpdateFromServerInOrder({
      doc: DOC_ID,
      v: 3,
      op: [{ p: 3, i: 'd' }],
      meta: { source: 'other', user_id: 'other-user' },
    } as any)

    // v=0 drains v=1, leaving v=3 waiting behind missing v=2
    doc.processUpdateFromServerInOrder({
      doc: DOC_ID,
      v: 0,
      op: [{ p: 0, i: 'a' }],
      meta: { source: 'other', user_id: 'other-user' },
    } as any)

    expect(doc.getVersion()).to.equal(2)
    expect(errors).to.have.length(0)

    clock.tick(5000)
    expect(catchUp).to.have.been.calledOnce
    expect(doc.getSnapshot()).to.equal('abcd')
    expect(doc.getVersion()).to.equal(4)
    expect(errors).to.have.length(0)
  })

  it('clears the queued-message timer and submitted ids when clearing buffered ops', function () {
    const { doc, socket } = makeDoc('hello', 5, 'client-1')
    const errors: unknown[] = []
    const catchUp = sinon.spy()
    doc.on('error', (err: unknown) => errors.push(err))
    doc.on('catch-up needed', catchUp)

    doc.submitOp([{ p: 0, i: 'A' }] as ShareJsOperation)
    doc.flushPendingOps()
    socket.publicId = 'client-2'
    doc.updateConnectionState('disconnected')
    expect(Array.from(doc.getInflightSubmittedIds())).to.deep.equal([
      'client-1',
    ])

    doc.processUpdateFromServerInOrder({
      doc: DOC_ID,
      v: 7,
      op: [{ p: 0, i: 'X' }],
      meta: { source: 'other', user_id: 'other-user' },
    } as any)

    doc.clearInflightAndPendingOps()
    clock.tick(10_000)

    expect(Array.from(doc.getInflightSubmittedIds())).to.deep.equal([])
    expect(errors).to.have.length(0)
    expect(catchUp).to.not.have.been.called
  })

  it('does not keep a stale pending timestamp when cancelled while another op is inflight', function () {
    const { doc } = makeDoc('hello', 0)

    // Start op at performance.now() === 0 (stay inside 2s flush delay)
    // and verify falsy-zero is preserved across a second edit.
    doc.submitOp([{ p: 5, i: '!' }] as ShareJsOperation)
    expect(doc.getPendingOpCreatedAt()).to.equal(0)
    clock.tick(1_000)
    doc.submitOp([{ p: 6, i: '?' }] as ShareJsOperation)
    expect(doc.getPendingOpCreatedAt()).to.equal(0)

    // Flush first op to inflight so a later cancellation does not emit 'saved'
    doc.flushPendingOps()
    expect(doc.getInflightOpCreatedAt()).to.equal(0)
    expect(doc.getPendingOpCreatedAt()).to.equal(null)

    doc.submitOp([{ p: 0, d: 'h' }] as ShareJsOperation)
    expect(doc.getPendingOpCreatedAt()).to.equal(1_000)

    clock.tick(40_000)
    doc.processUpdateFromServer({
      doc: DOC_ID,
      v: 0,
      op: [{ p: 0, d: 'h' }],
      meta: { source: 'other', user_id: 'other-user' },
    } as any)

    expect(doc.getInflightOp()).to.not.equal(null)
    expect(doc.getPendingOp()).to.equal(null)
    expect(doc.getPendingOpCreatedAt()).to.equal(null)

    doc.submitOp([{ p: 0, i: 'Z' }] as ShareJsOperation)
    expect(doc.getPendingOpCreatedAt()).to.equal(41_000)
  })

  it('handles Hindi combining marks, emoji, empty doc, and large queued bursts without losing text', function () {
    const { doc } = makeDoc('', 0)
    const errors: unknown[] = []
    doc.on('error', (err: unknown) => errors.push(err))

    const hindi = 'नमस्ते दुनिया क्ष त्र ज्ञ 🇮🇳'
    // Queue 12,000 updates in reverse order to ensure non-recursive draining
    const count = 12_000
    for (let v = count - 1; v >= 1; v--) {
      const text = v === 1 ? hindi : 'x'
      doc.processUpdateFromServerInOrder({
        doc: DOC_ID,
        v,
        op: [{ p: 0, i: text }],
        meta: { source: 'other', user_id: 'other-user' },
      } as any)
    }
    expect(doc.getVersion()).to.equal(0)

    doc.processUpdateFromServerInOrder({
      doc: DOC_ID,
      v: 0,
      op: [{ p: 0, i: '!' }],
      meta: { source: 'other', user_id: 'other-user' },
    } as any)

    expect(errors).to.have.length(0)
    expect(doc.getVersion()).to.equal(count)
    expect(doc.getSnapshot()).to.equal('x'.repeat(count - 2) + hindi + '!')
  })
})
