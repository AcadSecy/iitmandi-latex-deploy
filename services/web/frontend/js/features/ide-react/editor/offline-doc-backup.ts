import customSessionStorage from '@/infrastructure/session-storage'
import {
  OFFLINE_BACKUP_KEY_PREFIX,
  buildOfflineBackupKey,
  clearAllOfflineBackups,
  hasOfflineBackupForProject,
  isOfflineBackupExpired,
  listenForOfflineBackupSignOut,
  markOfflineBackupsSignedOut,
  removeOfflineBackupsForProject,
  sweepOfflineBackups,
} from '@/infrastructure/offline-backup-storage'
import { isSplitTestEnabled } from '@/utils/splitTestUtils'
import { ShareJsDoc } from './share-js-doc'
import { ShareJsOperation } from './types/document'
import { IdeEventEmitter } from '@/features/ide-react/create-ide-event-emitter'
import sharejs from '@/vendor/libs/sharejs'
import { isEditOperation } from '@/utils/operations'
import { isBackupOwnerSettled, settleBackupOwner } from './offline-backup-owner'

const EVENT_NAMESPACE = 'offlineBackup'
const OFFLINE_BACKUP_INTERVAL_MS = 2000
const STALL_AFTER_SECONDS = 10

export type OfflineDocBackupRecord = {
  docId: string
  projectId: string
  version: number
  snapshot: string
  inflightOp: ShareJsOperation | null
  pendingOp: ShareJsOperation | null
  trackChanges: boolean
  updatedAt?: number
  // Missing when the record can only be used for manual recovery.
  inflightSubmittedIds?: string[]
}

/**
 * Periodically persists, per open document, the current server snapshot
 * plus local edits to sessionStorage while offline, stalled or backgrounded.
 */
export class OfflineDocBackup {
  private readonly enabled: boolean
  private readonly key: string
  private throttleTimer: number | null = null
  private isStallTimer = false
  private backgroundOnly = false
  private awaitingManualRecovery = false
  private signedOut = false
  private stopSignOutListener: (() => void) | null = null

  static buildKey(projectId: string, docId: string): string {
    return buildOfflineBackupKey(projectId, docId)
  }

