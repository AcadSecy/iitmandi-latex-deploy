import {
  Prec,
  Transaction,
  Annotation,
  ChangeSet,
  ChangeSpec,
  Text,
  StateEffect,
} from '@codemirror/state'
import { EditorView, ViewPlugin } from '@codemirror/view'
import { EventEmitter } from 'events'
import RangesTracker from '@overleaf/ranges-tracker'
import {
  ShareDoc,
  ShareLatexOTShareDoc,
  HistoryOTShareDoc,
} from '../../../../../types/share-doc'
import { debugConsole } from '@/utils/debugging'
import { DeleteOperation } from '../../../../../types/change'
import { DocumentContainer } from '@/features/ide-react/editor/document-container'
import {
  EditOperation,
  TextOperation,
  InsertOp,
  RemoveOp,
  RetainOp,
  AddCommentOperation,
  DeleteCommentOperation,
  SetCommentStateOperation,
  StringFileData,
  TrackedChangeList,
} from 'overleaf-editor-core'
import { rangesUpdatedEffect, setTrackChangesUserId } from './history-ot'
import {
  TrackedDeletes,
  trackedDeletesFromState,
} from '@/features/source-editor/utils/tracked-deletes'

/*
 * Integrate CodeMirror 6 with the real-time system, via ShareJS.
 *
 * Changes from CodeMirror are passed to the shareDoc
 * via `handleTransaction`, while changes arriving from
 * real-time are passed to CodeMirror via the EditorFacade.
 *
 * We use an `EditorFacade` to integrate with the rest of
 * the IDE, providing an interface the other systems can work with.
 *
 * Related files:
 *   - frontend/js/ide/editor/Document.js
 *   - frontend/js/ide/editor/ShareJsDoc.js
 *   - frontend/js/ide/connection/EditorWatchdogManager.js
 *   - frontend/js/features/ide-react/editor/document.ts
 *   - frontend/js/features/ide-react/editor/share-js-doc.ts
 *   - frontend/js/features/ide-react/connection/editor-watchdog-manager.js
 */

type Origin = 'remote' | 'undo' | 'reject' | undefined

export type ChangeDescription = {
  origin: Origin
  inserted: boolean
  removed: boolean
}

/**
 * A custom extension that connects the CodeMirror 6 editor to the currently open ShareJS document.
 */
export const realtime = (
  { currentDoc }: { currentDoc: DocumentContainer },
  handleError: (error: Error) => void
) => {
  const realtimePlugin = ViewPlugin.define(view => {
    const editor = new EditorFacade(view)

    currentDoc.attachToCM6(editor)

    return {
      update(update) {
        if (update.docChanged) {
          editor.handleUpdateFromCM(update.transactions, currentDoc.ranges)
        }
      },
      destroy() {
        // TODO: wrap in a timeout so processing can finish?
        // window.setTimeout(() => {
        currentDoc.detachFromCM6()
        // }, 0)
      },
    }
  })

  // NOTE: not a view plugin, so shouldn't get removed
  const ensureRealtimePlugin = EditorView.updateListener.of(update => {
    if (!update.view.plugin(realtimePlugin)) {
      const message = 'The realtime extension has been destroyed!!'
      debugConsole.warn(message)
      if (currentDoc.doc) {
        // display the "out of sync" modal
        currentDoc.doc.emit('error', message)
      } else {
        // display the error boundary
        handleError(new Error(message))
      }
    }
  })

  return Prec.highest([realtimePlugin, ensureRealtimePlugin])
}

type OTAdapter = {
  handleUpdateFromCM(
    transactions: readonly Transaction[],
    ranges?: RangesTracker
  ): void
  attachShareJs(): void
}

export class EditorFacade extends EventEmitter {
  private otAdapter: OTAdapter | null
  public events: EventEmitter

  constructor(public view: EditorView) {
    super()
    this.view = view
    this.otAdapter = null
    this.events = new EventEmitter()
  }

  getValue() {
    return this.view.state.doc.toString()
  }

  // Dispatch changes to CodeMirror view
  cmChange(changes: ChangeSpec, origin?: string) {
    const isRemote = origin === 'remote'

    this.view.dispatch({
      changes,
      annotations: [
        Transaction.remote.of(isRemote),
        Transaction.addToHistory.of(!isRemote),
      ],
      effects:
        // if this is a remote change, restore a snapshot of the current scroll position after the change has been applied
        isRemote
          ? this.view.scrollSnapshot().map(this.view.state.changes(changes))
          : undefined,
    })
  }

  cmInsert(position: number, text: string, origin?: string) {
    this.cmChange({ from: position, insert: text }, origin)
  }

  cmDelete(position: number, text: string, origin?: string) {
    this.cmChange({ from: position, to: position + text.length }, origin)
  }

