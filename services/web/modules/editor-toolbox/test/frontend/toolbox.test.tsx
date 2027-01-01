import { useEffect } from 'react'
import { expect } from 'chai'
import sinon from 'sinon'
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  Command,
  useCommandRegistry,
} from '@/features/ide-react/context/command-registry-context'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { useRailContext } from '@/features/ide-react/context/rail-context'
import { useLayoutContext } from '@/shared/context/layout-context'
import { renderWithEditorContext } from '../../../../test/frontend/helpers/render-with-context'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import {
  forgetCache,
  getMemory,
  remember,
  toggleFavourite,
} from '../../frontend/js/memory'
import ToolboxCommands from '../../frontend/js/components/toolbox-commands'
import toolboxRailEntry from '../../frontend/js/toolbox-rail-entry'
import { ToolbarMenuBar } from '@/features/ide-react/components/toolbar/menu-bar'
import ToolboxDot from '../../frontend/js/components/toolbox-dot'
import ToolboxPanel from '../../frontend/js/components/toolbox-panel'
import ToolboxPointer, {
  POINT_AFTER,
  POINT_FOR,
} from '../../frontend/js/components/toolbox-pointer'

let registry: Map<string, Command>
let selectedTab: string

function Commands({ ids, handler }: { ids: string[]; handler: () => void }) {
  registry = useCommandRegistry().registry
  selectedTab = useRailContext().selectedTab
  useCommandProvider(
    () => ids.map(id => ({ id, label: id, handler })),
    [ids, handler]
  )
  return null
}

function Phone() {
  const { setMobilePane } = useLayoutContext()
  useEffect(() => setMobilePane('code'), [setMobilePane])
  return null
}

const TEX = ['insert-inline-math', 'insert-qr-code', 'insert-plot']
const main = (name: string | RegExp) =>
  screen
    .getAllByRole('button', { name })
    .find(button => button.classList.contains('toolbox-tile-main'))!

