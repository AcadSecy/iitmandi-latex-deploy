import { expect } from 'chai'
import sinon from 'sinon'
import { DocumentContainer } from '@/features/ide-react/editor/document-container'
import EditorWatchdogManager from '@/features/ide-react/connection/editor-watchdog-manager'
import { ThreadId } from '../../../../../../types/review-panel/review-panel'

describe('DocumentContainer doc:changed', function () {
  let clock: sinon.SinonFakeTimers
  let doc: DocumentContainer
  let events: number
  let onDocChanged: () => void

  beforeEach(function () {
    clock = sinon.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'Date'],
    })
    window.metaAttributesCache.set('ol-user_id', 'user-1')
    window.metaAttributesCache.set('ol-project_id', 'project-1')
    events = 0
    onDocChanged = () => {
      events++
    }
    window.addEventListener('doc:changed', onDocChanged)

    const socket: any = {
      socket: { connected: true },
      publicId: 'user-1',
      on() {},
      removeListener() {},
      emit(event: string, ...args: any[]) {
        if (event === 'joinDoc') {
          args[args.length - 1](
            null,
            [''],
            0,
            [],
            { changes: [], comments: [] },
            'sharejs-text-ot'
          )
        }
      },
    }
    doc = new DocumentContainer(
      'doc-1',
      socket,
      new EditorWatchdogManager({ onTimeoutHandler: () => {} }),
      { on() {}, off() {}, emit() {} } as any,
      () => {}
    )
    doc.join()
  })

  afterEach(function () {
    window.removeEventListener('doc:changed', onDocChanged)
    clock.restore()
    window.metaAttributesCache.delete('ol-user_id')
    window.metaAttributesCache.delete('ol-project_id')
  })

  it('keeps emitting while edits arrive faster than every 50 ms', function () {
    for (let i = 0; i < 60; i++) {
      doc.submitOp({ p: i, i: 'a' })
      clock.tick(30)
    }
    expect(events).to.be.at.least(3)
  })

  it('does not drop a pending edit event when a comment op follows', function () {
    doc.submitOp({ p: 0, i: 'hello' })
    clock.tick(20)
    doc.submitOp({ p: 0, c: 'hello', t: 'comment-1' as ThreadId })
    clock.tick(60)
    expect(events).to.equal(1)
  })

  it('flushes pending doc:changed once on cleanUp instead of dropping it', function () {
    doc.submitOp({ p: 0, i: 'hello' })
    ;(doc.doc as any).clearInflightAndPendingOps()
    doc.cleanUp()
    expect(events).to.equal(1)
    clock.tick(1000)
    expect(events).to.equal(1)
  })

  it('flushes pending doc:saved once on cleanUp instead of dropping it', function () {
    let savedEvents = 0
    const onDocSaved = () => {
      savedEvents++
    }
    window.addEventListener('doc:saved', onDocSaved)
    try {
      ;(doc.doc as any).emit('saved')
      expect(savedEvents).to.equal(0)
      doc.cleanUp()
      expect(savedEvents).to.equal(1)
      clock.tick(1000)
      expect(savedEvents).to.equal(1)
    } finally {
      window.removeEventListener('doc:saved', onDocSaved)
    }
  })

  it('coalesces rapid consistency checks and cancels them on detachFromCM6', function () {
    let getValueCalls = 0
    const editor: any = {
      on() {},
      off() {},
      getValue() {
        getValueCalls++
        return ''
      },
    }
    ;(doc.doc as any).attachToCM6 = () => {}
    ;(doc.doc as any).detachFromCM6 = () => {}
    doc.attachToCM6(editor)

    const check = (doc as any).checkConsistency
    check(editor)
    check(editor)
    check(editor)
    clock.tick(1)
    expect(getValueCalls).to.equal(1)

    check(editor)
    doc.detachFromCM6()
    clock.tick(10)
    expect(getValueCalls).to.equal(1)
  })
})
