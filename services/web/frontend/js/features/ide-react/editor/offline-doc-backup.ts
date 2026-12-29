import customSessionStorage from '@/infrastructure/session-storage'
import { isSplitTestEnabled } from '@/utils/splitTestUtils'
import getMeta from '@/utils/meta'
import { ShareJsDoc } from './share-js-doc'
import { ShareJsOperation } from './types/document'
import { IdeEventEmitter } from '@/features/ide-react/create-ide-event-emitter'
import sharejs from '@/vendor/libs/sharejs'
import { isEditOperation } from '@/utils/operations'

const EVENT_NAMESPACE = 'offlineBackup'
const OFFLINE_BACKUP_INTERVAL_MS = 2000
const KEY_PREFIX = 'doc.offline-backup.'
const STALL_AFTER_SECONDS = 10

export type OfflineDocBackupRecord = {
  docId: string
  projectId: string
  version: number
  snapshot: string
  inflightOp: ShareJsOperation | null
  pendingOp: ShareJsOperation | null
  trackChanges: boolean
  updatedAt: number
  inflightSubmittedIds: string[]
}

/**
 * Periodically persists, per open document, the current server snapshot
 * plus local edits to sessionStorage while the client is offline
 */
export class OfflineDocBackup {
  private readonly enabled: boolean
  private readonly key: string
  private throttleTimer: number | null = null
  private isStallTimer = false

  static buildKey(projectId: string, docId: string): string {
    const userId = getMeta('ol-user_id') ?? 'anonymous'
    return `${KEY_PREFIX}${userId}.${projectId}.${docId}`
  }

  static read(projectId: string, docId: string): OfflineDocBackupRecord | null {
    return customSessionStorage.getItem(
      OfflineDocBackup.buildKey(projectId, docId)
    )
  }

  // Whether a stored record is eligible to be replayed onto the live doc. The
  // unable-to-sync modal is only correct for docs we actually tried to recover,
  // so read-side callers must agree with the recovery path on eligibility.
  static readRecoverable(
    projectId: string,
    docId: string
  ): OfflineDocBackupRecord | null {
    if (!isSplitTestEnabled('intermittent-connection-improvements')) {
      return null
    }
    return OfflineDocBackup.read(projectId, docId)
  }

  static remove(projectId: string, docId: string): void {
    customSessionStorage.removeItem(OfflineDocBackup.buildKey(projectId, docId))
  }

  // Sweep every user's records. sessionStorage is per-tab and can't be reached
  // from the tab that handles logout for any other tab, so we clear the whole
  // prefix here rather than scoping to the current user.
  static clearAll(): void {
    customSessionStorage.removeByPrefix(KEY_PREFIX)
  }

  constructor(
    private readonly doc: ShareJsDoc,
    private readonly projectId: string,
    private readonly ideEventEmitter: IdeEventEmitter
  ) {
    this.enabled = isSplitTestEnabled('intermittent-connection-improvements')
    this.key = OfflineDocBackup.buildKey(projectId, doc.doc_id)

    if (!this.enabled) {
      return
    }

    this.onSaved = this.onSaved.bind(this)
    this.scheduleWrite = this.scheduleWrite.bind(this)

    this.doc.on(`saved.${EVENT_NAMESPACE}`, this.onSaved)
    this.doc.on(`change.${EVENT_NAMESPACE}`, this.scheduleWrite)
    this.doc.on(`acknowledge.${EVENT_NAMESPACE}`, this.scheduleWrite)
    this.doc.on(`disconnected.${EVENT_NAMESPACE}`, () => {
      this.clearTimer()
      if (this.doc.hasBufferedOps()) {
        this.write()
      }
    })
    this.doc.on(`op:submitted.${EVENT_NAMESPACE}`, () => {
      // A reload can happen before the replay is acknowledged.
      if (OfflineDocBackup.read(this.projectId, this.doc.doc_id)) {
        this.write()
      }
    })
    this.doc.on(
      `flipped_pending_to_inflight.${EVENT_NAMESPACE}`,
      this.scheduleWrite
    )
  }

  private isOffline() {
    return this.doc.connection.state !== 'ok'
  }

