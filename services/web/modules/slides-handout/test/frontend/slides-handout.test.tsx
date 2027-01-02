import { expect } from 'chai'
import sinon from 'sinon'
import fetchMock from 'fetch-mock'
import { cleanup, fireEvent, screen } from '@testing-library/react'
import { renderWithEditorContext } from '../../../../test/frontend/helpers/render-with-context'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import { ProjectSnapshot } from '@/infrastructure/project-snapshot'
import { useCommandRegistry } from '@/features/ide-react/context/command-registry-context'
import SlidesHandoutModal from '../../frontend/js/components/slides-handout-modal'
import SlidesHandoutController from '../../frontend/js/components/slides-handout-controller'

const ROOT = '5e74f1a7ce17ae0041dfd056'
const TALK = `\\documentclass[aspectratio=169]{beamer}
\\begin{document}
${[1, 2, 3, 4, 5].map(n => `\\begin{frame}{Slide ${n}}\\end{frame}`).join('\n')}
\\end{document}`

const tree = (names: string[]) => [
  {
    _id: 'root-folder-id',
    name: 'rootFolder',
    docs: names.map(name => ({
      _id: name === 'main.tex' ? ROOT : `id-${name}`,
      name,
    })),
    folders: [],
    fileRefs: [],
  },
]

describe('<SlidesHandoutModal/>', function () {
  let sources: Map<string, string>

  beforeEach(function () {
    resetMeta()
    sources = new Map([['main.tex', TALK]])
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

  const show = (names = [...sources.keys()]) =>
    renderWithEditorContext(<SlidesHandoutModal onClose={sinon.stub()} />, {
      rootFolder: tree(names),
      rootDocId: ROOT,
    } as any)

  it('shows the pages and adds a new file beside the slides', async function () {
    fetchMock.post('glob:*/project/*/upload?*', {
      success: true,
      entity_id: 'new-id',
      entity_type: 'doc',
    })
    fetchMock.post('glob:*/project/*/doc/new-id/rename', 204)
    show(['main.tex', 'handout.tex'])
    await screen.findByText('5 slides on about 2 pages')
    screen.getByText('Slide 4')
    expect(screen.queryByText('Slide 5')).to.equal(null)
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    screen.getByText('Slide 5')
    fireEvent.click(
      screen.getByRole('radio', { name: '3 with lines for notes' })
    )
    fireEvent.click(screen.getByRole('checkbox', { name: /^Grey/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Add handout-2.tex' }))
    await screen.findByRole('heading', { name: 'handout-2.tex is ready' })
    const [call] = fetchMock.callHistory.calls(/\/upload/)
    const form = call.options.body as unknown as FormData
    const file = (form.get('qqfile') ?? form.get('file')) as File
    const text = await new Promise<string>(resolve => {
      const reader = new window.FileReader()
      reader.onload = () => resolve(reader.result as string)
      reader.readAsText(file)
    })
    expect(text).to.include('\\input{main.tex}')
    expect(text).to.include('\\notelines')
    expect(text).not.to.include('{gray}{xcolor}')
    // an upload would replace a file of the same name
    expect(atob(String(form.get('name')))).to.match(
      /^handout-[a-z0-9]{10,}\.tex$/
    )
  })

  it('says when the document is not a set of slides', async function () {
    sources = new Map([['main.tex', '\\documentclass{article}']])
    show()
    await screen.findByRole('heading', { name: /no slides in this project/ })
    expect(screen.queryByRole('button', { name: /^Add/ })).to.equal(null)
  })

  it('lets one choose between several sets of slides', async function () {
    sources.set('b.tex', TALK.replace(/Slide/g, 'Other'))
    show()
    const select = await screen.findByLabelText('Which slides')
    expect((select as HTMLSelectElement).value).to.equal('main.tex')
    fireEvent.change(select, { target: { value: 'b.tex' } })
    await screen.findByText('Other 1')
  })

  it('keeps the choices when the file cannot be added', async function () {
    fetchMock.post('glob:*/project/*/upload?*', 500)
    show()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Add handout.tex' })
    )
    await screen.findByText(/could not be added/)
  })
})

function Probe() {
  const command = useCommandRegistry().registry.get('slides-handout')
  return command ? <button>there</button> : null
}

describe('<SlidesHandoutController/>', function () {
  beforeEach(function () {
    resetMeta()
  })
  afterEach(function () {
    cleanup()
    resetMeta()
  })
  const isThere = (props = {}) => {
    renderWithEditorContext(
      <>
        <SlidesHandoutController />
        <Probe />
      </>,
      props as any
    )
    return screen.queryByRole('button', { name: 'there' }) !== null
  }

  it('has a command for those who may write', function () {
    expect(isThere()).to.equal(true)
  })
  it('is not there for readers, reviewers and visitors', function () {
    expect(isThere({ permissionsLevel: 'readOnly' })).to.equal(false)
    cleanup()
    expect(isThere({ permissionsLevel: 'review' })).to.equal(false)
    cleanup()
    expect(isThere({ isRestrictedTokenMember: true })).to.equal(false)
  })
  it('is not there when the server leaves it out', function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      editorToolsOff: ['slides-handout'],
    } as any)
    expect(isThere()).to.equal(false)
  })
})
