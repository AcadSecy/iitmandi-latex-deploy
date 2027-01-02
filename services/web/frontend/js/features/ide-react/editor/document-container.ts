/* eslint-disable camelcase */
// Migrated from services/web/frontend/js/ide/editor/Document.js

import RangesTracker from '@overleaf/ranges-tracker'
import { OTType, ShareJsDoc, applyOpsToSnapshot } from './share-js-doc'
import { debugConsole } from '@/utils/debugging'
import { Socket } from '@/features/ide-react/connection/types/socket'
import {
  IdeEventEmitter,
  IdeEvents,
} from '@/features/ide-react/create-ide-event-emitter'
import { PermissionsLevel } from '@/features/ide-react/types/permissions'
import { EditorFacade } from '@/features/source-editor/extensions/realtime'
import { DoubleRestoreTracker } from './double-restore'
import EditorWatchdogManager from '@/features/ide-react/connection/editor-watchdog-manager'
import EventEmitter from '@/utils/EventEmitter'
import {
  AnyOperation,
  Change,
  CommentOperation,
  EditOperation,
} from '../../../../../types/change'
import {
  isCommentOperation,
  isDeleteOperation,
  isEditOperation,
  isInsertOperation,
} from '@/utils/operations'
import { decodeUtf8 } from '@/utils/decode-utf8'
import {
  Message as ShareJsMessage,
  ShareJsOperation,
  TrackChangesIdSeeds,
} from '@/features/ide-react/editor/types/document'
import { ThreadId } from '../../../../../types/review-panel/review-panel'
import getMeta from '@/utils/meta'
import OError from '@overleaf/o-error'
import {
  OfflineDocBackup,
  OfflineDocBackupRecord,
} from '@/features/ide-react/editor/offline-doc-backup'
import sharejs from '@/vendor/libs/sharejs'
import {
  HistoryOTShareDoc,
  ShareLatexOTShareDoc,
} from '../../../../../types/share-doc'

const MAX_PENDING_OP_SIZE = 64
const JOIN_TIMEOUT = 30_000
const MAX_JOIN_RETRY_DELAY = 30_000

function isRetryableJoinError(error: Error) {
  // The real-time service hides upstream errors behind this message, including
  // a refused connection while the document updater is starting.
  return (
    error.message === 'Something went wrong in real-time service' ||
    error.message === 'no project_id found on client'
  )
}

type JoinCallback = (error?: Error) => void
type LeaveCallback = JoinCallback

// Trailing options bag on the joinDoc response
type JoinDocResponseOptions = {
  canSkipLeaveDoc?: boolean
}

type Update =
  | {
      v: number
      doc: string
    }
  | {
      v: number
      doc: string
      op: AnyOperation[]
      meta: {
        type?: string
        source: string
        user_id: string
        ts: number
      }
      hash?: string
      lastV?: number
    }

type Message = {
  meta: {
    tc: string
    user_id: string
  }
}

type ErrorMetadata = Record<string, any>

function getOpSize(op: AnyOperation) {
  if (isInsertOperation(op)) {
    return op.i.length
  }
  if (isDeleteOperation(op)) {
    return op.d.length
  }
  return 0
}

export function getShareJsOpSize(shareJsOp: ShareJsOperation) {
  return shareJsOp.reduce((total, op) => total + getOpSize(op), 0)
}

// TODO: define these in RangesTracker
type _RangesTracker = Omit<RangesTracker, 'changes' | 'comments'> & {
  changes: Change<EditOperation>[]
  comments: Change<CommentOperation>[]
  track_changes?: boolean
}

export type RangesTrackerWithResolvedThreadIds = _RangesTracker & {
  resolvedThreadIds: Record<ThreadId, boolean>
}

function isShareJsCommentOp(op: AnyOperation): boolean {
  return (
    op != null &&
    typeof op === 'object' &&
    'c' in op &&
    Boolean(op.c) &&
    !('i' in op) &&
    !('d' in op)
  )
}

// Mirrors WebsocketController._assertClientCanApplyShareJsUpdate so buffered
// edits are never sent after the user lost permission to apply them.
function canApplyOps(
  ops: AnyOperation[],
  trackChanges: boolean,
  permissionsLevel: PermissionsLevel | null
): boolean {
  if (permissionsLevel === null || ops.length === 0) {
    return true
  }
  if (ops.every(isShareJsCommentOp)) {
    return !getMeta('ol-isRestrictedTokenMember')
  }
  if (trackChanges) {
    return (
      permissionsLevel === 'review' ||
      permissionsLevel === 'readAndWrite' ||
      permissionsLevel === 'owner'
    )
  }
  return permissionsLevel === 'readAndWrite' || permissionsLevel === 'owner'
}

export class DocumentContainer extends EventEmitter {
  private connected: boolean
  private connectionId: string
  private joinTimer: number | null = null
  private joinRetryDelay = 1000
  private wantToBeJoined = false
  private chaosMonkeyTimer: number | null = null
  private checkConsistencyTimer: number | null = null
  private docChangedTimeout: number | null = null
  private docChangedWaitingSince: number | null = null
  private docSavedTimeout: number | null = null
  private doubleRestoreTimeout: number | null = null
  private rangesDirtyTimeout: number | null = null
  public track_changes_as: string | null = null

  // Recovered offline edits replay as if they had reached the server before we
  // went offline, so their tracking state comes from the backup record rather
  // than the project's current track-changes setting, which may have changed
  // while we were away. Pinned until the server has the ops, because a
  // setTrackChangesUserId call arriving from React in between would otherwise
  // strip meta.tc off the send and the edits would land untracked.
  private trackChangesPinnedForRecovery = false
  private deferredTrackChangesUserId: string | null = null

  // Set when a recovery replays tracked edits, cleared once the refetch below
  // has been kicked off.
  private needsRangesRefetchAfterRecovery = false

