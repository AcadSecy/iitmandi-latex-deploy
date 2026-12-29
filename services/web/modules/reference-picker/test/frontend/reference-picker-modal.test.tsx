import { expect } from 'chai'
import sinon from 'sinon'
import i18n from 'i18next'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { ReferencesContext } from '@/features/ide-react/context/references-context'
import ReferencePickerModal from '../../frontend/components/reference-picker-modal'
import { withModalFocusTestEnv } from '../../../../test/frontend/helpers/modal-focus'
import type { ReferenceHit } from '../../frontend/reference-index/advanced-reference-index'

const COUNT = 5000

const hits: ReferenceHit[] = Array.from({ length: COUNT }, (_, i) => ({
  _source: {
    EntryKey: `key${i}`,
    EntryType: 'article',
    ObjectType: 'entry',
    Fields: {
      title: `Study number ${i}`,
      author: 'Rao, Anil',
      journal: '',
      year: '2020',
    },
  } as unknown as ReferenceHit['_source'],
}))
hits[1].files = ['a.bib', 'b.bib']
hits[1].copies = [hits[1]._source, hits[2]._source]
hits[3].files = ['a.bib', 'a.bib']
hits[3].copies = [hits[3]._source, hits[4]._source]

const rows = () =>
  Array.from(document.querySelectorAll<HTMLElement>('.search-result-hit'))
const row = (index: number) =>
  document.getElementById(`reference-picker-item-${index}`)

