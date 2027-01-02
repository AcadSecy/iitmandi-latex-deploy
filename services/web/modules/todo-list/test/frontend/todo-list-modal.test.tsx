import { expect } from 'chai'
import sinon from 'sinon'
import { EditorView } from '@codemirror/view'
import { undo } from '@codemirror/commands'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import { useCommandRegistry } from '@/features/ide-react/context/command-registry-context'
import { renderWithEditorContext } from '../../../../test/frontend/helpers/render-with-context'
import { ProjectSnapshot } from '@/infrastructure/project-snapshot'
import TodoListModal from '../../frontend/js/components/todo-list-modal'
import TodoListController from '../../frontend/js/components/todo-list-controller'
import { editorWith, renderInProject } from './project'

const MAIN =
  '\\documentclass{article}\n\\begin{document}\n\\section{Start}\n% TODO Asha: add units\nText. % FIXME wrong\n\\input{chapter}\n\\end{document}\n'
const CHAPTER =
  '\\section{Methods}\n\\todo{Ravi: draw the rig}\n\\hl{weak} words\n'

describe('<TodoListModal/>', function () {
  let view: EditorView
  let openPlace: sinon.SinonStub

  beforeEach(function () {
    resetMeta()
    openPlace = sinon.stub()
    view = editorWith(MAIN, MAIN.indexOf('Text.'))
  })
  afterEach(function () {
    cleanup()
    view.destroy()
    sinon.restore()
  })

  const show = (
    { open = true, ...options }: { open?: boolean } & object = {},
    files: Record<string, string> = { 'main.tex': MAIN, 'chapter.tex': CHAPTER }
  ) =>
    renderInProject(
      <TodoListModal
        projectName="Thesis"
        load={async () => ({
          files: new Map(Object.entries(files)),
          root: 'main.tex',
        })}
        openPlace={openPlace}
        onClose={sinon.stub()}
      />,
      { view: open ? view : null },
      options
    )
  const text = () => view.state.doc.toString()

  it('lists the notes in order and leads to the place', async function () {
    show()
    await screen.findByText('3 things to do')
    screen.getByRole('heading', { name: 'Start (main.tex)' })
    screen.getByRole('heading', { name: 'Methods (chapter.tex)' })
    fireEvent.click(screen.getByTitle('Open chapter.tex at line 2'))
    expect(openPlace).to.have.been.calledOnce
    expect(openPlace.firstCall.args[0]).to.include({
      path: 'chapter.tex',
      line: 2,
    })
  })

  it('deletes a note after showing it, with one Undo', async function () {
    show()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Tick as done: add units' })
    )
    screen.getByText('% TODO Asha: add units')
    expect(text()).to.equal(MAIN)
    fireEvent.click(screen.getByRole('button', { name: /^Done, delete/ }))
    await screen.findByText('Done: add units')
    expect(text()).to.equal(MAIN.replace('% TODO Asha: add units\n', ''))
    await screen.findByText('2 things to do')
    screen.getByText('1 done just now')
    undo(view)
    expect(text()).to.equal(MAIN)
  })

  it('keeps a note that was changed in the meantime', async function () {
    show()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Tick as done: add units' })
    )
    view.dispatch({
      changes: { from: MAIN.indexOf('add units'), insert: 'also ' },
    })
    const now = text()
    fireEvent.click(screen.getByRole('button', { name: /^Done, delete/ }))
    await screen.findByText(/^main\.tex has changed in the meantime/)
    expect(text()).to.equal(now)
  })

  it('finds the note when lines came above it, and takes it back', async function () {
    show()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Tick as done: wrong' })
    )
    view.dispatch({ changes: { from: 0, insert: '% first\n' } })
    const now = text()
    fireEvent.click(screen.getByRole('button', { name: /^Done, delete/ }))
    await screen.findByText('Done: wrong')
    expect(text()).to.equal(now.replace(' % FIXME wrong', ''))
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await screen.findByText('The change was taken back.')
    expect(text()).to.equal(now)
  })

  it('opens the place of a note in another file', async function () {
    show()
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Open chapter.tex to tick this as done: draw the rig',
      })
    )
    expect(openPlace.firstCall.args[0].path).to.equal('chapter.tex')
  })

  it('adds a note above the line of the cursor', async function () {
    show()
    fireEvent.change(await screen.findByLabelText('What is left to do?'), {
      target: { value: 'check 50%' },
    })
    fireEvent.change(screen.getByLabelText('Who (optional)'), {
      target: { value: 'Ravi' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    await screen.findByText('Your note is in main.tex.')
    expect(text()).to.equal(
      MAIN.replace('Text.', '% TODO Ravi: check 50%\nText.')
    )
    await screen.findByText('check 50%')
  })

  it('filters by word and by person', async function () {
    show()
    const search = await screen.findByLabelText(/^Kind of note/)
    expect(search).to.exist
    fireEvent.click(screen.getByRole('button', { name: 'Ravi 1' }))
    expect(screen.queryByText('add units')).to.equal(null)
    screen.getByText('draw the rig')
    fireEvent.click(screen.getByRole('button', { name: 'Everyone' }))
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Also show 1 highlighted place' })
    )
    screen.getByText('4 things to do')
    fireEvent.change(
      screen.getByLabelText('Find a word, a person or a chapter'),
      { target: { value: 'fixme' } }
    )
    screen.getByText('wrong')
    expect(screen.queryByText('weak')).to.equal(null)
  })

  it('copies the list as text', async function () {
    const writeText = sinon.stub().resolves()
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })
    show()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Copy the list' })
    )
    await screen.findByText('Copied 3 notes.')
    expect(writeText.firstCall.args[0]).to.equal(
      'To do in Thesis (3)\n\nStart (main.tex)\n[ ] TODO Asha: add units (line 4)\n[ ] FIXME: wrong (line 5)\n\nMethods (chapter.tex)\n[ ] TODO Ravi: draw the rig (line 2)\n'
    )
  })

  it('changes nothing for a reader, or without an open file', async function () {
    show({ open: false })
    await screen.findByText(/^To add a note or tick one as done/)
    expect(screen.queryByRole('button', { name: /^Tick/ })).to.equal(null)
    screen.getByTitle('Open main.tex at line 4')
  })

  it('says what to do when there is nothing', async function () {
    show({}, { 'main.tex': '\\documentclass{article}\\begin{document}x' })
    await screen.findByRole('heading', { name: 'No notes to yourself' })
  })
})

