import { fireEvent, render, screen } from '@testing-library/react'
import { createPortal } from 'react-dom'
import { expect } from 'chai'
import sinon from 'sinon'
import DropdownListItem from '../../../../../../frontend/js/shared/components/dropdown/dropdown-list-item'
import {
  OLDropdown,
  OLDropdownItem,
  OLDropdownMenu,
  OLDropdownToggle,
} from '../../../../../../frontend/js/shared/components/ol/ol-dropdown-menu'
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

describe('<MobileToolbarActions /> after a choice', function () {
  function openMenu() {
    const chosen: string[] = []
    render(
      <MobileToolbarActions
        mobile
        commands={
          <>
            <DropdownListItem>
              <OLDropdownItem as="button" onClick={() => chosen.push('Bold')}>
                Bold
              </OLDropdownItem>
            </DropdownListItem>
            <DropdownListItem>
              <OLDropdownItem as="button" disabled>
                Redo
              </OLDropdownItem>
            </DropdownListItem>
          </>
        }
      >
        <button type="button">Project title</button>
      </MobileToolbarActions>
    )
    const toggle = screen.getByRole('button', { name: 'More options' })
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).to.equal('true')
    return { chosen, toggle }
  }

  it('closes the menu, which covers the text, once a command is chosen', function () {
    const { chosen, toggle } = openMenu()
    fireEvent.click(screen.getByText('Bold'))
    expect(chosen).to.deep.equal(['Bold'])
    expect(toggle.getAttribute('aria-expanded')).to.equal('false')
    // one tap opens it again
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).to.equal('true')
  })

  it('says that a command was chosen, so that its tab can be shown', function () {
    const onCommand = sinon.stub()
    render(
      <MobileToolbarActions
        mobile
        onCommand={onCommand}
        commands={
          <>
            <DropdownListItem>
              <OLDropdownItem as="button">Table</OLDropdownItem>
            </DropdownListItem>
            <DropdownListItem>
              <OLDropdownItem as="button" disabled>
                Redo
              </OLDropdownItem>
            </DropdownListItem>
          </>
        }
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'More options' }))
    fireEvent.click(screen.getByText('Redo'))
    expect(onCommand).not.to.have.been.called
    fireEvent.click(screen.getByText('Table'))
    expect(onCommand).to.have.been.calledOnce
  })

  it('stays open for the project name below the commands', function () {
    const { toggle } = openMenu()
    fireEvent.click(screen.getByText('Project title'))
    expect(toggle.getAttribute('aria-expanded')).to.equal('true')
  })

  it('closes project actions when Share or an inline layout choice is tapped', function () {
    const chosen: string[] = []
    render(
      <MobileToolbarActions mobile projectActions>
        <OLDropdownItem as="button" onClick={() => chosen.push('Share')}>
          Share
        </OLDropdownItem>
        <button
          type="button"
          className="dropdown-item"
          aria-expanded="true"
          aria-controls="mobile-inline-layout-options"
          onClick={() => chosen.push('Layout')}
        >
          Layout
        </button>
        <ul id="mobile-inline-layout-options">
          <li>
            <OLDropdownItem
              as="button"
              onClick={() => chosen.push('Editor only')}
            >
              Editor only
            </OLDropdownItem>
          </li>
        </ul>
      </MobileToolbarActions>
    )
    const toggle = screen.getByRole('button', { name: 'Project actions' })
    fireEvent.click(toggle)
    fireEvent.click(screen.getByText('Layout'))
    expect(toggle.getAttribute('aria-expanded')).to.equal('true')
    fireEvent.click(screen.getByText('Editor only'))
    expect(toggle.getAttribute('aria-expanded')).to.equal('false')

    fireEvent.click(toggle)
    fireEvent.click(screen.getByText('Share'))
    expect(chosen).to.deep.equal(['Layout', 'Editor only', 'Share'])
    expect(toggle.getAttribute('aria-expanded')).to.equal('false')
  })

  it('closes after a nested project menu action, stays open for its toggle, Rename, disabled items, and portaled modal clicks', function () {
    render(
      <MobileToolbarActions mobile>
        <OLDropdown>
          <OLDropdownToggle id="nested-project-toggle">
            Project title options
          </OLDropdownToggle>
          <OLDropdownMenu>
            <OLDropdownItem as="button">Make a copy</OLDropdownItem>
            <OLDropdownItem as="button" data-keep-menu-open="">
              Rename
            </OLDropdownItem>
            <OLDropdownItem as="button" disabled>
              Disabled item
            </OLDropdownItem>
          </OLDropdownMenu>
        </OLDropdown>
        {createPortal(
          <button
            type="button"
            className="dropdown-item"
            onClick={event => event.nativeEvent.stopImmediatePropagation()}
          >
            Portal menu item
          </button>,
          document.body
        )}
      </MobileToolbarActions>
    )
    const toggle = screen.getByRole('button', { name: 'More options' })
    fireEvent.click(toggle)
    fireEvent.click(screen.getByText('Project title options'))
    expect(toggle.getAttribute('aria-expanded')).to.equal('true')
    fireEvent.click(screen.getByText('Rename'))
    expect(toggle.getAttribute('aria-expanded')).to.equal('true')
    fireEvent.click(screen.getByText('Disabled item'))
    expect(toggle.getAttribute('aria-expanded')).to.equal('true')
    fireEvent.click(screen.getByText('Portal menu item'))
    expect(toggle.getAttribute('aria-expanded')).to.equal('true')
    fireEvent.click(screen.getByText('Make a copy'))
    expect(toggle.getAttribute('aria-expanded')).to.equal('false')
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

  it('updates popper when visualViewport resizes or scrolls and removes listeners on cleanup', function () {
    const originalVV = Object.getOwnPropertyDescriptor(window, 'visualViewport')
    const target = new EventTarget()
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      value: target,
    })
    let updates = 0
    try {
      const cleanup = fitViewportHeightModifier.effect({
        instance: {
          update() {
            updates += 1
          },
        },
      })
      target.dispatchEvent(new Event('resize'))
      target.dispatchEvent(new Event('scroll'))
      expect(updates).to.equal(2)
      cleanup?.()
      target.dispatchEvent(new Event('resize'))
      target.dispatchEvent(new Event('scroll'))
      expect(updates).to.equal(2)

      // Missing visualViewport or partial stub without addEventListener does not throw.
      delete (window as { visualViewport?: unknown }).visualViewport
      expect(
        fitViewportHeightModifier.effect({ instance: { update() {} } })
      ).to.equal(undefined)
      Object.defineProperty(window, 'visualViewport', {
        configurable: true,
        value: { height: 260, offsetTop: 0 },
      })
      expect(
        fitViewportHeightModifier.effect({ instance: { update() {} } })
      ).to.equal(undefined)
    } finally {
      if (originalVV) {
        Object.defineProperty(window, 'visualViewport', originalVV)
      } else {
        delete (window as { visualViewport?: unknown }).visualViewport
      }
    }
  })

  it('keeps maxHeight non-negative and inside visualViewport across randomized phone heights', function () {
    const originalVV = Object.getOwnPropertyDescriptor(window, 'visualViewport')
    let seed = 42
    const next = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 0x100000000
    }
    try {
      for (let i = 0; i < 100; i++) {
        const vvHeight = 250 + Math.floor(next() * 181) // 250..430
        const vvOffsetTop = Math.floor(next() * 80)
        const refBottom = 36 + Math.floor(next() * 90)
        const refHeight = 44
        const menuTop = refBottom + 2
        Object.defineProperty(window, 'visualViewport', {
          configurable: true,
          value: { height: vvHeight, offsetTop: vvOffsetTop },
        })
        const state = {
          placement: 'bottom-start',
          elements: {
            reference: {
              getBoundingClientRect: () => ({
                top: refBottom - refHeight,
                bottom: refBottom,
              }),
            },
          },
          rects: { reference: { y: 4, height: refHeight } },
          modifiersData: { popperOffsets: { y: 4 + refHeight + 2 } },
          styles: { popper: {} as Record<string, string> },
        }
        fitViewportHeightModifier.fn({ state })
        const maxHeight = Number.parseInt(state.styles.popper.maxHeight, 10)
        expect(Number.isFinite(maxHeight)).to.equal(true)
        expect(maxHeight).to.be.at.least(0)
        expect(maxHeight).to.be.at.most(vvHeight - 16)
        expect(menuTop + maxHeight).to.be.at.most(vvOffsetTop + vvHeight - 8)
      }
      // Malformed negative/Infinite bounds fall back to window.innerHeight.
      Object.defineProperty(window, 'visualViewport', {
        configurable: true,
        value: { height: -20, offsetTop: Number.POSITIVE_INFINITY },
      })
      const state = {
        placement: 'bottom-start',
        rects: { reference: { y: 4, height: 44 } },
        modifiersData: { popperOffsets: { y: 50 } },
        styles: { popper: {} as Record<string, string> },
      }
      fitViewportHeightModifier.fn({ state })
      expect(state.styles.popper.maxHeight).to.equal('786px')
    } finally {
      if (originalVV) {
        Object.defineProperty(window, 'visualViewport', originalVV)
      } else {
        delete (window as { visualViewport?: unknown }).visualViewport
      }
    }
  })
})