  // Take out our copy of text that somebody else brought back first. It isn't
  // an edit of the person, so their Undo skips it and local filters such as
  // trackedChangesLimit do not block it.
  cmRemoveDoubleRestores(ops: DeleteOperation[]): boolean {
    const docLength = this.view.state.doc.length
    for (const { p, d } of ops) {
      if (
        p < 0 ||
        p + d.length > docLength ||
        this.view.state.sliceDoc(p, p + d.length) !== d
      ) {
        return false
      }
    }
    const changes = ops.map(({ p, d }) => ({ from: p, to: p + d.length }))
    const scrollEffect = this.view
      .scrollSnapshot()
      .map(this.view.state.changes(changes))
    this.view.dispatch({
      changes,
      annotations: [
        Transaction.remote.of(true),
        Transaction.addToHistory.of(false),
      ],
      effects: scrollEffect != null ? scrollEffect : undefined,
    })
    return true
  }

  attachShareJs(shareDoc: ShareDoc, maxDocLength?: number) {
    this.otAdapter =
      shareDoc.otType === 'history-ot'
        ? new HistoryOTAdapter(this, shareDoc, maxDocLength)
        : new ShareLatexOTAdapter(this, shareDoc, maxDocLength)
    this.otAdapter.attachShareJs()
  }

  detachShareJs() {
    this.otAdapter = null
  }

  handleUpdateFromCM(
    transactions: readonly Transaction[],
    ranges?: RangesTracker
  ) {
    if (this.otAdapter == null) {
      throw new Error('Trying to process updates with no otAdapter')
    }

    this.otAdapter.handleUpdateFromCM(transactions, ranges)
  }

  setTrackChangesUserId(userId: string | null) {
    if (this.otAdapter instanceof HistoryOTAdapter) {
      this.view.dispatch(setTrackChangesUserId(userId))
    }
  }
}

export type ShareJsTextComponent = {
  p: number
  i?: string
  d?: string
  // undoes an earlier change
  u?: boolean
}

/**
 * The changes of a ShareJS text operation, whose components apply one after
 * another, as one change of the document it starts from. Null without any.
 */
export const changeSetFromComponents = (
  components: ShareJsTextComponent[],
  doc: Text
): ChangeSet | null => {
  let length = doc.length
  const changeSets: ChangeSet[] = []
  for (const { p, i, d } of components) {
    if (i) {
      changeSets.push(
        ChangeSet.of({ from: p, insert: Text.of(i.split('\n')) }, length)
      )
      length += i.length
    } else if (d) {
      changeSets.push(ChangeSet.of({ from: p, to: p + d.length }, length))
      length -= d.length
    }
  }

  // joining neighbours first keeps this fast for thousands of components
  const compose = (from: number, to: number): ChangeSet => {
    if (to - from === 1) {
      return changeSets[from]
    }
    const middle = (from + to) >> 1
    return compose(from, middle).compose(compose(middle, to))
  }
  return changeSets.length > 0 ? compose(0, changeSets.length) : null
}

class ShareLatexOTAdapter {
  private checkTimer: number | null = null
  private detached = false

  constructor(
    public editor: EditorFacade,
    private shareDoc: ShareLatexOTShareDoc,
    private maxDocLength?: number
  ) {
    this.editor = editor
    this.shareDoc = shareDoc
    this.maxDocLength = maxDocLength
  }

  // Connect to ShareJS, passing changes to the CodeMirror view
  // as new transactions.
  // This is a broad immitation of helper functions supplied in
  // the sharejs library. (See vendor/libs/sharejs, in particular
  // the 'attach_ace' helper)
  attachShareJs() {
    const shareDoc = this.shareDoc
    this.detached = false
    const check = () => {
      // run in a timeout so it checks the editor content once this update has been applied
      if (this.checkTimer !== null) {
        return
      }
      this.checkTimer = window.setTimeout(() => {
        this.checkTimer = null
        if (this.detached) {
          return
        }
        const editorText = this.editor.getValue()
        const otText = shareDoc.getText()

        if (editorText !== otText) {
          this.shareDoc.emit('error', 'Text does not match in CodeMirror 6')
          debugConsole.error('Text does not match!')
          debugConsole.error('editor: ' + editorText)
          debugConsole.error('ot:     ' + otText)
        }
      }, 0)
    }

    // One transaction for the whole operation. A "Replace All" by someone else
    // has thousands of components, and the page stopped while each was drawn.
    const onRemoteOp = (op: ShareJsTextComponent[]) => {
      const changes = changeSetFromComponents(op, this.editor.view.state.doc)
      if (changes) {
        this.editor.cmChange(changes, 'remote')
        check()
      }
    }

    check()

    shareDoc.on('remoteop', onRemoteOp)

    shareDoc.detach_cm6 = () => {
      this.detached = true
      if (this.checkTimer !== null) {
        window.clearTimeout(this.checkTimer)
        this.checkTimer = null
      }
      shareDoc.removeListener('remoteop', onRemoteOp)
      delete shareDoc.detach_cm6
      this.editor.detachShareJs()
    }
  }

