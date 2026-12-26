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

  it('accounts for visualViewport height and offsetTop when the keyboard is open', function () {
    const originalVV = Object.getOwnPropertyDescriptor(window, 'visualViewport')
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      value: { height: 380, offsetTop: 60 },
    })
    try {
      const bottomState = {
        placement: 'bottom-end',
        rects: { reference: { y: 60, height: 44 } },
        modifiersData: { popperOffsets: { y: 108 } },
        styles: { popper: {} as Record<string, string> },
      }
      fitViewportHeightModifier.fn({ state: bottomState })
      // visual bottom = 60 + 380 = 440; 440 - 108 - 8 = 324
      expect(bottomState.styles.popper.maxHeight).to.equal('324px')

      const topState = {
        placement: 'top-end',
        rects: { reference: { y: 320, height: 44 } },
        modifiersData: { popperOffsets: { y: 100 } },
        styles: { popper: {} as Record<string, string> },
      }
      fitViewportHeightModifier.fn({ state: topState })
      // space above reference within visual viewport = 320 - 60 - 8 = 252
      expect(topState.styles.popper.maxHeight).to.equal('252px')

      // Portaled inside a lower container (e.g. editor view starting at y=122):
      // Popper rects are container-relative, while getBoundingClientRect is viewport-relative.
      const portaledState = {
        placement: 'bottom',
        elements: {
          reference: {
            getBoundingClientRect: () => ({ top: 126, bottom: 170 }),
          },
        },
        rects: { reference: { y: 4, height: 44 } },
        modifiersData: { popperOffsets: { y: 52 } },
        styles: { popper: {} as Record<string, string> },
      }
      fitViewportHeightModifier.fn({ state: portaledState })
      // visual bottom = 440; menu viewport top = 170 + 4 = 174; 440 - 174 - 8 = 258
      expect(portaledState.styles.popper.maxHeight).to.equal('258px')

      // Tiny landscape keyboard viewport does not force a 120px overflow floor.
      Object.defineProperty(window, 'visualViewport', {
        configurable: true,
        value: { height: 110, offsetTop: 0 },
      })
      const tinyState = {
        placement: 'bottom',
        rects: { reference: { y: 4, height: 44 } },
        modifiersData: { popperOffsets: { y: 52 } },
        styles: { popper: {} as Record<string, string> },
      }
      fitViewportHeightModifier.fn({ state: tinyState })
      expect(tinyState.styles.popper.maxHeight).to.equal('50px')

      // Invalid/zero visualViewport falls back to window.innerHeight.
      Object.defineProperty(window, 'visualViewport', {
        configurable: true,
        value: { height: 0, offsetTop: Number.NaN },
      })
      const invalidState = {
        placement: 'bottom',
        rects: { reference: { y: 56, height: 44 } },
        modifiersData: { popperOffsets: { y: 104 } },
        styles: { popper: {} as Record<string, string> },
      }
      fitViewportHeightModifier.fn({ state: invalidState })
      expect(invalidState.styles.popper.maxHeight).to.equal('732px')
    } finally {
      if (originalVV) {
        Object.defineProperty(window, 'visualViewport', originalVV)
      } else {
        delete (window as { visualViewport?: unknown }).visualViewport
      }
    }
  })
})
