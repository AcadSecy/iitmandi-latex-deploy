/* eslint-disable camelcase */
// Migrated from services/web/frontend/js/ide/editor/ShareJsDoc.js

import EventEmitter from '../../../utils/EventEmitter'
import sharejs, { Doc } from '@/vendor/libs/sharejs'
import { Socket } from '@/features/ide-react/connection/types/socket'
import { debugConsole } from '@/utils/debugging'
import { decodeUtf8 } from '@/utils/decode-utf8'
import { IdeEventEmitter } from '@/features/ide-react/create-ide-event-emitter'
import EditorWatchdogManager from '@/features/ide-react/connection/editor-watchdog-manager'
import {
  Message,
  ShareJsConnectionState,
  ShareJsOperation,
  TrackChangesIdSeeds,
} from '@/features/ide-react/editor/types/document'
import { EditorFacade } from '@/features/source-editor/extensions/realtime'
import { recordDocumentFirstChangeEvent } from '@/features/event-tracking/document-first-change-event'
import getMeta from '@/utils/meta'
import { historyOTType } from './share-js-history-ot-type'
import {
  StringFileData,
  TrackedChangeList,
  EditOperationBuilder,
  CommentList,
} from 'overleaf-editor-core'
import type {
  StringFileRawData,
  RawEditOperation,
} from 'overleaf-editor-core/lib/types'
import { HistoryOTShareDoc } from '../../../../../types/share-doc'
import { isSplitTestEnabled } from '@/utils/splitTestUtils'
import { OfflineDocBackupRecord } from './offline-doc-backup'

const intermittentConnectionImprovementsEnabled = isSplitTestEnabled(
  'intermittent-connection-improvements'
)

// Apply buffered ops (inflight + pending) to a backup snapshot to reconstruct
// the user's local document state. Used by both the recovery path and the
// unable-to-sync modal diff.
export function applyOpsToSnapshot(backup: OfflineDocBackupRecord): string {
  let snapshot = backup.snapshot
  if (backup.inflightOp) {
    snapshot = sharejs.types.text.apply(snapshot, backup.inflightOp)
  }
  if (backup.pendingOp) {
    snapshot = sharejs.types.text.apply(snapshot, backup.pendingOp)
  }
  return snapshot
}

// All times below are in milliseconds
const SINGLE_USER_FLUSH_DELAY = 2000
const MULTI_USER_FLUSH_DELAY = 500
const INFLIGHT_OP_TIMEOUT = 5000 // Catch up after 5 seconds without an ack
const FATAL_OP_TIMEOUT = intermittentConnectionImprovementsEnabled
  ? // 10 minutes
    600_000
  : // 45 seconds
    45_000
const RECENT_ACK_LIMIT = 2 * SINGLE_USER_FLUSH_DELAY
// Matches MAX_AGE_OF_OP in services/document-updater/app/js/ShareJsUpdateManager.js
const MAX_SERVER_OP_AGE = 80

type Update = Record<string, any>
export type OTType = 'sharejs-text-ot' | 'history-ot'

type Connection = {
  send: (update: Update) => void
  state: ShareJsConnectionState
  id: string
}

export class ShareJsDoc extends EventEmitter {
  track_changes = false
  track_changes_id_seeds: TrackChangesIdSeeds | null = null
  connection: Connection

  // @ts-ignore
  _doc: Doc
  private editorWatchdogManager: EditorWatchdogManager
  private lastAcked: number | null = null
  private pendingOpCreatedAt: number | null = null
  private inflightOpCreatedAt: number | null = null
  private queuedMessageTimer: number | null = null
  private queuedMessages: Message[] = []
  private detachEditorWatchdogManager: (() => void) | null = null
  private inflightUpdate?: Update
  private inflightRetryTimer: number | null = null
  private inflightDeadline?: number