  // Process an update from CodeMirror, applying changes to the
  // ShareJs doc if appropriate
  handleUpdateFromCM(
    transactions: readonly Transaction[],
    ranges?: RangesTracker
  ) {
    const shareDoc = this.shareDoc
    const trackedDeletesLength =
      ranges != null ? ranges.getTrackedDeletesLength() : 0

    for (const transaction of transactions) {
      if (transaction.docChanged) {
        const origin = chooseOrigin(transaction)

        if (origin === 'remote') {
          return
        }

        // This is an approximation. Some deletes could have generated new
        // tracked deletes since we measured trackedDeletesLength at the top of
        // the function. Unfortunately, the ranges tracker is only updated
        // after all transactions are processed, so it's not easy to get an
        // exact number.
        const fullDocLength =
          transaction.changes.desc.newLength + trackedDeletesLength

        if (this.maxDocLength && fullDocLength >= this.maxDocLength) {
          shareDoc.emit(
            'error',
            new Error('document length is greater than maxDocLength')
          )
          return
        }

        const undo = origin === 'undo' || origin === 'reject' ? { u: true } : {}
        const op: ShareJsTextComponent[] = []
        const changeDescription: ChangeDescription = {
          origin,
          inserted: false,
          removed: false,
        }

        // The components apply one after another. Where a change starts in the
        // new document (fromB) is where it starts once those before it are made.
        transaction.changes.iterChanges(
          (fromA, toA, fromB, toB, insertedText) => {
            if (toA > fromA) {
              const deleted = transaction.startState.doc.sliceString(fromA, toA)
              op.push({ p: fromB, d: deleted, ...undo })
              changeDescription.removed = true
            }

            if (insertedText.length > 0) {
              op.push({ p: fromB, i: insertedText.toString(), ...undo })
              changeDescription.inserted = true
            }
          }
        )

        if (op.length > 0) {
          shareDoc.submitOp(op)
          this.editor.emit('change', this.editor, changeDescription)
        }
      }
    }
  }
}

class HistoryOTAdapter {
  private checkTimer: number | null = null
  private detached = false

  constructor(
    public editor: EditorFacade,
    private shareDoc: HistoryOTShareDoc,
    private maxDocLength?: number
  ) {
    this.editor = editor
    this.shareDoc = shareDoc
    this.maxDocLength = maxDocLength
  }

  attachShareJs() {
    this.detached = false
    this.checkContent()

    const onRemoteOp = this.onRemoteOp.bind(this)
    this.shareDoc.on('remoteop', onRemoteOp)

    this.shareDoc.detach_cm6 = () => {
      this.detached = true
      if (this.checkTimer !== null) {
        window.clearTimeout(this.checkTimer)
        this.checkTimer = null
      }
      this.shareDoc.removeListener('remoteop', onRemoteOp)
      delete this.shareDoc.detach_cm6
      this.editor.detachShareJs()
    }
  }

  handleUpdateFromCM(transactions: readonly Transaction[]) {
    for (const transaction of transactions) {
      // TODO: unlike the sharejs adapter above, this only checks visible
      // length. When history-ot is enabled, add the retained tracked-deletes
      // length here too (as #20052 did for sharejs) — otherwise total stored
      // content (visible + tracked deletes) can exceed the backend cap
      // (TextOperation.MAX_STRING_LENGTH) and fail with a 422.
      if (
        this.maxDocLength &&
        transaction.changes.newLength >= this.maxDocLength
      ) {
        this.shareDoc.emit(
          'error',
          new Error('document length is greater than maxDocLength')
        )
        return
      }

      const origin = chooseOrigin(transaction)
      transaction.changes.iterChanges((fromA, toA, fromB, toB, inserted) => {
        this.onCodeMirrorChange(fromA, toA, fromB, toB, inserted, origin)
      })
    }
  }

