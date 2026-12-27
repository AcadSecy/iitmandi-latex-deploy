import { expect } from 'chai'
import sinon from 'sinon'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { history, undo } from '@codemirror/commands'
import RangesTracker from '@overleaf/ranges-tracker'
import sharejs from '@/vendor/libs/sharejs'
import { DocumentContainer } from '@/features/ide-react/editor/document-container'
import EditorWatchdogManager from '@/features/ide-react/connection/editor-watchdog-manager'
import { realtime } from '@/features/source-editor/extensions/realtime'
import { trackedChangesLimit } from '@/features/source-editor/extensions/tracked-changes-limit'
import { rejectChanges } from '@/features/source-editor/extensions/changes/reject-changes'

// The server has its own copy of the code that moves an op past the others
// eslint-disable-next-line @typescript-eslint/no-require-imports
const serverText = require('../../../../../../../document-updater/app/js/sharejs/types/text')

const DOC_ID = 'doc-1'

// The part of the server that matters here: it puts the updates in order,
// keeps the tracked changes, and hands the updates out when a test says so.
class Server {
  version = 0
  updates: any[] = []
  ranges = new RangesTracker([], [])
  people: Person[] = []

  constructor(public text: string) {}

  suggest(op: any) {
    const tc = String(this.version + 1).repeat(18)
    this.apply([op], { source: 'before', user_id: 'student', tc })
  }

  private apply(op: any[], meta: any) {
    this.text = sharejs.types.text.apply(this.text, op)
    this.ranges.track_changes = !!meta.tc
    if (meta.tc) this.ranges.setIdSeed(meta.tc)
    for (const component of op) {
      this.ranges.applyOp(component, { user_id: meta.user_id })
    }
    const update = { doc: DOC_ID, v: this.version++, op, meta }
    this.updates.push(update)
    return update
  }

  receive(from: Person, { v, op, meta, dupIfSource }: any) {
    op = JSON.parse(JSON.stringify(op))
    for (const other of this.updates.slice(v)) {
      if (dupIfSource?.includes(other.meta.source)) {
        from.inbox.push({ doc: DOC_ID, v: other.v })
        return
      }
      op = serverText.transform(op, other.op, 'left')
    }
    const update = this.apply(op, {
      source: from.name,
      user_id: from.name,
      ...meta,
    })
    for (const person of this.people) {
      person.inbox.push(person === from ? { doc: DOC_ID, v: update.v } : update)
    }
  }

  // every update reaches everybody, until nobody has anything left to send
  settle() {
    for (let round = 0; round < 20; round++) {
      for (const person of this.people) {
        person.send()
        person.read()
      }
    }
  }
}

class Person {
  inbox: any[] = []
  outbox: any[] = []
  document: DocumentContainer
  view?: EditorView
  private onUpdate: (update: any) => void = () => {}

  constructor(
    public name: string,
    private server: Server,
    private clock: sinon.SinonFakeTimers
  ) {
    const socket: any = {
      socket: { connected: true },
      publicId: name,
      removeListener() {},
      on: (event: string, handler: any) => {
        if (event === 'otUpdateApplied') this.onUpdate = handler
      },
      emit: (event: string, ...args: any[]) => {
        if (event === 'joinDoc') {
          const ranges = JSON.parse(
            JSON.stringify({
              changes: server.ranges.changes,
              comments: server.ranges.comments,
            })
          )
          args[args.length - 1](
            null,
            server.text.split('\n'),
            server.version,
            [],
            ranges,
            'sharejs-text-ot'
          )
        } else if (event === 'applyOtUpdate') {
          this.outbox.push(JSON.parse(JSON.stringify(args[1])))
        }
      },
    }
    this.document = new DocumentContainer(
      DOC_ID,
      socket,
      new EditorWatchdogManager({ onTimeoutHandler: () => {} }),
      { on() {}, off() {}, emit() {} } as any,
      () => {}
    )
    this.document.join()
    server.people.push(this)
  }

