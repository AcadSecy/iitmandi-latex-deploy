import { expect } from 'chai'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import CommandPaletteRoot from '@/features/command-palette/components/command-palette-root'
import { renderWithEditorContext } from '../../helpers/render-with-context'
import { resetMeta } from '../../helpers/reset-meta'

// The command palette is mounted by IdePage when the `command-palette` flag is
// enabled. It only searches what the editor already has (the file tree, the
// command registry and line numbers), without any request to the server.
describe('<CommandPaletteRoot />', function () {
  function pressCommandPaletteShortcut() {
    fireEvent.keyDown(window, { key: 'p', ctrlKey: true, metaKey: true })
  }

  const searchBox = () =>
    screen.findByRole('textbox', { name: 'Command palette search' })

  beforeEach(function () {
    // earlier tests in the same run may replace the meta defaults
    resetMeta()
    window.metaAttributesCache.set('ol-preventCompileOnLoad', true)
    window.metaAttributesCache.set('ol-splitTestVariants', {
      'command-palette': 'enabled',
    })
  })

  afterEach(function () {
    window.metaAttributesCache.delete('ol-splitTestVariants')
  })

  it('opens with the keyboard shortcut and lists project files', async function () {
    renderWithEditorContext(<CommandPaletteRoot />)
    expect(screen.queryByRole('textbox')).to.not.exist

    pressCommandPaletteShortcut()

    await searchBox()
    screen.getByRole('menuitem', { name: 'main.tex' })
  })

  it('shows no matches for an unknown query', async function () {
    renderWithEditorContext(<CommandPaletteRoot />)
    pressCommandPaletteShortcut()

    fireEvent.change(await searchBox(), {
      target: { value: 'zzzz-no-such-thing' },
    })

    await screen.findByText('No matches')
  })

  it('closes when the shortcut is pressed again', async function () {
    renderWithEditorContext(<CommandPaletteRoot />)
    pressCommandPaletteShortcut()
    await searchBox()

    pressCommandPaletteShortcut()

    await waitFor(() => expect(screen.queryByRole('textbox')).to.not.exist)
  })

  it('closes when the close button is pressed even with a long Hindi query', async function () {
    renderWithEditorContext(<CommandPaletteRoot />)
    pressCommandPaletteShortcut()
    fireEvent.change(await searchBox(), {
      target: { value: 'शोध पत्र '.repeat(120) },
    })
    await screen.findByText('No matches')

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))

    await waitFor(() => expect(screen.queryByRole('textbox')).to.not.exist)
  })

  it('does not open when the keydown event was already handled (for example Emacs Ctrl+P)', async function () {
    renderWithEditorContext(<CommandPaletteRoot />)
    const event = new KeyboardEvent('keydown', {
      key: 'p',
      ctrlKey: true,
      metaKey: true,
      bubbles: true,
      cancelable: true,
    })
    event.preventDefault()

    window.dispatchEvent(event)
    await new Promise(resolve => window.setTimeout(resolve, 50))

    expect(screen.queryByRole('textbox')).to.not.exist
  })

  it('does not open when Shift or Alt is held with the shortcut', async function () {
    renderWithEditorContext(<CommandPaletteRoot />)

    fireEvent.keyDown(window, {
      key: 'p',
      ctrlKey: true,
      metaKey: true,
      shiftKey: true,
    })
    await new Promise(resolve => window.setTimeout(resolve, 50))
    expect(screen.queryByRole('textbox')).to.not.exist

    fireEvent.keyDown(window, {
      key: 'p',
      ctrlKey: true,
      metaKey: true,
      altKey: true,
    })
    await new Promise(resolve => window.setTimeout(resolve, 50))
    expect(screen.queryByRole('textbox')).to.not.exist
  })
})