  private joinCallbacks: JoinCallback[] = []
  private leaveCallbacks: LeaveCallback[] = []
  private updatesWhileJoining: Update[] | null = null

  // Set from the joinDoc response. When true, the server signalled that its
  // leaveDoc handler is a no-op (doc rooms retired), so we can skip the
  // leaveDoc RPC and just clean up locally.
  private canSkipLeaveDoc = false

  doc?: ShareJsDoc
  cm6?: EditorFacade
  oldInflightOp?: ShareJsOperation
  private offlineBackup?: OfflineDocBackup

  ranges?: _RangesTracker | RangesTrackerWithResolvedThreadIds

  // Suggested deletions that somebody else brought back at the same moment
  private doubleRestores = new DoubleRestoreTracker()
  private removingDoubleRestores = false

  joined = false
  private permissionsLevel: PermissionsLevel | null = null

  // This is set and read in useCodeMirrorScope
  docName = ''

  constructor(
    readonly doc_id: string,
    readonly socket: Socket,
    private readonly globalEditorWatchdogManager: EditorWatchdogManager,
    private readonly ideEventEmitter: IdeEventEmitter,
    private readonly detachDoc: (docId: string, doc: DocumentContainer) => void,
    private readonly getPermissionsLevel?: () => PermissionsLevel | null
  ) {
    super()
    this.connected = this.socket.socket.connected
    this.connectionId = this.socket.publicId
    this.bindToEditorEvents()
    this.bindToSocketEvents()
  }

  private currentPermissionsLevel(): PermissionsLevel | null {
    return this.permissionsLevel ?? this.getPermissionsLevel?.() ?? null
  }

  private canSendBufferedOps(
    inflightOp: ShareJsOperation | null | undefined,
    pendingOp: ShareJsOperation | null | undefined,
    trackChanges: boolean
  ): boolean {
    const ops = [...(inflightOp ?? []), ...(pendingOp ?? [])]
    return canApplyOps(ops, trackChanges, this.currentPermissionsLevel())
  }

  private removeIfUnchanged(record: OfflineDocBackupRecord) {
    const stored = OfflineDocBackup.read(record.projectId, record.docId)
    if (JSON.stringify(stored) === JSON.stringify(record)) {
      OfflineDocBackup.remove(record.projectId, record.docId)
    }
  }

  get shareDoc() {
    if (!this.doc) {
      throw new Error('Missing ShareJSDoc')
    }
    if (!this.doc._doc) {
      throw new Error('Missing ShareJS Doc')
    }
    return this.doc._doc as HistoryOTShareDoc | ShareLatexOTShareDoc
  }

  isHistoryOT() {
    return this.shareDoc.otType === 'history-ot'
  }

  get historyOTShareDoc() {
    if (!this.isHistoryOT()) {
      throw new Error('shareDoc is not historyOT')
    }
    return this.shareDoc as HistoryOTShareDoc
  }

  attachToCM6(cm6: EditorFacade) {
    this.cm6 = cm6
    if (this.doc) {
      this.doc.attachToCM6(this.cm6)
    }
    this.cm6.on('change', this.checkConsistency)
    this.trigger('cm6:attach')
  }

  detachFromCM6() {
    if (this.doc) {
      this.doc.detachFromCM6()
    }
    if (this.cm6) {
      this.cm6.off('change', this.checkConsistency)
    }
    delete this.cm6
    if (this.checkConsistencyTimer !== null) {
      window.clearTimeout(this.checkConsistencyTimer)
      this.checkConsistencyTimer = null
    }
    this.clearChaosMonkey()
    if (this.doc) {
      this.ideEventEmitter.emit('document:closed', this.doc)
    }
  }

  submitOp(...ops: AnyOperation[]) {
    this.doc?.submitOp(ops)
  }

  private checkConsistency = (editor: EditorFacade) => {
    // We've been seeing a lot of errors when I think there shouldn't be
    // any, which may be related to this check happening before the change is
    // applied. If we use a timeout, hopefully we can reduce this.
    // Coalesce rapid edits so a typing burst compares the full document once.
    if (this.checkConsistencyTimer !== null) {
      return
    }
    this.checkConsistencyTimer = window.setTimeout(() => {
      this.checkConsistencyTimer = null
      if (this.cm6 !== editor || !this.doc) {
        return
      }
      const editorValue = editor.getValue()
      const sharejsValue = this.doc.getSnapshot()
      if (editorValue !== sharejsValue) {
        return this.onError(
          new Error('Editor text does not match server text'),
          {},
          editorValue
        )
      }
    }, 0)
  }

  getSnapshot() {
    return this.doc?.getSnapshot()
  }

  getType() {
    return this.doc?.getType()
  }

  getInflightOp(): ShareJsOperation | undefined {
    return this.doc?.getInflightOp()
  }

  getPendingOp(): ShareJsOperation | undefined {
    return this.doc?.getPendingOp()
  }

  getRecentAck() {
    return this.doc?.getRecentAck()
  }

  getInflightOpCreatedAt() {
    return this.doc?.getInflightOpCreatedAt()
  }

  getPendingOpCreatedAt() {
    return this.doc?.getPendingOpCreatedAt()
  }

  hasBufferedOps() {
    return this.doc?.hasBufferedOps()
  }

  setTrackChangesUserId(userId: string | null) {
    if (this.trackChangesPinnedForRecovery) {
      this.deferredTrackChangesUserId = userId
      // Hold the editor at the pinned state too, so anything typed during the
      // window is marked up locally the same way it will be stored server-side:
      // the whole batch carries meta.tc, whatever the toggle now says.
      this.cm6?.setTrackChangesUserId(this.track_changes_as)
      return
    }
    this.track_changes_as = userId
    if (this.doc) {
      this.doc.setTrackChangesUserId(userId)
    }
    if (this.cm6) {
      this.cm6.setTrackChangesUserId(userId)
    }
  }