  private isSavingStalled() {
    const oldestOpCreatedAt =
      this.doc.getInflightOpCreatedAt() ?? this.doc.getPendingOpCreatedAt()
    if (oldestOpCreatedAt === null) {
      return false
    }
    const unsavedSeconds = (performance.now() - oldestOpCreatedAt) / 1000
    return unsavedSeconds > STALL_AFTER_SECONDS
  }

  private shouldBackup() {
    return this.isOffline() || this.isSavingStalled()
  }

  // A stored record means this doc carried edits made while offline, so the
  // server acknowledging them here is the point at which the sync succeeded.
  // This covers both reconnecting with the doc still open and recovering the
  // backup after a reload.
  private onSaved() {
    this.clearTimer()
    const hadOfflineEdits =
      OfflineDocBackup.read(this.projectId, this.doc.doc_id) !== null
    this.clear()

    if (!hadOfflineEdits) {
      return
    }
    this.ideEventEmitter.emit('ide:offlineChangesSynced', {
      docId: this.doc.doc_id,
    })
  }

  private clearTimer() {
    if (this.throttleTimer !== null) {
      window.clearTimeout(this.throttleTimer)
      this.throttleTimer = null
      this.isStallTimer = false
    }
  }

  scheduleWrite() {
    if (!this.enabled || !this.doc.hasBufferedOps()) return
    const backupNow = this.shouldBackup()
    if (this.throttleTimer !== null) {
      if (!this.isStallTimer || !backupNow) return
      this.clearTimer()
    }
    const oldest =
      this.doc.getInflightOpCreatedAt() ?? this.doc.getPendingOpCreatedAt()
    const delay = backupNow
      ? OFFLINE_BACKUP_INTERVAL_MS
      : oldest === null
        ? null
        : Math.max(
            0,
            STALL_AFTER_SECONDS * 1000 - (performance.now() - oldest)
          ) + 1
    if (delay === null) return
    this.isStallTimer = !backupNow
    this.throttleTimer = window.setTimeout(() => {
      this.throttleTimer = null
      this.isStallTimer = false
      if (this.shouldBackup() && this.doc.hasBufferedOps()) this.write()
      else if (this.doc.hasBufferedOps()) this.scheduleWrite()
    }, delay)
  }

  private write() {
    // TODO: support history-ot
    if (this.doc.getType() !== 'sharejs-text-ot') {
      return
    }
    const inflightOp = this.doc.getInflightOp()
    const pendingOp = this.doc.getPendingOp()
    let snapshot = this.doc.getSnapshot()
    // Remote edits can move the buffered ops to a newer version. Remove them
    // from the current local text to recover the matching server snapshot.
    const { apply, invert } = sharejs.types.text
    for (const op of [pendingOp, inflightOp]) {
      if (op) {
        snapshot = apply(snapshot, invert(op.filter(isEditOperation)))
      }
    }
    const record: OfflineDocBackupRecord = {
      docId: this.doc.doc_id,
      projectId: this.projectId,
      version: this.doc.getVersion(),
      snapshot,
      inflightOp,
      pendingOp,
      // A toggle can't take effect while we are offline: syncTrackChangesState
      // defers it until the buffer has drained, so this is still the state every
      // buffered op was made under.
      trackChanges: this.doc.track_changes,
      updatedAt: Date.now(),
      inflightSubmittedIds: [...this.doc.getInflightSubmittedIds()],
    }
    customSessionStorage.setItem(this.key, record)
  }

  private clear() {
    customSessionStorage.removeItem(this.key)
  }

  disconnect() {
    if (!this.enabled) {
      return
    }
    this.clearTimer()
    this.doc.off(`saved.${EVENT_NAMESPACE}`)
    this.doc.off(`change.${EVENT_NAMESPACE}`)
    this.doc.off(`acknowledge.${EVENT_NAMESPACE}`)
    this.doc.off(`disconnected.${EVENT_NAMESPACE}`)
    this.doc.off(`op:submitted.${EVENT_NAMESPACE}`)
    this.doc.off(`flipped_pending_to_inflight.${EVENT_NAMESPACE}`)

    // Don't clear the stored record here. This also runs when the doc is torn
    // down after a fatal timeout / out-of-sync error, which is when we need the
    // backup to survive so it can be recovered on reload. Only `saved` clears
    // it, once the server confirms our edits are stored.
  }
}
