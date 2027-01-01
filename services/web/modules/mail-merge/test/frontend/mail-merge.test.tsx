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
import MailMergeModal from '../../frontend/js/components/mail-merge-modal'
import MailMergeController from '../../frontend/js/components/mail-merge-controller'

const LIST = 'Name,Department,Rank\nAsha Verma,Physics,First\nRavi,R&D,Second'
const rootFolder = [
  {
    _id: 'root-folder-id',
    name: 'rootFolder',
    docs: [{ _id: 'main-id', name: 'main.tex' }],
    folders: [],
    fileRefs: [],
  },
]

describe('<MailMergeModal/>', function () {
  beforeEach(function () {
    resetMeta()
    sinon.stub(ProjectSnapshot.prototype, 'refresh').resolves()
    sinon
      .stub(ProjectSnapshot.prototype, 'getDocPaths')
      .returns(['main.tex', 'people.csv'])
    sinon.stub(ProjectSnapshot.prototype, 'getDocContents').returns(LIST)
    sinon
      .stub(ProjectSnapshot.prototype, 'getBinaryFilePathsWithHash')
      .returns([{ path: 'club.png', hash: 'x', size: 9 }] as any)
  })
  afterEach(function () {
    cleanup()
    fetchMock.removeRoutes().clearHistory()
    sinon.restore()
  })

  const show = () =>
    renderWithEditorContext(<MailMergeModal onClose={sinon.stub()} />, {
      rootFolder,
    } as any)
  const paste = (text = LIST) =>
    fireEvent.change(screen.getByLabelText('1. The list of people'), {
      target: { value: text },
    })
  const page = () => screen.getByRole('group', { name: /^The page for/ })
  const uploaded = async () => {
    const [call] = fetchMock.callHistory.calls(/\/upload/)
    const form = call.options.body as unknown as FormData
    expect(form.get('noOverwrite')).to.equal('true')
    const file = (form.get('qqfile') ?? form.get('file')) as File
    return await new Promise<string>(resolve => {
      const reader = new window.FileReader()
      reader.onload = () => resolve(reader.result as string)
      reader.readAsText(file)
    })
  }

  it('shows the page of each person and adds a new file', async function () {
    fetchMock.post('glob:*/project/*/upload?*', {
      success: true,
      entity_id: 'new-id',
      entity_type: 'doc',
    })
    fetchMock.post('glob:*/project/*/doc/new-id/rename', 204)
    show()
    const make = screen.getByRole('button', { name: 'Add certificates.tex' })
    expect((make as HTMLButtonElement).disabled).to.equal(true)
    paste()
    await within(page()).findByText('Asha Verma')
    fireEvent.click(screen.getByRole('button', { name: 'Next person' }))
    within(page()).getByText('Ravi')
    fireEvent.change(screen.getByLabelText('Text below the name'), {
      target: { value: 'of ' },
    })
    fireEvent.click(screen.getByRole('button', { name: '{{Department}}' }))
    within(page()).getByText('of R&D')
    fireEvent.click(
      screen.getByRole('button', { name: 'Add certificates.tex' })
    )
    await screen.findByRole('heading', { name: 'certificates.tex is ready' })
    const code = await uploaded()
    expect(code).to.include('\\certificate{Ravi}{R\\&D}')
    expect(code).not.to.include('\\includegraphics')
  })

  it('has other designs', async function () {
    show()
    paste()
    await within(page()).findByText('Asha Verma')
    fireEvent.click(
      screen.getByRole('radio', { name: 'Certificate with rank' })
    )
    within(page()).getByText('First')
    fireEvent.click(screen.getByRole('radio', { name: /^Name tags/ }))
    within(page()).getByText('Ravi')
    within(page()).getByText('Physics')
    screen.getByRole('button', { name: 'Add name-tags.tex' })
    fireEvent.click(screen.getByRole('radio', { name: 'Letter' }))
    within(page()).getByText('Dear Asha Verma,')
  })

  it('reads a CSV file of the project', async function () {
    show()
    fireEvent.change(
      await screen.findByRole('combobox', {
        name: 'From a CSV file of the project',
      }),
      { target: { value: 'people.csv' } }
    )
    await within(page()).findByText('Asha Verma')
  })

  it('uses a logo only when one is chosen', async function () {
    show()
    const logo = screen.getByLabelText('Logo') as HTMLSelectElement
    expect(logo.value).to.equal('')
    await within(logo).findByRole('option', { name: 'club.png' })
    screen.getByText(/ask the Institute for permission/)
  })

  it('tells of names that need XeLaTeX and of names that are there twice', async function () {
    show()
    paste('रवि\nAsha\nasha')
    await screen.findByText(/These names need XeLaTeX/)
    screen.getByText('In the list more than once: Asha.')
  })

  it('says what the open document needs', async function () {
    show()
    paste()
    fireEvent.click(screen.getByRole('radio', { name: 'My open document' }))
    await screen.findByText(/^Write {{Name}} in your document/)
    await waitFor(() =>
      expect(
        (
          screen.getByRole('button', {
            name: /^Add .*for-each\.tex/,
          }) as HTMLButtonElement
        ).disabled
      ).to.equal(true)
    )
  })

  it('keeps the list when the file cannot be added', async function () {
    fetchMock.post('glob:*/project/*/upload?*', 500)
    show()
    paste()
    await within(page()).findByText('Asha Verma')
    fireEvent.click(
      screen.getByRole('button', { name: 'Add certificates.tex' })
    )
    await screen.findByText(/Your list is still here/)
    within(page()).getByText('Asha Verma')
  })
})

function Probe() {
  const command = useCommandRegistry().registry.get('mail-merge')
  return command ? <button>there</button> : null
}

describe('<MailMergeController/>', function () {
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
        <MailMergeController />
        <Probe />
      </>,
      props as any
    )
    return screen.queryByRole('button', { name: 'there' }) !== null
  }

  it('has a command for those who may write, and for nobody else', function () {
    expect(isThere()).to.equal(true)
    cleanup()
    expect(isThere({ permissionsLevel: 'readOnly' })).to.equal(false)
    cleanup()
    expect(isThere({ isRestrictedTokenMember: true })).to.equal(false)
  })
  it('is not there when the server leaves it out', function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      editorToolsOff: ['mail-merge'],
    } as any)
    expect(isThere()).to.equal(false)
  })
})