  withEditor(withTrackedChangesLimit = false) {
    // jsdom can't measure text
    window.Range.prototype.getClientRects ??= () => [] as any
    this.view = new EditorView({
      state: EditorState.create({
        doc: this.document.getSnapshot(),
        extensions: [
          history(),
          ...(withTrackedChangesLimit
            ? [trackedChangesLimit({ currentDoc: this.document })]
            : []),
          realtime({ currentDoc: this.document }, error => {
            throw error
          }),
        ],
      }),
    })
    return this
  }

  reject(...changes: any[]) {
    const ids = (changes.length ? changes : this.document.ranges!.changes).map(
      change => change.id
    )
    const spec = rejectChanges(
      EditorState.create({ doc: this.document.getSnapshot() }),
      this.document.ranges,
      ids
    )
    if (this.view) {
      this.view.dispatch(spec)
    } else {
      this.document.submitOp(
        ...(spec.changes as any[]).map(({ from, to, insert }) =>
          insert
            ? { p: from, i: insert, u: true }
            : {
                p: from,
                d: this.document.getSnapshot()!.slice(from, to),
                u: true,
              }
        )
      )
    }
  }

  type(p: number, i: string) {
    if (this.view) {
      this.view.dispatch({ changes: { from: p, insert: i } })
    } else {
      this.document.submitOp({ p, i })
    }
  }

  send() {
    this.document.flush()
    this.clock.tick(1)
    for (const update of this.outbox.splice(0)) {
      this.server.receive(this, update)
    }
  }

  read() {
    for (const update of this.inbox.splice(0)) {
      this.onUpdate(JSON.parse(JSON.stringify(update)))
      this.clock.tick(1)
    }
  }
}

const trackedChanges = (ranges: any) =>
  ranges.changes.map(({ op }: any) => op.i ?? `-${op.d}`)

