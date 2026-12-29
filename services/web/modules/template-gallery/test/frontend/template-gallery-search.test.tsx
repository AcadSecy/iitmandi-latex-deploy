import { expect } from 'chai'
import fetchMock from 'fetch-mock'
import sinon from 'sinon'
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react'
import type { ReactNode } from 'react'
import {
  TemplateGalleryProvider,
  useTemplateGalleryContext,
} from '../../frontend/js/features/template-gallery/context/template-gallery-context'
import TemplateGallery from '../../frontend/js/features/template-gallery/components/template-gallery'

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

describe('template gallery list', function () {
  beforeEach(function () {
    fetchMock.get('express:/api/templates', {
      totalSize: 8,
      templates: Array.from({ length: 8 }, (_, index) =>
        template(index ? `Letter ${index}` : 'Résumé', 'With the letterhead')
      ),
    })
  })

  afterEach(function () {
    sinon.restore()
    fetchMock.removeRoutes().clearHistory()
  })

  it('finds an accented name without the accents, and the other way round', async function () {
    const { result } = renderHook(() => useTemplateGalleryContext(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <TemplateGalleryProvider>{children}</TemplateGalleryProvider>
      ),
    })
    await waitFor(() => expect(result.current.isLoaded).to.equal(true))
    for (const search of ['resume', 'Résumé', 'RÉSUME']) {
      act(() => result.current.setSearchText(search))
      expect(result.current.visibleTemplates).to.have.length(1)
    }
  })

  it('goes back to the top of the list with the next page', async function () {
    let pageWhenScrolled: string | null | undefined
    const scrollIntoView = sinon.stub().callsFake(() => {
      pageWhenScrolled = document.querySelector(
        '[aria-current="page"] [aria-hidden]'
      )?.textContent
    })
    const original = window.HTMLElement.prototype.scrollIntoView
    window.HTMLElement.prototype.scrollIntoView = scrollIntoView
    try {
      render(
        <TemplateGalleryProvider>
          <TemplateGallery />
        </TemplateGalleryProvider>
      )
      const next = await screen.findByRole('button', { name: /next page/i })
      const top = sinon
        .stub(window.HTMLElement.prototype, 'getBoundingClientRect')
        .returns({ top: 40 } as DOMRect)
      fireEvent.click(next)
      expect(scrollIntoView).not.to.have.been.called
      top.returns({ top: -900 } as DOMRect)
      fireEvent.click(screen.getByRole('button', { name: /page 1/i }))
      expect(scrollIntoView).to.have.been.calledOnce
      // a smooth scroll stops when the page under it gets shorter
      expect(scrollIntoView.firstCall.args[0].behavior).to.equal('instant')
      // and it waits for the new page to be drawn
      expect(pageWhenScrolled).to.equal('1')
    } finally {
      window.HTMLElement.prototype.scrollIntoView = original
    }
  })

  it('goes back to page 1 when refining a search shrinks the results', async function () {
    render(
      <TemplateGalleryProvider>
        <TemplateGallery />
        <SearchRefiner />
      </TemplateGalleryProvider>
    )
    await screen.findByText('Letter 1')
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'letter' },
    })
    fireEvent.click(await screen.findByRole('button', { name: /next page/i }))
    expect(await screen.findByText('Letter 7')).to.exist
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Letter 1' },
    })
    expect(await screen.findByText('Letter 1')).to.exist
    expect(screen.queryByText('No templates found.')).to.equal(null)
  })
})

function SearchRefiner() {
  const { searchText, setSearchText } = useTemplateGalleryContext()
  return (
    <input
      type="text"
      value={searchText}
      onChange={e => setSearchText(e.target.value)}
    />
  )
}
