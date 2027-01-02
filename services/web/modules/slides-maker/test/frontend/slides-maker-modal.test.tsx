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
import SlidesMakerModal from '../../frontend/js/components/slides-maker-modal'
import SlidesMakerController from '../../frontend/js/components/slides-maker-controller'
import { folderAt, freeSlidesName } from '../../frontend/js/add-slides'
import { files } from './report'

const ROOT = '5e74f1a7ce17ae0041dfd056'
const ADDED = { success: true, entity_id: 'new-id', entity_type: 'doc' }
const RENAME = 'glob:*/project/*/doc/new-id/rename'
const folder = (docs: string[], folders: Folder[] = []) =>
  ({
    _id: 'root-folder-id',
    name: 'rootFolder',
    docs: docs.map(name => ({
      _id: name === 'main.tex' ? ROOT : `id-${name}`,
      name,
    })),
    folders,
    fileRefs: [],
  }) as unknown as Folder

describe('<SlidesMakerModal/>', function () {
  let sources: Map<string, string>

  beforeEach(function () {
    resetMeta()
    sources = files()
    sinon.stub(ProjectSnapshot.prototype, 'refresh').resolves()
    sinon
      .stub(ProjectSnapshot.prototype, 'getDocPaths')
      .callsFake(() => [...sources.keys()])
    sinon
      .stub(ProjectSnapshot.prototype, 'getDocContents')
      .callsFake(path => sources.get(path) ?? null)
    sinon
      .stub(ProjectSnapshot.prototype, 'getBinaryFilePathsWithHash')
      .returns([{ path: 'figures/node.png', hash: 'x', size: 9 }] as any)
  })
  afterEach(function () {
    cleanup()
    fetchMock.removeRoutes().clearHistory()
    sinon.restore()
  })

  const show = (docs = ['main.tex']) => {
    const onClose = sinon.stub()
    renderWithEditorContext(<SlidesMakerModal onClose={onClose} />, {
      rootFolder: [folder(docs)],
      rootDocId: ROOT,
    } as any)
    return onClose
  }
  const uploaded = async () => {
    const [call] = fetchMock.callHistory.calls(/\/upload/)
    const form = call.options.body as unknown as FormData
    expect(form.get('noOverwrite')).to.equal('true')
    const file = (form.get('qqfile') ?? form.get('file')) as File
    const text = await new Promise<string>(resolve => {
      const reader = new window.FileReader()
      reader.onload = () => resolve(reader.result as string)
      reader.readAsText(file)
    })
    // the upload sends names in base64
    return { name: atob(String(form.get('name'))), text, url: call.url }
  }

  const renames = () =>
    fetchMock.callHistory
      .calls(/\/rename/)
      .map(({ options }) => JSON.parse(options.body as string).name)

  it('shows the slides, and makes a new file of the chosen ones', async function () {
    fetchMock.post('glob:*/project/*/upload?*', ADDED)
    fetchMock.post(RENAME, 204)
    show(['main.tex', 'slides.tex'])
    await screen.findByRole('button', {
      name: 'Slide 1: Slopes & Rain (title)',
    })
    fireEvent.click(
      screen.getByRole('checkbox', {
        name: 'Use this slide: Introduction (key points)',
      })
    )
    fireEvent.click(screen.getByRole('button', { name: 'Make slides-2.tex' }))
    await screen.findByRole('heading', { name: 'slides-2.tex is ready' })
    const { name, text, url } = await uploaded()
    // an upload would replace a file that has the same name by now
    expect(name).to.match(/^slides-[a-z0-9]{10,}\.tex$/)
    expect(renames()).to.deep.equal(['slides-2.tex'])
    expect(url).to.include('folder_id=root-folder-id')
    expect(text).to.match(/\\documentclass\[aspectratio=169.*\{beamer\}/)
    expect(text).not.to.include('\\begin{frame}{Introduction}')
    expect(text).to.include('\\begin{frame}{Results}')
  })

  it('renames a slide and leaves a sentence out', async function () {
    fetchMock.post('glob:*/project/*/upload?*', ADDED)
    fetchMock.post(RENAME, 204)
    show()
    fireEvent.click(
      await screen.findByRole('button', {
        name: /^Slide \d+: Introduction \(key points\)$/,
      })
    )
    const editor = screen.getByRole('region', { name: 'The chosen slide' })
    const title = within(editor).getByLabelText('Title') as HTMLInputElement
    expect(title.value).to.equal('Introduction')
    fireEvent.change(title, { target: { value: 'Why 50% of it' } })
    fireEvent.click(
      within(editor).getByRole('checkbox', { name: /^Landslides close/ })
    )
    fireEvent.click(screen.getByRole('button', { name: 'Make slides.tex' }))
    await screen.findByRole('heading', { name: 'slides.tex is ready' })
    const { text } = await uploaded()
    expect(text).to.include('\\begin{frame}{Why 50\\% of it}')
    expect(text).not.to.include('Landslides close')
    expect(text).to.include('They cost 50')
  })

  it('refuses formulas that do not close', async function () {
    show()
    const title = (await screen.findByLabelText('Title')) as HTMLInputElement
    fireEvent.change(title, { target: { value: 'The $\\frac{1$ rule' } })
    await screen.findByText(/signs or the braces of a formula do not match/)
    fireEvent.change(title, { target: { value: 'Rain & 50% of $x^2$' } })
    await waitFor(() =>
      expect(screen.queryByText(/do not match/)).to.equal(null)
    )
    screen.getByRole('button', {
      name: 'Slide 1: Rain & 50% of $x^2$ (title)',
    })
  })

  it('moves slides with the buttons and with the keys', async function () {
    show()
    const names = () =>
      screen
        .getAllByRole('button', { name: /^Slide \d+:/ })
        .map(button => button.getAttribute('aria-label'))
    const second = await screen.findByRole('button', {
      name: /^Slide 2: Outline/,
    })
    fireEvent.click(second)
    fireEvent.click(screen.getByRole('button', { name: 'Later' }))
    expect(names()[2]).to.equal('Slide 3: Outline (outline)')
    fireEvent.keyDown(screen.getByRole('button', { name: /^Slide 3: Out/ }), {
      key: 'ArrowLeft',
      altKey: true,
    })
    expect(names()[1]).to.equal('Slide 2: Outline (outline)')
  })

  it('picks other slides for another length', async function () {
    show()
    await screen.findByText(/^\d+ slides, about/)
    const count = () =>
      screen.getAllByRole('button', { name: /^Slide \d+:/ }).length
    const ten = count()
    fireEvent.click(screen.getByRole('radio', { name: '5 min' }))
    await waitFor(() => expect(count()).to.be.lessThan(ten))
  })

  it('keeps everything when the file cannot be added', async function () {
    fetchMock.post('glob:*/project/*/upload?*', 500)
    show()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Make slides.tex' })
    )
    await screen.findByText(/could not be added/)
    screen.getByRole('button', { name: 'Make slides.tex' })
  })

  it('takes the next name when somebody else has just made slides.tex', async function () {
    fetchMock.post('glob:*/project/*/upload?*', ADDED)
    fetchMock.post(RENAME, ({ options }) =>
      JSON.parse(options.body as string).name === 'slides-3.tex' ? 204 : 400
    )
    show()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Make slides.tex' })
    )
    await screen.findByRole('heading', { name: 'slides-3.tex is ready' })
    expect(renames()).to.deep.equal([
      'slides.tex',
      'slides-2.tex',
      'slides-3.tex',
    ])
  })

  it('sends the same file again after a failure, not a second one', async function () {
    fetchMock.postOnce('glob:*/project/*/upload?*', { throws: new Error('x') })
    show()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Make slides.tex' })
    )
    await screen.findByText(/could not be added/)
    fetchMock.post('glob:*/project/*/upload?*', ADDED).post(RENAME, 204)
    fireEvent.click(screen.getByRole('button', { name: 'Make slides.tex' }))
    await screen.findByRole('heading', { name: 'slides.tex is ready' })
    const names = fetchMock.callHistory
      .calls(/\/upload/)
      .map(({ options }) => (options.body as FormData).get('name'))
    expect(names).to.have.length(2)
    expect(names[0]).to.equal(names[1])
  })

  it('says that code is left out', async function () {
    sources = new Map([
      [
        'main.tex',
        '\\documentclass{article}\\begin{document}\\section{A}\\begin{lstlisting}\nx\n\\end{lstlisting}\\begin{algorithm}y\\end{algorithm}\\end{document}',
      ],
    ])
    show()
    await screen.findByText(/^2 algorithms or code listings are not here/)
  })

  it('says what is missing', async function () {
    sources = new Map([
      [
        'main.tex',
        '\\documentclass{beamer}\\begin{document}\\begin{frame}a\\end{frame}\\end{document}',
      ],
    ])
    show()
    await screen.findByText(/already a presentation/)
    cleanup()
    sources = new Map([['notes.tex', 'Only words.']])
    show()
    await screen.findByText(/no main file yet/)
  })
})

