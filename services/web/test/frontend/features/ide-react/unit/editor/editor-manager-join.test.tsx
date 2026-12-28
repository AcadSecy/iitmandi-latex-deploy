import { act, render, waitFor } from '@testing-library/react'
import { expect } from 'chai'
import sinon from 'sinon'
import {
  EditorManager,
  useEditorManagerContext,
} from '@/features/ide-react/context/editor-manager-context'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { Socket } from '@/features/ide-react/connection/types/socket'
import { SocketIOMock } from '@/ide/connection/SocketIoShim'
import getMeta from '@/utils/meta'
import {
  EditorProviders,
  makeEditorOpenDocProvider,
} from '../../../../helpers/editor-providers'
import { resetMeta } from '../../../../helpers/reset-meta'

describe('Opening a document twice', function () {
  beforeEach(function () {
    resetMeta()
    window.metaAttributesCache.set('ol-preventCompileOnLoad', true)
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...getMeta('ol-ExposedSettings'),
      validRootDocExtensions: ['tex'],
    })
  })

  afterEach(function () {
    resetMeta()
  })

  it('keeps the shared document subscribed when the newer open completes', async function () {
    const socket = new SocketIOMock() as SocketIOMock & Socket
    Object.defineProperty(socket.socket, 'connected', { value: true })
    const emit = sinon.spy(socket, 'emit')
    const doc = { _id: 'doc-1', name: 'main.tex' }
    let editor!: EditorManager
    let currentDocument!: ReturnType<
      typeof useEditorOpenDocContext
    >['currentDocument']

    function CaptureEditor() {
      editor = useEditorManagerContext()
      currentDocument = useEditorOpenDocContext().currentDocument
      return null
    }

    const view = render(
      <EditorProviders
        socket={socket}
        providers={{
          EditorOpenDocProvider: makeEditorOpenDocProvider({
            currentDocumentId: null,
            openDocName: null,
            currentDocument: null,
          }),
        }}
      >
        <CaptureEditor />
      </EditorProviders>
    )

    try {
      await act(async () => {
        void editor.openDoc(doc)
        const reopened = editor.openDoc(doc, { forceReopen: true })
        const joins = emit.getCalls().filter(call => call.args[0] === 'joinDoc')
        expect(joins).to.have.length(1)
        const reply = joins[0].args.at(-1) as (...args: any[]) => void
        reply(null, ['hello'], 0, [], {}, 'sharejs-text-ot', {
          canSkipLeaveDoc: true,
        })
        await reopened
      })

      expect(editor.openDocs.has(doc._id)).to.equal(true)
      act(() => {
        socket.emitToClient('otUpdateApplied', {
          doc: doc._id,
          v: 0,
          op: [{ p: 5, i: '!' }],
          meta: { source: 'other' },
        })
      })
      expect(currentDocument?.getSnapshot()).to.equal('hello!')
    } finally {
      view.unmount()
    }
  })
})

