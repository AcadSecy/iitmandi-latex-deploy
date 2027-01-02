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
import NotebookImportModal from '../../frontend/js/components/notebook-import-modal'
import NotebookImportController from '../../frontend/js/components/notebook-import-controller'
import {
  AddError,
  addNotebook,
  freeFolderName,
  Progress,
} from '../../frontend/js/add-notebook'
import { ReadyPicture } from '../../frontend/js/pictures'
import { code, notebook, REPORT } from './samples'

const ROOT = '5e74f1a7ce17ae0041dfd056'
const UPLOAD = 'glob:*/project/*/upload?*'
const FOLDER = 'glob:*/project/*/folder'
const DELETE = 'glob:*/project/*/folder/new-folder'
const RENAME = 'glob:*/project/*/doc/new-doc/rename'
const ADDED = { success: true, entity_id: 'new-doc', entity_type: 'doc' }
const MAIN =
  '\\documentclass{report}\n\\begin{document}\nText.\n\\end{document}\n'

const folder = (docs: string[], folders: string[] = []) =>
  ({
    _id: 'root-folder-id',
    name: 'rootFolder',
    docs: docs.map(name => ({
      _id: name === 'main.tex' ? ROOT : `id-${name}`,
      name,
    })),
    folders: folders.map(name => ({
      _id: `id-${name}`,
      name,
      docs: [],
      folders: [],
      fileRefs: [],
    })),
    fileRefs: [],
  }) as unknown as Folder

const names = () =>
  fetchMock.callHistory
    .calls(/\/upload/)
    // names are sent in base64
    .map(({ options }) => atob(String((options.body as FormData).get('name'))))

