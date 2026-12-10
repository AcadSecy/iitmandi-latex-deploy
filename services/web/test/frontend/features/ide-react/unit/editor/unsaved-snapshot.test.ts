import { expect } from 'chai'
import sinon from 'sinon'
import { OpenDocuments } from '@/features/ide-react/editor/open-documents'
import EditorWatchdogManager from '@/features/ide-react/connection/editor-watchdog-manager'
import { Socket } from '@/features/ide-react/connection/types/socket'
import { IdeEventEmitter } from '@/features/ide-react/create-ide-event-emitter'

// The text the "Download local copy" button offers comes from
// OpenDocuments.getUnsavedSnapshot. These tests drive the real OpenDocuments,
// DocumentContainer and ShareJsDoc through a disconnect, a reconnect and the
// server's acknowledgement, with a fake socket in place of the real-time
// service, and with the default settings (no offline backup split test).

const PROJECT_ID = 'project-1'
const USER_ID = 'user-1'
// ShareJS waits this long before sending a typed edit (SINGLE_USER_FLUSH_DELAY)
const FLUSH_DELAY = 2000

// Devanagari with a virama and vowel signs, "e" plus a combining acute next to
// the precomposed "é" (they must not be normalised into each other), CJK,
// a character outside the BMP, a tab and a trailing space.
const MULTI_BYTE = 'नमस्ते e\u0301 \u00e9 数学 \u{1d4b3}\t '

type JoinResponse = {
  lines: string[]
  version: number
  updates?: any[]
}

// The real-time service sends document lines as UTF-8 bytes in a binary
// string, which ShareJsDoc decodes.
const encodeLine = (line: string) =>
  String.fromCharCode(...new TextEncoder().encode(line))

function makeEditor(serverDocs: Record<string, JoinResponse>) {
  const sent: { docId: string; update: any }[] = []
  const socketHandlers = new Map<string, (...args: any[]) => void>()
  const ideHandlers = new Map<string, (...args: any[]) => void>()
  const socket = {
    socket: { connected: true },
    publicId: 'client-1',
    on: (event: string, handler: (...args: any[]) => void) => {
      socketHandlers.set(event, handler)
    },
    removeListener: () => {},
    emit: sinon.stub().callsFake((event: string, ...args: any[]) => {
      if (event === 'joinDoc') {
        const [docId] = args
        const cb = args[args.length - 1]
        const { lines, version, updates = [] } = serverDocs[docId]
        cb(
          null,
          lines.map(encodeLine),
          version,
          updates,
          { changes: [], comments: [] },
          'sharejs-text-ot'
        )
      } else if (event === 'applyOtUpdate') {
        sent.push({ docId: args[0], update: args[1] })
      }
    }),
  }
  const ideEmitter = {
    on: (event: string, handler: (...args: any[]) => void) => {
      ideHandlers.set(event, handler)
    },
    off: () => {},
    emit: () => {},
  }
  const openDocs = new OpenDocuments(
    socket as unknown as Socket,
    new EditorWatchdogManager({ onTimeoutHandler: () => {} }),
    ideEmitter as unknown as IdeEventEmitter
  )
  const open = (docId: string) => {
    const doc = openDocs.getDocument(docId)!
    doc.join()
    return doc
  }
  return {
    openDocs,
    open,
    sent,
    serverDocs,
    // every open document hears the same socket disconnect
    disconnect: () => socketHandlers.get('disconnect')?.(),
    // the project is joined again; documents with buffered edits rejoin
    reconnect: () => ideHandlers.get('project:joined')?.(),
    serverAcknowledges: (docId: string, version: number) =>
      socketHandlers.get('otUpdateApplied')?.({ doc: docId, v: version }),
  }
}

