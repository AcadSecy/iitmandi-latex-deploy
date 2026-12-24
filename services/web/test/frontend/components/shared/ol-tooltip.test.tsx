import { expect } from 'chai'
import sinon from 'sinon'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import OLTooltip from '@/shared/components/ol/ol-tooltip'
import { useState } from 'react'

describe('<OLTooltip />', function () {
  let clock: sinon.SinonFakeTimers | null = null

  afterEach(function () {
    clock?.restore()
    clock = null
  })

  it('cancels a pending hover tooltip when clicked before the delay expires', async function () {
    clock = sinon.useFakeTimers({ shouldAdvanceTime: false })
    render(
      <OLTooltip id="pending-click" description="Insert table">
        <button type="button">Table</button>
      </OLTooltip>
    )

    const button = screen.getByRole('button', { name: 'Table' })
    act(() => {
      button.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    })
    act(() => {
      clock!.tick(100)
    })
    expect(screen.queryByText('Insert table')).to.be.null

    act(() => {
      button.dispatchEvent(
        new MouseEvent('click', { bubbles: true, detail: 1 })
      )
    })
    act(() => {
      clock!.tick(500)
    })
    expect(screen.queryByText('Insert table')).to.be.null
  })

  it('does not reopen when focus returns after closing a dialog opened by click', async function () {
    function DialogButton() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <OLTooltip
            id="copy-project"
            description="Copy"
            overlayProps={{
              placement: 'top',
              trigger: ['hover', 'focus'],
              delay: 0,
            }}
          >
            <span>
              <button type="button" onClick={() => setOpen(true)}>
                Copy project
              </button>
            </span>
          </OLTooltip>
          {open && (
            <button type="button" onClick={() => setOpen(false)}>
              Close dialog
            </button>
          )}
        </>
      )
    }

    render(<DialogButton />)
    const copyButton = screen.getByRole('button', { name: 'Copy project' })

    // Simulate hovering and clicking Copy (wrapper span like project list)
    await userEvent.hover(copyButton)
    expect(await screen.findByText('Copy')).to.exist
    await userEvent.click(copyButton)
    expect(screen.queryByText('Copy')).to.be.null

    // Close dialog via Escape and restore focus programmatically like Modal
    await userEvent.keyboard('{Escape}')
    await userEvent.click(screen.getByRole('button', { name: 'Close dialog' }))
    act(() => {
      copyButton.focus()
    })
    expect(screen.queryByText('Copy')).to.be.null

    // Moving away and returning with Tab shows the tooltip for keyboard users
    await userEvent.tab()
    await userEvent.tab({ shift: true })
    await waitFor(() => {
      expect(screen.getByText('Copy')).to.exist
    })
  })

  it('hides with Escape and cancels a pending hover show', async function () {
    clock = sinon.useFakeTimers({ shouldAdvanceTime: false })
    render(
      <OLTooltip id="esc-test" description="Tip text">
        <button type="button">Action</button>
      </OLTooltip>
    )

    const button = screen.getByRole('button', { name: 'Action' })
    act(() => {
      button.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    })
    act(() => {
      clock!.tick(100)
    })
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
      )
    })
    act(() => {
      clock!.tick(500)
    })
    expect(screen.queryByText('Tip text')).to.be.null

    // Leave and re-enter to show, then Escape hides immediately
    act(() => {
      button.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }))
      button.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    })
    act(() => {
      clock!.tick(350)
    })
    expect(screen.getByText('Tip text')).to.exist

    act(() => {
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
      )
    })
    act(() => {
      clock!.tick(300)
    })
    expect(screen.queryByText('Tip text')).to.be.null
  })

  it('still reopens a click-triggered tooltip on click after Escape', async function () {
    render(
      <OLTooltip
        id="click-esc-test"
        description="Click tip"
        overlayProps={{ trigger: 'click', delay: 0 }}
      >
        <button type="button">Info</button>
      </OLTooltip>
    )

    const button = screen.getByRole('button', { name: 'Info' })
    await userEvent.click(button)
    expect(await screen.findByText('Click tip')).to.exist

    await userEvent.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByText('Click tip')).to.be.null
    })

    await userEvent.click(button)
    expect(await screen.findByText('Click tip')).to.exist
  })
})
