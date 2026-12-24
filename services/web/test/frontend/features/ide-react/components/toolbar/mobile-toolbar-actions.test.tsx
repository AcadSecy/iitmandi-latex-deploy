import { fireEvent, render, screen } from '@testing-library/react'
import { expect } from 'chai'
import MobileToolbarActions, {
  fitViewportHeightModifier,
} from '../../../../../../frontend/js/features/ide-react/components/toolbar/mobile-toolbar-actions'

describe('<MobileToolbarActions />', function () {
  it('wraps command sections in a flex-shrinkable list item', function () {
    render(
      <MobileToolbarActions mobile commands={<li>Undo</li>}>
        <button type="button">Project title</button>
      </MobileToolbarActions>
    )

    fireEvent.click(screen.getByRole('button', { name: 'More options' }))

    const group = screen.getByRole('group')
    expect(group.className).to.include('mobile-toolbar-command-sections')
    expect(group.parentElement?.className).to.include(
      'mobile-toolbar-command-sections-item'
    )
    expect(
      screen.getByText('Project title').parentElement?.className
    ).to.include('mobile-toolbar-actions-content')
  })

  it('omits empty actions content when no children are passed', function () {
    const { container } = render(
      <MobileToolbarActions mobile commands={<li>Undo</li>} />
    )

    fireEvent.click(screen.getByRole('button', { name: 'More options' }))
    expect(container.querySelector('.mobile-toolbar-actions-content')).to.equal(
      null
    )
  })
})

describe('fitViewportHeightModifier', function () {
  let originalInnerHeight: PropertyDescriptor | undefined

  beforeEach(function () {
    originalInnerHeight = Object.getOwnPropertyDescriptor(window, 'innerHeight')
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      value: 844,
    })
  })

  afterEach(function () {
    if (originalInnerHeight) {
      Object.defineProperty(window, 'innerHeight', originalInnerHeight)
    }
  })

  it('clamps menu maxHeight to the remaining space below a wrapped toolbar', function () {
    const state = {
      placement: 'bottom-end',
      rects: { reference: { y: 56, height: 44 } },
      modifiersData: { popperOffsets: { y: 104 } },
      styles: { popper: {} as Record<string, string> },
    }
    fitViewportHeightModifier.fn({ state })
    expect(state.styles.popper.maxHeight).to.equal('732px')
  })

  it('uses the space above the toggle when flipped to top placement', function () {
    const state = {
      placement: 'top-end',
      rects: { reference: { y: 300, height: 44 } },
      modifiersData: { popperOffsets: { y: 10 } },
      styles: { popper: {} as Record<string, string> },
    }
    fitViewportHeightModifier.fn({ state })
    expect(state.styles.popper.maxHeight).to.equal('292px')
  })
})