function OpenButton() {
  const command = useCommandRegistry().registry.get('todo-list')
  return command ? (
    <button onClick={() => command.handler?.({ location: 'menu-bar' })}>
      open
    </button>
  ) : null
}

describe('<TodoListController/>', function () {
  beforeEach(function () {
    resetMeta()
    window.metaAttributesCache.set('ol-ExposedSettings', {
      validRootDocExtensions: ['tex'],
    } as any)
  })
  afterEach(function () {
    cleanup()
    resetMeta()
    sinon.restore()
  })
  const show = (options = {}) =>
    renderWithEditorContext(
      <>
        <TodoListController />
        <OpenButton />
      </>,
      {
        rootFolder: [
          {
            _id: 'root-folder-id',
            name: 'rootFolder',
            docs: [{ _id: 'main-id', name: 'main.tex' }],
            folders: [],
            fileRefs: [],
          },
        ],
        ...options,
      } as any
    )

  it('reads the project only when it is opened, and leads back', async function () {
    const refresh = sinon.stub(ProjectSnapshot.prototype, 'refresh').resolves()
    sinon.stub(ProjectSnapshot.prototype, 'getDocPaths').returns(['main.tex'])
    sinon.stub(ProjectSnapshot.prototype, 'getDocContents').returns(MAIN)
    sinon
      .stub(ProjectSnapshot.prototype, 'getBinaryFilePathsWithHash')
      .returns([])
    show()
    expect(refresh).not.to.have.been.called
    fireEvent.click(screen.getByRole('button', { name: 'open' }))
    fireEvent.click(await screen.findByTitle('Open main.tex at line 4'))
    await waitFor(() => expect(screen.queryByRole('dialog')).to.equal(null))
    fireEvent.click(
      screen.getByRole('button', { name: 'Back to the to do list' })
    )
    await screen.findByRole('dialog')
  })

  it('is there for readers, and not for visitors with a link', function () {
    show({ permissionsLevel: 'readOnly' })
    screen.getByRole('button', { name: 'open' })
    cleanup()
    show({ isRestrictedTokenMember: true })
    expect(screen.queryByRole('button', { name: 'open' })).to.equal(null)
  })

  it('is not there when the server leaves it out', function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      editorToolsOff: ['todo-list'],
    } as any)
    show()
    expect(screen.queryByRole('button', { name: 'open' })).to.equal(null)
  })
})
