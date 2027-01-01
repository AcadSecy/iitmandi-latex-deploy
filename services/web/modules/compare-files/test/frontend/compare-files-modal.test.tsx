import { expect } from 'chai'
import sinon from 'sinon'
import fetchMock from 'fetch-mock'
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { renderWithEditorContext } from '../../../../test/frontend/helpers/render-with-context'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import { ProjectSnapshot } from '@/infrastructure/project-snapshot'
import { useCommandRegistry } from '@/features/ide-react/context/command-registry-context'
import { Folder } from '@ol-types/folder'
import CompareFilesModal from '../../frontend/js/components/compare-files-modal'
import CompareFilesController from '../../frontend/js/components/compare-files-controller'
import { suggestPair, textPaths } from '../../frontend/js/texts'

const doc = (text: string) =>
  `\\documentclass{article}\n\\begin{document}\n${text}\n\\end{document}\n`
const lines = Array.from({ length: 30 }, (_, i) => `Line ${i}`).join('\n')

describe('<CompareFilesModal/>', function () {
  let sources: Map<string, string>

  beforeEach(function () {
    resetMeta()
    window.metaAttributesCache.set('ol-ExposedSettings', {
      validRootDocExtensions: ['tex'],
    } as any)
    sources = new Map([
      ['main.tex', doc(`The rain in Kamand.\n${lines}\nNew end.`)],
      ['main-old.tex', doc(`The rain in Mandi.\n${lines}`)],
      ['notes.txt', 'The rain\nin Kamand.'],
    ])
    sinon.stub(ProjectSnapshot.prototype, 'refresh').resolves()
    sinon
      .stub(ProjectSnapshot.prototype, 'getDocPaths')
      .callsFake(() => [...sources.keys()])
    sinon
      .stub(ProjectSnapshot.prototype, 'getDocContents')
      .callsFake(path => sources.get(path) ?? null)
    sinon
      .stub(ProjectSnapshot.prototype, 'getBinaryFilePathsWithHash')
      .returns([])
  })
  afterEach(function () {
    cleanup()
    fetchMock.removeRoutes().clearHistory()
    sinon.restore()
  })

  const show = (props = {}) => {
    const onClose = sinon.stub()
    renderWithEditorContext(<CompareFilesModal onClose={onClose} />, {
      rootFolder: [
        {
          _id: 'root-folder-id',
          name: 'rootFolder',
          docs: [...sources.keys()].map(name => ({ _id: `id-${name}`, name })),
          folders: [],
          fileRefs: [],
        } as unknown as Folder,
      ],
      ...props,
    } as any)
    return onClose
  }
  const side = (name: string) =>
    screen.getByLabelText(name) as HTMLSelectElement
  const pick = async (name: string, value: string) => {
    await waitFor(() => within(side(name)).getByText('main.tex'))
    fireEvent.change(side(name), { target: { value } })
  }
  const both = async (before: string, after: string) => {
    await pick('Old version', before)
    await pick('New version', after)
    await waitFor(() => {
      expect(side('Old version').value).to.equal(before)
      expect(side('New version').value).to.equal(after)
    })
  }

  it('shows two files of the project, with the changed words', async function () {
    show()
    await screen.findByText(/^Choose an old and a new version above/)
    await both('main-old.tex', 'main.tex')
    await screen.findByText('Places with changes: 2')
    const view = screen.getByTestId('compare-files-view')
    expect(
      [...view.querySelectorAll('mark')].map(mark => mark.textContent)
    ).to.deep.equal(['Mandi', 'Kamand'])
    screen.getByText('1 added')
    screen.getByText('1 changed')
    // equal lines are folded until they are wanted
    expect(screen.queryByText('Line 15')).to.equal(null)
    fireEvent.click(screen.getByRole('button', { name: /^Show \d+ equal/ }))
    expect(screen.getAllByText('Line 15')).to.have.length(2)
  })

  it('goes from change to change', async function () {
    show()
    await both('main-old.tex', 'main.tex')
    fireEvent.click(await screen.findByRole('button', { name: 'Next change' }))
    screen.getByText('Change 1 of 2')
    fireEvent.keyDown(screen.getByTestId('compare-files-view'), {
      key: 'ArrowDown',
      altKey: true,
    })
    screen.getByText('Change 2 of 2')
    fireEvent.click(screen.getByRole('button', { name: 'Next change' }))
    screen.getByText('Change 1 of 2')
    fireEvent.click(screen.getByRole('button', { name: 'Previous change' }))
    screen.getByText('Change 2 of 2')
  })

  it('closes when a line is opened in the editor', async function () {
    const onClose = show()
    await both('main-old.tex', 'main.tex')
    fireEvent.click(
      (await screen.findAllByRole('button', { name: /^Open line 3 / }))[1]
    )
    expect(onClose).to.have.been.calledOnce
  })

  it('compares with a pasted text, by sentence', async function () {
    show()
    await pick('Old version', 'notes.txt')
    await pick('New version', '/pasted')
    fireEvent.change(await screen.findByLabelText('Pasted text'), {
      target: { value: 'The rain in Kamand.' },
    })
    await screen.findByText('Places with changes: 1')
    fireEvent.click(screen.getByRole('radio', { name: 'Sentence by sentence' }))
    await screen.findByText(/^Both texts have the same sentences/)
    fireEvent.click(screen.getByRole('button', { name: 'Change sides' }))
    expect(side('New version').value).to.equal('notes.txt')
  })

  it('compares with a file from the computer', async function () {
    show()
    await pick('New version', 'notes.txt')
    fireEvent.change(screen.getByTestId('compare-files-before-file'), {
      target: { files: [new window.File(['a\0b'], 'x.pdf')] },
    })
    await screen.findByText(/^One of these files is not a text file/)
    fireEvent.change(screen.getByTestId('compare-files-before-file'), {
      target: {
        files: [new window.File(['The rain\nin Kamand.'], 'mine.txt')],
      },
    })
    await screen.findByText('Both texts are exactly the same.')
    within(side('Old version')).getByText('mine.txt')
  })

  it('makes a file with the changes marked', async function () {
    fetchMock.post('glob:*/project/*/upload?*', {
      success: true,
      entity_id: 'new-id',
      entity_type: 'doc',
    })
    fetchMock.post('glob:*/project/*/doc/new-id/rename', 204)
    show()
    await both('main-old.tex', 'main.tex')
    fireEvent.click(
      await screen.findByRole('button', { name: 'Show the changes in a PDF' })
    )
    fireEvent.click(
      await screen.findByRole('button', { name: 'Make main-changes.tex' })
    )
    await screen.findByRole('heading', { name: 'main-changes.tex is ready' })
    const [{ options }] = fetchMock.callHistory.calls(/\/upload/)
    const name = atob(String((options.body as FormData).get('name')))
    expect(name).to.match(/^main-changes-[a-z0-9]{10,}\.tex$/)
  })

  it('only marks main files', async function () {
    show()
    await both('main.tex', 'notes.txt')
    fireEvent.click(
      await screen.findByRole('button', { name: 'Show the changes in a PDF' })
    )
    await screen.findByText(/^This works when both versions are main files/)
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    await screen.findByTestId('compare-files-view')
  })

  it('adds no file for those who only read', async function () {
    show({ permissionsLevel: 'readOnly' })
    await both('main-old.tex', 'main.tex')
    await screen.findByText('Places with changes: 2')
    expect(
      screen.queryByRole('button', { name: 'Show the changes in a PDF' })
    ).to.equal(null)
  })
})

