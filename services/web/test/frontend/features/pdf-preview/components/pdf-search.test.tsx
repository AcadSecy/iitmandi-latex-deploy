import type { Context, ReactNode } from 'react'
import { useState } from 'react'
import { expect } from 'chai'
import sinon from 'sinon'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import {
  Command,
  CommandRegistryProvider,
  useCommandRegistry,
} from '@/features/ide-react/context/command-registry-context'
import { LayoutContext } from '@/shared/context/layout-context'
import { DetachCompileContext } from '@/shared/context/detach-compile-context'
import PdfSearch from '@/features/pdf-preview/components/pdf-search'
import { isFindShortcut } from '@/features/pdf-preview/util/pdf-search-shortcut'

class FakeSearch {
  options = { query: '', matchCase: false, wholeWords: false }
  result: any = { state: 'idle', current: 0, total: 0, page: null }
  container = document.createElement('div')
  listener = () => {}
  search = sinon.stub().callsFake(options => {
    this.options = options
  })

  step = sinon.stub()
  stop = sinon.stub()
  onResult(listener: () => void) {
    this.listener = listener
    return () => {}
  }

  report(state: string, current = 0, total = 0, page: number | null = null) {
    this.result = { state, current, total, page }
    act(() => this.listener())
  }
}

describe('<PdfSearch />', function () {
  let engine: FakeSearch
  let registry: Map<string, Command>
  const setView = sinon.stub()
  const setShowLogs = sinon.stub()

  function Registry() {
    registry = useCommandRegistry().registry
    return null
  }

  function Viewer() {
    const [opening, setOpening] = useState(0)
    return (
      <PdfSearch
        id="bar"
        search={engine as any}
        pdfJsWrapper={{ container: engine.container } as any}
        opening={opening}
        onOpen={() => setOpening(n => n + 1)}
        onClose={() => setOpening(0)}
      />
    )
  }

  function setup({ layout = {}, showLogs = false } = {}) {
    const contexts: [Context<any>, unknown][] = [
      [
        LayoutContext,
        { view: 'editor', pdfLayout: 'sideBySide', setView, ...layout },
      ],
      [DetachCompileContext, { showLogs, setShowLogs }],
    ]
    render(
      <CommandRegistryProvider>
        {contexts.reduceRight<ReactNode>(
          (children, [{ Provider }, value]) => (
            <Provider value={value}>{children}</Provider>
          ),
          <>
            <Registry />
            <Viewer />
          </>
        )}
      </CommandRegistryProvider>
    )
  }

  const run = () => act(() => registry.get('find-in-pdf')!.handler!({} as any))
  const input = () => screen.getByRole<HTMLInputElement>('textbox')

  beforeEach(function () {
    engine = new FakeSearch()
    engine.container.tabIndex = 0
    document.body.append(engine.container)
    setView.resetHistory()
    setShowLogs.resetHistory()
  })

  afterEach(function () {
    cleanup()
    engine.container.remove()
  })

  it('opens with the command, with the cursor in it', function () {
    setup()
    expect(screen.queryByRole('search')).to.equal(null)
    run()
    screen.getByRole('search', { name: 'Find in the PDF' })
    expect(document.activeElement === input()).to.equal(true)
    expect(setView).not.to.have.been.called
  })

  it('shows the PDF first when the editor or the logs are in its place', function () {
    setup({ layout: { pdfLayout: 'flat' }, showLogs: true })
    run()
    expect(setView).to.have.been.calledOnceWith('pdf')
    expect(setShowLogs).to.have.been.calledOnceWith(false)
  })

  it('shows the PDF on a phone, whatever the layout of the computer', function () {
    setup({ layout: { mobilePane: 'code' } })
    run()
    expect(setView).to.have.been.calledOnceWith('pdf')
  })

  it('searches while typing and goes on with Enter', async function () {
    setup()
    run()
    fireEvent.change(input(), { target: { value: 'beam' } })
    expect(engine.search.lastCall.args).to.deep.equal([
      { query: 'beam', matchCase: false, wholeWords: false },
      { still: false },
    ])
    engine.report('found', 3, 17, 5)
    await screen.findByText('3 of 17')
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).to.equal(
        'Match 3 of 17, page 5'
      )
    )
    fireEvent.keyDown(input(), { key: 'Enter' })
    fireEvent.keyDown(input(), { key: 'Enter', shiftKey: true })
    const next = screen.getByRole('button', { name: 'Next match' })
    next.focus()
    fireEvent.click(next)
    expect(document.activeElement === next).to.equal(true)
    fireEvent.click(screen.getByRole('button', { name: 'Previous match' }))
    expect(
      engine.step.args.map(([previous]) => Boolean(previous))
    ).to.deep.equal([false, true, false, true])
  })

  it('has switches for case and whole words', function () {
    setup()
    run()
    fireEvent.change(input(), { target: { value: 'beam' } })
    for (const name of ['Match case', 'Whole words only']) {
      const button = screen.getByRole('button', { name })
      expect(button.getAttribute('aria-pressed')).to.equal('false')
      fireEvent.click(button)
      expect(button.getAttribute('aria-pressed')).to.equal('true')
    }
    expect(engine.options).to.deep.equal({
      query: 'beam',
      matchCase: true,
      wholeWords: true,
    })
  })

  it('says when nothing was found', async function () {
    setup()
    run()
    fireEvent.change(input(), { target: { value: 'zzz' } })
    engine.report('none')
    await waitFor(() =>
      expect(input().getAttribute('aria-invalid')).to.equal('true')
    )
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).to.equal('Not found')
    )
    expect(
      screen
        .getByRole('button', { name: 'Next match' })
        .getAttribute('aria-disabled')
    ).to.equal('true')
  })

  it('closes with Escape, gives the focus to the PDF and keeps the word', function () {
    setup()
    run()
    fireEvent.change(input(), { target: { value: 'beam' } })
    fireEvent.keyDown(input(), { key: 'Escape' })
    expect(screen.queryByRole('search')).to.equal(null)
    expect(engine.stop).to.have.been.called
    expect(document.activeElement === engine.container).to.equal(true)
    run()
    expect(input().value).to.equal('beam')
    expect(engine.search.lastCall.args[1]).to.deep.equal({ still: true })
  })

  it('takes the shortcut without a click only when there is just the PDF', function () {
    const press = () =>
      fireEvent.keyDown(document.body, { key: 'f', ctrlKey: true })
    setup()
    expect(press()).to.equal(true)
    expect(screen.queryByRole('search')).to.equal(null)
  })

  it('takes the shortcut in the window of its own', function () {
    setup({ layout: { detachRole: 'detached' } })
    expect(
      fireEvent.keyDown(document.body, { key: 'f', ctrlKey: true })
    ).to.equal(false)
    screen.getByRole('search')
  })

  it('knows the shortcut', function () {
    const press = (init: KeyboardEventInit) =>
      isFindShortcut(new KeyboardEvent('keydown', { key: 'f', ...init }))
    expect(press({ ctrlKey: true })).to.equal(true)
    expect(press({ ctrlKey: true, shiftKey: true })).to.equal(false)
    expect(press({ ctrlKey: true, altKey: true })).to.equal(false)
    expect(press({})).to.equal(false)
    expect(press({ ctrlKey: true, key: 'g' })).to.equal(false)
  })
})