  private pinTrackChangesForRecovery(record: OfflineDocBackupRecord) {
    if (!record.trackChanges) {
      return
    }
    this.deferredTrackChangesUserId = this.track_changes_as
    this.trackChangesPinnedForRecovery = true
    this.track_changes_as = getMeta('ol-user_id') ?? 'anonymous'
    this.doc?.setTrackChangesUserId(this.track_changes_as)
    this.cm6?.setTrackChangesUserId(this.track_changes_as)
  }

  private releaseTrackChangesPin() {
    if (!this.trackChangesPinnedForRecovery) {
      return
    }
    this.trackChangesPinnedForRecovery = false
    const userId = this.deferredTrackChangesUserId
    this.deferredTrackChangesUserId = null
    this.setTrackChangesUserId(userId)
  }

  getTrackingChanges() {
    return !!this.doc?.track_changes
  }

  setTrackChangesIdSeeds(id_seeds: TrackChangesIdSeeds) {
    if (this.doc) {
      this.doc.track_changes_id_seeds = id_seeds
    }
  }

  private onUpdateAppliedHandler = (update: any) => this.onUpdateApplied(update)

  private onErrorHandler = (error: Error, message: ErrorMetadata) => {
    // 'otUpdateError' are emitted per doc socket.io room, hence we can be
    //  sure that message.doc_id exists.
    if (message.doc_id !== this.doc_id) {
      // This error is for another doc. Do not action it. We could open
      //  a modal that has the wrong context on it.
      return
    }
    this.onError(error, message)
  }

  private onDisconnectHandler = () => this.onDisconnect()

  private bindToSocketEvents() {
    this.socket.on('otUpdateApplied', this.onUpdateAppliedHandler)
    this.socket.on('otUpdateError', this.onErrorHandler)
    return this.socket.on('disconnect', this.onDisconnectHandler)
  }

  private unBindFromSocketEvents() {
    this.socket.removeListener('otUpdateApplied', this.onUpdateAppliedHandler)
    this.socket.removeListener('otUpdateError', this.onErrorHandler)
    return this.socket.removeListener('disconnect', this.onDisconnectHandler)
  }

  private bindToEditorEvents() {
    this.ideEventEmitter.on('project:joined', this.onReconnect)
  }

  private unBindFromEditorEvents() {
    this.ideEventEmitter.off('project:joined', this.onReconnect)
  }

  leaveAndCleanUp(cb?: (error?: Error) => void) {
    return this.leave((error?: Error) => {
      this.cleanUp()
      if (cb) cb(error)
    })
  }

  leaveAndCleanUpPromise() {
    return new Promise<void>((resolve, reject) => {
      this.leaveAndCleanUp((error?: Error) => {
        if (error) {
          reject(error)
        } else {
          resolve()
        }
      })
    })
  }

  join(callback?: JoinCallback) {
    this.wantToBeJoined = true
    this.cancelLeave()
    if (callback) {
      this.joinCallbacks.push(callback)
    }
    if (this.joined) {
      this.callJoinCallbacks()
    } else if (this.connected) {
      this.joinDoc()
    }
  }

  isJoining() {
    return this.wantToBeJoined && !this.joined
  }

  leave(callback?: LeaveCallback) {
    this.flush() // force an immediate flush when leaving document
    this.wantToBeJoined = false
    this.cancelJoin()
    if (this.doc?.hasBufferedOps()) {
      debugConsole.log(
        '[leave] Doc has buffered ops, pushing callback for later'
      )
      if (callback) {
        this.leaveCallbacks.push(callback)
      }
      return
    }
    this.clearJoinAttempt()
    if (!this.connected) {
      debugConsole.log('[leave] Not connected, returning now')
      callback?.()
    } else {
      debugConsole.log('[leave] Leaving now')
      this.leaveDoc(callback)
    }
  }

  flush() {
    return this.doc?.flushPendingOps()
  }

  chaosMonkey(line = 0, char = 'a') {
    const orig = char
    let copy: string | null = null
    let pos = 0
    const timer = () => {
      if (copy == null || !copy.length) {
        copy = orig.slice() + ' ' + new Date() + '\n'
        line += Math.random() > 0.1 ? 1 : -2
        if (line < 0) {
          line = 0
        }
        pos = 0
      }
      char = copy[0]
      copy = copy.slice(1)
      if (this.cm6) {
        this.cm6.view.dispatch({
          changes: {
            from: Math.min(pos, this.cm6.view.state.doc.length),
            insert: char,
          },
        })
      }
      pos += 1
      this.chaosMonkeyTimer = window.setTimeout(
        timer,
        100 + (Math.random() < 0.1 ? 1000 : 0)
      )
    }
    timer()
  }

  clearChaosMonkey() {
    const timer = this.chaosMonkeyTimer
    if (timer) {
      this.chaosMonkeyTimer = null
      window.clearTimeout(timer)
    }
  }

  pollSavedStatus() {
    // returns false if doc has ops waiting to be acknowledged or
    // sent that haven't changed since the last time we checked.
    // Otherwise returns true.
    let saved
    const inflightOp = this.getInflightOp()
    const pendingOp = this.getPendingOp()
    const recentAck = this.getRecentAck()
    const pendingOpSize = pendingOp ? getShareJsOpSize(pendingOp) : 0
    if (inflightOp == null && pendingOp == null) {
      // There's nothing going on, this is OK.
      saved = true
      debugConsole.log('[pollSavedStatus] no inflight or pending ops')
    } else if (inflightOp && inflightOp === this.oldInflightOp) {
      // The same inflight op has been sitting unacked since we
      // last checked, this is bad.
      saved = false
      debugConsole.log('[pollSavedStatus] inflight op is same as before')
    } else if (
      pendingOp != null &&
      recentAck &&
      pendingOpSize < MAX_PENDING_OP_SIZE
    ) {
      // There is an op waiting to go to server but it is small and
      // within the recent ack limit, this is OK for now.
      saved = true
      debugConsole.log(
        '[pollSavedStatus] pending op (small with recent ack) assume ok',
        pendingOp,
        pendingOpSize
      )
    } else {
      // In any other situation, assume the document is unsaved.
      saved = false
      debugConsole.log(
        `[pollSavedStatus] assuming not saved (inflightOp?: ${
          inflightOp != null
        }, pendingOp?: ${pendingOp != null})`
      )
    }

    this.oldInflightOp = inflightOp
    return saved
  }