  constructor(
    readonly doc_id: string,
    docLines: string[],
    version: number,
    readonly socket: Socket,
    private readonly globalEditorWatchdogManager: EditorWatchdogManager,
    private readonly eventEmitter: IdeEventEmitter,
    readonly type: OTType = 'sharejs-text-ot'
  ) {
    super()
    let sharejsType
    // Decode any binary bits of data
    let snapshot: string | StringFileData
    if (this.type === 'history-ot') {
      snapshot = StringFileData.fromRaw(
        docLines as unknown as StringFileRawData
      )
      sharejsType = historyOTType
    } else {
      snapshot = docLines.map(line => decodeUtf8(line)).join('\n')
      sharejsType = sharejs.types.text
    }

    this.connection = {
      send: (update: Update) => {
        const source = this.socket.publicId
        const submittedIds: string[] = this._doc.inflightSubmittedIds
        update.dupIfSource = [...new Set([source, ...submittedIds])]
        if (!submittedIds.includes(source)) {
          submittedIds.push(source)
        }
        this.inflightUpdate = update
        this.startInflightOpTimeout(update)
        this.trigger('op:submitted')
        if (this.track_changes && this.track_changes_id_seeds) {
          if (update.meta == null) {
            update.meta = {}
          }
          update.meta.tc = this.track_changes_id_seeds.inflight
        }
        return this.socket.emit(
          'applyOtUpdate',
          this.doc_id,
          update,
          (error: Error) => {
            if (
              error != null &&
              this.inflightUpdate === update &&
              this.connection.state === 'ok' &&
              this.socket.publicId === source
            ) {
              this.handleError(error)
            }
          }
        )
      },
      state: 'ok',
      id: this.socket.publicId,
    }

    this._doc = new Doc(this.connection, this.doc_id, {
      type: sharejsType,
    })
    this._doc.setFlushDelay(SINGLE_USER_FLUSH_DELAY)
    this._doc.on('change', (...args: any[]) => {
      const isRemote = args[3]
      if (!isRemote && this.pendingOpCreatedAt === null) {
        debugConsole.log('set pendingOpCreatedAt', new Date())
        this.pendingOpCreatedAt = performance.now()
      }
      return this.trigger('change', ...args)
    })
    this.editorWatchdogManager = new EditorWatchdogManager({
      parent: globalEditorWatchdogManager,
    })
    this._doc.on('acknowledge', () => {
      this.clearInflightTimer()
      this.lastAcked = performance.now() // note time of last ack from server for an op we sent
      debugConsole.log('unset inflightOpCreatedAt')
      this.editorWatchdogManager.onAck() // keep track of last ack globally
      return this.trigger('acknowledge')
    })
    this._doc.on('remoteop', (...args: any[]) => {
      // As soon as we're working with a collaborator, start sending
      // ops more frequently for low latency.
      this._doc.setFlushDelay(MULTI_USER_FLUSH_DELAY)
      return this.trigger('remoteop', ...args)
    })
    this._doc.on('flipped_pending_to_inflight', () => {
      this.inflightOpCreatedAt = this.pendingOpCreatedAt
      debugConsole.log('set inflightOpCreatedAt from pendingOpCreatedAt')
      this.pendingOpCreatedAt = null
      debugConsole.log('unset pendingOpCreatedAt')
      return this.trigger('flipped_pending_to_inflight')
    })
    this._doc.on('saved', () => {
      this.pendingOpCreatedAt = null
      return this.trigger('saved')
    })
    this._doc.on('error', (e: Error) => {
      return this.handleError(e)
    })

    this.bindToDocChanges(this._doc)

    this.processUpdateFromServer({
      open: true,
      v: version,
      snapshot,
    })
    this.removeCarriageReturnCharFromShareJsDoc()
  }

  setTrackChangesUserId(userId: string | null) {
    this.track_changes = userId != null
  }

  getTrackedChanges() {
    if (this._doc.otType === 'history-ot') {
      return this._doc.snapshot.getTrackedChanges() as TrackedChangeList
    } else {
      return null
    }
  }

  private removeCarriageReturnCharFromShareJsDoc() {
    const doc = this._doc
    let nextPos
    while ((nextPos = doc.getText().indexOf('\r')) !== -1) {
      debugConsole.log('[ShareJsDoc] remove-carriage-return-char', nextPos)
      doc.del(nextPos, 1)
    }
  }

  submitOp(op: ShareJsOperation) {
    this._doc.submitOp(op)
  }

  private pushOntoQueue(message: Message) {
    debugConsole.log(`[processUpdate] push onto queue ${message.v}`)
    // set a timer so that we never leave messages in the queue indefinitely
    if (this.queuedMessageTimer === null) {
      this.queuedMessageTimer = window.setTimeout(() => {
        this.queuedMessageTimer = null
        this.trigger('catch-up needed')
      }, INFLIGHT_OP_TIMEOUT)
    }
    this.queuedMessages.push(message)
    // keep the queue in order, lowest version first
    this.queuedMessages.sort(function (a, b) {
      return a.v - b.v
    })
  }