describe('ReferencePickerModal', function () {
  beforeEach(function () {
    // jsdom has no layout: give the list a height and each row a smaller one
    sinon.stub(HTMLElement.prototype, 'offsetHeight').get(function (
      this: HTMLElement
    ) {
      return this.classList.contains('search-results-scroll-container')
        ? 600
        : 60
    })
  })

  afterEach(function () {
    cleanup()
    sinon.restore()
  })

  async function renderModal(initialKeys: string[] = [], incomplete = false) {
    const onApply = sinon.stub()
    const searchLocalReferences = async (query: string) => ({
      hits: hits.filter(hit => hit._source.EntryKey.includes(query)),
      incomplete,
    })
    render(
      <ReferencesContext.Provider
        value={{
          referenceKeys: new Set(),
          indexAllReferences: async () => {},
          searchLocalReferences,
        }}
      >
        <ReferencePickerModal
          show
          onClose={() => {}}
          onApply={onApply}
          initialKeys={initialKeys}
        />
      </ReferencesContext.Provider>
    )
    await waitFor(() => expect(row(0)).to.exist)
    return { onApply, searchBox: screen.getByRole('searchbox') }
  }

  it('renders only the rows in view and tells screen readers the full count', async function () {
    await renderModal()
    expect(rows().length).to.be.lessThan(50)
    expect(row(3)!.getAttribute('aria-setsize')).to.equal(String(COUNT))
    expect(row(3)!.getAttribute('aria-posinset')).to.equal('4')
  })

  it('starts focused in the search box before delayed effects run', async function () {
    await withModalFocusTestEnv(() => {
      render(
        <ReferencesContext.Provider
          value={{
            referenceKeys: new Set(),
            indexAllReferences: async () => {},
            searchLocalReferences: async () => ({
              hits: [],
              incomplete: false,
            }),
          }}
        >
          <ReferencePickerModal
            show
            onClose={() => {}}
            onApply={sinon.stub()}
            initialKeys={[]}
          />
        </ReferencesContext.Provider>
      )
      const searchBox = screen.getByRole('searchbox')
      expect(
        document.activeElement === searchBox,
        `expected focus on search box, got ${document.activeElement?.outerHTML}`
      ).to.be.true
    })
  })

  it('shows progress and explains an empty bibliography', async function () {
    const { promise, resolve } = Promise.withResolvers<{
      hits: ReferenceHit[]
    }>()
    render(
      <ReferencesContext.Provider
        value={{
          referenceKeys: new Set(),
          indexAllReferences: async () => {},
          searchLocalReferences: () => promise,
        }}
      >
        <ReferencePickerModal
          show
          onClose={() => {}}
          onApply={() => {}}
          initialKeys={[]}
        />
      </ReferencesContext.Provider>
    )

    screen.getByText('Loading references')
    resolve({ hits: [] })
    await screen.findByText(
      'No references found. Add entries to a .bib file in this project.'
    )
  })

  it('shows references indexed after the picker opened', async function () {
    const searchLocalReferences = sinon.stub().resolves({ hits: [] })
    const modal = (
      <ReferencePickerModal
        show
        onClose={() => {}}
        onApply={() => {}}
        initialKeys={[]}
      />
    )
    const withReferences = (referenceKeys: Set<string>) => (
      <ReferencesContext.Provider
        value={{
          referenceKeys,
          indexAllReferences: async () => {},
          searchLocalReferences,
        }}
      >
        {modal}
      </ReferencesContext.Provider>
    )
    const { rerender } = render(withReferences(new Set()))
    await waitFor(() => expect(searchLocalReferences).to.have.been.called)
    expect(row(0)).to.equal(null)

    searchLocalReferences.resolves({ hits: [hits[0]] })
    rerender(withReferences(new Set(['key0'])))
    await waitFor(() => expect(row(0)).to.exist)
  })

  it('finds the last entry', async function () {
    const { searchBox } = await renderModal()
    fireEvent.change(searchBox, { target: { value: `key${COUNT - 1}` } })
    await waitFor(() => expect(rows()).to.have.length(1))
    expect(row(0)!.textContent).to.include(`Study number ${COUNT - 1}`)
  })

  it('does not insert when Enter is pressed in the search box', async function () {
    const { onApply, searchBox } = await renderModal()
    fireEvent.change(searchBox, { target: { value: 'key4999' } })
    await waitFor(() => expect(rows()).to.have.length(1))
    fireEvent.keyDown(searchBox, { key: 'Enter' })
    expect(onApply).to.not.have.been.called
  })

  it('moves the focus past the first rows and inserts that reference', async function () {
    const { onApply, searchBox } = await renderModal()
    expect(row(60)).to.equal(null)
    fireEvent.keyDown(searchBox, { key: 'ArrowDown' })
    for (let i = 0; i < 60; i++) {
      fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    }
    expect(document.activeElement).to.equal(row(60))
    fireEvent.keyDown(document.activeElement!, { key: 'Enter' })
    expect(onApply).to.have.been.calledOnceWith(['key60'])
  })

  it('goes to a selected reference far down the list', async function () {
    await renderModal(['key4000'])
    fireEvent.click(screen.getByRole('button', { name: 'key4000' }))
    expect(document.activeElement).to.equal(row(4000))
    expect(rows().length).to.be.lessThan(50)
  })

  it('shows a shorter list after a far row had the focus', async function () {
    const { searchBox } = await renderModal(['key4000'])
    fireEvent.click(screen.getByRole('button', { name: 'key4000' }))
    fireEvent.change(searchBox, { target: { value: 'key4999' } })
    await waitFor(() => expect(rows()).to.have.length(1))
    expect(row(0)!.textContent).to.include('key4999')
  })

  it('survives the arrow keys while nothing matches', async function () {
    const { searchBox } = await renderModal()
    fireEvent.change(searchBox, { target: { value: 'nothing matches this' } })
    await waitFor(() => expect(rows()).to.have.length(0))
    fireEvent.keyDown(searchBox, { key: 'ArrowDown' })
    fireEvent.keyDown(searchBox, { key: 'ArrowDown' })
    fireEvent.change(searchBox, { target: { value: 'key4999' } })
    await waitFor(() => expect(rows()).to.have.length(1))
  })

  it('warns about a key that several files define', async function () {
    await renderModal()
    expect(row(1)!.textContent).to.include(
      i18n.t('reference_key_in_several_files', {
        files: 'a.bib, b.bib',
        shown: 'a.bib',
      })
    )
  })

  it('warns about a key repeated inside one file and inserts it once', async function () {
    const { onApply } = await renderModal()
    expect(row(3)!.textContent).to.include(i18n.t('bibtex_duplicates_keys'))
    expect(row(3)!.textContent).to.include('Study number 4')
    fireEvent.click(row(3)!)
    fireEvent.click(screen.getByRole('button', { name: i18n.t('insert') }))
    expect(onApply).to.have.been.calledOnceWith(['key3'])
  })

  it('says when some references are missing', async function () {
    await renderModal()
    expect(screen.queryByText(/^Some references are missing/)).to.equal(null)
    cleanup()
    await renderModal([], true)
    screen.getByText(/^Some references are missing/)
  })
})