  private cancelLeave() {
    this.leaveCallbacks = []
  }

  private cancelJoin() {
    this.joinCallbacks = []
  }

  private onUpdateApplied(update: Update) {
    if (update?.doc !== this.doc_id) return
    if (this.updatesWhileJoining) {
      // Project broadcasts can arrive before the join reply. The snapshot and
      // ranges in that reply determine which of these updates we still need.
      this.updatesWhileJoining.push(update)
    } else if (this.joined && this.doc) {
      this.doc.processUpdateFromServerInOrder(update)

      if (this.joined && !this.wantToBeJoined) {
        return this.leave()
      }
    }
  }

  private applyUpdatesWhileJoining() {
    const doc = this.doc!
    for (const update of this.updatesWhileJoining!) {
      if (update.v >= doc.getVersion()) {
        doc.processUpdateFromServerInOrder(update, { rethrow: true })
      }
    }
  }

  private clearJoinAttempt() {
    this.updatesWhileJoining = null
    if (this.joinTimer !== null) {
      window.clearTimeout(this.joinTimer)
      this.joinTimer = null
    }
  }

  private onDisconnect() {
    debugConsole.log('[onDisconnect] disconnecting')
    this.connected = false
    this.joined = false
    this.clearJoinAttempt()
    this.doc?.updateConnectionState('disconnected')
  }

  private onReconnect = (event?: CustomEvent<IdeEvents['project:joined']>) => {
    debugConsole.log('[onReconnect] reconnected (joined project)')
    const permissionsLevel = event?.detail?.[0]?.permissionsLevel
    if (permissionsLevel) {
      this.permissionsLevel = permissionsLevel
    }
    if (this.connected && this.connectionId !== this.socket.publicId) {
      this.onDisconnect()
    }
    this.connectionId = this.socket.publicId
    this.connected = true
    if (!this.joined) {
      this.joinDoc()
    }
  }

  private callJoinCallbacks(error?: Error) {
    const callbacks = this.joinCallbacks
    this.joinCallbacks = []
    for (const callback of callbacks) {
      if (error) {
        callback(error)
      } else {
        callback()
      }
    }
  }

  private joinDoc() {
    if (
      !this.connected ||
      this.updatesWhileJoining ||
      (!this.wantToBeJoined && !this.doc?.hasBufferedOps())
    ) {
      return
    }
    const joining = (this.updatesWhileJoining = [])
    this.joined = false
    const doc = this.doc
    if (doc?.connection.state === 'ok') {
      doc.updateConnectionState('disconnected', { catchingUp: true })
    }

    const retry = () => {
      this.clearJoinAttempt()
      const delay = this.joinRetryDelay
      this.joinRetryDelay = Math.min(delay * 2, MAX_JOIN_RETRY_DELAY)
      this.socket.reconnectAfter(delay)
    }
    const finish: JoinCallback = error => {
      // A file that was never open and stays refused gets an error in the end,
      // so that it does not keep the other files from being used.
      const giveUp = !doc && this.joinRetryDelay === MAX_JOIN_RETRY_DELAY
      if (error && isRetryableJoinError(error) && !giveUp) {
        retry()
        return
      }
      this.clearJoinAttempt()
      if (error) {
        this.wantToBeJoined = false
        this.callJoinCallbacks(error)
        if (doc) {
          this.onError(error)
        }
        return
      }

      this.joinRetryDelay = 1000
      this.joined = true
      this.doc!.resumeAfterJoin()
      if (this.joined && !this.wantToBeJoined) {
        this.leave()
      }
      this.callJoinCallbacks()
      this.maybeRefetchRangesAfterRecovery()
    }

    // Allow the real-time service to wait for the document updater.
    this.joinTimer = window.setTimeout(retry, JOIN_TIMEOUT)
    if (!doc) {
      const projectId = getMeta('ol-project_id')
      OfflineDocBackup.whenOwnerKnown(projectId, this.doc_id, () => {
        if (this.updatesWhileJoining !== joining) return
        const record = OfflineDocBackup.readRecoverable(projectId, this.doc_id)
        if (record) {
          this.recoverAtBaseline(record, finish)
        } else {
          this.joinFreshDoc(finish)
        }
      })
      return
    }

    if (
      doc &&
      doc.hasBufferedOps() &&
      !this.canSendBufferedOps(
        doc.getInflightOp(),
        doc.getPendingOp(),
        doc.track_changes
      )
    ) {
      const projectId = getMeta('ol-project_id')
      const stored = OfflineDocBackup.readRecoverable(projectId, this.doc_id)
      const targetContent = doc.getSnapshot()
      let baseContent = stored?.snapshot ?? targetContent
      try {
        let baseline = targetContent
        const { apply, invert } = sharejs.types.text
        for (const op of [doc.getPendingOp(), doc.getInflightOp()]) {
          if (op) {
            baseline = apply(baseline, invert(op.filter(isEditOperation)))
          }
        }
        baseContent = baseline
      } catch (err) {
        debugConsole.warn(
          '[recovery] failed to compute baseline for read-only changes',
          err
        )
      }
      const manualRecord = stored ? OfflineDocBackup.markManual(stored) : null
      const attachedCm6 = this.cm6
      if (attachedCm6) {
        doc.detachFromCM6()
      }
      doc.clearInflightAndPendingOps()
      this.offlineBackup?.disconnect()
      this.doc = undefined
      this.ideEventEmitter.emit('ide:unableToSyncOfflineChanges', {
        docId: this.doc_id,
        editorContent: targetContent,
        baseContent,
        docName: this.docName,
        reason: 'read-only',
        onResolved: manualRecord
          ? () => this.removeIfUnchanged(manualRecord)
          : undefined,
      })
      this.joinFreshDoc(error => {
        if (!error && attachedCm6 && this.cm6 === attachedCm6 && this.doc) {
          this.doc.attachToCM6(attachedCm6)
        }
        finish(error)
      })
      return
    }

    const fromVersion = doc.getVersion()
    this.socket.emit(
      'joinDoc',
      this.doc_id,
      fromVersion,
      {
        encodeRanges: true,
        age: doc.getTimeSinceLastServerActivity(),
        supportsHistoryOT: true,
      },
      (
        error,
        docLines,
        version,
        updates,
        ranges,
        type = 'sharejs-text-ot',
        options: JoinDocResponseOptions = {}
      ) => {
        if (this.updatesWhileJoining !== joining) {
          return
        }
        if (error) {
          finish(error)
          return
        }
        try {
          if (doc.getType() !== type) {
            throw new OError('ot type mismatch', {
              got: type,
              want: doc.getType(),
            })
          }
          this.catchUpJoinedDoc(fromVersion, version, updates, ranges, options)
        } catch (error) {
          finish(error as Error)
          return
        }
        finish()
      }
    )
  }