  private clearQueue() {
    this.queuedMessages = []
    if (this.queuedMessageTimer !== null) {
      window.clearTimeout(this.queuedMessageTimer)
      this.queuedMessageTimer = null
    }
  }

  private processQueue(rethrow = false) {
    while (
      this.queuedMessages.length > 0 &&
      this.queuedMessages[0].v <= this._doc.version
    ) {
      const message = this.queuedMessages.shift()!
      if (this.processUpdateFromServer(message, { rethrow }) instanceof Error) {
        this.clearQueue()
        return
      }
    }
    if (this.queuedMessages.length === 0) {
      this.clearQueue()
    }
  }

  processUpdateFromServerInOrder(message: Message, { rethrow = false } = {}) {
    if (message.v > this._doc.version) {
      this.pushOntoQueue(message)
      return
    }
    if (this.processUpdateFromServer(message, { rethrow }) instanceof Error) {
      this.clearQueue()
      return
    }
    this.processQueue(rethrow)
  }

  processUpdateFromServer(message: Message, { rethrow = false } = {}) {
    try {
      if (this.type === 'history-ot' && message.op != null) {
        const shareDoc = this._doc as HistoryOTShareDoc
        const trackedChangesBefore = shareDoc.snapshot.getTrackedChanges()
        const commentsBefore = shareDoc.snapshot.getComments()

        const ops = message.op as RawEditOperation[]
        this._doc._onMessage({
          ...message,
          op: ops.map(EditOperationBuilder.fromJSON),
        })

        if (
          this.rangesUpdated(
            trackedChangesBefore,
            commentsBefore,
            shareDoc.snapshot.getTrackedChanges(),
            shareDoc.snapshot.getComments()
          )
        ) {
          this.trigger('ranges:dirty')
        }
      } else {
        this._doc._onMessage(message)
      }
    } catch (error) {
      // Version mismatches are thrown as errors
      debugConsole.log(error)
      if (rethrow) {
        throw error
      }
      this.handleError(error)
      return error // return the error for queue handling
    } finally {
      if (this._doc.inflightOp === null) {
        this.clearInflightTimer()
      }
      if (this._doc.pendingOp === null) {
        this.pendingOpCreatedAt = null
      }
    }

    if (message.meta?.type === 'external') {
      return this.trigger('externalUpdate', message)
    }
  }

  catchUp(
    updates: Message[],
    { fromVersion = this.getVersion(), rethrow = false } = {}
  ) {
    for (const [index, update] of updates.entries()) {
      const v = fromVersion + index
      if (v < this.getVersion()) {
        continue
      }
      const result = this.processUpdateFromServer(
        { ...update, v, doc: this.doc_id },
        { rethrow }
      )
      if (result instanceof Error) {
        this.clearQueue()
        return
      }
    }
    this.processQueue(rethrow)
  }

  getSnapshot() {
    return this._doc.getText() as string
  }

  getVersion() {
    return this._doc.version
  }

  getTimeSinceLastServerActivity() {
    return Math.floor(performance.now() - this._doc.lastServerActivity)
  }

  getType() {
    return this.type
  }

  clearInflightAndPendingOps() {
    this.clearInflightTimer()
    this.clearQueue()
    this.pendingOpCreatedAt = null
    this._doc.inflightOp = null
    this._doc.inflightCallbacks = []
    this._doc.inflightSubmittedIds = []
    this._doc.pendingOp = null
    return (this._doc.pendingCallbacks = [])
  }

  flushPendingOps() {
    // This will flush any ops that are pending.
    // If there is an inflight op it will do nothing.
    return this._doc.flush()
  }