describe('toolbox', function () {
  let handler: sinon.SinonStub

  beforeEach(function () {
    resetMeta()
    window.localStorage.clear()
    forgetCache()
    handler = sinon.stub()
  })
  afterEach(function () {
    cleanup()
    sinon.restore()
    window.localStorage.clear()
    forgetCache()
    resetMeta()
  })

  function renderPanel(ids = TEX, options = {}) {
    return renderWithEditorContext(
      <>
        <Commands ids={ids} handler={handler} />
        <ToolboxPanel />
      </>,
      options
    )
  }

  describe('panel', function () {
    it('groups the tools and runs the command of a tile', function () {
      renderPanel()
      const group = screen.getByRole('region', { name: 'Draw and insert' })
      within(group).getByText('Plot')
      // no tile for a command that this server does not have
      expect(screen.queryByText('Circuit')).to.equal(null)
      fireEvent.click(main(/^Plot/))
      expect(handler).to.have.been.calledOnce
      expect(handler.firstCall.args[0]).to.deep.equal({ location: 'toolbox' })
    })

    it('marks a new tool until it was opened', function () {
      renderPanel()
      expect(main(/^QR code/).textContent).to.include('New')
      expect(main(/^Plot/).textContent).not.to.include('New')
      fireEvent.click(main(/^QR code/))
      expect(main(/^QR code/).textContent).not.to.include('New')
      forgetCache()
      expect(getMemory().used).to.deep.equal(['qr-code'])
    })

    it('says why a tool cannot be used, and does not run it', function () {
      renderPanel(['word_count'])
      const plot = main(/^Plot/)
      expect(plot.getAttribute('aria-disabled')).to.equal('true')
      expect(plot.textContent).to.include('Open a .tex file')
      fireEvent.click(plot)
      expect(handler).not.to.have.been.called
      expect(getMemory().used).to.deep.equal([])
    })

    it('hides the insert tools from somebody who can only read', function () {
      renderPanel(['project-map'], { permissionsLevel: 'readOnly' })
      expect(screen.queryByText('Plot')).to.equal(null)
      screen.getByText('Project map')
    })

    it('opens a tab of the rail', function () {
      renderPanel()
      fireEvent.click(main(/^Project health/))
      expect(selectedTab).to.equal('project-health')
    })

    it('puts favourites on top and remembers them', function () {
      renderPanel()
      expect(screen.queryByRole('region', { name: 'Favourites' })).to.equal(
        null
      )
      const star = () =>
        screen.getAllByRole('button', { name: 'Favourite: Plot' })
      fireEvent.click(star()[0])
      const group = screen.getByRole('region', { name: 'Favourites' })
      within(group).getByText('Plot')
      expect(
        star().map(button => button.getAttribute('aria-pressed'))
      ).to.deep.equal(['true', 'true'])
      forgetCache()
      expect(getMemory().favourites).to.deep.equal(['plot'])
      fireEvent.click(star()[0])
      expect(screen.queryByRole('region', { name: 'Favourites' })).to.equal(
        null
      )
    })

    it('finds a tool by an everyday word, and Enter opens it', async function () {
      renderPanel()
      const input = screen.getByRole('searchbox', {
        name: 'Search the toolbox',
      })
      await userEvent.type(input, 'chart')
      expect(screen.queryByText('Draw and insert')).to.equal(null)
      await userEvent.type(input, '{Enter}')
      expect(handler).to.have.been.calledOnce
      await userEvent.type(input, '{Escape}')
      expect((input as HTMLInputElement).value).to.equal('')
      screen.getByText('Draw and insert')
    })

    it('shows the lines to write where there is no tool, and copies them', async function () {
      const writeText = sinon.stub().resolves()
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText },
        configurable: true,
      })
      renderPanel()
      fireEvent.change(screen.getByRole('searchbox'), {
        target: { value: 'landscape' },
      })
      const lines = screen.getByRole('group', {
        name: 'Before \\begin{document}',
      })
      expect(lines.querySelector('code')!.textContent).to.equal(
        '\\usepackage{pdflscape}'
      )
      fireEvent.click(within(lines).getByRole('button', { name: /copy/i }))
      expect(writeText).to.have.been.calledOnceWith('\\usepackage{pdflscape}')
      await waitFor(() => within(lines).getByText('check'))
    })

    it('offers the guide when nothing is found', function () {
      renderPanel()
      fireEvent.change(screen.getByRole('searchbox'), {
        target: { value: 'zzqxv' },
      })
      expect(
        screen
          .getByRole('link', { name: 'Open the guide' })
          .getAttribute('href')
      ).to.equal('/learn')
    })

    it('moves with the arrow keys from the search through the tiles', function () {
      renderPanel()
      const input = screen.getByRole('searchbox')
      input.focus()
      fireEvent.keyDown(input, { key: 'ArrowDown' })
      const plot = main(/^Plot/)
      expect(document.activeElement).to.equal(plot)
      fireEvent.keyDown(plot, { key: 'ArrowRight' })
      expect(document.activeElement).to.equal(main(/^QR code/))
      fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
      fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
      expect(document.activeElement).to.equal(input)
    })
  })

  describe('commands', function () {
    const renderCommands = (options = {}, ids = TEX, phone = false) =>
      renderWithEditorContext(
        <>
          <Commands ids={ids} handler={handler} />
          {phone && <Phone />}
          <ToolboxCommands />
        </>,
        options
      )
    const openToolbox = () =>
      act(() => registry.get('open-toolbox')!.handler!({}))

    it('opens the tab in the rail', function () {
      renderCommands()
      openToolbox()
      expect(selectedTab).to.equal('toolbox')
      expect(screen.queryByRole('dialog')).to.equal(null)
    })

    it('opens a dialog on a phone, and the tool after it has closed', async function () {
      renderCommands({}, TEX, true)
      openToolbox()
      const dialog = await screen.findByRole('dialog', { name: 'Toolbox' })
      expect(within(dialog).queryByText('Project health')).to.equal(null)
      fireEvent.click(main(/^Plot/))
      await waitFor(() => expect(handler).to.have.been.calledOnce)
      expect(screen.queryByRole('dialog')).to.equal(null)
      expect(selectedTab).not.to.equal('toolbox')
    })

    it('opens a dialog in focus mode too', async function () {
      renderCommands({ layoutContext: { view: 'editor', focusMode: true } })
      openToolbox()
      await screen.findByRole('dialog', { name: 'Toolbox' })
    })

    it('is not there in the history or when it is switched off', function () {
      renderCommands({ layoutContext: { view: 'history' } })
      expect(registry.has('open-toolbox')).to.be.false
      cleanup()
      window.metaAttributesCache.set('ol-ExposedSettings', {
        ...window.metaAttributesCache.get('ol-ExposedSettings'),
        editorToolsOff: ['editor-toolbox'],
      } as any)
      renderCommands()
      expect(registry.has('open-toolbox')).to.be.false
    })

    it('gives handwriting and the presenter view a command where they work', function () {
      const heard = sinon.stub()
      window.addEventListener('handwriting-input:open', heard)
      renderCommands()
      expect(registry.has('toolbox-handwriting')).to.be.false
      expect(registry.has('toolbox-presenter-view')).to.be.false
      cleanup()
      window.metaAttributesCache.set('ol-ExposedSettings', {
        ...window.metaAttributesCache.get('ol-ExposedSettings'),
        handwritingEnabled: true,
      } as any)
      renderCommands({}, [...TEX, 'view-pdf-presentation-mode'])
      expect(registry.has('toolbox-presenter-view')).to.be.true
      act(() => registry.get('toolbox-handwriting')!.handler!({}))
      expect(heard).to.have.been.calledOnce
      window.removeEventListener('handwriting-input:open', heard)
      cleanup()
      renderCommands({ permissionsLevel: 'review' })
      expect(registry.has('toolbox-handwriting')).to.be.false
    })
  })

  it('is in the menu of a phone, which has no rail', async function () {
    renderWithEditorContext(
      <>
        <Commands ids={TEX} handler={handler} />
        <Phone />
        <ToolboxCommands />
        <ToolbarMenuBar mobile />
      </>
    )
    fireEvent.click(screen.getByRole('button', { name: 'More options' }))
    fireEvent.click(
      await screen.findByRole('menuitem', { name: 'Toolbox (all tools)' })
    )
    const dialog = await screen.findByRole('dialog')
    within(dialog).getByText('QR code')
  })

  it('loads the panel when its tab is opened', async function () {
    renderWithEditorContext(<>{toolboxRailEntry.component}</>)
    await screen.findByRole('searchbox')
  })

  describe('pointer', function () {
    let clock: sinon.SinonFakeTimers
    let tab: HTMLButtonElement

    beforeEach(function () {
      clock = sinon.useFakeTimers({
        toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
      })
      tab = document.createElement('button')
      document.body.append(tab)
      Object.defineProperty(tab, 'offsetParent', {
        value: document.body,
        configurable: true,
      })
    })
    afterEach(function () {
      cleanup()
      clock.restore()
      tab.remove()
    })

    const renderPointer = (phone = false) =>
      renderWithEditorContext(
        <>
          <Commands ids={[]} handler={handler} />
          {phone && <Phone />}
          <ToolboxDot />
          <ToolboxPointer ref={{ current: tab }} />
        </>
      )
    const wait = (time: number) => act(() => clock.tick(time))
    const pointer = () => screen.queryByText('This is your toolbox')

    it('shows once, takes no focus and goes away by itself', function () {
      renderPointer()
      const focused = document.activeElement
      expect(pointer()).to.equal(null)
      wait(POINT_AFTER)
      expect(pointer()).not.to.equal(null)
      expect(document.activeElement).to.equal(focused)
      expect(getMemory().pointed).to.be.true
      wait(POINT_FOR)
      expect(pointer()).to.equal(null)
      wait(POINT_AFTER * 5)
      expect(pointer()).to.equal(null)
    })

    it('leads to the toolbox, and the dot goes', function () {
      const { container } = renderPointer()
      expect(container.querySelector('.toolbox-dot')).not.to.equal(null)
      wait(POINT_AFTER)
      fireEvent.click(screen.getByRole('button', { name: 'Show me' }))
      expect(selectedTab).to.equal('toolbox')
      expect(pointer()).to.equal(null)
      act(() => remember({ opened: true }))
      expect(container.querySelector('.toolbox-dot')).to.equal(null)
    })

    it('waits while a dialog is open or the tab is out of sight', function () {
      const dialog = document.createElement('div')
      dialog.className = 'modal show'
      document.body.append(dialog)
      renderPointer()
      wait(POINT_AFTER)
      expect(pointer()).to.equal(null)
      dialog.remove()
      Object.defineProperty(tab, 'offsetParent', { value: null })
      wait(POINT_AFTER)
      expect(pointer()).to.equal(null)
      expect(getMemory().pointed).to.be.false
    })

    it('does not show on a phone or to somebody who knows the toolbox', function () {
      renderPointer(true)
      wait(POINT_AFTER)
      expect(pointer()).to.equal(null)
      cleanup()
      remember({ opened: true })
      renderPointer()
      wait(POINT_AFTER)
      expect(pointer()).to.equal(null)
    })
  })

  it('reads whatever is in the storage without falling over', function () {
    for (const stored of ['null', '7', '{"favourites":7,"used":[1,"plot"]}']) {
      window.localStorage.setItem('editor-toolbox', stored)
      forgetCache()
      expect(getMemory().favourites).to.deep.equal([])
      expect(getMemory().opened).to.be.false
    }
    expect(getMemory().used).to.deep.equal(['plot'])
    toggleFavourite('plot')
    expect(getMemory()).to.deep.include({
      favourites: ['plot'],
      used: ['plot'],
    })
  })
})
