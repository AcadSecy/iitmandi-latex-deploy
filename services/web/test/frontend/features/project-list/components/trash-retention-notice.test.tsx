import { expect } from 'chai'
import { render, screen } from '@testing-library/react'
import TrashRetentionNotice from '@/features/project-list/components/trash/trash-retention-notice'

describe('<TrashRetentionNotice />', function () {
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

  it('uses singular day wording when trashRetentionDays is 1', function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...originalExposedSettings,
      trashRetentionDays: 1,
    })
    render(<TrashRetentionNotice />)
    expect(screen.getByText(/Projects you own are deleted 1 day after/)).to
      .exist
  })

  it('uses plural days wording when trashRetentionDays is 7', function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...originalExposedSettings,
      trashRetentionDays: 7,
    })
    render(<TrashRetentionNotice />)
    expect(screen.getByText(/Projects you own are deleted 7 days after/)).to
      .exist
  })
})