  // Rebuild the client state captured in an offline backup: the server-acked
  // baseline snapshot plus the ops that were buffered on top of it. Recovery
  // constructs a doc at the baseline version, restores this, then catches the
  // doc up to the current server version.
  restoreFromOfflineBackup(backup: OfflineDocBackupRecord) {
    if (!backup.inflightSubmittedIds) {
      throw new Error('Could not store backup submission IDs')
    }
    // The snapshot must be the local view (baseline + buffered ops),
    // matching ShareJS's invariant: snapshot = acked version + inflight + pending.
    this._doc.snapshot = applyOpsToSnapshot(backup)
    this._doc.inflightOp = backup.inflightOp
    this._doc.pendingOp = backup.pendingOp
    this._doc.inflightSubmittedIds = [...backup.inflightSubmittedIds]
  }

  resumeAfterJoin() {
    this.updateConnectionState('ok')
    // Nothing is left of the op that was on its way: somebody else has made the
    // same deletion. Over a new connection no answer to it can come any more,
    // and over the same one the server refuses it when it is too old.
    const cancelled =
      this.inflightUpdate &&
      this._doc.inflightOp?.length === 0 &&
      (!this._doc.inflightSubmittedIds.includes(this.socket.publicId) ||
        this._doc.version - this.inflightUpdate.v > MAX_SERVER_OP_AGE)
    if (this.inflightUpdate && !cancelled) {
      this.connection.send(this.getRetryUpdate(this.inflightUpdate))
    } else if (this._doc.inflightOp?.length) {
      this.connection.send({
        doc: this.doc_id,
        op: this._doc.inflightOp,
        v: this._doc.version,
      })
    } else {
      // A recovered deletion may have already been made by another editor.
      if (this._doc.inflightOp) {
        this.clearInflightTimer()
        this._doc.inflightOp = null
        const callbacks = this._doc.inflightCallbacks
        this._doc.inflightCallbacks = []
        this._doc.inflightSubmittedIds = []
        callbacks.forEach((callback: (err: null) => void) => callback(null))
        if (this._doc.pendingOp === null) {
          this._doc.emit('saved')
        }
      }
      this.flushPendingOps()
    }
  }

  updateConnectionState(
    state: ShareJsConnectionState,
    { catchingUp = false } = {}
  ) {
    debugConsole.log(`[updateConnectionState] Setting state to ${state}`)
    if (state === 'disconnected') {
      this.clearQueue()
    }
    this.connection.state = state
    this.connection.id = this.socket.publicId
    this._doc.autoOpen = false
    this._doc._connectionStateChanged(state)
    this.lastAcked = null // reset the last ack time when connection changes
    if (state === 'disconnected') {
      this.clearInflightRetryTimer()
      if (!catchingUp) {
        this.inflightDeadline = undefined
      }
      this.trigger('disconnected')
    }
  }

  hasBufferedOps() {
    return this._doc.inflightOp != null || this._doc.pendingOp != null
  }

  getInflightOp() {
    return this._doc.inflightOp
  }

  getPendingOp() {
    return this._doc.pendingOp
  }

  getInflightSubmittedIds(): Iterable<string> {
    return this._doc.inflightSubmittedIds
  }

  getRecentAck() {
    // check if we have received an ack recently (within a factor of two of the single user flush delay)
    return (
      this.lastAcked !== null &&
      performance.now() - this.lastAcked < RECENT_ACK_LIMIT
    )
  }

  getInflightOpCreatedAt() {
    return this.inflightOpCreatedAt
  }

  getPendingOpCreatedAt() {
    return this.pendingOpCreatedAt
  }

  private attachEditorWatchdogManager(editor: EditorFacade) {
    // end-to-end check for edits -> acks, for this very ShareJsdoc
    // This will catch a broken connection and missing UX-blocker for the
    //  user, allowing them to keep editing.
    this.detachEditorWatchdogManager =
      this.editorWatchdogManager.attachToEditor(editor)
  }

  private attachToEditor(editor: EditorFacade, attachToShareJs: () => void) {
    this.attachEditorWatchdogManager(editor)

    attachToShareJs()
  }

  private maybeDetachEditorWatchdogManager() {
    // a failed attach attempt may lead to a missing cleanup handler
    if (this.detachEditorWatchdogManager) {
      this.detachEditorWatchdogManager()
      this.detachEditorWatchdogManager = null
    }
  }

  attachToCM6(cm6: EditorFacade) {
    this.attachToEditor(cm6, () => {
      cm6.attachShareJs(this._doc, getMeta('ol-maxDocLength'))
    })
  }

