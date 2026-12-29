import { expect } from 'chai'
import { screen } from '@testing-library/react'
import NoProjects from '@/features/project-list/components/no-projects'
import { renderWithProjectListContext } from '../helpers/render-with-context'

describe('<NoProjects /> in trashed section', function () {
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
  })

  it('does not say projects can be restored at any time when trashRetentionDays > 0', function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...originalExposedSettings,
      trashRetentionDays: 7,
    })
    renderWithProjectListContext(<NoProjects activeSection="trashed" />)
    screen.getByText('No trashed projects')
    screen.getByText(/Projects you trash will appear here\./)
    expect(
      screen.queryByText(
        /You can restore or permanently delete them at any time\./
      )
    ).to.be.null
  })

  it('keeps the restore-at-any-time text when trashRetentionDays is 0', function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...originalExposedSettings,
      trashRetentionDays: 0,
    })
    renderWithProjectListContext(<NoProjects activeSection="trashed" />)
    screen.getByText(/You can restore or permanently delete them at any time\./)
  })
})
