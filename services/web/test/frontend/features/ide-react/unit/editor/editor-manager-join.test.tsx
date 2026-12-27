import { act, render } from '@testing-library/react'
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
    let currentDocument!: ReturnType<typeof useEditorOpenDocContext>['currentDocument']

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
        const joins = emit
          .getCalls()
          .filter(call => call.args[0] === 'joinDoc')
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