  detachFromCM6() {
    this.maybeDetachEditorWatchdogManager()
    if (this._doc.detach_cm6) {
      this._doc.detach_cm6()
    }
  }

  private startInflightOpTimeout(update: Update) {
    this.clearInflightRetryTimer()
    if (
      !intermittentConnectionImprovementsEnabled ||
      this.type !== 'sharejs-text-ot'
    ) {
      this.inflightDeadline ??= performance.now() + FATAL_OP_TIMEOUT
    }
    // Keep the save deadline across retries. Only check it while waiting for
    // an acknowledgement, since a pending join may itself recover the edit.
    const timeToDeadline =
      (this.inflightDeadline ?? Infinity) - performance.now()
    this.inflightRetryTimer = window.setTimeout(
      () => {
        this.inflightRetryTimer = null
        if (
          this.inflightDeadline !== undefined &&
          performance.now() >= this.inflightDeadline
        ) {
          this.trigger('op:timeout', update)
        } else {
          this.trigger('catch-up needed')
        }
      },
      Math.min(INFLIGHT_OP_TIMEOUT, Math.max(0, timeToDeadline))
    )
  }

  private clearInflightTimer() {
    this.inflightUpdate = undefined
    this.inflightOpCreatedAt = null
    this.inflightDeadline = undefined
    this.clearInflightRetryTimer()
  }

  private clearInflightRetryTimer() {
    window.clearTimeout(this.inflightRetryTimer ?? undefined)
    this.inflightRetryTimer = null
  }

  private getRetryUpdate(update: Update): Update {
    const { inflightOp, version } = this._doc
    const retryUpdate = { ...update }
    // Edits of other people have moved the op on since it was sent. The server
    // refuses an op that is too many versions old, so send it as it is now. We
    // have seen every version before this one, and our op was not among them.
    // An op that came out empty can't be sent. The server still has to answer
    // the original, or the edits that wait behind it would never be sent.
    if (version !== update.v && inflightOp.length > 0) {
      retryUpdate.op = inflightOp
      retryUpdate.v = version
      delete retryUpdate.hash // of the text as it was before those edits
    }
    return retryUpdate
  }

  private handleError(error: unknown, meta = {}) {
    return this.trigger('error', error, meta)
  }

  // @ts-ignore
  private bindToDocChanges(doc: Doc) {
    const { submitOp } = doc
    doc.submitOp = (op: ShareJsOperation, callback?: () => void) => {
      recordDocumentFirstChangeEvent()
      this.trigger('op:sent', op)
      doc.pendingCallbacks.push(() => {
        return this.trigger('op:acknowledged', op)
      })

      // history-ot: submit the op and detect whether tracked changes or comments have updated
      if (this.type === 'history-ot') {
        const shareDoc = doc as HistoryOTShareDoc
        const trackedChangesBefore = shareDoc.snapshot.getTrackedChanges()
        const commentsBefore = shareDoc.snapshot.getComments()
        const result = submitOp.call(doc, op, callback)

        if (
          this.rangesUpdated(
            trackedChangesBefore,
            commentsBefore,
            shareDoc.snapshot.getTrackedChanges(),
            shareDoc.snapshot.getComments()
          )
        ) {
          this.trigger('ranges:dirty')
        }

        return result
      }

      // non-history-ot: just submit the op
      return submitOp.call(doc, op, callback)
    }

    const { flush } = doc
    doc.flush = () => {
      this.trigger('flush', doc.inflightOp, doc.pendingOp, doc.version)
      return flush.call(doc)
    }
  }

  private rangesUpdated(
    trackedChangesBefore: TrackedChangeList,
    commentsBefore: CommentList,
    trackedChangesAfter: TrackedChangeList,
    commentsAfter: CommentList
  ) {
    return (
      // quick length comparison first
      trackedChangesBefore.length !== trackedChangesAfter.length ||
      commentsBefore.length !== commentsAfter.length ||
      // then compare each item by identity
      this.itemsChanged(
        trackedChangesBefore.asSorted(),
        trackedChangesAfter.asSorted()
      ) ||
      this.itemsChanged(commentsBefore.toArray(), commentsAfter.toArray())
    )
  }

  private itemsChanged(before: readonly any[], after: readonly any[]) {
    for (let i = 0; i < before.length; i++) {
      if (before[i] !== after[i]) {
        return true
      }
    }
  }
}
