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

  it('explains how to download one or several projects as a .zip file', function () {
    renderModal()

    const dialog = screen.getByRole('dialog')
    within(dialog).getByRole('heading', {
      name: 'Import projects from Overleaf',
    })

    within(dialog).getByRole('heading', { name: 'One project' })
    within(dialog).getByRole('heading', { name: 'Several projects' })
    expect(dialog.textContent).to.contain(
      'Open it on overleaf.com. In the File menu, go to Download and choose Download as source (.zip).'
    )
    expect(dialog.textContent).to.contain(
      'Select them on your Overleaf projects page and click Download. Upload the .zip file as it is: each project in it becomes a project here.'
    )
    // The download menu labels stand out in bold
    expect(
      Array.from(dialog.querySelectorAll('strong')).map(
        strong => strong.textContent
      )
    ).to.deep.equal([
      'File',
      'Download',
      'Download as source (.zip)',
      'Download',
    ])

    within(dialog).getByText(
      'Only the project’s files come across. Its history, comments and sharing settings stay on Overleaf.'
    )
  })

  it('states the upload limit from the settings', async function () {
    renderModal()

    await screen.findByText('Each project’s .zip file can be at most 50 MB.')
    await screen.findByRole('button', { name: 'Select a .zip file' })
    expect(screen.queryByText(/Maximum file size/)).to.be.null
  })

  it('leaves out the upload limit when none is set', async function () {
    getMeta('ol-ExposedSettings').maxUploadSize = 0
    renderModal()

    await screen.findByRole('button', { name: 'Select a .zip file' })
    expect(screen.queryByText(/can be at most/)).to.be.null
  })

  it('links to the download guide in a new tab', function () {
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

  it('has the upload box in the same dialog', async function () {
    renderModal()

    const dialog = screen.getByRole('dialog')
    await within(dialog).findByRole('button', { name: 'Select a .zip file' })
  })
})