describe('<NotebookImportModal/>', function () {
  let sources: Map<string, string>
  const { createObjectURL, revokeObjectURL } = URL

  beforeEach(function () {
    resetMeta()
    URL.createObjectURL = () => 'blob:picture'
    URL.revokeObjectURL = () => {}
    sources = new Map([['main.tex', MAIN]])
    sinon.stub(ProjectSnapshot.prototype, 'refresh').resolves()
    sinon
      .stub(ProjectSnapshot.prototype, 'getDocPaths')
      .callsFake(() => [...sources.keys()])
    sinon
      .stub(ProjectSnapshot.prototype, 'getDocContents')
      .callsFake(path => sources.get(path) ?? null)
    sinon
      .stub(ProjectSnapshot.prototype, 'getBinaryFilePathsWithHash')
      .returns([{ path: 'data/rain.ipynb', hash: 'x', size: 99 }])
    sinon
      .stub(ProjectSnapshot.prototype, 'getBinaryFileContents')
      .resolves(REPORT)
  })
  afterEach(function () {
    cleanup()
    URL.createObjectURL = createObjectURL
    URL.revokeObjectURL = revokeObjectURL
    fetchMock.removeRoutes().clearHistory()
    sinon.restore()
  })

  const show = (root = folder(['main.tex'])) => {
    const onClose = sinon.stub()
    renderWithEditorContext(<NotebookImportModal onClose={onClose} />, {
      rootFolder: [root],
      rootDocId: ROOT,
    } as any)
    return onClose
  }
  const choose = async (text = REPORT, name = 'Rain.ipynb') => {
    fireEvent.change(await screen.findByTestId('notebook-import-file'), {
      target: { files: [new window.File([text], name)] },
    })
  }
  const latex = async () => {
    fireEvent.click(screen.getByRole('radio', { name: 'LaTeX' }))
    return (await screen.findByTestId('notebook-import-latex')).textContent!
  }

  it('lists the parts, and makes a new file with its pictures', async function () {
    fetchMock.post(FOLDER, { _id: 'new-folder', name: 'Rain-pictures' })
    fetchMock.post(UPLOAD, ADDED).post(RENAME, 204)
    show()
    await choose()
    await screen.findByText('5 of 5 parts, pictures: 1')
    expect(screen.getAllByRole('listitem').length).to.be.at.least(5)
    fireEvent.click(
      screen.getByRole('checkbox', { name: /^Use part 4, code: df.head/ })
    )
    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Rain & snow' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Make Rain.tex' }))
    await screen.findByRole('heading', { name: 'Rain.tex is ready' })
    const [picture, file] = names()
    expect(picture).to.equal('picture-1.png')
    expect(file).to.match(/^Rain-[a-z0-9]{10,}\.tex$/)
    const [inFolder, inRoot] = fetchMock.callHistory
      .calls(/\/upload/)
      .map(({ url }) => url)
    expect(inFolder).to.include('folder_id=new-folder')
    expect(inRoot).to.include('folder_id=root-folder-id')
    const body = fetchMock.callHistory.calls(/\/upload/)[1].options
      .body as unknown as FormData
    const text = await new Promise<string>(resolve => {
      const reader = new window.FileReader()
      reader.onload = () => resolve(reader.result as string)
      reader.readAsText(body.get('qqfile') as File)
    })
    expect(text).to.include('\\title{Rain \\& snow}')
    expect(text).not.to.include('tabular')
  })

  it('shows the LaTeX while things are chosen', async function () {
    show()
    await choose()
    await screen.findByText(/5 of 5 parts/)
    await waitFor(async () =>
      expect(await latex()).to.include('\\title{Rain in Mandi}')
    )
    fireEvent.change(
      screen.getByRole('combobox', { name: 'What to show of the code cells' }),
      { target: { value: 'results' } }
    )
    await waitFor(async () =>
      expect(await latex()).not.to.include('\\begin{lstlisting}')
    )
    fireEvent.click(screen.getByRole('radio', { name: /^Parts for my report/ }))
    await waitFor(async () =>
      expect(await latex()).to.include('\\chapter{Rain in Mandi}')
    )
    fireEvent.click(screen.getByRole('checkbox', { name: 'All parts' }))
    screen.getByText('0 of 5 parts, pictures: 0')
  })

  it('opens a notebook of the project, and gives the line for the report', async function () {
    fetchMock.post(FOLDER, { _id: 'new-folder', name: 'rain-pictures' })
    fetchMock.post(UPLOAD, ADDED).post(RENAME, 204)
    show()
    fireEvent.click(await screen.findByRole('button', { name: /rain.ipynb/ }))
    await screen.findByText(/5 of 5 parts/)
    fireEvent.click(screen.getByRole('radio', { name: /^Parts for my report/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Make rain.tex' }))
    await screen.findByText('\\input{rain}')
    screen.getByText('\\usepackage{graphicx, xcolor, listings, booktabs}')
    screen.getByRole('button', { name: /^Do it for me/ })
  })

  it('can show code that its author has hidden', async function () {
    show()
    await choose(notebook([code('secret = 1', [], { cellView: 'form' })]))
    await screen.findByText(/1 of 1 parts/)
    expect(await latex()).not.to.include('secret')
    fireEvent.click(screen.getByRole('radio', { name: 'Parts' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Code' }))
    await waitFor(async () => expect(await latex()).to.include('secret = 1'))
  })

  it('takes a picture caption', async function () {
    show()
    await choose()
    await screen.findByText(/5 of 5 parts/)
    const cell = screen
      .getByRole('checkbox', { name: /^Use part 5/ })
      .closest('li')!
    fireEvent.change(within(cell).getByLabelText('Caption'), {
      target: { value: 'Rain' },
    })
    await waitFor(async () =>
      expect(await latex()).to.include('\\caption{Rain}')
    )
  })

  it('says when a file is no notebook, and lets another one be chosen', async function () {
    show()
    await choose('hello')
    await screen.findByText(/^This file is not a notebook/)
    await choose()
    await screen.findByText(/5 of 5 parts/)
  })

  it('leaves the project as it was when a picture fails', async function () {
    fetchMock.post(FOLDER, { _id: 'new-folder', name: 'Rain-pictures' })
    fetchMock.post(UPLOAD, 413).delete(DELETE, 204)
    show()
    await choose()
    await screen.findByText(/5 of 5 parts/)
    fireEvent.click(screen.getByRole('button', { name: 'Make Rain.tex' }))
    await screen.findByText(/Your project is as it was before/)
    expect(fetchMock.callHistory.calls(DELETE)).to.have.length(1)
    // everything is still there to try again
    screen.getByRole('button', { name: 'Make Rain.tex' })
  })
})

describe('notebook: adding the files', function () {
  const picture = {
    blob: new Blob(['x'], { type: 'image/png' }),
  } as ReadyPicture
  const add = (
    count: number,
    { signal = new AbortController().signal, root = folder([]) } = {}
  ) => {
    const progress: Progress[] = []
    return {
      progress,
      result: addNotebook({
        projectId: 'project',
        root,
        path: '',
        stem: 'rain',
        write: name => ({
          latex: name,
          pictures: Array.from({ length: count }, (_, i) => ({
            name: `picture-${i + 1}.png`,
            picture,
          })),
        }),
        signal,
        onProgress: step => progress.push(step),
        pause: async () => {},
      }),
    }
  }
  const failure = async (result: Promise<unknown>) => {
    try {
      await result
    } catch (error) {
      return error as AddError
    }
    throw new Error('did not fail')
  }
  beforeEach(function () {
    resetMeta()
  })
  afterEach(function () {
    fetchMock.removeRoutes().clearHistory()
  })

  it('makes no folder without pictures', async function () {
    fetchMock.post(UPLOAD, ADDED).post(RENAME, 204)
    expect(await add(0).result).to.deep.equal({
      file: 'rain.tex',
      folder: null,
    })
  })

  it('takes another folder when the name is taken', async function () {
    const made: string[] = []
    fetchMock.post(FOLDER, ({ options }) => {
      const { name } = JSON.parse(options.body as string)
      made.push(name)
      return name.endsWith('-3') ? { _id: 'new-folder', name } : 400
    })
    fetchMock.post(UPLOAD, ADDED).post(RENAME, 204)
    const { result, progress } = add(5, {
      root: folder([], ['rain-pictures']),
    })
    expect((await result).folder).to.equal('rain-pictures-3')
    expect(made).to.deep.equal(['rain-pictures-2', 'rain-pictures-3'])
    expect(progress.at(-1)).to.deep.equal({ done: 6, all: 6 })
  })

  it('tries a picture again, and then gives up cleanly', async function () {
    fetchMock.post(FOLDER, { _id: 'new-folder', name: 'x' })
    fetchMock.postOnce(UPLOAD, 500)
    fetchMock.post(UPLOAD, ADDED).post(RENAME, 204)
    expect((await add(2).result).file).to.equal('rain.tex')

    fetchMock.removeRoutes().clearHistory()
    fetchMock.post(FOLDER, { _id: 'new-folder', name: 'x' })
    fetchMock.post(UPLOAD, 500).delete(DELETE, 500)
    const error = await failure(add(2).result)
    expect(error.problem).to.equal('failed')
    // it says what it could not take away
    expect(error.leftFolder).to.equal('rain-pictures')
    expect(fetchMock.callHistory.calls(RENAME)).to.have.length(0)
  })

  it('stops when asked to', async function () {
    const controller = new AbortController()
    fetchMock.post(FOLDER, { _id: 'new-folder', name: 'x' })
    fetchMock.post(UPLOAD, () => {
      controller.abort()
      return ADDED
    })
    fetchMock.delete(DELETE, 204)
    const error = await failure(add(9, { signal: controller.signal }).result)
    expect(error.problem).to.equal('stopped')
    expect(error.leftFolder).to.equal(null)
    expect(fetchMock.callHistory.calls(/\/upload/).length).to.be.lessThan(5)
  })

  it('finds a free name for the folder', function () {
    expect(freeFolderName(['A', 'a-2'], 'a')).to.equal('a-3')
  })
})

function OpenButton() {
  const command = useCommandRegistry().registry.get('notebook-import')
  return command ? <button>there</button> : null
}

describe('<NotebookImportController/>', function () {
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
        <NotebookImportController />
        <OpenButton />
      </>,
      props as any
    )
  const isThere = () => screen.queryByRole('button', { name: 'there' }) !== null

  it('is there for those who may write, and not for others', async function () {
    show()
    await screen.findByRole('button', { name: 'there' })
    for (const props of [
      { permissionsLevel: 'readOnly' },
      { permissionsLevel: 'review' },
      { isRestrictedTokenMember: true },
    ]) {
      cleanup()
      show(props)
      expect(isThere()).to.equal(false)
    }
  })

  it('is not there when the server leaves it out', function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      editorToolsOff: ['notebook-import'],
    } as any)
    show()
    expect(isThere()).to.equal(false)
  })
})