describe('Jumping when opening a document', function () {
  beforeEach(function () {
    resetMeta()
    window.metaAttributesCache.set('ol-preventCompileOnLoad', true)
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...getMeta('ol-ExposedSettings'),
      validRootDocExtensions: ['tex'],
    })
  })

  afterEach(function () {
    resetMeta()
  })

  it('jumps to a line only when the new document has its scroll position back', async function () {
    const socket = new SocketIOMock() as SocketIOMock & Socket
    Object.defineProperty(socket.socket, 'connected', { value: true })
    const emit = sinon.spy(socket, 'emit')
    const bibDoc = { _id: 'bib-doc', name: 'sample.bib' }
    const jumps: Array<Record<string, unknown>> = []
    const onGotoLine: EventListener = event => {
      jumps.push((event as CustomEvent<Record<string, unknown>>).detail)
    }
    window.addEventListener('editor:gotoLine', onGotoLine)
    let editor!: EditorManager

    function CaptureEditor() {
      editor = useEditorManagerContext()
      return null
    }

    const view = render(
      <EditorProviders
        socket={socket}
        providers={{
          EditorOpenDocProvider: makeEditorOpenDocProvider({
            currentDocumentId: null,
            openDocName: null,
            currentDocument: null,
          }),
        }}
      >
        <CaptureEditor />
      </EditorProviders>
    )

    try {
      await act(async () => {
        const opening = editor.openDoc(bibDoc, {
          gotoLine: 2,
          gotoColumn: 6,
          selectText: 'hindi2024',
        })
        const joins = emit.getCalls().filter(call => call.args[0] === 'joinDoc')
        const reply = joins[0].args.at(-1) as (...args: any[]) => void
        const encode = (line: string) => unescape(encodeURIComponent(line))
        reply(
          null,
          [
            encode('% हिंदी ०१२३'),
            encode('@misc{hindi2024, title={परिचय}, year={2024}}'),
          ],
          0,
          [],
          {},
          'sharejs-text-ot',
          { canSkipLeaveDoc: true }
        )
        await opening
      })

      // The document that is being left restores its own position
      window.dispatchEvent(
        new CustomEvent('editor:scroll-position-restored', {
          detail: { docId: 'main-doc' },
        })
      )
      expect(jumps).to.deep.equal([])

      window.dispatchEvent(
        new CustomEvent('editor:scroll-position-restored', {
          detail: { docId: 'bib-doc' },
        })
      )
      expect(jumps).to.deep.equal([
        { gotoLine: 2, gotoColumn: 6, selectText: 'hindi2024' },
      ])
    } finally {
      window.removeEventListener('editor:gotoLine', onGotoLine)
      view.unmount()
    }
  })

  it('jumps to an offset only in its own document, and not after another one was opened', async function () {
    const socket = new SocketIOMock() as SocketIOMock & Socket
    Object.defineProperty(socket.socket, 'connected', { value: true })
    const emit = sinon.spy(socket, 'emit')
    const docB = { _id: 'doc-b', name: 'b.tex' }
    const docC = { _id: 'doc-c', name: 'c.tex' }
    const offsets: number[] = []
    const onGotoOffset: EventListener = event => {
      offsets.push(
        (event as CustomEvent<{ gotoOffset: number }>).detail.gotoOffset
      )
    }
    window.addEventListener('editor:gotoOffset', onGotoOffset)
    let editor!: EditorManager

    function CaptureEditor() {
      editor = useEditorManagerContext()
      return null
    }

    const view = render(
      <EditorProviders
        socket={socket}
        providers={{
          EditorOpenDocProvider: makeEditorOpenDocProvider({
            currentDocumentId: null,
            openDocName: null,
            currentDocument: null,
          }),
        }}
      >
        <CaptureEditor />
      </EditorProviders>
    )

    try {
      await act(async () => {
        const opening = editor.openDoc(docB, { gotoOffset: 10 })
        const joins = emit.getCalls().filter(call => call.args[0] === 'joinDoc')
        const reply = joins[0].args.at(-1) as (...args: any[]) => void
        reply(null, ['hello'], 0, [], {}, 'sharejs-text-ot', {
          canSkipLeaveDoc: true,
        })
        await opening
      })

      window.dispatchEvent(
        new CustomEvent('editor:scroll-position-restored', {
          detail: { docId: 'doc-a' },
        })
      )
      expect(offsets).to.deep.equal([])

      await act(async () => {
        const opening = editor.openDoc(docC)
        await waitFor(() => {
          const joins = emit
            .getCalls()
            .filter(call => call.args[0] === 'joinDoc')
          expect(joins).to.have.length(2)
        })
        const joins = emit.getCalls().filter(call => call.args[0] === 'joinDoc')
        const reply = joins[1].args.at(-1) as (...args: any[]) => void
        reply(null, ['world'], 0, [], {}, 'sharejs-text-ot', {
          canSkipLeaveDoc: true,
        })
        await opening
      })

      // A late event of docB must not move the cursor of docC
      window.dispatchEvent(
        new CustomEvent('editor:scroll-position-restored', {
          detail: { docId: 'doc-b' },
        })
      )
      expect(offsets).to.deep.equal([])
    } finally {
      window.removeEventListener('editor:gotoOffset', onGotoOffset)
      view.unmount()
    }
  })
})