  static read(projectId: string, docId: string): OfflineDocBackupRecord | null {
    if (!projectId || !docId) {
      return null
    }
    sweepOfflineBackups()
    const key = OfflineDocBackup.buildKey(projectId, docId)
    const record: unknown = customSessionStorage.getItem(key)
    if (record === null) return null
    if (typeof record === 'string') {
      return {
        docId,
        projectId,
        version: 0,
        snapshot: record,
        inflightOp: null,
        pendingOp: null,
        trackChanges: false,
      }
    }
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      customSessionStorage.removeItem(key)
      return null
    }
    const candidate = record as Partial<OfflineDocBackupRecord>
    if (
      candidate.docId !== docId ||
      candidate.projectId !== projectId ||
      typeof candidate.snapshot !== 'string' ||
      typeof candidate.version !== 'number' ||
      !Number.isFinite(candidate.version) ||
      isOfflineBackupExpired(candidate.updatedAt) ||
      (candidate.inflightOp !== null &&
        candidate.inflightOp !== undefined &&
        !Array.isArray(candidate.inflightOp)) ||
      (candidate.pendingOp !== null &&
        candidate.pendingOp !== undefined &&
        !Array.isArray(candidate.pendingOp)) ||
      (candidate.inflightSubmittedIds !== undefined &&
        !Array.isArray(candidate.inflightSubmittedIds))
    ) {
      customSessionStorage.removeItem(key)
      return null
    }
    return candidate as OfflineDocBackupRecord
  }

  // The join and error paths use the same flag for replay and manual recovery.
  static readRecoverable(
    projectId: string,
    docId: string
  ): OfflineDocBackupRecord | null {
    if (!isSplitTestEnabled('intermittent-connection-improvements')) {
      return null
    }
    return OfflineDocBackup.read(projectId, docId)
  }

  // Calls back at once when there is no backup to decide about.
  static whenOwnerKnown(
    projectId: string,
    docId: string,
    callback: () => void
  ): void {
    if (!isSplitTestEnabled('intermittent-connection-improvements')) {
      callback()
      return
    }
    sweepOfflineBackups()
    const settling = settleBackupOwner(OFFLINE_BACKUP_KEY_PREFIX)
    if (
      isBackupOwnerSettled() ||
      !OfflineDocBackup.readRecoverable(projectId, docId)
    ) {
      callback()
    } else {
      settling.then(callback, callback)
    }
  }

  static remove(projectId: string, docId: string): void {
    customSessionStorage.removeItem(OfflineDocBackup.buildKey(projectId, docId))
  }

  static removeForProject(projectId: string): void {
    removeOfflineBackupsForProject(projectId)
  }

  static hasForProject(projectId: string): boolean {
    return hasOfflineBackupForProject(projectId)
  }

  // Marks an existing backup for manual recovery only, so it cannot be replayed.
  static markManual(record: OfflineDocBackupRecord): OfflineDocBackupRecord {
    const manual: OfflineDocBackupRecord = {
      ...record,
      inflightSubmittedIds: undefined,
    }
    const key = OfflineDocBackup.buildKey(record.projectId, record.docId)
    if (customSessionStorage.setItem(key, manual) === null) {
      customSessionStorage.removeItem(key)
    }
    return manual
  }

  // Sweep every user's records. sessionStorage is per-tab and can't be reached
  // from the tab that handles logout for any other tab, so we clear the whole
  // prefix here rather than scoping to the current user.
  static clearAll(): void {
    clearAllOfflineBackups()
  }

  static markSignedOut(): void {
    markOfflineBackupsSignedOut()
  }

  constructor(
    private readonly doc: ShareJsDoc,
    private readonly projectId: string,
    private readonly ideEventEmitter: IdeEventEmitter
  ) {
    this.enabled =
      isSplitTestEnabled('intermittent-connection-improvements') &&
      Boolean(projectId) &&
      Boolean(doc.doc_id)
    this.key = OfflineDocBackup.buildKey(projectId, doc.doc_id)

    if (!this.enabled) {
      return
    }

    this.signedOut = sweepOfflineBackups()
    this.stopSignOutListener = listenForOfflineBackupSignOut(() => {
      this.signedOut = true
      this.clearTimer()
    })

    const previous = OfflineDocBackup.read(projectId, doc.doc_id)
    this.awaitingManualRecovery =
      previous !== null && !previous.inflightSubmittedIds

    this.onSaved = this.onSaved.bind(this)
    this.scheduleWrite = this.scheduleWrite.bind(this)
    this.onVisibilityChange = this.onVisibilityChange.bind(this)
    this.onPageHide = this.onPageHide.bind(this)

    document.addEventListener('visibilitychange', this.onVisibilityChange)
    window.addEventListener('pagehide', this.onPageHide)

    this.doc.on(`saved.${EVENT_NAMESPACE}`, this.onSaved)
    this.doc.on(`change.${EVENT_NAMESPACE}`, (_op, _oldText, _msg, remote) => {
      // An upload can finish and change the text after the page was hidden.
      if (!remote && document.visibilityState === 'hidden') {
        this.flushOnBackground()
      } else {
        this.scheduleWrite()
      }
    })
    this.doc.on(`acknowledge.${EVENT_NAMESPACE}`, this.scheduleWrite)
    this.doc.on(`disconnected.${EVENT_NAMESPACE}`, () => {
      this.clearTimer()
      if (this.doc.hasBufferedOps()) {
        this.write()
      }
    })
    this.doc.on(`op:submitted.${EVENT_NAMESPACE}`, () => {
      // A reload can happen before the replay is acknowledged.
      const previous = OfflineDocBackup.read(this.projectId, this.doc.doc_id)
      if (!previous || this.write(previous) || !previous.inflightSubmittedIds) {
        return
      }

      // We could not store the submission IDs. The pre-send copy could now
      // replay already saved text. Omitting the IDs makes the old copy
      // smaller and limits it to manual recovery.
      const manual = { ...previous, inflightSubmittedIds: undefined }
      if (customSessionStorage.setItem(this.key, manual) === null) {
        this.clear()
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

  private onVisibilityChange() {
    if (document.visibilityState === 'hidden') {
      // Once sent, the server recognizes the edit if this backup is replayed.
      if (!this.isOffline()) this.doc.flushPendingOps()
      this.flushOnBackground()
    }
  }

  private onPageHide() {
    this.flushOnBackground()
  }

  private flushOnBackground() {
    if (!this.doc.hasBufferedOps()) return
    const shouldAnnounce = this.shouldBackup()
    if (shouldAnnounce) {
      this.clearTimer()
    }
    this.write()
    if (!shouldAnnounce) {
      this.scheduleWrite()
    }
  }

  // A complete save retires the backup, including one made in the background.
  // Only offline edits and edits recovered after reload need a notification.
  private onSaved() {
    this.clearTimer()
    const previous = OfflineDocBackup.read(this.projectId, this.doc.doc_id)
    if (this.hasUnresolvedBackup(previous)) return
    const shouldEmit = previous !== null && !this.backgroundOnly
    this.backgroundOnly = false
    this.clear()

    if (!shouldEmit) {
      return
    }
    this.ideEventEmitter.emit('ide:offlineChangesSynced', {
      docId: this.doc.doc_id,
    })
  }

  private hasUnresolvedBackup(record: OfflineDocBackupRecord | null) {
    // A fresh join can save text (for example a line ending fix) while the
    // recovery dialog still holds a copy from the previous editor.
    if (!record || record.inflightSubmittedIds) {
      this.awaitingManualRecovery = false
    } else {
      this.awaitingManualRecovery = true
    }
    return this.awaitingManualRecovery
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

  private write(previous?: OfflineDocBackupRecord | null) {
    if (this.signedOut) return false
    if (sweepOfflineBackups()) {
      this.signedOut = true
      this.clearTimer()
      return false
    }
    if (
      OfflineDocBackup.buildKey(this.projectId, this.doc.doc_id) !== this.key
    ) {
      return false
    }
    const resolvedPrevious =
      previous === undefined
        ? OfflineDocBackup.read(this.projectId, this.doc.doc_id)
        : previous
    if (this.hasUnresolvedBackup(resolvedPrevious)) return false
    // TODO: support history-ot
    if (this.doc.getType() !== 'sharejs-text-ot') {
      return false
    }
    const shouldAnnounce = this.shouldBackup()
    const inflightOp = this.doc.getInflightOp()
    const pendingOp = this.doc.getPendingOp()
    const localSnapshot = this.doc.getSnapshot()
    let snapshot = localSnapshot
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
    const compact = { ...record, updatedAt: undefined }
    const manual = { ...compact, inflightSubmittedIds: undefined }
    // The key already identifies the document. Keep just the text if needed.
    if (
      customSessionStorage.setItem(this.key, record) === null &&
      customSessionStorage.setItem(this.key, compact) === null &&
      customSessionStorage.setItem(this.key, manual) === null &&
      customSessionStorage.setItem(this.key, localSnapshot) === null
    ) {
      return false
    }
    if (shouldAnnounce) {
      this.backgroundOnly = false
    } else if (!resolvedPrevious) {
      this.backgroundOnly = true
    }
    return true
  }

  private clear() {
    customSessionStorage.removeItem(this.key)
  }

  disconnect() {
    if (!this.enabled) {
      return
    }
    this.clearTimer()
    this.stopSignOutListener?.()
    this.stopSignOutListener = null
    document.removeEventListener('visibilitychange', this.onVisibilityChange)
    window.removeEventListener('pagehide', this.onPageHide)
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
