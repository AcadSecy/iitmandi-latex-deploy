import { expect } from 'chai'
import sinon from 'sinon'
import fetchMock from 'fetch-mock'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import { renderWithEditorContext } from '../../../../test/frontend/helpers/render-with-context'
import { useCommandRegistry } from '@/features/ide-react/context/command-registry-context'
import HelpSearchModal from '../../frontend/js/components/help-search-modal'
import HelpSearchController from '../../frontend/js/components/help-search-controller'
import { forgetGuide } from '../../frontend/js/guide'
import { PAGE } from './page'

const type = (text: string) =>
  fireEvent.change(screen.getByRole('combobox'), { target: { value: text } })

describe('<HelpSearchModal/>', function () {
  beforeEach(function () {
    resetMeta()
    forgetGuide()
  })
  afterEach(function () {
    cleanup()
    fetchMock.removeRoutes().clearHistory()
    sinon.restore()
  })

  it('loads the guide once, finds an answer and shows it', async function () {
    fetchMock.get('express:/learn', { body: PAGE })
    const { unmount } = render(<HelpSearchModal onClose={() => {}} />)
    await screen.findByRole('option', { name: 'Common questions' })
    expect(screen.getAllByRole('option')).to.have.length(3)

    type('excel')
    await screen.findByText('1 answer')
    await screen.findByRole('heading', { name: 'Tables from Excel' })
    const link = screen.getByRole('link', { name: /Open in the guide/ })
    expect(link.getAttribute('href')).to.equal('/learn#paste')
    expect(link.getAttribute('target')).to.equal('_blank')

    unmount()
    render(<HelpSearchModal onClose={() => {}} />)
    await screen.findByRole('option', { name: 'Common questions' })
    expect(fetchMock.callHistory.calls(/\/learn/)).to.have.length(1)
  })

  it('works with the keys alone', async function () {
    fetchMock.get('express:/learn', { body: PAGE })
    render(<HelpSearchModal onClose={() => {}} />)
    await screen.findByRole('option', { name: 'Common questions' })
    const field = screen.getByRole('combobox')
    fireEvent.keyDown(field, { key: 'ArrowDown' })
    await screen.findByRole('heading', { name: 'Sharing and collaborating' })
    fireEvent.keyDown(field, { key: 'ArrowDown' })
    await screen.findByRole('heading', { name: /Insert equations/ })
    expect(field.getAttribute('aria-activedescendant')).to.equal(
      'help-search-option-inserting'
    )
    // the sections inside, and a link from one section to another
    fireEvent.click(screen.getByRole('button', { name: 'Hindi in a template' }))
    await screen.findByText(/polyglossia/)
  })

  it('helps when nothing is found', async function () {
    fetchMock.get('express:/learn', { body: PAGE })
    render(<HelpSearchModal onClose={() => {}} />)
    await screen.findByRole('option', { name: 'Common questions' })
    type('quantum')
    await screen.findByText('Nothing found for "quantum"')
    fireEvent.click(screen.getByRole('button', { name: 'Hindi' }))
    await screen.findByRole('heading', { name: 'Hindi in a template' })
  })

  it('offers to try again when the page does not load', async function () {
    fetchMock.getOnce('express:/learn', 500)
    render(<HelpSearchModal onClose={() => {}} />)
    await screen.findByText(/could not be loaded/)
    expect(
      screen.getByRole('link', { name: /whole guide/ }).getAttribute('href')
    ).to.equal('/learn')
    fetchMock.removeRoutes()
    fetchMock.get('express:/learn', { body: PAGE })
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await screen.findByRole('option', { name: 'Common questions' })
  })
})

function OpenButton() {
  const command = useCommandRegistry().registry.get('search-help')
  return command ? (
    <button onClick={() => command.handler?.({ location: 'menu-bar' })}>
      open it
    </button>
  ) : null
}

describe('<HelpSearchController/>', function () {
  beforeEach(function () {
    resetMeta()
    forgetGuide()
  })
  afterEach(function () {
    cleanup()
    fetchMock.removeRoutes().clearHistory()
  })

  it('opens from its command, and loads nothing before', async function () {
    fetchMock.get('express:/learn', { body: PAGE })
    renderWithEditorContext(
      <>
        <HelpSearchController />
        <OpenButton />
      </>
    )
    const button = await screen.findByRole('button', { name: 'open it' })
    expect(fetchMock.callHistory.called('express:/learn')).to.equal(false)
    fireEvent.click(button)
    await screen.findByRole('option', { name: 'Common questions' })
  })

  it('is not there when the server leaves it out', function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      editorToolsOff: ['help-search'],
    } as any)
    renderWithEditorContext(
      <>
        <HelpSearchController />
        <OpenButton />
      </>
    )
    expect(screen.queryByRole('button', { name: 'open it' })).to.equal(null)
  })
})