  private catchUpJoinedDoc(
    fromVersion: number,
    version: number,
    updates: ShareJsMessage[],
    ranges: RangesTracker,
    options: JoinDocResponseOptions
  ) {
    const doc = this.doc!
    if (version < fromVersion || updates.length !== version - fromVersion) {
      throw new Error('Missing updates from server')
    }
    doc.catchUp(updates, { fromVersion, rethrow: true })
    this.canSkipLeaveDoc = options.canSkipLeaveDoc ?? false
    if (doc.getType() === 'sharejs-text-ot' && doc.getVersion() === version) {
      this.decodeRanges(ranges)
      this.catchUpRanges(ranges?.changes, ranges?.comments)
    }
    this.applyUpdatesWhileJoining()
  }

  private joinFreshDoc(callback: JoinCallback) {
    const updatesWhileJoining = this.updatesWhileJoining
    this.socket.emit(
      'joinDoc',
      this.doc_id,
      { encodeRanges: true, supportsHistoryOT: true },
      (error, docLines, version, updates, ranges, type, options) => {
        if (this.updatesWhileJoining !== updatesWhileJoining) {
          return
        }
        if (error) {
          callback(error)
          return
        }
        this.createJoinedDoc(docLines, version, ranges, type, options)
        try {
          this.applyUpdatesWhileJoining()
        } catch (error) {
          callback(error as Error)
          this.cleanUp()
          return
        }
        callback()
      }
    )
  }

  private createJoinedDoc(
    docLines: string[],
    version: number,
    ranges: RangesTracker,
    type: OTType = 'sharejs-text-ot',
    options: JoinDocResponseOptions = {}
  ) {
    this.canSkipLeaveDoc = options.canSkipLeaveDoc ?? false
    this.doc = new ShareJsDoc(
      this.doc_id,
      docLines,
      version,
      this.socket,
      this.globalEditorWatchdogManager,
      this.ideEventEmitter,
      type
    )
    this.doc.updateConnectionState('disconnected')
    if (type === 'sharejs-text-ot') {
      this.decodeRanges(ranges)
    }
    this.ranges = new RangesTracker(ranges?.changes, ranges?.comments)
    this.bindToShareJsDocEvents()
  }

