import { render, screen } from '@testing-library/react'
import { expect } from 'chai'
import fetchMock from 'fetch-mock'
import StorageSection from '../../../../modules/storage-quota/frontend/js/components/storage-section'

describe('<StorageSection />', function () {
  let originalExposedSettings: Record<string, unknown>

  beforeEach(function () {
    originalExposedSettings =
      window.metaAttributesCache.get('ol-ExposedSettings') || {}
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...originalExposedSettings,
      storageQuotaEnabled: true,
    })
    fetchMock.removeRoutes().clearHistory()
  })

  afterEach(function () {
    window.metaAttributesCache.set(
      'ol-ExposedSettings',
      originalExposedSettings
    )
    fetchMock.removeRoutes().clearHistory()
  })

  it('renders the Storage heading as h2 with h3 styling and Largest Projects as h3 with h5 styling', async function () {
    fetchMock.get('/user/storage?fresh=true', {
      enabled: true,
      usedBytes: 5 * 1024 * 1024,
      quotaBytes: 500 * 1024 * 1024,
      maxBytes: 500 * 1024 * 1024,
      limitBytes: 500 * 1024 * 1024,
      serverLowOnSpace: false,
    })
    fetchMock.get('/user/storage/projects', {
      projects: [
        {
          id: 'p1',
          name: 'Thesis',
          bytes: 5 * 1024 * 1024,
          trashed: false,
          archived: false,
        },
      ],
    })

    render(<StorageSection />)

    const heading = await screen.findByRole('heading', {
      level: 2,
      name: 'Storage',
    })
    expect(heading.classList.contains('h3')).to.be.true

    const largestHeading = await screen.findByRole('heading', {
      level: 3,
      name: 'Your largest projects',
    })
    expect(largestHeading.classList.contains('h5')).to.be.true
  })

  it('gives the largest projects table column and row headers', async function () {
    fetchMock.get('/user/storage?fresh=true', {
      enabled: true,
      usedBytes: 5 * 1024 * 1024,
      quotaBytes: 500 * 1024 * 1024,
      maxBytes: 500 * 1024 * 1024,
      limitBytes: 500 * 1024 * 1024,
      serverLowOnSpace: false,
    })
    fetchMock.get('/user/storage/projects', {
      projects: [
        {
          id: 'p1',
          name: 'Thesis',
          bytes: 5 * 1024 * 1024,
          trashed: false,
          archived: false,
        },
      ],
    })

    render(<StorageSection />)

    const nameHeader = await screen.findByRole('columnheader', { name: 'Name' })
    const sizeHeader = screen.getByRole('columnheader', { name: 'Size' })
    const rowHeader = screen.getByRole('rowheader', { name: /Thesis/ })
    expect(nameHeader.getAttribute('scope')).to.equal('col')
    expect(sizeHeader.getAttribute('scope')).to.equal('col')
    expect(rowHeader.getAttribute('scope')).to.equal('row')
  })
})
