import { expect } from 'chai'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { TrashProjectButtonTooltip } from '../../../../../../../../frontend/js/features/project-list/components/table/cells/action-buttons/trash-project-button'
import {
  archiveableProject,
  archivedProject,
  trashedProject,
} from '../../../../fixtures/projects-data'
import fetchMock from 'fetch-mock'
import {
  renderWithProjectListContext,
  resetProjectListContextFetch,
} from '../../../../helpers/render-with-context'

describe('<TrashProjectButton />', function () {
  let originalExposedSettings: Record<string, unknown>

  beforeEach(function () {
    originalExposedSettings =
      window.metaAttributesCache.get('ol-ExposedSettings') || {}
  })

  afterEach(function () {
    window.metaAttributesCache.set(
      'ol-ExposedSettings',
      originalExposedSettings
    )
    resetProjectListContextFetch()
  })

  it('renders tooltip for button', async function () {
    renderWithProjectListContext(
      <TrashProjectButtonTooltip project={archivedProject} />
    )
    const btn = screen.getByRole('button', {
      name: `Trash: ${archivedProject.name}`,
    })
    fireEvent.mouseOver(btn)
    await screen.findByRole('tooltip', { name: 'Trash' })
  })

  it('does not render the button when project is trashed', function () {
    renderWithProjectListContext(
      <TrashProjectButtonTooltip project={trashedProject} />
    )
    expect(
      screen.queryByRole('button', { name: `Trash: ${trashedProject.name}` })
    ).to.be.null
  })

  it('opens the modal and trashes the project', async function () {
    const project = Object.assign({}, archivedProject)
    const trashProjectMock = fetchMock.post(
      `express:/project/:projectId/trash`,
      {
        status: 200,
      },
      { delay: 0 }
    )
    renderWithProjectListContext(
      <TrashProjectButtonTooltip project={project} />
    )
    const btn = screen.getByRole('button', {
      name: `Trash: ${project.name}`,
    })
    fireEvent.click(btn)
    screen.getByText('Trash Projects')
    screen.getByText('You are about to trash the following projects:')
    screen.getByText('Trashing projects won’t affect your collaborators.')
    const confirmBtn = screen.getByRole('button', {
      name: 'Confirm',
    }) as HTMLButtonElement
    fireEvent.click(confirmBtn)
    expect(confirmBtn.disabled).to.be.true

    await waitFor(
      () =>
        expect(
          trashProjectMock.callHistory.called(`/project/${project.id}/trash`)
        ).to.be.true
    )
  })

  it('warns that owned projects are permanently deleted after trashRetentionDays including for collaborators', function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...originalExposedSettings,
      trashRetentionDays: 7,
    })
    renderWithProjectListContext(
      <TrashProjectButtonTooltip project={archivedProject} />
    )
    fireEvent.click(
      screen.getByRole('button', { name: `Trash: ${archivedProject.name}` })
    )
    screen.getByText(
      'Projects you own are permanently deleted after 7 days, including for collaborators, unless you restore them.'
    )
    expect(
      screen.queryByText('Trashing projects won’t affect your collaborators.')
    ).to.be.null
  })

  it('uses singular day wording when trashRetentionDays is 1', function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...originalExposedSettings,
      trashRetentionDays: 1,
    })
    renderWithProjectListContext(
      <TrashProjectButtonTooltip project={archivedProject} />
    )
    fireEvent.click(
      screen.getByRole('button', { name: `Trash: ${archivedProject.name}` })
    )
    screen.getByText(
      'Projects you own are permanently deleted after 1 day, including for collaborators, unless you restore them.'
    )
  })

  it('keeps existing text for a project owned by someone else even when trashRetentionDays > 0', function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...originalExposedSettings,
      trashRetentionDays: 7,
    })
    renderWithProjectListContext(
      <TrashProjectButtonTooltip project={archiveableProject} />
    )
    fireEvent.click(
      screen.getByRole('button', { name: `Trash: ${archiveableProject.name}` })
    )
    screen.getByText('Trashing projects won’t affect your collaborators.')
  })

  it('keeps existing text when trashRetentionDays is 0', function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...originalExposedSettings,
      trashRetentionDays: 0,
    })
    renderWithProjectListContext(
      <TrashProjectButtonTooltip project={archivedProject} />
    )
    fireEvent.click(
      screen.getByRole('button', { name: `Trash: ${archivedProject.name}` })
    )
    screen.getByText('Trashing projects won’t affect your collaborators.')
  })
})
