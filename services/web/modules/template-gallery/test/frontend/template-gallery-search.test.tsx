import { expect } from 'chai'
import fetchMock from 'fetch-mock'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import {
  TemplateGalleryProvider,
  useTemplateGalleryContext,
} from '../../frontend/js/features/template-gallery/context/template-gallery-context'

const template = (name: string, description: string) => ({
  id: name,
  version: '1',
  name,
  author: '',
  description,
  lastUpdated: '2026-01-01T00:00:00.000Z',
})

describe('template gallery search', function () {
  beforeEach(function () {
    fetchMock.get('express:/api/templates', {
      totalSize: 2,
      templates: [
        template('Report', 'For R&amp;D projects'),
        template('Letter', 'With the letterhead'),
      ],
    })
  })

  afterEach(function () {
    fetchMock.removeRoutes().clearHistory()
  })

  for (const [search, found] of [
    ['r&d', ['Report']],
    ['amp', []],
    [' letter ', ['Letter']],
    ['', ['Report', 'Letter']],
  ] as const) {
    it(`finds ${found.length} for ${JSON.stringify(search)}`, async function () {
      const { result } = renderHook(() => useTemplateGalleryContext(), {
        wrapper: ({ children }: { children: ReactNode }) => (
          <TemplateGalleryProvider>{children}</TemplateGalleryProvider>
        ),
      })
      await waitFor(() => expect(result.current.isLoaded).to.equal(true))
      act(() => result.current.setSearchText(search))
      expect(result.current.visibleTemplates.map(t => t.name)).to.deep.equal(
        found
      )
    })
  }
})
