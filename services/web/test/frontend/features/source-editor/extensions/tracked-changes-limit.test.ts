import { expect } from 'chai'
import sinon from 'sinon'
import { EditorState, Transaction } from '@codemirror/state'
import RangesTracker from '@overleaf/ranges-tracker'
import { trackedChangesLimit } from '@/features/source-editor/extensions/tracked-changes-limit'
import { trackChangesAnnotation } from '@/features/source-editor/extensions/realtime'
import {
  hasTooManyTrackedChanges,
  MAX_TRACKED_CHANGES,
} from '@/features/source-editor/utils/tracked-changes-limit'
import type { DocumentContainer } from '@/features/ide-react/editor/document-container'

const doc = 'cat '.repeat(1500)

const setup = (tracking: boolean) => {
  const trigger = sinon.spy()
  const currentDoc = {
    ranges: new RangesTracker([], []),
    track_changes_as: 'user-1',
    getTrackingChanges: () => tracking,
    trigger,
  } as unknown as DocumentContainer
  const state = EditorState.create({
    doc,
    extensions: trackedChangesLimit({ currentDoc }),
  })
  return { state, trigger }
}

const replaceWords = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    from: index * 4,
    to: index * 4 + 3,
    insert: 'dog',
  }))

describe('the limit of tracked changes', function () {
  let clock: sinon.SinonFakeTimers

  beforeEach(function () {
    clock = sinon.useFakeTimers({ toFake: ['setTimeout'] })
  })

  afterEach(function () {
    clock.restore()
  })

  it('leaves out a replacement of too many words while suggesting, and says so', function () {
    const { state, trigger } = setup(true)
    const tr = state.update({ changes: replaceWords(1001) })
    clock.runAll()
    expect(tr.state.doc.toString()).to.equal(doc)
    expect(trigger).to.have.been.calledOnceWith(
      'error',
      'too many comments or tracked changes'
    )
  })

  it('makes a replacement that the server takes', function () {
    const { state, trigger } = setup(true)
    const tr = state.update({ changes: replaceWords(1000) })
    clock.runAll()
    expect(tr.state.sliceDoc(0, 8)).to.equal('dog dog ')
    expect(trigger).not.to.have.been.called
  })

  it('leaves edits alone when not suggesting, and those of others', function () {
    const editing = setup(false)
    const tr = editing.state.update({ changes: replaceWords(1500) })
    expect(tr.state.sliceDoc(0, 8)).to.equal('dog dog ')

    const suggesting = setup(true)
    const remote = suggesting.state.update({
      changes: replaceWords(1500),
      annotations: Transaction.remote.of(true),
    })
    expect(remote.state.sliceDoc(0, 8)).to.equal('dog dog ')
  })

  it('allows typing on in a suggestion when the file is full', function () {
    const changes = Array.from({ length: MAX_TRACKED_CHANGES }, (_, index) => ({
      id: String(index),
      op: { p: index * 10, i: 'x' },
      metadata: { user_id: 'user-1', ts: new Date() },
    })) as unknown as RangesTracker['changes']
    const at = (p: number) =>
      hasTooManyTrackedChanges(changes, [{ p, i: 'y' }], 'user-1')
    expect(at(1)).to.equal(false)
    expect(at(5)).to.equal(true)
    expect(changes[0].op).to.deep.equal({ p: 0, i: 'x' })
  })

  it('allows undoing or rejecting a tracked deletion when the file is full', function () {
    const changes = Array.from({ length: MAX_TRACKED_CHANGES }, (_, index) => ({
      id: String(index),
      op: { p: index * 2, d: 'ab' },
      metadata: { user_id: 'user-1', ts: new Date() },
    })) as unknown as RangesTracker['changes']
    const makeState = () => {
      const trigger = sinon.spy()
      const currentDoc = {
        ranges: new RangesTracker(structuredClone(changes), []),
        track_changes_as: 'user-1',
        getTrackingChanges: () => true,
        trigger,
      } as unknown as DocumentContainer
      return {
        state: EditorState.create({
          doc,
          extensions: trackedChangesLimit({ currentDoc }),
        }),
        trigger,
      }
    }

    const rejecting = makeState()
    const rejected = rejecting.state.update({
      changes: { from: 0, insert: 'ab' },
      annotations: trackChangesAnnotation.of('reject'),
    })
    clock.runAll()
    expect(rejected.state.doc.sliceString(0, 5)).to.equal('abcat')
    expect(rejecting.trigger).not.to.have.been.called

    const undoing = makeState()
    const undone = undoing.state.update({
      changes: { from: 0, insert: 'ab' },
      annotations: Transaction.userEvent.of('undo'),
    })
    clock.runAll()
    expect(undone.state.doc.sliceString(0, 5)).to.equal('abcat')
    expect(undoing.trigger).not.to.have.been.called
  })

  it('leaves history-ot documents alone', function () {
    const trigger = sinon.spy()
    const currentDoc = {
      doc: { getType: () => 'history-ot' },
      ranges: new RangesTracker([], []),
      track_changes_as: 'user-1',
      getTrackingChanges: () => true,
      trigger,
    } as unknown as DocumentContainer
    const state = EditorState.create({
      doc,
      extensions: trackedChangesLimit({ currentDoc }),
    })
    const tr = state.update({ changes: replaceWords(1001) })
    clock.runAll()
    expect(tr.state.sliceDoc(0, 8)).to.equal('dog dog ')
    expect(trigger).not.to.have.been.called
  })
})
