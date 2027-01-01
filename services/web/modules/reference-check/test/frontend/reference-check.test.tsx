import { expect } from 'chai'
import sinon from 'sinon'
import { FC, PropsWithChildren } from 'react'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { history, undo } from '@codemirror/commands'
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { renderWithEditorContext } from '../../../../test/frontend/helpers/render-with-context'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import { EditorViewContext } from '@/features/ide-react/context/editor-view-context'
import { EditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { ProjectSnapshot } from '@/infrastructure/project-snapshot'
import { useCommandRegistry } from '@/features/ide-react/context/command-registry-context'
import ReferenceCheckModal from '../../frontend/js/components/reference-check-modal'
import ReferenceCheckController from '../../frontend/js/components/reference-check-controller'
import { files, REFS } from './samples'

const rootFolder = [
  {
    _id: 'root-folder-id',
    name: 'rootFolder',
    docs: [
      { _id: 'main-id', name: 'main.tex' },
      { _id: 'refs-id', name: 'refs.bib' },
    ],
    folders: [],
    fileRefs: [{ _id: 'old-id', name: 'old.bib' }],
  },
]

describe('<ReferenceCheckModal/>', function () {
  let view: EditorView
  let openPlace: sinon.SinonStub

  beforeEach(function () {
    resetMeta()
    openPlace = sinon.stub()
    view = new EditorView({
      state: EditorState.create({ doc: REFS, extensions: [history()] }),
    })
  })
  afterEach(function () {
    cleanup()
    view.destroy()
    sinon.restore()
  })

  const show = (props = {}, sources = files()) => {
    const View: FC<PropsWithChildren> = ({ children }) => (
      <EditorViewContext.Provider value={{ view, setView: () => {} }}>
        {children}
      </EditorViewContext.Provider>
    )
    const OpenDoc: FC<PropsWithChildren> = ({ children }) => (
      <EditorOpenDocContext.Provider
        value={
          {
            currentDocumentId: 'refs-id',
            openDocName: 'refs.bib',
            currentDocument: {
              doc_id: 'refs-id',
              getSnapshot: () => view.state.doc.toString(),
            },
            setCurrentDocumentId: () => {},
            setOpenDocName: () => {},
            setCurrentDocument: () => {},
          } as any
        }
      >
        {children}
      </EditorOpenDocContext.Provider>
    )
    return renderWithEditorContext(
      <View>
        <OpenDoc>
          <ReferenceCheckModal
            load={async () => ({ files: sources, root: 'main.tex' })}
            openPlace={openPlace}
            remembered={{ tab: 'check', search: '', filter: '' }}
            onClose={sinon.stub()}
          />
        </OpenDoc>
      </View>,
      { rootFolder, ...props } as any
    )
  }

  it('shows what is wrong and leads to the place', async function () {
    show()
    await screen.findByRole('heading', { name: '13 things to look at' })
    screen.getByText('Did you mean rao2020?')
    screen.getByText('It is in old.bib, which the document does not load.')
    screen.getByText('@artcle should probably be @article.')
    fireEvent.click(screen.getByTitle('Open main.tex at line 13'))
    expect(openPlace).to.have.been.calledWith({ path: 'main.tex', line: 13 })
  })

  it('corrects one value in the file, with one Undo', async function () {
    show()
    const row = (
      await screen.findByText('Landslides in the {Himalaya} using {GPS} data')
    ).closest('li')!
    fireEvent.click(
      within(row).getByRole('button', { name: 'Correct iyer2019' })
    )
    await screen.findByText(/^Corrected in refs\.bib\./)
    expect(view.state.doc.toString()).to.equal(
      REFS.replace(
        'LANDSLIDES IN THE HIMALAYA USING GPS DATA',
        'Landslides in the {Himalaya} using {GPS} data'
      )
    )
    expect(screen.queryByText('Titles in capitals')).to.equal(null)
    undo(view)
    expect(view.state.doc.toString()).to.equal(REFS)
  })

  it('takes a correction back, but never what was typed since', async function () {
    show()
    const correct = async () =>
      fireEvent.click(
        (await screen.findAllByRole('button', { name: 'Correct iyer2019' })).at(
          -1
        )!
      )
    await correct()
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    await screen.findByText('The change was taken back.')
    expect(view.state.doc.toString()).to.equal(REFS)
    await correct()
    await screen.findByRole('button', { name: 'Undo' })
    view.dispatch({ changes: { from: 0, insert: '% typed\n' } })
    const now = view.state.doc.toString()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await screen.findByText(/^refs\.bib has changed in the meantime/)
    expect(view.state.doc.toString()).to.equal(now)
  })

  it('corrects a whole group at once', async function () {
    show()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Correct all 2' })
    )
    await screen.findByText(/^2 places corrected in refs\.bib\./)
    expect(view.state.doc.toString()).to.include(
      '{DNA} in the Slopes of {Kullu}'
    )
    undo(view)
    expect(view.state.doc.toString()).to.equal(REFS)
  })

  it('writes nothing when the entry has changed meanwhile', async function () {
    show()
    const [button] = await screen.findAllByRole('button', {
      name: 'Correct again',
    })
    const from = REFS.indexOf('pp. 12--15')
    view.dispatch({ changes: { from, to: from + 10, insert: '77--79' } })
    const now = view.state.doc.toString()
    fireEvent.click(button)
    await screen.findByText(/^refs\.bib has changed in the meantime/)
    expect(view.state.doc.toString()).to.equal(now)
  })

  it('shows every sentence that cites a source', async function () {
    show()
    fireEvent.click(
      await screen.findByRole('tab', { name: 'Where each is cited' })
    )
    fireEvent.change(
      await screen.findByLabelText('Search by name, title or key'),
      {
        target: { value: 'rainfall kullu rao2020' },
      }
    )
    await waitFor(() => screen.getByText('1 source.'))
    fireEvent.click(screen.getByText('Cited in 2 places'))
    fireEvent.click(screen.getByText(/The DNA was clear/))
    expect(openPlace).to.have.been.calledWith({
      path: 'chapters/two.tex',
      line: 1,
    })
  })

  it('adds a source to the chosen file', async function () {
    show()
    fireEvent.click(await screen.findByRole('tab', { name: 'Add sources' }))
    fireEvent.change(
      await screen.findByLabelText('Paste the text, or drop the file here'),
      {
        target: {
          value:
            '@article{rao2020, title={Snow of Spiti}, author={Rao, A}, year={2022}}\n@misc{x, title={Found here now}, doi={10.1000/abc.1}}',
        },
      }
    )
    screen.getByText('You have this work already, as rao2020.')
    const keys = screen.getAllByLabelText('Key') as HTMLInputElement[]
    expect(keys.map(({ value }) => value)).to.deep.equal(['rao2020b', 'x'])
    fireEvent.change(keys[0], { target: { value: 'negi2018' } })
    screen.getByText('This key is taken.')
    const add = () =>
      screen.getByRole('button', {
        name: 'Add 1 source to refs.bib',
      }) as HTMLButtonElement
    expect(add().disabled).to.equal(true)
    fireEvent.change(keys[0], { target: { value: 'rao2022' } })
    fireEvent.click(add())
    await screen.findByText(/^Added\. Cite it with \\cite{rao2022}/)
    const text = view.state.doc.toString()
    expect(text.startsWith(REFS)).to.equal(true)
    expect(text.slice(REFS.length)).to.equal(
      '\n@article{rao2022,\n  title = {Snow of {Spiti}},\n  author = {Rao, A},\n  year = {2022}\n}\n'
    )
    undo(view)
    expect(view.state.doc.toString()).to.equal(REFS)
  })

  it('only looks when one may not write', async function () {
    show({ permissionsLevel: 'readOnly' })
    await screen.findByRole('heading', { name: '13 things to look at' })
    expect(screen.queryByRole('button', { name: /^Correct/ })).to.equal(null)
    expect(screen.queryByRole('tab', { name: 'Add sources' })).to.equal(null)
  })

  it('says when there is nothing to check', async function () {
    show(
      {},
      new Map([
        [
          'main.tex',
          '\\documentclass{article}\\begin{document}\\end{document}',
        ],
      ])
    )
    await screen.findByRole('heading', { name: 'There are no references yet' })
  })
})