describe('slides: the name of the file', function () {
  it('never takes a name that is there', function () {
    expect(freeSlidesName(['main.tex'])).to.equal('slides.tex')
    expect(freeSlidesName(['Slides.tex', 'slides-2.tex'])).to.equal(
      'slides-3.tex'
    )
  })
  it('finds the folder of the main file', function () {
    const inner = { ...folder(['main.tex']), name: 'paper', _id: 'paper-id' }
    const root = folder([], [inner])
    expect(folderAt(root, 'paper/')?._id).to.equal('paper-id')
    expect(folderAt(root, '')?._id).to.equal('root-folder-id')
    expect(folderAt(root, 'other/')).to.equal(null)
  })
})

function OpenButton() {
  const command = useCommandRegistry().registry.get('slides-from-report')
  return command ? <button>there</button> : null
}

describe('<SlidesMakerController/>', function () {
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
        <SlidesMakerController />
        <OpenButton />
      </>,
      props as any
    )
  const isThere = () => screen.queryByRole('button', { name: 'there' }) !== null

  it('has a command for those who may write', async function () {
    show()
    await screen.findByRole('button', { name: 'there' })
  })

  it('is not there for readers, reviewers and visitors', function () {
    show({ permissionsLevel: 'readOnly' })
    expect(isThere()).to.equal(false)
    cleanup()
    show({ permissionsLevel: 'review' })
    expect(isThere()).to.equal(false)
    cleanup()
    show({ isRestrictedTokenMember: true })
    expect(isThere()).to.equal(false)
  })

  it('is not there when the server leaves it out', function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      editorToolsOff: ['slides-maker'],
    } as any)
    show()
    expect(isThere()).to.equal(false)
  })
})