  // One dispatch per batch: a per-op dispatch would rebuild rangesState from
  // shareDoc.snapshot (already final) against an intermediate doc.
  onRemoteOp(operations: EditOperation[], oldSnapshot?: StringFileData) {
    const view = this.editor.view
    let composed = ChangeSet.empty(view.state.doc.length)
    let trackedDeletes = trackedDeletesFromState(view.state)
    let trackedChanges: TrackedChangeList | null = null
    let snapshotLength = 0
    let trackedChangesOrCommentsUpdated = false

    for (const [index, operation] of operations.entries()) {
      if (operation instanceof TextOperation) {
        const specs: ChangeSpec[] = []
        let cursor = 0
        for (const op of operation.ops) {
          if (op instanceof InsertOp) {
            if (op.tracking?.type !== 'delete') {
              specs.push({
                from: trackedDeletes.toCodeMirror(cursor),
                insert: op.insertion,
              })
            }
            trackedChangesOrCommentsUpdated = true
          } else if (op instanceof RemoveOp) {
            specs.push({
              from: trackedDeletes.toCodeMirror(cursor),
              to: trackedDeletes.toCodeMirror(cursor + op.length),
            })
            cursor += op.length
            trackedChangesOrCommentsUpdated = true
          } else if (op instanceof RetainOp) {
            if (op.tracking != null) {
              if (op.tracking.type === 'delete') {
                specs.push({
                  from: trackedDeletes.toCodeMirror(cursor),
                  to: trackedDeletes.toCodeMirror(cursor + op.length),
                })
              }
              trackedChangesOrCommentsUpdated = true
            }
            cursor += op.length
          }
        }
        composed = composed.compose(ChangeSet.of(specs, composed.newLength))
      } else if (
        operation instanceof AddCommentOperation ||
        operation instanceof DeleteCommentOperation ||
        operation instanceof SetCommentStateOperation
      ) {
        // no text change, but comment state changed — rebuild decorations
        trackedChangesOrCommentsUpdated = true
      }

      // shareDoc.snapshot is already the post-batch state, so advance our own
      // copy of oldSnapshot's tracked changes per op, keeping trackedDeletes
      // correct for the next op. Only the tracked-change list feeds
      // trackedDeletes, so there's no need to clone/edit the whole snapshot.
      if (index < operations.length - 1 && oldSnapshot) {
        try {
          if (trackedChanges === null) {
            // clone once so we never mutate oldSnapshot (owned by the sharejs event)
            trackedChanges = TrackedChangeList.fromRaw(
              oldSnapshot.getTrackedChanges().toRaw()
            )
            snapshotLength = oldSnapshot.getStringLength()
          }
          if (operation instanceof TextOperation) {
            if (operation.baseLength !== snapshotLength) {
              // op doesn't fit our snapshot — we're out of sync
              throw new Error('remote operation does not fit the snapshot')
            }
            // comment ops don't move tracked ranges
            trackedChanges.applyTextOperation(operation)
            snapshotLength = operation.targetLength
          }
          trackedDeletes = new TrackedDeletes(trackedChanges)
        } catch (error) {
          // out of sync — don't map remaining ops against the wrong state
          this.shareDoc.emit('error', error)
          debugConsole.error(
            'Could not advance snapshot for remote operations',
            error
          )
          return
        }
      }
    }

    const effects: StateEffect<any>[] = []
    const scrollEffect = view.scrollSnapshot().map(composed)
    if (scrollEffect != null) {
      effects.push(scrollEffect)
    }
    if (trackedChangesOrCommentsUpdated) {
      effects.push(rangesUpdatedEffect.of(null))
    }

    view.dispatch({
      changes: composed,
      effects,
      annotations: [
        Transaction.remote.of(true),
        Transaction.addToHistory.of(false),
      ],
    })

    this.checkContent()
  }

  onCodeMirrorChange(
    fromA: number,
    toA: number,
    fromB: number,
    toB: number,
    insertedText: Text,
    origin: Origin
  ) {
    const insertedLength = insertedText.length
    const removedLength = toA - fromA
    const inserted = insertedLength > 0
    const removed = removedLength > 0

    const changeDescription: ChangeDescription = {
      origin,
      inserted,
      removed,
    }

    this.editor.emit('change', this.editor, changeDescription)
  }

  checkContent() {
    // run in a timeout so it checks the editor content once this update has been applied
    if (this.checkTimer !== null) {
      return
    }
    this.checkTimer = window.setTimeout(() => {
      this.checkTimer = null
      if (this.detached) {
        return
      }
      const editorText = this.editor.getValue()
      const otText = this.shareDoc.getText()

      if (editorText !== otText) {
        this.shareDoc.emit('error', 'Text does not match in CodeMirror 6')
        debugConsole.error('Text does not match!')
        debugConsole.error('editor: ' + editorText)
        debugConsole.error('ot:     ' + otText)
      }
    }, 0)
  }
}

export const trackChangesAnnotation = Annotation.define()

const chooseOrigin = (transaction: Transaction) => {
  if (transaction.annotation(Transaction.remote)) {
    return 'remote'
  }
  if (transaction.annotation(Transaction.userEvent) === 'undo') {
    return 'undo'
  }
  if (transaction.annotation(trackChangesAnnotation) === 'reject') {
    return 'reject'
  }
}