describe('Two people who bring back the same suggested deletion', function () {
  let clock: sinon.SinonFakeTimers
  let server: Server
  let owner: Person
  let editor: Person

  const start = (text: string, ...suggestions: any[]) => {
    server = new Server(text)
    for (const suggestion of suggestions) server.suggest(suggestion)
    owner = new Person('owner', server, clock)
    editor = new Person('editor', server, clock)
  }

  const expectText = (text: string, changes: string[] = []) => {
    expect(server.text).to.equal(text)
    expect(trackedChanges(server.ranges)).to.deep.equal(changes)
    for (const person of server.people) {
      expect(person.document.getSnapshot()).to.equal(text)
      expect(trackedChanges(person.document.ranges)).to.deep.equal(changes)
      expect(person.document.hasBufferedOps()).to.equal(false)
      if (person.view) {
        expect(person.view.state.doc.toString()).to.equal(text)
      }
    }
  }

  beforeEach(function () {
    window.metaAttributesCache.set('ol-user_id', 'user-1')
    window.metaAttributesCache.set('ol-project_id', 'project-1')
    clock = sinon.useFakeTimers()
  })

  afterEach(function () {
    for (const person of server.people) person.view?.destroy()
    clock.restore()
    window.metaAttributesCache.delete('ol-user_id')
    window.metaAttributesCache.delete('ol-project_id')
  })

  it('one person rejects it', function () {
    start('one two three', { p: 4, d: 'two ' })
    owner.reject()
    server.settle()
    expectText('one two three')
  })

  it('both reject it before they hear of each other', function () {
    start('one two three', { p: 4, d: 'two ' })
    owner.reject()
    editor.reject()
    server.settle()
    expectText('one two three')
  })

  it('both reject it, and the second one has not sent it yet', function () {
    start('one two three', { p: 4, d: 'two ' })
    editor.reject()
    owner.reject()
    owner.send()
    editor.read()
    server.settle()
    expectText('one two three')
  })

  it('both reject it while they suggest changes themselves', function () {
    start('one two three', { p: 4, d: 'two ' })
    owner.document.setTrackChangesUserId('owner')
    editor.document.setTrackChangesUserId('editor')
    owner.reject()
    editor.reject()
    server.settle()
    expectText('one two three')
  })

  it('three people reject it at once', function () {
    start('one two three', { p: 4, d: 'two ' })
    const third = new Person('third', server, clock)
    owner.reject()
    editor.reject()
    third.reject()
    server.settle()
    expectText('one two three')
  })

  it('both reject every change, also deletions in the same place', function () {
    start(
      'one two three four',
      { p: 8, d: 'three ' },
      { p: 4, d: 'two ' },
      { p: 0, i: 'zero ' }
    )
    expect(server.text).to.equal('zero one four')
    owner.reject()
    editor.reject()
    server.settle()
    expectText('one two three four')
  })

  it('each rejects a different deletion of the same text', function () {
    start('a b a c', { p: 4, d: 'a ' }, { p: 0, d: 'a ' })
    const [first, second] = owner.document.ranges!.changes
    owner.reject(first)
    editor.reject(second)
    server.settle()
    expectText('a b a c')
  })

  it('one rejects it, and the other types beside it', function () {
    start('one two three', { p: 4, d: 'two ' })
    owner.reject()
    editor.type(4, 'two ')
    server.settle()
    expect(server.text).to.equal('one two two three')
    expectText('one two two three')
  })

  it('both reject it, and one goes on typing', function () {
    start('one two three', { p: 4, d: 'two ' })
    owner.reject()
    editor.reject()
    owner.type(0, 'Now ')
    editor.type(13, ' four')
    server.settle()
    expectText('Now one two three four')
  })

  it('in the editor, and Undo leaves the text of the other alone', function () {
    start('one two three', { p: 4, d: 'two ' })
    owner.withEditor()
    editor.withEditor()
    editor.type(9, '!')
    owner.reject()
    editor.reject()
    owner.send()
    editor.read()
    server.settle()
    expectText('one two three!')
    undo(editor.view!)
    server.settle()
    expect(server.text).to.include('two')
    expect(editor.view!.state.doc.toString()).to.equal(server.text)
  })

  it('still removes our copy when the file is at the tracked changes limit', function () {
    const text = 'two ' + 'a '.repeat(2100)
    server = new Server(text)
    server.suggest({ p: 0, d: 'two ' })
    for (let i = 0; i < 1999; i++) {
      server.ranges.changes.push({
        id: `existing-${i}`,
        op: { p: i * 2, i: 'a' },
        metadata: { user_id: 'student' },
      })
    }
    owner = new Person('owner', server, clock)
    editor = new Person('editor', server, clock)
    const errors: unknown[] = []
    owner.withEditor(true)
    editor.withEditor(true)
    editor.document.on('error', (error: unknown) => errors.push(error))
    owner.document.setTrackChangesUserId('owner')
    editor.document.setTrackChangesUserId('editor')

    const deletion = owner.document.ranges!.changes.find(
      change => 'd' in change.op
    )!
    owner.reject(deletion)
    editor.reject(deletion)
    owner.send()

    // Another collaborator adds one tracked change before our cleanup timer fires,
    // bringing our client back to 2000 tracked changes.
    const extraOp = [{ p: server.text.length, i: 'Z' }]
    server.text += 'Z'
    server.ranges.track_changes = true
    server.ranges.setIdSeed('999999999999999999')
    server.ranges.applyOp(extraOp[0], { user_id: 'third' })
    const extraUpdate = {
      doc: DOC_ID,
      v: server.version++,
      op: extraOp,
      meta: { source: 'third', user_id: 'third', tc: '999999999999999999' },
    }
    server.updates.push(extraUpdate)
    owner.inbox.push(extraUpdate)
    editor.inbox.push(extraUpdate)

    // Deliver owner's reject and third's insert together before the cleanup timer runs
    const ownerUpdate = editor.inbox.shift()
    const thirdUpdate = editor.inbox.shift()
    ;(editor.document as any).onUpdateApplied(
      JSON.parse(JSON.stringify(ownerUpdate))
    )
    ;(editor.document as any).onUpdateApplied(
      JSON.parse(JSON.stringify(thirdUpdate))
    )
    expect(editor.document.ranges!.changes.length).to.equal(2000)
    clock.tick(10)

    server.settle()
    expect(errors).to.deep.equal([])
    expect(server.text.startsWith('two a ')).to.equal(true)
    expect(editor.view!.state.doc.toString()).to.equal(server.text)
    expect(editor.document.getSnapshot()).to.equal(server.text)
    expect(owner.view!.state.doc.toString()).to.equal(server.text)
    expect(editor.document.ranges!.changes.length).to.equal(2000)
    expect(server.ranges.changes.length).to.equal(2000)
  })

  it('refuses to delete in the editor when the text no longer matches', function () {
    start('one two three', { p: 4, d: 'two ' })
    editor.withEditor()
    expect(
      editor.document.cm6!.cmRemoveDoubleRestores([
        { p: 4, d: 'XYZ ', u: true },
      ])
    ).to.equal(false)
    expect(editor.view!.state.doc.toString()).to.equal('one three')
    expect(
      editor.document.cm6!.cmRemoveDoubleRestores([{ p: -1, d: 'o', u: true }])
    ).to.equal(false)
    expect(editor.view!.state.doc.toString()).to.equal('one three')
  })

  it('handles separated undo groups and leaves the kept text intact', function () {
    start('one two three', { p: 4, d: 'two ' })
    owner.withEditor()
    editor.withEditor()
    editor.type(9, '!')
    clock.tick(1000)
    owner.reject()
    editor.reject()
    owner.send()
    editor.read()
    server.settle()
    expectText('one two three!')
    undo(editor.view!)
    server.settle()
    expectText('one two three')
    undo(editor.view!)
    server.settle()
    expectText('one two three')
  })

  it('handles reconnect after our sent rejection was lost', function () {
    start('one two three', { p: 4, d: 'two ' })
    owner.withEditor()
    editor.withEditor()
    owner.document.setTrackChangesUserId('owner')
    editor.document.setTrackChangesUserId('editor')
    const socket = editor.document.socket as any
    const origEmit = socket.emit
    socket.emit = (event: string, ...args: any[]) => {
      if (event === 'joinDoc' && typeof args[1] === 'number') {
        const fromV = args[1]
        const updates = JSON.parse(JSON.stringify(server.updates.slice(fromV)))
        const ranges = JSON.parse(
          JSON.stringify({
            changes: server.ranges.changes,
            comments: server.ranges.comments,
          })
        )
        args[args.length - 1](
          null,
          server.text.split('\n'),
          server.version,
          updates,
          ranges,
          'sharejs-text-ot'
        )
      } else {
        origEmit(event, ...args)
      }
    }
    editor.reject()
    editor.document.flush()
    editor.outbox = []
    ;(editor.document as any).onDisconnect()
    owner.reject()
    owner.send()
    owner.read()
    ;(editor.document as any).onReconnect()
    clock.tick(5000)
    server.settle()
    expectText('one two three')
  })

  it('handles the same deletion suggested and rejected twice in a row', function () {
    start('one two three', { p: 4, d: 'two ' })
    owner.withEditor()
    editor.withEditor()
    owner.reject()
    editor.reject()
    server.settle()
    expectText('one two three')

    const third = new Person('third', server, clock)
    third.document.setTrackChangesUserId('third')
    third.document.submitOp({ p: 4, d: 'two ' })
    server.settle()
    owner.reject()
    editor.reject()
    server.settle()
    expectText('one two three')
  })

  it('both reject it, and a third person types before it arrives', function () {
    start('one two three', { p: 4, d: 'two ' })
    const third = new Person('third', server, clock)
    third.type(0, 'Now ')
    owner.reject()
    editor.reject()
    third.send()
    server.settle()
    expectText('Now one two three')
  })
})
