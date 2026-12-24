import { expect } from 'chai'
import { fireEvent, screen } from '@testing-library/react'
import TrashProjectModal from '../../../../../../../../frontend/js/features/project-list/components/modals/trash-project-modal'
import TrashProjectsButton from '../../../../../../../../frontend/js/features/project-list/components/table/project-tools/buttons/trash-projects-button'
import { ownedProject, sharedProject } from '../../../../fixtures/projects-data'
import {
  resetProjectListContextFetch,
  renderWithProjectListContext,
} from '../../../../helpers/render-with-context'

describe('<TrashProjectsButton />', function () {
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
    renderWithProjectListContext(<TrashProjectsButton />)
    const btn = screen.getByRole('button', { name: 'Trash' })
    fireEvent.mouseOver(btn)
    await screen.findByRole('tooltip', { name: 'Trash' })
  })

  it('opens the modal when clicked', function () {
    renderWithProjectListContext(<TrashProjectsButton />)
    const btn = screen.getByRole('button', { name: 'Trash' })
    fireEvent.click(btn)
    screen.getByText('Trash Projects')
  })

  it('warns separately for owned and shared projects in a mixed selection', function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...originalExposedSettings,
      trashRetentionDays: 7,
    })
    renderWithProjectListContext(
      <TrashProjectModal
        projects={[ownedProject, sharedProject]}
        actionHandler={async () => {}}
        showModal
        handleCloseModal={() => {}}
      />
    )
    screen.getByText(
      /Projects you own are permanently deleted after 7 days, including for collaborators, unless you restore them\./
    )
    screen.getByText(
      /Trashing projects someone else owns won’t affect other collaborators\./
    )
    expect(
      screen.queryByText(/Trashing projects won’t affect your collaborators\./)
    ).to.be.null
  })
})