  // Recover a doc from its offline backup: rebuild it at the backed-up baseline
  // with the buffered edits restored, then re-join from that version so the
  // server streams the ops that landed while we were away. catchUp transforms
  // and dedupes the buffered edits onto the current version, which we then
  // send. Fall back to a normal join if the backup cannot be replayed.
  private recoverAtBaseline(
    record: OfflineDocBackupRecord,
    callback: JoinCallback
  ) {
    const updatesWhileJoining = this.updatesWhileJoining
    const hasOps = Boolean(
      record.inflightOp?.length || record.pendingOp?.length
    )
    const canSend = this.canSendBufferedOps(
      record.inflightOp,
      record.pendingOp,
      record.trackChanges
    )
    const permissionsLevel = this.currentPermissionsLevel()
    const isReadOnlyForRecord =
      permissionsLevel !== null &&
      permissionsLevel !== 'readAndWrite' &&
      permissionsLevel !== 'owner' &&
      !(permissionsLevel === 'review' && record.trackChanges)

    if (record.inflightSubmittedIds && !hasOps && isReadOnlyForRecord) {
      OfflineDocBackup.remove(record.projectId, record.docId)
      this.joinFreshDoc(callback)
      return
    }

    const loadWithoutRecovery = (
      error: unknown,
      reason?: 'conflict' | 'read-only'
    ) => {
      debugConsole.error('[recovery] failed, loading without recovery', error)
      this.releaseTrackChangesPin()
      this.needsRangesRefetchAfterRecovery = false
      // Compute the user's local version so the unable-to-sync modal can
      // show a diff of offline changes. If the ops can't be applied (e.g.
      // corrupt backup), fall back to the raw snapshot.
      let targetContent = record.snapshot
      try {
        targetContent = applyOpsToSnapshot(record)
      } catch (err) {
        debugConsole.warn(
          '[recovery] failed to apply ops to snapshot for diff',
          err
        )
      }
      const manual = !record.inflightSubmittedIds
      const keepForManualRecovery = manual || reason === 'read-only'
      const recordToResolve =
        reason === 'read-only' && !manual
          ? OfflineDocBackup.markManual(record)
          : record
      const showRecovery = (baseContent: string) => {
        this.ideEventEmitter.emit('ide:unableToSyncOfflineChanges', {
          docId: record.docId,
          editorContent: targetContent,
          baseContent,
          docName: this.docName,
          reason,
          onResolved: keepForManualRecovery
            ? () => this.removeIfUnchanged(recordToResolve)
            : undefined,
        })
      }
      // A text-only copy no longer holds the baseline for the diff.
      const snapshotOnly = manual && !record.inflightOp && !record.pendingOp
      if (!snapshotOnly) showRecovery(record.snapshot)
      if (!keepForManualRecovery) {
        OfflineDocBackup.remove(record.projectId, record.docId)
      }
      this.doc?.clearInflightAndPendingOps()
      this.offlineBackup?.disconnect()
      this.doc = undefined
      this.joinFreshDoc(error => {
        if (snapshotOnly) {
          showRecovery(this.doc?.getSnapshot() ?? record.snapshot)
        }
        callback(error)
      })
    }

    if (hasOps && !canSend) {
      loadWithoutRecovery(new Error('not authorized'), 'read-only')
      return
    }
    if (!record.inflightSubmittedIds && isReadOnlyForRecord) {
      loadWithoutRecovery(new Error('not authorized'), 'read-only')
      return
    }

    let doc: ShareJsDoc
    try {
      doc = new ShareJsDoc(
        this.doc_id,
        [],
        record.version,
        this.socket,
        this.globalEditorWatchdogManager,
        this.ideEventEmitter,
        'sharejs-text-ot'
      )

      doc.updateConnectionState('disconnected')
      doc.restoreFromOfflineBackup(record)
    } catch (error) {
      loadWithoutRecovery(error)
      return
    }

    this.socket.emit(
      'joinDoc',
      this.doc_id,
      record.version,
      { encodeRanges: true, supportsHistoryOT: true },
      (
        error,
        docLines,
        version,
        updates,
        ranges,
        type = 'sharejs-text-ot',
        options: JoinDocResponseOptions = {}
      ) => {
        if (this.updatesWhileJoining !== updatesWhileJoining) {
          return
        }
        // Versioned join failed (e.g. the baseline aged out of the server's op
        // window); we can't catch up, so load normally.
        if (error) {
          if (isRetryableJoinError(error)) {
            callback(error)
          } else {
            loadWithoutRecovery(error)
          }
          return
        }
        // The backup only holds sharejs-text-ot state; if the doc has since
        // migrated (e.g. to history-ot) we can't replay onto it.
        if (type !== 'sharejs-text-ot') {
          loadWithoutRecovery(new Error(`unexpected doc type: ${type}`))
          return
        }
        try {
          // If the reply is lost, retry recovery on the next connection.
          this.doc = doc
          this.ranges = new RangesTracker()
          this.bindToShareJsDocEvents()
          this.pinTrackChangesForRecovery(record)
          this.needsRangesRefetchAfterRecovery = record.trackChanges
          this.catchUpJoinedDoc(
            record.version,
            version,
            updates,
            ranges,
            options
          )
        } catch (err) {
          loadWithoutRecovery(err)
          return
        }
        callback()
      }
    )
  }

  private decodeRanges(ranges: RangesTracker) {
    try {
      if (ranges.changes) {
        for (const change of ranges.changes) {
          if (isInsertOperation(change.op)) {
            change.op.i = decodeUtf8(change.op.i)
          }
          if (isDeleteOperation(change.op)) {
            change.op.d = decodeUtf8(change.op.d)
          }
        }
      }
      return (() => {
        if (!ranges.comments) {
          return []
        }
        return ranges.comments.map((comment: Change<CommentOperation>) =>
          comment.op.c != null
            ? (comment.op.c = decodeUtf8(comment.op.c))
            : undefined
        )
      })()
    } catch (err) {
      debugConsole.error(err)
    }
  }

  private leaveDoc(callback?: LeaveCallback) {
    if (this.canSkipLeaveDoc) {
      debugConsole.log('[leaveDoc] Leaving doc (server round-trip skipped)')
      this.finishLeaveDoc()
      callback?.()
      return
    }
    debugConsole.log('[leaveDoc] Sending leaveDoc request')
    this.socket.emit('leaveDoc', this.doc_id, error => {
      if (error) {
        callback?.(error)
        return
      }
      this.finishLeaveDoc()
      callback?.()
    })
  }

  private finishLeaveDoc(error?: Error) {
    this.joined = false
    const callbacks = this.leaveCallbacks
    this.leaveCallbacks = []
    for (const leaveCallback of callbacks) {
      debugConsole.log('[_leaveDoc] Calling buffered callback', leaveCallback)
      leaveCallback(error)
    }
  }

  cleanUp() {
    // if we arrive here from _onError the pending and inflight ops will have been cleared
    if (this.hasBufferedOps()) {
      debugConsole.log(
        `[cleanUp] Document (${this.doc_id}) has buffered ops, refusing to remove from openDocs`
      )
      return // return immediately, do not unbind from events
    }

    this.detachDoc(this.doc_id, this)

    this.connected = false
    this.joined = false
    this.wantToBeJoined = false
    this.clearJoinAttempt()
    this.clearPendingDocTimers()
    this.releaseTrackChangesPin()
    this.offlineBackup?.disconnect()
    this.doc?.updateConnectionState('disconnected')

    this.unBindFromEditorEvents()
    this.unBindFromSocketEvents()
    if (this.joinCallbacks.length > 0) {
      this.callJoinCallbacks(new Error('Document closed while joining'))
    }
  }

  private emitDocChanged() {
    this.docChangedTimeout = null
    this.docChangedWaitingSince = null
    window.dispatchEvent(
      new CustomEvent('doc:changed', { detail: { id: this.doc_id } })
    )
    this.ideEventEmitter.emit('doc:changed', {
      doc_id: this.doc_id,
    })
  }

