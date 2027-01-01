import { expect } from 'chai'
import sinon from 'sinon'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import { readDocument } from '../../frontend/js/read-document'
import ProjectMapDialog from '../../frontend/js/components/project-map-dialog'
import { sampleThesis } from './sample-thesis'

/** Enough of a canvas for the map; it notes the texts that are drawn */
function fakeCanvas(texts: string[]) {
  const context: Record<string, unknown> = {
    measureText: (text: string) => ({ width: text.length * 6 }),
    fillText: (text: string) => texts.push(text),
  }
  return new Proxy(context, {
    get: (target, name: string) => target[name] ?? (() => {}),
    set: (target, name: string, value) => {
      target[name] = value
      return true
    },
  })
}

describe('<ProjectMapDialog/>', function () {
  let texts: string[]

  beforeEach(function () {
    resetMeta()
    texts = []
    sinon
      .stub(HTMLCanvasElement.prototype, 'getContext')
      .callsFake((() => fakeCanvas(texts)) as any)
    sinon.stub(HTMLElement.prototype, 'clientWidth').get(() => 900)
    sinon.stub(HTMLElement.prototype, 'clientHeight').get(() => 600)
  })
  afterEach(function () {
    cleanup()
    sinon.restore()
  })

  async function open(
    files: Map<string, string> = sampleThesis({
      chapters: 3,
      sections: 2,
      figures: 10,
      papers: 8,
    }),
    root: string | null = 'main.tex'
  ) {
    const openPlace = sinon.stub()
    const onClose = sinon.stub()
    render(
      <ProjectMapDialog
        projectName="My project"
        theme="light"
        load={() => readDocument(files, root)}
        openPlace={openPlace}
        pictureOf={paths => (paths.length ? '/picture.png' : null)}
        onClose={onClose}
      />
    )
    await waitFor(() => expect(screen.queryByText('The map is ready')).to.exist)
    return { openPlace, onClose }
  }
  const panel = () =>
    screen.getByRole('complementary', { name: 'Details and findings' })

  it('draws the map with the names of the chapters', async function () {
    await open()
    screen.getByRole('application', { name: 'Project map' })
    await waitFor(() => expect(texts).to.include('1 Introduction'))
    screen.getByText(
      /^Landslides in the Western Himalaya · .* words · 10 figures/
    )
  })

  it('shows what stands out, and opens the card of an item', async function () {
    const { openPlace } = await open()
    // The sample never mentions every ninth figure
    within(panel()).getByText('Figures and tables never mentioned')
    fireEvent.click(
      within(panel()).getByRole('button', { name: /^Figure 3\.\d/ })
    )
    within(panel()).getByRole('heading', {
      name: 'Movement of the slope in season 9',
    })
    within(panel()).getByText('fig:9')
    expect(panel().querySelector('img')!.getAttribute('src')).to.equal(
      '/picture.png'
    )
    fireEvent.click(screen.getByRole('button', { name: 'Open in the editor' }))
    const [place] = openPlace.firstCall.args
    expect(place.path).to.equal('chapters/chapter3.tex')
    expect(place.line).to.be.greaterThan(10)
  })

  it('shows for a figure where it is mentioned and goes on from there', async function () {
    await open()
    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'fig:1' },
    })
    fireEvent.click(await within(panel()).findByText('Figure 1.1'))
    within(panel()).getByRole('heading', { name: /^Mentioned in/ })
    fireEvent.click(
      within(panel()).getByRole('button', { name: /1\.1 Part 1/ })
    )
    within(panel()).getByRole('heading', { name: '1.1 Part 1 of chapter 1' })
    within(panel()).getByRole('heading', { name: /^Contains/ })
  })

  it('closes the card with Escape before it closes the dialog', async function () {
    const { onClose } = await open()
    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'introduction' },
    })
    fireEvent.click(await within(panel()).findByText('1 Introduction'))
    const dialog = screen.getByRole('dialog')
    fireEvent.keyDown(dialog, { key: 'Escape', code: 'Escape' })
    await waitFor(() =>
      expect(within(panel()).queryByText('Open in the editor')).to.equal(null)
    )
    fireEvent.keyDown(dialog, { key: 'Escape', code: 'Escape' })
    await waitFor(() =>
      expect(
        (screen.getByRole('searchbox') as HTMLInputElement).value
      ).to.equal('')
    )
    expect(onClose).not.to.have.been.called
    fireEvent.keyDown(dialog, { key: 'Escape', code: 'Escape' })
    expect(onClose).to.have.been.calledOnce
  })

  it('has the same as a list, with the filters and the search', async function () {
    await open()
    const mapTab = screen.getByRole('tab', { name: 'Map' })
    fireEvent.keyDown(mapTab, { key: 'ArrowLeft' })
    expect(
      screen.getByRole('tab', { name: 'List' }).getAttribute('aria-selected')
    ).to.equal('true')
    const list = () => screen.getByRole('tabpanel')
    expect(within(list()).getAllByRole('button').length).to.be.greaterThan(30)
    within(list()).getByRole('button', { name: /^Figure 1\.1/ })
    const figures = screen.getByRole('button', { name: /^Figures 10/ })
    fireEvent.click(figures)
    expect(figures.getAttribute('aria-pressed')).to.equal('false')
    expect(
      within(list()).queryByRole('button', { name: /^Figure 1\.1/ })
    ).to.equal(null)
    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'tab:2' },
    })
    await waitFor(() =>
      expect(within(list()).getAllByRole('button')).to.have.length(1 + 1)
    )
  })

  it('compares the chapters in a table', async function () {
    await open()
    fireEvent.click(screen.getByRole('tab', { name: 'Chapters' }))
    const row = screen.getByRole('row', { name: /^1 Introduction/ })
    const cells = within(row).getAllByRole('cell')
    expect(cells).to.have.length(5)
    expect(cells[1].querySelector('.project-map-value')!.textContent).to.equal(
      '3'
    )
    fireEvent.click(within(row).getByRole('button'))
    within(panel()).getByRole('button', { name: 'Show on the map' })
  })

  it('moves from item to item with the arrow keys', async function () {
    const { openPlace } = await open()
    const canvas = screen.getByRole('application')
    fireEvent.keyDown(canvas, { key: 'ArrowRight' })
    within(panel()).getByRole('button', { name: 'Open in the editor' })
    fireEvent.keyDown(canvas, { key: 'Enter' })
    expect(openPlace).to.have.been.calledOnce
  })

  it('saves an SVG picture', async function () {
    await open()
    const create = sinon.stub()
    create.returns('blob:x')
    const { createObjectURL } = URL
    URL.createObjectURL = create
    // stays, because the dialog frees the address some seconds later
    URL.revokeObjectURL ??= () => {}
    const click = sinon.stub(HTMLAnchorElement.prototype, 'click')
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Save as picture' }))
      fireEvent.click(await screen.findByRole('menuitem', { name: /^SVG/ }))
      await waitFor(() => expect(click).to.have.been.calledOnce)
      expect(create.firstCall.args[0].type).to.equal('image/svg+xml')
      expect(
        (click.firstCall.thisValue as HTMLAnchorElement).download
      ).to.equal('Landslides-in-the-Western-Himalaya-map.svg')
    } finally {
      Object.assign(URL, { createObjectURL })
    }
  })

  it('explains itself for a new project', async function () {
    await open(
      new Map([
        [
          'main.tex',
          '\\documentclass{article}\\begin{document}x\\end{document}',
        ],
      ])
    )
    screen.getByRole('heading', { name: 'Your map grows with your document' })
    expect(screen.queryByRole('application')).to.equal(null)
  })

  it('says so when the project cannot be read, and tries again', async function () {
    let attempts = 0
    render(
      <ProjectMapDialog
        projectName="My project"
        theme="light"
        load={() =>
          attempts++
            ? readDocument(new Map(), null)
            : Promise.reject(new Error('offline'))
        }
        openPlace={() => {}}
        pictureOf={() => null}
        onClose={() => {}}
      />
    )
    await screen.findByText(/^The project could not be read/)
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await screen.findByText('Your map grows with your document')
  })

  it('aborts reading when the dialog closes', function () {
    let seen: AbortSignal | undefined
    const { unmount } = render(
      <ProjectMapDialog
        projectName="My project"
        theme="light"
        load={signal => {
          seen = signal
          return new Promise(() => {})
        }}
        openPlace={() => {}}
        pictureOf={() => null}
        onClose={() => {}}
      />
    )
    expect(seen?.aborted).to.be.false
    unmount()
    expect(seen?.aborted).to.be.true
  })
})
