import { act, render } from '@testing-library/react'
import { expect } from 'chai'
import sinon from 'sinon'
import {
  FileTreeSelectableProvider,
  useFileTreeSelectable,
} from '@/features/file-tree/contexts/file-tree-selectable'
import { useFileTreeSocketListener } from '@/features/file-tree/hooks/file-tree-socket-listener'
import { SocketIOMock } from '@/ide/connection/SocketIoShim'
import { EditorProviders } from '../../../helpers/editor-providers'

const RESTORE = { kind: 'file-restore' }
const restoredDoc = { _id: 'notes-restored', name: 'notes.tex' }

function setup(selected: string) {
  const socket = new SocketIOMock()
  const onSelect = sinon.stub()
  let select: (id: string) => void
  function Listener() {
    useFileTreeSocketListener(() => {})
    ;({ select } = useFileTreeSelectable())
    return null
  }
  render(
    <EditorProviders
      socket={socket as any}
      rootFolder={[
        {
          _id: 'root',
          name: 'rootFolder',
          docs: [
            { _id: 'main', name: 'main.tex' },
            { _id: 'notes', name: 'notes.tex' },
          ],
          fileRefs: [],
          folders: [],
        },
      ]}
    >
      <FileTreeSelectableProvider onSelect={onSelect}>
        <Listener />
      </FileTreeSelectableProvider>
    </EditorProviders>
  )
  act(() => select(selected))
  const restore = () => {
    act(() =>
      socket.emitToClient(
        'removeEntity',
        'notes',
        RESTORE,
        'other',
        restoredDoc
      )
    )
    act(() => socket.emitToClient('reciveNewDoc', 'root', restoredDoc, RESTORE))
  }
  const lastSelected = () =>
    onSelect.lastCall.args[0].map(
      ({ entity }: { entity: { _id: string } }) => entity._id
    )
  return { socket, restore, lastSelected }
}

describe('useFileTreeSocketListener', function () {
  it('selects the restored document when the old one was selected', function () {
    const { restore, lastSelected } = setup('notes')
    restore()
    expect(lastSelected()).to.deep.equal(['notes-restored'])
  })

  it('leaves the selection alone when another file was selected', function () {
    const { restore, lastSelected } = setup('main')
    restore()
    expect(lastSelected()).to.deep.equal(['main'])
  })

  it('does not select a new document that somebody adds', function () {
    const { socket, lastSelected } = setup('main')
    act(() =>
      socket.emitToClient('reciveNewDoc', 'root', { _id: 'x', name: 'x.tex' })
    )
    expect(lastSelected()).to.deep.equal(['main'])
  })
})
