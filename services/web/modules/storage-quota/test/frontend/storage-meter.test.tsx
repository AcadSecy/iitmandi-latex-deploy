import { expect } from 'chai'
import { render, screen } from '@testing-library/react'
import fetchMock from 'fetch-mock'
import getMeta from '@/utils/meta'
import StorageMeter from '../../frontend/js/components/storage-meter'

const MB = 1024 * 1024

describe('the storage link in the sidebar', function () {
  beforeEach(function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...getMeta('ol-ExposedSettings'),
      storageQuotaEnabled: true,
    })
  })

  afterEach(function () {
    fetchMock.removeRoutes().clearHistory()
  })

  it('tells a screen reader how much is used, not only "Storage"', async function () {
    fetchMock.get('/user/storage', {
      enabled: true,
      usedBytes: 5 * MB,
      quotaBytes: 50 * MB,
      limitBytes: 50 * MB,
    })
    render(<StorageMeter />)
    await screen.findByText(/of 50 MB/)
    const link = await screen.findByRole('link', { name: /5.* of 50/ })
    expect(link.getAttribute('href')).to.equal('/user/settings#storage')
    // the bar shows the same, so it isn't read out as well
    expect(screen.queryByRole('progressbar')).to.equal(null)
  })
})
