import { expect } from 'chai'
import sinon from 'sinon'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import {
  noWords,
  type Part,
  type SectionCount,
} from '../../frontend/js/count-sections'
import SectionWordsModal from '../../frontend/js/components/section-words-modal'

const part = (
  title: string,
  level: number,
  more: Partial<Part> = {}
): Part => ({
  type: 'heading',
  level,
  title,
  path: 'main.tex',
  line: 3,
  own: noWords(),
  ...more,
})

function sample(text = 300): SectionCount {
  const parts = [
    part('', 1, { type: 'abstract', own: { ...noWords(), abstract: 262 } }),
    part('Introduction', 2, { own: { ...noWords(), text, headers: 1 } }),
    part('Background', 3, {
      path: 'chapters/background.tex',
      line: 7,
      own: { ...noWords(), text: 100 },
    }),
  ]
  const total = noWords()
  for (const { own } of parts) {
    for (const kind of Object.keys(total) as 'text'[]) total[kind] += own[kind]
  }
  return { rootPath: 'main.tex', parts, total }
}

describe('<SectionWordsModal/>', function () {
  beforeEach(function () {
    resetMeta()
    localStorage.clear()
  })
  afterEach(function () {
    cleanup()
    sinon.restore()
    localStorage.clear()
  })

  function show(
    count: SectionCount | null | (() => Promise<SectionCount>) = sample(),
    day = new Date(2027, 0, 10, 12)
  ) {
    const load = sinon.spy(
      typeof count === 'function' ? count : async () => count
    )
    const openPlace = sinon.stub()
    const onClose = sinon.stub()
    const screen = render(
      <SectionWordsModal
        projectId="p1"
        projectName="My thesis"
        load={load}
        openPlace={openPlace}
        onClose={onClose}
        now={() => day}
      />
    )
    return { screen, load, openPlace, onClose }
  }

  const type = (input: HTMLElement, value: string) =>
    fireEvent.change(input, { target: { value } })

  it('shows each part with its words and opens its place', async function () {
    const { screen, openPlace } = show()
    await screen.findByRole('row', { name: /^Introduction 400 100%/ })
    screen.getByRole('row', { name: /^Background 100 25%/ })
    screen.getByRole('row', { name: /^Abstract 262 not in the total/ })
    fireEvent.click(screen.getByRole('button', { name: 'Background' }))
    expect(openPlace).to.have.been.calledOnceWith('chapters/background.tex', 7)
    fireEvent.click(screen.getByRole('button', { name: 'Main parts only' }))
    expect(screen.queryByRole('row', { name: /^Background/ })).to.equal(null)
  })

  it('shares the choice of what counts with the word count window', async function () {
    localStorage.setItem('word-count-total', '["text","headers"]')
    const { screen } = show()
    await screen.findByRole('row', { name: /^Introduction 401/ })
    fireEvent.click(screen.getByText('What counts:'))
    fireEvent.click(screen.getByRole('checkbox', { name: /Abstract/ }))
    screen.getByRole('row', { name: /^Abstract 262 40%/ })
    expect(JSON.parse(localStorage.getItem('word-count-total')!)).to.deep.equal(
      ['text', 'headers', 'abstract']
    )
    for (const name of [/Main text/, /Headers/, /Abstract/]) {
      fireEvent.click(screen.getByRole('checkbox', { name }))
    }
    screen.getByText('Nothing is chosen, so the total is 0.')
  })

  it('sets, changes and removes a limit, and keeps it', async function () {
    const { screen } = show()
    const open = () =>
      screen.getByRole('button', { name: /limit or goal for Abstract/ })
    await screen.findByRole('row', { name: /^Abstract/ })
    fireEvent.click(open())
    const words = screen.getByRole('textbox', { name: 'Words' })
    expect(document.activeElement).to.equal(words)
    expect(
      (screen.getByRole('combobox', { name: 'Kind' }) as HTMLSelectElement)
        .value
    ).to.equal('max')
    type(words, 'many')
    fireEvent.submit(words.closest('form')!)
    screen.getByText('Write a whole number, such as 20000.')
    type(words, '250')
    fireEvent.submit(words.closest('form')!)
    screen.getByText('at most 250 · 12 too many')
    expect(document.activeElement).to.equal(open())
    cleanup()

    const again = show().screen
    await again.findByText('at most 250 · 12 too many')
    fireEvent.click(
      again.getByRole('button', { name: /limit or goal for Abstract/ })
    )
    fireEvent.click(again.getByRole('button', { name: 'Remove' }))
    expect(again.queryByText(/at most 250/)).to.equal(null)
  })

  it('works out the words a day for a goal with a date', async function () {
    const { screen } = show()
    fireEvent.click(await screen.findByRole('button', { name: 'Set a goal' }))
    const words = screen.getByLabelText('Words for the whole document')
    type(words, '1,400')
    type(screen.getByLabelText('Due date (optional)'), '2027-01-19')
    fireEvent.submit(words.closest('form')!)
    screen.getByText('400 of 1,400 words')
    screen.getByText(/^1,000 words still to write · 100 a day until/)
    screen.getByText('Today: 0 of 100')
    cleanup()

    const later = show(sample(450)).screen
    await later.findByText(/^850 words still to write · 100 a day/)
    later.getByText('Today: 150 of 100. Well done!')
    cleanup()

    const late = show(sample(450), new Date(2027, 1, 1)).screen
    await late.findByText(/has passed$/)
    cleanup()

    const done = show(sample(5000)).screen
    await done.findByText(/^Goal reached before/)
  })

  it('counts what was added since the last time', async function () {
    const first = show().screen
    await first.findByText(/This is the first count/)
    cleanup()
    const second = show(sample(420), new Date(2027, 0, 12)).screen
    await second.findByText(/Counted each time you open this window/)
    const added = second.getByText('added today').closest('p')!
    expect(added.textContent).to.equal('120 added today')
    expect(second.getAllByText(/: 120 added$/)).to.have.length(1)
    expect(second.getAllByText(/: not counted$/)).to.have.length(12)
    cleanup()
    const third = show(sample(400), new Date(2027, 0, 13)).screen
    await third.findByText('removed today')
  })

  it('closes the form before the window with Escape', async function () {
    const { screen, onClose } = show()
    fireEvent.click(await screen.findByRole('button', { name: 'Set a goal' }))
    const input = screen.getByLabelText('Words for the whole document')
    fireEvent.keyDown(input, { key: 'Escape', code: 'Escape', keyCode: 27 })
    await screen.findByRole('button', { name: 'Set a goal' })
    expect(onClose).not.to.have.been.called
    fireEvent.keyDown(screen.getByRole('dialog'), {
      key: 'Escape',
      code: 'Escape',
      keyCode: 27,
    })
    expect(onClose).to.have.been.calledOnce
  })

  it('goes on when the storage is full', async function () {
    sinon
      .stub(window.localStorage.__proto__, 'setItem')
      .throws(new Error('full'))
    const { screen } = show()
    await screen.findByText(/Your browser could not keep this/)
    fireEvent.click(screen.getByRole('button', { name: 'Set a goal' }))
    const words = screen.getByLabelText('Words for the whole document')
    type(words, '500')
    fireEvent.submit(words.closest('form')!)
    screen.getByText('400 of 500 words')
  })

  it('goes on with damaged storage', async function () {
    localStorage.setItem('section-words:p1', '{"main.tex":{"days":"x"')
    localStorage.setItem('word-count-total', '{"a":1}')
    const { screen } = show()
    await screen.findByRole('row', { name: /^Introduction 400/ })
  })

  it('copies the table as text', async function () {
    const writeText = sinon.stub().resolves()
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })
    const { screen } = show()
    fireEvent.click(await screen.findByRole('button', { name: 'Copy as text' }))
    await screen.findByRole('button', { name: 'Copied' })
    const text: string = writeText.firstCall.args[0]
    expect(text).to.match(
      /^Words by section: My thesis\n.*400 words \(Main text\)/
    )
    expect(text).to.include('\nAbstract: 262 words, not in the total\n')
    expect(text).to.include(
      '\nIntroduction: 400 words, 100%\n    Background: 100 words, 25%\n'
    )
    writeText.rejects(new Error('not allowed'))
    fireEvent.click(screen.getByRole('button', { name: 'Copied' }))
    const area = await screen.findByLabelText('The table as text')
    expect((area as HTMLTextAreaElement).value).to.equal(text)
  })

  it('says what is missing', async function () {
    await show(null).screen.findByText(/No main file was found/)
    cleanup()
    const nothing = { rootPath: 'a.tex', parts: [], total: noWords() }
    await show(nothing).screen.findByText(/no words to count yet/)
    expect(localStorage.getItem('section-words:p1')).to.equal(null)
    cleanup()
    const plain = sample()
    plain.parts = [
      { ...plain.parts[1], type: 'front', title: '', own: plain.total },
    ]
    await show(plain).screen.findByText(/There are no headings yet/)
  })

  it('can try again when counting failed', async function () {
    let works = false
    const { screen, load } = show(async () => {
      if (!works) throw new Error('offline')
      return sample()
    })
    works = true
    sinon.stub(console, 'error')
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(load).to.have.been.calledTwice)
    await screen.findByRole('row', { name: /^Introduction/ })
  })
})