  private emitDocSaved() {
    this.docSavedTimeout = null
    window.dispatchEvent(
      new CustomEvent('doc:saved', { detail: { id: this.doc_id } })
    )
    this.ideEventEmitter.emit('doc:saved', { doc_id: this.doc_id })
  }

  private clearPendingDocTimers() {
    if (this.checkConsistencyTimer !== null) {
      window.clearTimeout(this.checkConsistencyTimer)
      this.checkConsistencyTimer = null
    }
    if (this.docChangedTimeout !== null) {
      window.clearTimeout(this.docChangedTimeout)
      this.emitDocChanged()
    }
    if (this.docSavedTimeout !== null) {
      window.clearTimeout(this.docSavedTimeout)
      this.emitDocSaved()
    }
    if (this.doubleRestoreTimeout !== null) {
      window.clearTimeout(this.doubleRestoreTimeout)
      this.doubleRestoreTimeout = null
    }
    if (this.rangesDirtyTimeout !== null) {
      window.clearTimeout(this.rangesDirtyTimeout)
      this.rangesDirtyTimeout = null
    }
  }

  private bindToShareJsDocEvents() {
    if (!this.doc) {
      return
    }

    this.offlineBackup = new OfflineDocBackup(
      this.doc,
      getMeta('ol-project_id'),
      this.ideEventEmitter
    )

    this.doc.on('error', (error: Error, meta: ErrorMetadata) =>
      this.onError(error, meta)
    )
    this.doc.on('externalUpdate', (update: Update) => {
      return this.trigger('externalUpdate', update)
    })
    this.doc.on('remoteop', (...ops: AnyOperation[]) => {
      return this.trigger('remoteop', ...ops)
    })
    this.doc.on('op:sent', () => {
      return this.trigger('op:sent')
    })
    this.doc.on('op:acknowledged', (op: AnyOperation) => {
      this.ideEventEmitter.emit('ide:opAcknowledged', {
        doc_id: this.doc_id,
        op,
      })
      return this.trigger('op:acknowledged')
    })
    this.doc.on('catch-up needed', () => this.joinDoc())
    this.doc.on('op:timeout', () => {
      this.trigger('op:timeout')
      return this.onError(new Error('op timed out'))
    })
    this.doc.on('ranges:dirty', (...args) => {
      return this.trigger('ranges:dirty', ...args)
    })

    const DOC_CHANGED_DELAY = 50
    const DOC_CHANGED_MAX_DELAY = 500
    this.doc.on(
      'change',
      (ops: AnyOperation[], oldSnapshot: any, msg: Message) => {
        if (this.getType() === 'sharejs-text-ot') {
          this.applyOpsToRanges(ops, msg)
        }
        if (!ops.some(isEditOperation)) {
          return
        }
        const now = Date.now()
        if (
          this.docChangedWaitingSince === null ||
          now < this.docChangedWaitingSince
        ) {
          this.docChangedWaitingSince = now
        }
        const remaining = Math.max(
          0,
          this.docChangedWaitingSince + DOC_CHANGED_MAX_DELAY - now
        )
        if (this.docChangedTimeout !== null) {
          window.clearTimeout(this.docChangedTimeout)
        }
        this.docChangedTimeout = window.setTimeout(
          () => this.emitDocChanged(),
          Math.min(DOC_CHANGED_DELAY, remaining)
        )
      }
    )

    this.doc.on('acknowledge', () => this.doubleRestores.onSaved())

    this.doc.on('flipped_pending_to_inflight', () => {
      this.doubleRestores.onSent()
      this.rotateTrackChangesIdSeeds()
      return this.trigger('flipped_pending_to_inflight')
    })

    this.doc.on('saved', () => {
      this.releaseTrackChangesPin()
      this.trigger('saved')
      this.maybeRefetchRangesAfterRecovery()
      if (this.docSavedTimeout !== null) {
        window.clearTimeout(this.docSavedTimeout)
      }
      this.docSavedTimeout = window.setTimeout(() => this.emitDocSaved(), 50)
    })

    this.rotateTrackChangesIdSeeds()
  }

  // Recovered tracked edits mint their change ids client-side, while the server
  // mints its own for the same edits, and nothing makes the two agree: the ids
  // depend on the range state each side had when it applied the ops, and ours is
  // frozen at the baseline while the server's has moved on. A change whose id we
  // guessed wrong can't be accepted (the server matches on id and finds
  // nothing), so once it has our ops we take its ranges as authoritative rather
  // than trusting the guess. Until this lands, recovered edits may show as plain
  // text; the text itself is correct throughout.
  private maybeRefetchRangesAfterRecovery() {
    const doc = this.doc
    if (
      !this.joined ||
      !this.needsRangesRefetchAfterRecovery ||
      !doc ||
      doc.hasBufferedOps()
    ) {
      return
    }
    this.needsRangesRefetchAfterRecovery = false
    const connectionId = this.connectionId
    const version = doc.getVersion()
    this.socket.emit(
      'joinDoc',
      this.doc_id,
      version,
      { encodeRanges: true, supportsHistoryOT: true },
      (
        error,
        docLines,
        serverVersion,
        updates,
        ranges,
        type = 'sharejs-text-ot'
      ) => {
        if (error || type !== 'sharejs-text-ot') {
          return
        }
        // The ranges describe the doc at serverVersion, so they can only be
        // applied to a doc sitting at that version with nothing outstanding.
        // Otherwise leave the ids we guessed alone: they may be wrong, but they
        // are at least positioned against the text we have.
        if (
          !this.joined ||
          this.connectionId !== connectionId ||
          this.doc !== doc ||
          doc.getVersion() !== serverVersion ||
          doc.hasBufferedOps()
        ) {
          return
        }
        this.decodeRanges(ranges)
        this.catchUpRanges(ranges?.changes, ranges?.comments)
      }
    )
  }

