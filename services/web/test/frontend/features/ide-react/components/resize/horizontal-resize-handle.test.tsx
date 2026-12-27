import { expect } from 'chai'
import sinon from 'sinon'
import { fireEvent, render, screen } from '@testing-library/react'
import { Panel, PanelGroup } from 'react-resizable-panels'
import { HorizontalResizeHandle } from '@/features/ide-react/components/resize/horizontal-resize-handle'

describe('<HorizontalResizeHandle />', function () {
  it('places interactive children beside the separator instead of inside it', function () {
    const onToggle = sinon.stub()
    const { container } = render(
      <PanelGroup direction="horizontal">
        <Panel id="left" order={1} defaultSize={50} minSize={10}>
          <div>Left</div>
        </Panel>
        <HorizontalResizeHandle id="divider" className="custom-handle">
          <button type="button" onClick={onToggle}>
            Hide panel
          </button>
        </HorizontalResizeHandle>
        <Panel id="right" order={2} defaultSize={50} minSize={10}>
          <div>Right</div>
        </Panel>
      </PanelGroup>
    )

    const separator = screen.getByRole('separator')
    const button = screen.getByRole('button', { name: 'Hide panel' })

    expect(separator.contains(button)).to.equal(false)
    expect(separator.getAttribute('tabindex')).to.equal('0')
    expect(
      container.querySelector('.horizontal-resize-handle-wrapper.custom-handle')
    ).to.not.equal(null)

    fireEvent.click(button)
    expect(onToggle).to.have.been.calledOnce
  })

  it('keeps arrow keys attached to the separator element', function () {
    const tree = (direction: 'vertical' | 'horizontal') => (
      <PanelGroup direction={direction} id="divider-group">
        <Panel id="left" order={1} defaultSize={50} minSize={10}>
          <div>Left</div>
        </Panel>
        <HorizontalResizeHandle id="divider">
          <button type="button">Hide panel</button>
        </HorizontalResizeHandle>
        <Panel id="right" order={2} defaultSize={50} minSize={10}>
          <div>Right</div>
        </Panel>
      </PanelGroup>
    )

    // react-resizable-panels 2.1.1 reads panelGroupElementRef.current inside a
    // useMemo without listing it as a dependency, so re-rendering once after
    // mount exposes the group element to the keyboard listener in jsdom.
    const { rerender } = render(tree('vertical'))
    rerender(tree('horizontal'))

    const separator = screen.getByRole('separator')
    const keyEvent = new KeyboardEvent('keydown', {
      key: 'ArrowRight',
      bubbles: true,
      cancelable: true,
    })
    separator.dispatchEvent(keyEvent)
    expect(keyEvent.defaultPrevented).to.equal(true)
  })

  it('renders without an extra wrapper when it has no children or only falsy children', function () {
    const { container, unmount } = render(
      <PanelGroup direction="horizontal">
        <Panel id="left" order={1} defaultSize={50} minSize={10}>
          <div>Left</div>
        </Panel>
        <HorizontalResizeHandle id="divider" className="solo-handle">
          {false}
          {null}
        </HorizontalResizeHandle>
        <Panel id="right" order={2} defaultSize={50} minSize={10}>
          <div>Right</div>
        </Panel>
      </PanelGroup>
    )

    expect(
      container.querySelector('.horizontal-resize-handle-wrapper')
    ).to.equal(null)
    const separator = screen.getByRole('separator')
    expect(separator.classList.contains('solo-handle')).to.equal(true)
    unmount()
  })

  it('keeps the sibling button enabled and clickable when resizing is disabled', function () {
    const onToggle = sinon.stub()
    render(
      <PanelGroup direction="horizontal">
        <Panel id="left" order={1} defaultSize={50} minSize={10}>
          <div>Left</div>
        </Panel>
        <HorizontalResizeHandle id="divider" resizable={false}>
          <button type="button" onClick={onToggle}>
            Show PDF
          </button>
        </HorizontalResizeHandle>
        <Panel id="right" order={2} defaultSize={50} minSize={10}>
          <div>Right</div>
        </Panel>
      </PanelGroup>
    )

    const separator = screen.getByRole('separator')
    expect(separator.getAttribute('data-panel-resize-handle-enabled')).to.equal(
      'false'
    )
    const button = screen.getByRole('button', { name: 'Show PDF' })
    expect(separator.contains(button)).to.equal(false)
    fireEvent.click(button)
    expect(onToggle).to.have.been.calledOnce
  })
})
