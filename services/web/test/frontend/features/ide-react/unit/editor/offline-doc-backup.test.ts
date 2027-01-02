import { expect } from 'chai'
import sinon from 'sinon'
import EventEmitter from '@/utils/EventEmitter'
import {
  OfflineDocBackup,
  OfflineDocBackupRecord,
} from '@/features/ide-react/editor/offline-doc-backup'
import {
  isBackupOwnerSettled,
  resetBackupOwner,
} from '@/features/ide-react/editor/offline-backup-owner'
import { ShareJsOperation } from '@/features/ide-react/editor/types/document'
import { OTType, ShareJsDoc } from '@/features/ide-react/editor/share-js-doc'
import { IdeEventEmitter } from '@/features/ide-react/create-ide-event-emitter'
import sharejs from '@/vendor/libs/sharejs'

const DOC_ID = 'doc-123'
const OTHER_DOC_ID = 'doc-999'
const PROJECT_ID = 'project-456'
const USER_ID = 'user-789'
const KEY = `doc.offline-backup.${USER_ID}.${PROJECT_ID}.${DOC_ID}`
const FLUSH_DELAY = 2000
const STALL_AFTER_MS = 10000
const SYNCED_EVENT = 'ide:offlineChangesSynced'

class FakeShareJsDoc extends EventEmitter {
  doc_id: string
  connection = {
    state: 'ok' as 'ok' | 'disconnected' | 'stopped',
    id: 'client-1',
  }
  version = 5
  serverSnapshot = 'server text'
  inflightOp: ShareJsOperation | null = null
  pendingOp: ShareJsOperation | null = null
  inflightOpCreatedAt: number | null = null
  pendingOpCreatedAt: number | null = null
  track_changes = false
  otType: OTType = 'sharejs-text-ot'
  _doc = { inflightSubmittedIds: new Set<string>() }

  constructor(docId = DOC_ID) {
    super()
    this.doc_id = docId
  }

  getVersion() {
    return this.version
  }

  getSnapshot() {
    return sharejs.types.text.apply(this.serverSnapshot, [
      ...(this.inflightOp ?? []),
      ...(this.pendingOp ?? []),
    ])
  }

  getType() {
    return this.otType
  }

  flushPendingOps() {}

  hasBufferedOps() {
    return this.inflightOp != null || this.pendingOp != null
  }

  getInflightOp() {
    return this.inflightOp
  }

  getPendingOp() {
    return this.pendingOp
  }

  getInflightOpCreatedAt() {
    return this.inflightOpCreatedAt
  }

  getPendingOpCreatedAt() {
    return this.pendingOpCreatedAt
  }

  getInflightSubmittedIds() {
    return this._doc.inflightSubmittedIds
  }
}

function readRecord(): OfflineDocBackupRecord | null {
  const raw = window.sessionStorage.getItem(KEY)
  return raw === null ? null : JSON.parse(raw)
}