  // Tracked-change ids are minted client-side from a seed, and the seed travels
  // with the batch of ops it belongs to, so the inflight and pending batches
  // need separate seeds. When the pending batch flips to inflight, the seed our
  // local edits have been minting from becomes the inflight seed and new edits
  // start minting from a fresh pending seed.
  private rotateTrackChangesIdSeeds() {
    if (!this.doc || !this.ranges) {
      return
    }
    const inflight = this.ranges.getIdSeed()
    const pending = RangesTracker.generateIdSeed()
    this.ranges.setIdSeed(pending)
    this.setTrackChangesIdSeeds({ pending, inflight })
  }

  private onError(
    error: Error,
    meta: ErrorMetadata = {},
    editorContent?: string
  ) {
    meta.doc_id = this.doc_id
    debugConsole.log('ShareJS error', error, meta)
    if (error.message === 'no project_id found on client') {
      debugConsole.log('ignoring error, will wait to join project')
      return
    }
    if (this.doc) {
      this.doc.clearInflightAndPendingOps()
    }
    this.trigger('error', error, meta, editorContent)
    // The clean-up should run after the error is triggered because the error triggers a
    // disconnect. If we run the clean-up first, we remove our event handlers and miss
    // the disconnect event, which means we try to leaveDoc when the connection comes back.
    // This could interfere with the new connection of a new instance of this document.
    this.cleanUp()
    this.finishLeaveDoc(error)
  }

  private applyOpsToRanges(ops: AnyOperation[], msg?: Message) {
    let old_id_seed
    let track_changes_as = null
    const remote_op = msg != null
    if (remote_op && msg?.meta.tc) {
      old_id_seed = this.ranges!.getIdSeed()
      this.ranges!.setIdSeed(msg.meta.tc)
      track_changes_as = msg.meta.user_id
    } else if (!remote_op && this.track_changes_as != null) {
      track_changes_as = this.track_changes_as
    }
    for (const op of this.filterOps(ops)) {
      const restoresDeletion = this.restoresDeletion(op)
      // The first copy took the place of the deletion, and ours goes again as
      // if it had never been there. Neither is a suggestion.
      const isDoubleRestore = remote_op
        ? this.doubleRestores.applyRemote(op, restoresDeletion)
        : this.removingDoubleRestores
      if (!remote_op) {
        this.doubleRestores.applyLocal(op, restoresDeletion)
      }
      this.ranges!.track_changes = track_changes_as != null && !isDoubleRestore
      this.ranges!.applyOp(op, { user_id: track_changes_as })
    }
    this.ranges!.track_changes = track_changes_as != null
    if (old_id_seed != null) {
      this.ranges!.setIdSeed(old_id_seed)
    }
    if (remote_op && this.doubleRestores.hasDuplicates()) {
      // The editor hasn't been updated yet, as below
      if (this.doubleRestoreTimeout !== null) {
        window.clearTimeout(this.doubleRestoreTimeout)
      }
      this.doubleRestoreTimeout = window.setTimeout(() => {
        this.doubleRestoreTimeout = null
        this.removeDoubleRestores()
      })
    }
    if (remote_op) {
      // With remote ops, the editor hasn't been updated when we receive this
      // op, so defer updating track changes until it has
      if (this.rangesDirtyTimeout !== null) {
        window.clearTimeout(this.rangesDirtyTimeout)
      }
      this.rangesDirtyTimeout = window.setTimeout(() => {
        this.rangesDirtyTimeout = null
        this.emit('ranges:dirty')
      })
      return this.rangesDirtyTimeout
    } else {
      return this.emit('ranges:dirty')
    }
  }

  // Whether the ranges tracker will drop a tracked deletion, or its start, for
  // this insertion
  private restoresDeletion(op: AnyOperation) {
    return (
      isInsertOperation(op) &&
      !!op.u &&
      this.ranges!.changes.some(
        change =>
          isDeleteOperation(change.op) &&
          change.op.p === op.p &&
          change.op.d.startsWith(op.i)
      )
    )
  }

  private removeDoubleRestores() {
    if (!this.doc) {
      return
    }
    const ops = this.doubleRestores.takeDuplicates()
    if (ops.length === 0) {
      return
    }
    this.removingDoubleRestores = true
    try {
      if (this.cm6 && !this.cm6.cmRemoveDoubleRestores(ops)) {
        return
      }
      this.submitOp(...ops)
    } finally {
      this.removingDoubleRestores = false
    }
  }

  private catchUpRanges(
    changes: Change<EditOperation>[],
    comments: Change<CommentOperation>[]
  ) {
    // We've just been given the current server's ranges, but need to apply any local ops we have.
    // Reset to the server state then apply our local ops again.
    if (changes == null) {
      changes = []
    }
    if (comments == null) {
      comments = []
    }
    this.emit('ranges:clear')
    this.ranges!.changes = changes
    this.ranges!.comments = comments
    this.ranges!.track_changes = this.doc?.track_changes ?? false
    for (const op of this.filterOps(this.doc?.getInflightOp() || [])) {
      this.ranges!.setIdSeed(this.doc?.track_changes_id_seeds?.inflight)
      this.ranges!.applyOp(op, { user_id: this.track_changes_as })
    }
    for (const op of this.filterOps(this.doc?.getPendingOp() || [])) {
      this.ranges!.setIdSeed(this.doc?.track_changes_id_seeds?.pending)
      this.ranges!.applyOp(op, { user_id: this.track_changes_as })
    }
    return this.emit('ranges:redraw')
  }

  private filterOps(ops: AnyOperation[]) {
    // Read-only token users can't see/edit comment, so we filter out comment
    // ops to avoid highlighting comment ranges.
    if (getMeta('ol-isRestrictedTokenMember')) {
      return ops.filter(op => !isCommentOperation(op))
    } else {
      return ops
    }
  }
}