describe('compare files: the files', function () {
  it('finds another version of the open file', function () {
    const paths = [
      'main.tex',
      'main-old.tex',
      'ch/intro_v1.tex',
      'ch/intro.tex',
    ]
    expect(suggestPair(paths, 'main.tex')).to.deep.equal({
      before: 'main-old.tex',
      after: 'main.tex',
    })
    expect(suggestPair(paths, 'ch/intro_v1.tex')).to.deep.equal({
      before: 'ch/intro_v1.tex',
      after: 'ch/intro.tex',
    })
    expect(suggestPair(['a.tex', 'a.bib'], 'a.tex')).to.deep.equal({
      before: null,
      after: 'a.tex',
    })
    expect(suggestPair(paths, null).after).to.equal(null)
  })

  it('offers text files only', function () {
    expect(
      textPaths({
        getDocPaths: () => ['b10.tex', 'b9.tex'],
        getBinaryFilePathsWithHash: () => [
          { path: 'a.png', hash: '', size: 1 },
          { path: 'refs.bib', hash: '', size: 1 },
          { path: 'big.csv', hash: '', size: 1e9 },
        ],
      } as any)
    ).to.deep.equal(['b9.tex', 'b10.tex', 'refs.bib'])
  })
})

function OpenButton() {
  const command = useCommandRegistry().registry.get('compare-files')
  return command ? <button>there</button> : null
}

describe('<CompareFilesController/>', function () {
  beforeEach(function () {
    resetMeta()
  })
  afterEach(function () {
    cleanup()
    resetMeta()
  })
  const show = (props = {}) =>
    renderWithEditorContext(
      <>
        <CompareFilesController />
        <OpenButton />
      </>,
      props as any
    )
  const isThere = () => screen.queryByRole('button', { name: 'there' }) !== null

  it('is there for readers too, and not for visitors of a link', async function () {
    show({ permissionsLevel: 'readOnly' })
    await screen.findByRole('button', { name: 'there' })
    cleanup()
    show({ isRestrictedTokenMember: true })
    expect(isThere()).to.equal(false)
  })

  it('is not there when the server leaves it out', function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      editorToolsOff: ['compare-files'],
    } as any)
    show()
    expect(isThere()).to.equal(false)
  })
})