describe('Local copy of unsaved source (getUnsavedSnapshot)', function () {
  let clock: sinon.SinonFakeTimers
  let storageWrites: sinon.SinonSpy

  beforeEach(function () {
    window.metaAttributesCache = new Map()
    window.metaAttributesCache.set('ol-user_id', USER_ID)
    window.metaAttributesCache.set('ol-project_id', PROJECT_ID)
    window.localStorage.clear()
    window.sessionStorage.clear()
    storageWrites = sinon.spy(window.Storage.prototype, 'setItem')
    clock = sinon.useFakeTimers()
  })

  afterEach(function () {
    clock.restore()
    storageWrites.restore()
  })

  it('offers nothing for a document with no edits, or one that is not open', function () {
    const editor = makeEditor({ doc1: { lines: ['ab'], version: 5 } })
    editor.open('doc1')

    expect(editor.openDocs.getUnsavedSnapshot('doc1')).to.equal(undefined)
    expect(editor.openDocs.getUnsavedSnapshot('doc-other')).to.equal(undefined)
    expect(editor.openDocs.hasUnsavedChanges()).to.equal(false)
  })

  it('holds the exact editor text from an offline edit until the server acknowledges it', function () {
    const editor = makeEditor({
      doc1: { lines: ['\\section{Résumé}', ''], version: 5 },
    })
    const doc = editor.open('doc1')
    const serverText = '\\section{Résumé}\n'

    editor.disconnect()
    doc.submitOp({ i: MULTI_BYTE, p: serverText.length })
    clock.tick(FLUSH_DELAY * 2)

    // pending: typed while offline, never sent
    expect(editor.sent).to.have.length(0)
    expect(editor.openDocs.hasUnsavedChanges()).to.equal(true)
    expect(editor.openDocs.getUnsavedSnapshot('doc1')).to.equal(
      serverText + MULTI_BYTE
    )

    editor.reconnect()

    // in flight: sent after the rejoin, not yet acknowledged
    expect(editor.sent).to.have.length(1)
    expect(editor.openDocs.getUnsavedSnapshot('doc1')).to.equal(
      serverText + MULTI_BYTE
    )

    editor.serverAcknowledges('doc1', 5)

    // acknowledged: nothing left to offer, and no leave-page warning
    expect(editor.openDocs.getUnsavedSnapshot('doc1')).to.equal(undefined)
    expect(editor.openDocs.hasUnsavedChanges()).to.equal(false)
  })

  it('holds an edit that was sent but never acknowledged', function () {
    const editor = makeEditor({ doc1: { lines: ['ab'], version: 5 } })
    const doc = editor.open('doc1')

    doc.submitOp({ i: 'X', p: 2 })
    clock.tick(FLUSH_DELAY)
    expect(editor.sent).to.have.length(1)

    editor.disconnect()

    expect(editor.openDocs.getUnsavedSnapshot('doc1')).to.equal('abX')
  })

  it('gives each document only its own text', function () {
    const editor = makeEditor({
      main: { lines: ['main text'], version: 3 },
      chapter: { lines: ['chapter text'], version: 8 },
      bib: { lines: ['@misc{key,}'], version: 2 },
    })
    const main = editor.open('main')
    const chapter = editor.open('chapter')
    editor.open('bib')

    editor.disconnect()
    main.submitOp({ i: ' + main edit', p: 9 })
    chapter.submitOp({ i: 'edited ', p: 0 })

    expect(editor.openDocs.getUnsavedSnapshot('main')).to.equal(
      'main text + main edit'
    )
    expect(editor.openDocs.getUnsavedSnapshot('chapter')).to.equal(
      'edited chapter text'
    )
    expect(editor.openDocs.getUnsavedSnapshot('bib')).to.equal(undefined)
  })

  it('sends only the local insert on reconnect, after a collaborator’s concurrent edit', function () {
    const editor = makeEditor({ doc1: { lines: ['hello'], version: 5 } })
    const doc = editor.open('doc1')

    editor.disconnect()
    doc.submitOp({ i: ' world', p: 5 })
    const localCopy = editor.openDocs.getUnsavedSnapshot('doc1')

    // meanwhile another editor inserted at the start, taking the server to v6
    editor.serverDocs.doc1 = {
      lines: ['>> hello'],
      version: 6,
      updates: [{ op: [{ i: '>> ', p: 0 }], v: 5, meta: { source: 'other' } }],
    }
    editor.reconnect()

    // the local edit is transformed past the other insert, not sent as text
    // that would replace it
    expect(editor.sent).to.have.length(1)
    expect(editor.sent[0].update.op).to.deep.equal([{ i: ' world', p: 8 }])
    expect(editor.sent[0].update.v).to.equal(6)
    expect(doc.getSnapshot()).to.equal('>> hello world')
    // the local copy taken while offline is the user's own view of the text
    expect(localCopy).to.equal('hello world')
  })

  it('writes nothing to browser storage with the default settings', function () {
    const editor = makeEditor({ doc1: { lines: ['ab'], version: 5 } })
    const doc = editor.open('doc1')

    editor.disconnect()
    doc.submitOp({ i: 'private draft', p: 2 })
    clock.tick(60_000)
    editor.openDocs.getUnsavedSnapshot('doc1')

    expect(storageWrites).to.not.have.been.called
    expect(window.sessionStorage.length).to.equal(0)
    expect(window.localStorage.length).to.equal(0)
  })
})