function OpenButton() {
  const command = useCommandRegistry().registry.get('reference-check')
  return command ? (
    <button onClick={() => command.handler?.({ location: 'menu-bar' })}>
      open
    </button>
  ) : null
}

describe('<ReferenceCheckController/>', function () {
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
  const show = (props = {}) =>
    renderWithEditorContext(
      <>
        <ReferenceCheckController />
        <OpenButton />
      </>,
      { rootFolder, ...props } as any
    )

  it('reads the project only when it is opened, and leads back', async function () {
    const refresh = sinon.stub(ProjectSnapshot.prototype, 'refresh').resolves()
    sinon.stub(ProjectSnapshot.prototype, 'getDocPaths').returns(['refs.bib'])
    sinon.stub(ProjectSnapshot.prototype, 'getDocContents').returns('@misc{a}')
    sinon
      .stub(ProjectSnapshot.prototype, 'getBinaryFilePathsWithHash')
      .returns([])
    show()
    expect(refresh).not.to.have.been.called
    fireEvent.click(screen.getByRole('button', { name: 'open' }))
    fireEvent.click((await screen.findAllByTitle('Open refs.bib at line 1'))[0])
    await waitFor(() => expect(screen.queryByRole('dialog')).to.equal(null))
    fireEvent.click(
      screen.getByRole('button', { name: 'Back to the references' })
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
      editorToolsOff: ['reference-check'],
    } as any)
    show()
    expect(screen.queryByRole('button', { name: 'open' })).to.equal(null)
  })
})