describe('OfflineDocBackup', function () {
  let clock: sinon.SinonFakeTimers
  let doc: FakeShareJsDoc
  let eventEmitter: IdeEventEmitter
  let syncedEvents: { docId: string }[]
  let createdBackups: OfflineDocBackup[]

  const enableFlag = (enabled = true) => {
    window.metaAttributesCache.set('ol-splitTestVariants', {
      'intermittent-connection-improvements': enabled ? 'enabled' : 'default',
    })
  }

  const create = (target: FakeShareJsDoc = doc) => {
    const backup = new OfflineDocBackup(
      target as unknown as ShareJsDoc,
      PROJECT_ID,
      eventEmitter
    )
    createdBackups.push(backup)
    return backup
  }

  beforeEach(function () {
    window.metaAttributesCache = new Map()
    window.metaAttributesCache.set('ol-user_id', USER_ID)
    window.sessionStorage.clear()
    clock = sinon.useFakeTimers()
    doc = new FakeShareJsDoc()
    eventEmitter = new IdeEventEmitter()
    syncedEvents = []
    createdBackups = []
    eventEmitter.on(SYNCED_EVENT, event => {
      syncedEvents.push(event.detail[0])
    })
    enableFlag()
  })

  afterEach(function () {
    for (const backup of createdBackups) {
      backup.disconnect()
    }
    clock.restore()
    window.sessionStorage.clear()
  })

  const goOffline = (target: FakeShareJsDoc = doc) => {
    target.connection.state = 'disconnected'
  }

  // Drives one offline outage on the given doc: buffer an edit, let the
  // throttled write land, then have the server acknowledge it.
  const editOfflineThenSave = (target: FakeShareJsDoc) => {
    goOffline(target)
    target.pendingOp = [{ i: 'x', p: 0 }]
    target.trigger('change')
    clock.tick(FLUSH_DELAY)
    target.connection.state = 'ok'
    target.pendingOp = null
    target.trigger('saved')
  }

  it('does nothing when the split test is disabled', function () {
    enableFlag(false)
    const backup = create()
    goOffline()
    doc.pendingOp = [{ i: 'x', p: 0 }]
    doc.trigger('change')
    clock.tick(FLUSH_DELAY)
    expect(readRecord()).to.be.null
    backup.disconnect()
  })

  it('does not write while online', function () {
    create()
    doc.pendingOp = [{ i: 'x', p: 0 }]
    doc.trigger('change')
    clock.tick(FLUSH_DELAY)
    expect(readRecord()).to.be.null
  })

  it('does not write when offline with no buffered ops', function () {
    create()
    goOffline()
    doc.trigger('change')
    clock.tick(FLUSH_DELAY)
    expect(readRecord()).to.be.null
  })

  it('backs up the current unsaved edit as soon as the connection drops', function () {
    create()
    doc.pendingOp = [{ i: 'x', p: 0 }]
    doc.trigger('change')
    goOffline()
    doc.trigger('disconnected')

    expect(readRecord()?.pendingOp).to.deep.equal(doc.pendingOp)
  })

  it('backs up rebased edits against the new version after catch-up', function () {
    create()
    goOffline()
    doc.version = 6
    doc.serverSnapshot = 'Xserver text'
    doc.pendingOp = [{ i: 'x', p: 1 }]
    doc.trigger('change')
    clock.tick(FLUSH_DELAY)

    const record = readRecord()
    expect(record?.version).to.equal(6)
    expect(record?.snapshot).to.equal('Xserver text')
    expect(record?.pendingOp).to.deep.equal([{ i: 'x', p: 1 }])
  })

  it('writes the inflight edit and its source before resending a backup', function () {
    create()
    goOffline()
    doc.pendingOp = [{ i: 'x', p: 0 }]
    doc.trigger('change')
    clock.tick(FLUSH_DELAY)

    doc.connection.state = 'ok'
    doc.inflightOp = doc.pendingOp
    doc.pendingOp = null
    doc._doc.inflightSubmittedIds.add('client-2')
    doc.trigger('op:submitted')

    const record = readRecord()
    expect(record?.snapshot).to.equal('server text')
    expect(record?.inflightOp).to.deep.equal([{ i: 'x', p: 0 }])
    expect(record?.pendingOp).to.equal(null)
    expect(record?.inflightSubmittedIds).to.deep.equal(['client-2'])
  })

  it('backs up while still connected once saving stalls past the threshold', function () {
    create()
    doc.pendingOp = [{ i: 'x', p: 0 }]
    doc.pendingOpCreatedAt = performance.now() - (STALL_AFTER_MS + 1000)
    doc.trigger('change')
    clock.tick(FLUSH_DELAY)

    expect(doc.connection.state).to.equal('ok')
    expect(readRecord()?.pendingOp).to.deep.equal([{ i: 'x', p: 0 }])
  })

  it('does not back up while connected and within the stall threshold', function () {
    create()
    doc.pendingOp = [{ i: 'x', p: 0 }]
    doc.pendingOpCreatedAt = performance.now() - (STALL_AFTER_MS - 5000)
    doc.trigger('change')
    clock.tick(FLUSH_DELAY)

    expect(readRecord()).to.be.null
  })

  it('writes a backup once saving stalls even without further typing or a disconnect', function () {
    create()
    doc.pendingOp = [{ i: 'x', p: 0 }]
    doc.pendingOpCreatedAt = performance.now()
    doc.trigger('change')
    clock.tick(STALL_AFTER_MS)
    expect(readRecord()).to.be.null

    clock.tick(1)
    expect(doc.connection.state).to.equal('ok')
    expect(readRecord()?.pendingOp).to.deep.equal([{ i: 'x', p: 0 }])
  })

  it('cancels a pending stall timer if the doc saves before the threshold', function () {
    create()
    doc.pendingOp = [{ i: 'x', p: 0 }]
    doc.pendingOpCreatedAt = performance.now()
    doc.trigger('change')
    clock.tick(STALL_AFTER_MS - 1000)
    doc.pendingOp = null
    doc.trigger('saved')
    clock.tick(5000)

    expect(readRecord()).to.be.null
  })

  it('replaces a pending stall timer with a short write when going offline', function () {
    create()
    doc.pendingOp = [{ i: 'x', p: 0 }]
    doc.pendingOpCreatedAt = performance.now()
    doc.trigger('change')
    clock.tick(1000)
    goOffline()
    doc.pendingOp = [{ i: 'xy', p: 0 }]
    doc.trigger('change')
    clock.tick(FLUSH_DELAY)

    expect(readRecord()?.pendingOp).to.deep.equal([{ i: 'xy', p: 0 }])
  })

  it('reschedules the stall timer when an older inflight op is acked while a newer op is pending', function () {
    create()
    doc.inflightOp = [{ i: 'a', p: 0 }]
    doc.inflightOpCreatedAt = performance.now()
    doc.trigger('change')

    clock.tick(3000)
    doc.pendingOp = [{ i: 'b', p: 1 }]
    doc.pendingOpCreatedAt = performance.now()
    doc.trigger('change')

    clock.tick(1000)
    doc.inflightOp = null
    doc.inflightOpCreatedAt = null
    doc.trigger('acknowledge')

    clock.tick(STALL_AFTER_MS - 4000 + 1)
    expect(readRecord()).to.be.null

    clock.tick(3000)
    expect(readRecord()?.pendingOp).to.deep.equal([{ i: 'b', p: 1 }])
  })

  it('uses the inflight op age (the oldest) to detect a stall', function () {
    create()
    doc.inflightOp = [{ i: 'sent', p: 0 }]
    doc.inflightOpCreatedAt = performance.now() - (STALL_AFTER_MS + 1000)
    doc.pendingOp = [{ i: 'queued', p: 5 }]
    doc.pendingOpCreatedAt = performance.now()
    doc.trigger('change')
    clock.tick(FLUSH_DELAY)

    const record = readRecord()
    expect(record?.inflightOp).to.deep.equal([{ i: 'sent', p: 0 }])
    expect(record?.pendingOp).to.deep.equal([{ i: 'queued', p: 5 }])
  })

  it('writes the baseline plus live ops when offline with buffered ops', function () {
    create()
    goOffline()
    doc.pendingOp = [{ i: 'hello', p: 0 }]
    doc._doc.inflightSubmittedIds.add('old-client')
    doc.trigger('change')
    clock.tick(FLUSH_DELAY)

    const record = readRecord()
    expect(record?.updatedAt).to.be.a('number')
    expect(record).to.deep.equal({
      docId: DOC_ID,
      projectId: PROJECT_ID,
      version: 5,
      snapshot: 'server text',
      inflightOp: null,
      pendingOp: [{ i: 'hello', p: 0 }],
      trackChanges: false,
      updatedAt: record?.updatedAt,
      inflightSubmittedIds: ['old-client'],
    })
  })

  it('persists the track changes state in the record', function () {
    create()
    goOffline()
    doc.track_changes = true
    doc.pendingOp = [{ i: 'x', p: 0 }]
    doc.trigger('change')
    clock.tick(FLUSH_DELAY)

    expect(readRecord()?.trackChanges).to.be.true
  })

  it('captures a non-null inflightOp in the persisted record', function () {
    create()
    goOffline()
    doc.inflightOp = [{ i: 'sent', p: 0 }]
    doc.pendingOp = [{ i: 'queued', p: 5 }]
    doc.trigger('change')
    clock.tick(FLUSH_DELAY)

    const record = readRecord()
    expect(record?.inflightOp).to.deep.equal([{ i: 'sent', p: 0 }])
    expect(record?.pendingOp).to.deep.equal([{ i: 'queued', p: 5 }])
  })

  it('does not put local offline text in the saved server snapshot', function () {
    create()
    goOffline()
    doc.pendingOp = [{ i: 'x', p: 0 }]
    doc.trigger('change')
    expect(doc.getSnapshot()).to.equal('xserver text')
    clock.tick(FLUSH_DELAY)

    const record = readRecord()
    expect(record?.version).to.equal(5)
    expect(record?.snapshot).to.equal('server text')
  })

  it('refreshes the baseline on a remote change received while online and clean', function () {
    create()
    // A collaborator's op advances the server version/snapshot while we're
    // clean and online. ShareJS does not emit `saved` in this case, so the
    // change event must keep the baseline current.
    doc.version = 6
    doc.serverSnapshot = 'server text with remote edit'
    doc.trigger('change')

    // Now go offline and make a local edit relative to the refreshed snapshot.
    goOffline()
    doc.pendingOp = [{ i: 'mine', p: 0 }]
    doc.trigger('change')
    clock.tick(FLUSH_DELAY)

    const record = readRecord()
    expect(record?.version).to.equal(6)
    expect(record?.snapshot).to.equal('server text with remote edit')
    expect(record?.pendingOp).to.deep.equal([{ i: 'mine', p: 0 }])
  })

  it('throttles writes to one per flush delay', function () {
    create()
    goOffline()
    doc.pendingOp = [{ i: 'a', p: 0 }]
    doc.trigger('change')
    doc.pendingOp = [{ i: 'ab', p: 0 }]
    doc.trigger('change')
    clock.tick(FLUSH_DELAY - 1)
    expect(readRecord()).to.be.null
    clock.tick(1)
    // trailing write picks up the latest buffered op
    expect(readRecord()?.pendingOp).to.deep.equal([{ i: 'ab', p: 0 }])
  })

  it('does not back up a non-sharejs-text-ot doc', function () {
    doc.otType = 'history-ot'
    create()
    goOffline()
    doc.pendingOp = [{ i: 'x', p: 0 }]
    doc.trigger('change')
    clock.tick(FLUSH_DELAY)
    expect(readRecord()).to.be.null
  })

  it('refreshes the baseline and clears the key on saved', function () {
    create()
    goOffline()
    doc.pendingOp = [{ i: 'x', p: 0 }]
    doc.trigger('change')
    clock.tick(FLUSH_DELAY)
    expect(readRecord()).to.not.be.null

    // Server acked everything: new clean baseline, key cleared.
    doc.version = 6
    doc.serverSnapshot = 'server text updated'
    doc.pendingOp = null
    doc.inflightOp = null
    doc.trigger('saved')
    expect(readRecord()).to.be.null

    // A later offline edit should record the refreshed baseline.
    goOffline()
    doc.pendingOp = [{ i: 'y', p: 0 }]
    doc.trigger('change')
    clock.tick(FLUSH_DELAY)
    const record = readRecord()
    expect(record?.version).to.equal(6)
    expect(record?.snapshot).to.equal('server text updated')
  })

  it('emits offlineChangesSynced when the server acknowledges offline edits', function () {
    create()
    editOfflineThenSave(doc)

    expect(syncedEvents).to.deep.equal([{ docId: DOC_ID }])
  })

  it('does not emit offlineChangesSynced when saved with no stored record', function () {
    create()
    doc.trigger('saved')

    expect(syncedEvents).to.be.empty
  })

  it('emits offlineChangesSynced for each doc that syncs after one outage', function () {
    const otherDoc = new FakeShareJsDoc(OTHER_DOC_ID)
    create()
    create(otherDoc)

    goOffline()
    goOffline(otherDoc)
    doc.pendingOp = [{ i: 'x', p: 0 }]
    otherDoc.pendingOp = [{ i: 'y', p: 0 }]
    doc.trigger('change')
    otherDoc.trigger('change')
    clock.tick(FLUSH_DELAY)

    doc.connection.state = 'ok'
    otherDoc.connection.state = 'ok'
    doc.pendingOp = null
    otherDoc.pendingOp = null
    doc.trigger('saved')
    otherDoc.trigger('saved')

    expect(syncedEvents).to.deep.equal([
      { docId: DOC_ID },
      { docId: OTHER_DOC_ID },
    ])
  })

  it('disconnect() removes listeners but preserves the stored record', function () {
    const backup = create()
    goOffline()
    doc.pendingOp = [{ i: 'x', p: 0 }]
    doc.trigger('change')
    clock.tick(FLUSH_DELAY)
    expect(readRecord()).to.not.be.null

    // Teardown on the error/timeout path must not delete the backup: it is what
    // recovery reads on reload.
    backup.disconnect()
    expect(readRecord()).to.not.be.null

    // No further writes after disconnect.
    doc.pendingOp = [{ i: 'xy', p: 0 }]
    doc.trigger('change')
    clock.tick(FLUSH_DELAY)
    expect(readRecord()?.pendingOp).to.deep.equal([{ i: 'x', p: 0 }])
  })

  it('preserves the backup across a fatal-timeout teardown', function () {
    const backup = create()
    goOffline()
    doc.pendingOp = [{ i: 'x', p: 0 }]
    doc.trigger('change')
    clock.tick(FLUSH_DELAY)
    expect(readRecord()).to.not.be.null

    // Mirror onError(): buffered ops are cleared before teardown runs.
    doc.pendingOp = null
    doc.inflightOp = null
    backup.disconnect()

    expect(readRecord()).to.not.be.null
  })

  it('static read returns the stored record, or null when absent', function () {
    expect(OfflineDocBackup.read(PROJECT_ID, DOC_ID)).to.be.null

    create()
    goOffline()
    doc.pendingOp = [{ i: 'x', p: 0 }]
    doc.trigger('change')
    clock.tick(FLUSH_DELAY)

    expect(OfflineDocBackup.read(PROJECT_ID, DOC_ID)?.pendingOp).to.deep.equal([
      { i: 'x', p: 0 },
    ])
  })

  it('static remove deletes the stored record for the given doc', function () {
    create()
    goOffline()
    doc.pendingOp = [{ i: 'x', p: 0 }]
    doc.trigger('change')
    clock.tick(FLUSH_DELAY)
    expect(readRecord()).to.not.be.null

    OfflineDocBackup.remove(PROJECT_ID, DOC_ID)

    expect(readRecord()).to.be.null
  })

  it('clearAll removes every backup key but leaves unrelated keys', function () {
    window.sessionStorage.setItem(
      `doc.offline-backup.${USER_ID}.${PROJECT_ID}.${DOC_ID}`,
      '{}'
    )
    window.sessionStorage.setItem(
      'doc.offline-backup.other-user.other-project.other-doc',
      '{}'
    )
    window.sessionStorage.setItem('unrelated-key', 'keep me')

    OfflineDocBackup.clearAll()

    expect(
      window.sessionStorage.getItem(
        `doc.offline-backup.${USER_ID}.${PROJECT_ID}.${DOC_ID}`
      )
    ).to.be.null
    expect(
      window.sessionStorage.getItem(
        'doc.offline-backup.other-user.other-project.other-doc'
      )
    ).to.be.null
    expect(window.sessionStorage.getItem('unrelated-key')).to.equal('keep me')
  })

  it('writes buffered edits immediately when the page becomes hidden while offline', function () {
    const backup = create()
    const originalVisibility = Object.getOwnPropertyDescriptor(
      document,
      'visibilityState'
    )
    try {
      goOffline()
      doc.pendingOp = [{ i: 'unsaved', p: 0 }]
      doc.trigger('change')
      expect(readRecord()).to.be.null

      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        value: 'hidden',
      })
      document.dispatchEvent(new Event('visibilitychange'))

      expect(readRecord()?.pendingOp).to.deep.equal([{ i: 'unsaved', p: 0 }])
      expect(readRecord()?.snapshot).to.equal('server text')
    } finally {
      backup.disconnect()
      if (originalVisibility) {
        Object.defineProperty(document, 'visibilityState', originalVisibility)
      } else {
        delete (document as { visibilityState?: unknown }).visibilityState
      }
    }
  })

  it('writes buffered edits immediately on pagehide while saving is stalled', function () {
    const backup = create()
    try {
      doc.pendingOp = [{ i: 'stalled', p: 0 }]
      doc.pendingOpCreatedAt = performance.now() - (STALL_AFTER_MS + 1000)
      doc.trigger('change')
      expect(readRecord()).to.be.null

      window.dispatchEvent(new Event('pagehide'))

      expect(readRecord()?.pendingOp).to.deep.equal([{ i: 'stalled', p: 0 }])
    } finally {
      backup.disconnect()
    }
  })

  it('backs up unacked edits on pagehide while connected without emitting offlineChangesSynced on a normal save', function () {
    const backup = create()
    try {
      doc.pendingOp = [{ i: 'quick', p: 0 }]
      doc.pendingOpCreatedAt = performance.now()
      doc.trigger('change')

      window.dispatchEvent(new Event('pagehide'))
      expect(readRecord()?.pendingOp).to.deep.equal([{ i: 'quick', p: 0 }])

      // Healthy connection sends the op and receives an ack before stalling.
      doc.inflightOp = doc.pendingOp
      doc.pendingOp = null
      doc.trigger('op:submitted')
      doc.inflightOp = null
      doc.trigger('saved')

      expect(readRecord()).to.be.null
      expect(syncedEvents).to.be.empty
    } finally {
      backup.disconnect()
    }
  })

  it('leaves the tab alone while the backups are switched off', function () {
    window.metaAttributesCache.set('ol-splitTestVariants', {})
    resetBackupOwner()
    const callback = sinon.stub()
    OfflineDocBackup.whenOwnerKnown(PROJECT_ID, DOC_ID, callback)
    sinon.assert.calledOnce(callback)
    expect(isBackupOwnerSettled()).to.equal(false)
    expect(window.sessionStorage.getItem('doc.offline-backup-tab')).to.be.null
  })

  it('stops listening to visibilitychange and pagehide after disconnect()', function () {
    const backup = create()
    const originalVisibility = Object.getOwnPropertyDescriptor(
      document,
      'visibilityState'
    )
    try {
      backup.disconnect()
      goOffline()
      doc.pendingOp = [{ i: 'after', p: 0 }]
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        value: 'hidden',
      })
      document.dispatchEvent(new Event('visibilitychange'))
      window.dispatchEvent(new Event('pagehide'))
      expect(readRecord()).to.be.null
    } finally {
      if (originalVisibility) {
        Object.defineProperty(document, 'visibilityState', originalVisibility)
      } else {
        delete (document as { visibilityState?: unknown }).visibilityState
      }
    }
  })

  it('preserves exact local text across seeded backgrounding and network transitions', function () {
    const backup = create()
    const originalVisibility = Object.getOwnPropertyDescriptor(
      document,
      'visibilityState'
    )
    let seed = 20270102
    const next = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 0x100000000
    }
    try {
      let currentText = doc.serverSnapshot
      for (let step = 0; step < 120; step++) {
        const roll = next()
        if (roll < 0.25) {
          const pos = Math.floor(next() * (currentText.length + 1))
          const ch = String.fromCharCode(97 + (step % 26))
          const op: ShareJsOperation = [{ p: pos, i: ch }]
          doc.pendingOp = doc.pendingOp
            ? sharejs.types.text.compose(doc.pendingOp, op)
            : op
          if (doc.pendingOpCreatedAt === null) {
            doc.pendingOpCreatedAt = performance.now()
          }
          currentText = sharejs.types.text.apply(currentText, op)
          doc.trigger('change')
        } else if (roll < 0.4) {
          goOffline()
          doc.trigger('disconnected')
        } else if (roll < 0.55) {
          doc.connection.state = 'ok'
          doc.version += 1
          doc.serverSnapshot = currentText
          doc.inflightOp = null
          doc.pendingOp = null
          doc.inflightOpCreatedAt = null
          doc.pendingOpCreatedAt = null
          doc.trigger('saved')
        } else if (roll < 0.7) {
          clock.tick(Math.floor(next() * 4000))
        } else {
          Object.defineProperty(document, 'visibilityState', {
            configurable: true,
            value: 'hidden',
          })
          if (next() < 0.5) {
            document.dispatchEvent(new Event('visibilitychange'))
          } else {
            window.dispatchEvent(new Event('pagehide'))
          }
          if (doc.hasBufferedOps()) {
            const record = readRecord()
            expect(record, `step ${step}`).to.not.be.null
            let rebuilt = record!.snapshot
            if (record!.inflightOp) {
              rebuilt = sharejs.types.text.apply(rebuilt, record!.inflightOp)
            }
            if (record!.pendingOp) {
              rebuilt = sharejs.types.text.apply(rebuilt, record!.pendingOp)
            }
            expect(rebuilt, `step ${step}`).to.equal(currentText)
          }
        }
      }
    } finally {
      backup.disconnect()
      if (originalVisibility) {
        Object.defineProperty(document, 'visibilityState', originalVisibility)
      } else {
        delete (document as { visibilityState?: unknown }).visibilityState
      }
    }
  })

  describe('shared computers and 24-hour expiry', function () {
    const MAX_AGE_MS = 24 * 60 * 60 * 1000

    afterEach(function () {
      window.localStorage.clear()
    })

    it('removes and ignores a backup older than 24 hours, keeping one at exactly 24 hours', function () {
      const now = Date.now()
      const baseRecord: OfflineDocBackupRecord = {
        docId: DOC_ID,
        projectId: PROJECT_ID,
        version: 5,
        snapshot: 'server text',
        inflightOp: null,
        pendingOp: [{ i: 'old', p: 0 }],
        trackChanges: false,
        updatedAt: now - MAX_AGE_MS,
        inflightSubmittedIds: [],
      }
      window.sessionStorage.setItem(KEY, JSON.stringify(baseRecord))
      expect(OfflineDocBackup.readRecoverable(PROJECT_ID, DOC_ID)).to.not.be
        .null

      window.sessionStorage.setItem(
        KEY,
        JSON.stringify({ ...baseRecord, updatedAt: now - MAX_AGE_MS - 1 })
      )
      expect(OfflineDocBackup.readRecoverable(PROJECT_ID, DOC_ID)).to.be.null
      expect(window.sessionStorage.getItem(KEY)).to.be.null
    })

    it('removes malformed records and records with invalid updatedAt', function () {
      for (const bad of [
        '{not json',
        '[]',
        '123',
        JSON.stringify({
          docId: 'wrong-doc',
          projectId: PROJECT_ID,
          version: 1,
          snapshot: 'x',
          inflightOp: null,
          pendingOp: null,
        }),
        JSON.stringify({
          docId: DOC_ID,
          projectId: PROJECT_ID,
          version: 1,
          snapshot: 'x',
          inflightOp: null,
          pendingOp: null,
          updatedAt: 'yesterday',
        }),
        JSON.stringify({
          docId: DOC_ID,
          projectId: PROJECT_ID,
          version: 1,
          snapshot: 'x',
          inflightOp: null,
          pendingOp: 'not-an-array',
        }),
      ]) {
        window.sessionStorage.setItem(KEY, bad)
        expect(OfflineDocBackup.read(PROJECT_ID, DOC_ID)).to.be.null
        expect(window.sessionStorage.getItem(KEY)).to.be.null
      }
    })

    it('never exposes another account’s backup and sweeps it on read', function () {
      const otherKey = `doc.offline-backup.other-user.${PROJECT_ID}.${DOC_ID}`
      window.sessionStorage.setItem(
        otherKey,
        JSON.stringify({
          docId: DOC_ID,
          projectId: PROJECT_ID,
          version: 5,
          snapshot: 'secret',
          inflightOp: null,
          pendingOp: [{ i: '!', p: 6 }],
          trackChanges: false,
          updatedAt: Date.now(),
          inflightSubmittedIds: [],
        })
      )

      expect(OfflineDocBackup.readRecoverable(PROJECT_ID, DOC_ID)).to.be.null
      expect(window.sessionStorage.getItem(otherKey)).to.be.null
    })

    it('clears anonymous backups when a user signs in and vice versa', function () {
      const anonKey = `doc.offline-backup.anonymous.${PROJECT_ID}.${DOC_ID}`
      window.sessionStorage.setItem(anonKey, JSON.stringify('anon draft'))
      expect(OfflineDocBackup.read(PROJECT_ID, DOC_ID)).to.be.null
      expect(window.sessionStorage.getItem(anonKey)).to.be.null

      window.sessionStorage.setItem(KEY, JSON.stringify('user draft'))
      window.metaAttributesCache.set('ol-user_id', undefined)
      expect(OfflineDocBackup.read(PROJECT_ID, DOC_ID)).to.be.null
      expect(window.sessionStorage.getItem(KEY)).to.be.null
    })

    it('clears this tab and stops writing when another tab signs out via storage event', function () {
      const backup = create()
      goOffline()
      doc.pendingOp = [{ i: 'private', p: 0 }]
      doc.trigger('change')
      clock.tick(FLUSH_DELAY)
      expect(readRecord()).to.not.be.null

      window.dispatchEvent(
        new window.StorageEvent('storage', {
          key: 'doc.offline-backup-signout',
          newValue: JSON.stringify('logout-marker-2'),
          storageArea: window.localStorage,
        })
      )

      expect(window.sessionStorage.getItem(KEY)).to.be.null

      // Even if the user backgrounds or edits again before reload, nothing is rewritten.
      doc.pendingOp = [{ i: 'private2', p: 0 }]
      window.dispatchEvent(new Event('pagehide'))
      clock.tick(FLUSH_DELAY)
      expect(window.sessionStorage.getItem(KEY)).to.be.null
      backup.disconnect()
    })

    it('clears backups and refuses writes if a sign-out marker was missed', function () {
      const backup = create()
      goOffline()
      doc.pendingOp = [{ i: 'draft', p: 0 }]
      doc.trigger('change')
      clock.tick(FLUSH_DELAY)
      expect(readRecord()).to.not.be.null

      // Simulate another tab calling markSignedOut() without delivering a storage event.
      window.localStorage.setItem(
        'doc.offline-backup-signout',
        JSON.stringify('missed-logout')
      )

      doc.pendingOp = [{ i: 'draft2', p: 0 }]
      window.dispatchEvent(new Event('pagehide'))
      expect(window.sessionStorage.getItem(KEY)).to.be.null
      expect(OfflineDocBackup.read(PROJECT_ID, DOC_ID)).to.be.null
      backup.disconnect()
    })

    it('allows a fresh tab to save backups when an earlier sign-out marker exists', function () {
      window.localStorage.setItem(
        'doc.offline-backup-signout',
        JSON.stringify('old-logout')
      )
      const backup = create()
      goOffline()
      doc.pendingOp = [{ i: 'fresh', p: 0 }]
      doc.trigger('change')
      clock.tick(FLUSH_DELAY)
      expect(readRecord()?.pendingOp).to.deep.equal([{ i: 'fresh', p: 0 }])
      backup.disconnect()
    })

    it('markSignedOut clears the current tab and records a new marker', function () {
      window.sessionStorage.setItem(KEY, JSON.stringify('draft'))
      OfflineDocBackup.markSignedOut()
      expect(window.sessionStorage.getItem(KEY)).to.be.null
      const localMarker = window.localStorage.getItem(
        'doc.offline-backup-signout'
      )
      expect(localMarker).to.be.a('string')
      expect(
        window.sessionStorage.getItem('doc.offline-backup-signout')
      ).to.equal(localMarker)
    })

    it('removeForProject removes only that project’s backups', function () {
      const otherProjectKey = `doc.offline-backup.${USER_ID}.other-project.${DOC_ID}`
      window.sessionStorage.setItem(KEY, JSON.stringify('p1'))
      window.sessionStorage.setItem(otherProjectKey, JSON.stringify('p2'))

      OfflineDocBackup.removeForProject(PROJECT_ID)

      expect(window.sessionStorage.getItem(KEY)).to.be.null
      expect(window.sessionStorage.getItem(otherProjectKey)).to.equal('"p2"')
    })

    it('hasForProject checks only current user’s non-expired records', function () {
      expect(OfflineDocBackup.hasForProject(PROJECT_ID)).to.equal(false)
      window.sessionStorage.setItem(
        KEY,
        JSON.stringify({
          docId: DOC_ID,
          projectId: PROJECT_ID,
          version: 5,
          snapshot: 'text',
          inflightOp: null,
          pendingOp: [{ i: 'x', p: 0 }],
          trackChanges: false,
          updatedAt: Date.now(),
          inflightSubmittedIds: [],
        })
      )
      expect(OfflineDocBackup.hasForProject(PROJECT_ID)).to.equal(true)
      expect(OfflineDocBackup.hasForProject('other-project')).to.equal(false)
    })

    it('keeps a backup marked manual after a save event', function () {
      const backup = create()
      goOffline()
      doc.pendingOp = [{ i: 'keep', p: 0 }]
      doc.trigger('change')
      clock.tick(FLUSH_DELAY)
      const record = OfflineDocBackup.read(PROJECT_ID, DOC_ID)!
      OfflineDocBackup.markManual(record)

      doc.pendingOp = null
      doc.trigger('saved')

      expect(OfflineDocBackup.read(PROJECT_ID, DOC_ID)).to.not.be.null
      expect(
        OfflineDocBackup.read(PROJECT_ID, DOC_ID)?.inflightSubmittedIds
      ).to.equal(undefined)
      backup.disconnect()
    })
  })
})
