import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect } from 'chai'
import sinon from 'sinon'
import ImportFromOverleafModal from '../../../../../../frontend/js/features/project-list/components/new-project-button/import-from-overleaf-modal'
import { SplitTestProvider } from '@/shared/context/split-test-context'
import { UserSettingsProvider } from '@/shared/context/user-settings-context'
import getMeta from '@/utils/meta'

describe('<ImportFromOverleafModal />', function () {
  function renderModal() {
    const onHide = sinon.stub()
    const openProject = sinon.stub()
    render(
      <SplitTestProvider>
        <UserSettingsProvider>
          <ImportFromOverleafModal onHide={onHide} openProject={openProject} />
        </UserSettingsProvider>
      </SplitTestProvider>
    )
    return { onHide, openProject }
  }

  // Meta is shared by every test in the run, so put the limit back afterwards
  let maxUploadSize: number

  beforeEach(function () {
    maxUploadSize = getMeta('ol-ExposedSettings').maxUploadSize
    getMeta('ol-ExposedSettings').maxUploadSize = 50 * 1024 * 1024
  })

  afterEach(function () {
    getMeta('ol-ExposedSettings').maxUploadSize = maxUploadSize
  })

  it('explains how to download a project from Overleaf as a .zip file', function () {
    renderModal()

    const dialog = screen.getByRole('dialog')
    within(dialog).getByRole('heading', {
      name: 'Import a project from Overleaf',
    })

    const steps = within(dialog).getAllByRole('listitem')
    expect(steps).to.have.length(3)
    expect(steps[0].textContent).to.equal('Open the project on overleaf.com.')
    expect(steps[1].textContent).to.contain(
      'Open the File menu at the top left of the editor, go to Download and choose Download as source (.zip).'
    )
    // Overleaf's menu labels stand out in bold
    expect(
      Array.from(steps[1].querySelectorAll('strong')).map(
        strong => strong.textContent
      )
    ).to.deep.equal(['File', 'Download', 'Download as source (.zip)'])
    expect(steps[2].textContent).to.contain('click Upload .zip file below')

    within(dialog).getByText(
      'Only the project’s files come across. Its history, comments and sharing settings stay on Overleaf.'
    )
  })

  it('states the upload limit from the settings', function () {
    renderModal()

    screen.getByText('Each project’s .zip file can be at most 50 MB.')
  })

  it('leaves out the upload limit when none is set', function () {
    getMeta('ol-ExposedSettings').maxUploadSize = 0
    renderModal()

    expect(screen.queryByText(/can be at most/)).to.be.null
  })

  it("links to Overleaf's own help page in a new tab", function () {
    renderModal()

    const link = screen.getByRole('link', {
      name: 'Overleaf’s guide to downloading a project',
    })
    expect(link.getAttribute('href')).to.equal(
      'https://docs.overleaf.com/managing-projects-and-files/downloading-a-project'
    )
    expect(link.getAttribute('target')).to.equal('_blank')
    expect(link.getAttribute('rel')).to.equal('noopener noreferrer')
  })

  it('closes when Cancel is clicked', function () {
    const { onHide } = renderModal()

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(onHide).to.have.been.calledOnce
  })

  it('opens the Upload Zipped Project dialog', async function () {
    const { onHide } = renderModal()

    fireEvent.click(screen.getByRole('button', { name: 'Upload .zip file' }))

    await screen.findByRole('heading', { name: 'Upload Zipped Project' })
    expect(
      screen.queryByRole('heading', { name: 'Import a project from Overleaf' })
    ).to.be.null
    expect(onHide).not.to.have.been.called
  })
})
