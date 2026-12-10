import { expect } from 'chai'
import fetchMock from 'fetch-mock'
import { fireEvent, screen } from '@testing-library/react'
import NewProjectButton from '@/features/project-list/components/new-project-button'
import { renderWithProjectListContext } from '../../../../test/frontend/features/project-list/helpers/render-with-context'

describe('PDF to LaTeX in the New project menu', function () {
  let exposedSettings: Record<string, unknown>

  beforeEach(function () {
    fetchMock.removeRoutes().clearHistory()
    exposedSettings = window.metaAttributesCache.get('ol-ExposedSettings')
  })

  afterEach(function () {
    fetchMock.removeRoutes().clearHistory()
    window.metaAttributesCache.set('ol-ExposedSettings', exposedSettings)
  })

  function openMenu() {
    renderWithProjectListContext(<NewProjectButton id="test" />)
    fireEvent.click(screen.getByRole('button', { name: 'New project' }))
  }

  it('is not offered while the pilot is off', function () {
    openMenu()
    screen.getByText('Existing project (.zip)')
    expect(screen.queryByText('PDF to LaTeX (pilot)')).to.equal(null)
  })

  it('opens the conversion dialog when the pilot is on', async function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...exposedSettings,
      conversionPilot: {
        maxBytes: 10 * 1024 * 1024,
        maxPages: 10,
        recognition: false,
      },
    })
    openMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: 'PDF to LaTeX (pilot)' }))
    await screen.findByRole('heading', { name: 'Convert a PDF to LaTeX (pilot)' })
    screen.getByText(/up to 10 MB and 10 pages/)
  })
})
