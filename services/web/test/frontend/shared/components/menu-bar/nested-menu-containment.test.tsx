import { expect } from 'chai'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import * as sass from 'sass'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { MenuBar } from '@/shared/components/menu-bar/menu-bar'
import {
  getNestedMenuPopperConfig,
  MenuBarDropdown,
  NestedMenuBarDropdown,
} from '@/shared/components/menu-bar/menu-bar-dropdown'
import { MenuBarOption } from '@/shared/components/menu-bar/menu-bar-option'
import { PHONE_LAYOUT_QUERY } from '@/utils/phone-layout'

const webRoot = path.resolve(__dirname, '../../../../..')
const requireFromWeb = createRequire(path.join(webRoot, 'package.json'))
const requireFromBootstrap = createRequire(
  requireFromWeb.resolve('react-bootstrap/package.json')
)
const requireFromRestart = createRequire(
  requireFromBootstrap.resolve('@restart/ui/DropdownMenu')
)
const popperDir = path.dirname(
  requireFromRestart.resolve('@popperjs/core/package.json')
)
const { createPopper } = requireFromRestart('@popperjs/core') as {
  createPopper: any
}

function getBlock(css: string, selector: string) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`))
  expect(match, `expected CSS rule for ${selector}`).to.not.equal(null)
  return match![1]
}

function runPreventOverflow(args: {
  placement: 'bottom-start' | 'top-start' | 'right-start'
  viewportWidth: number
  viewportHeight: number
  reference: { x: number; y: number; width: number; height: number }
  popper: { width: number; height: number }
}) {
  const config = getNestedMenuPopperConfig('end')
  const preventOverflow = config.modifiers.find(
    m => m.name === 'preventOverflow'
  )!
  const docEl = document.documentElement
  const prevWidth = Object.getOwnPropertyDescriptor(docEl, 'clientWidth')
  const prevHeight = Object.getOwnPropertyDescriptor(docEl, 'clientHeight')
  const prevInnerWidth = Object.getOwnPropertyDescriptor(window, 'innerWidth')
  const prevInnerHeight = Object.getOwnPropertyDescriptor(window, 'innerHeight')
  Object.defineProperty(docEl, 'clientWidth', {
    configurable: true,
    value: args.viewportWidth,
  })
  Object.defineProperty(docEl, 'clientHeight', {
    configurable: true,
    value: args.viewportHeight,
  })
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    value: args.viewportWidth,
  })
  Object.defineProperty(window, 'innerHeight', {
    configurable: true,
    value: args.viewportHeight,
  })

  const refEl = document.createElement('div')
  const popperEl = document.createElement('div')
  document.body.append(refEl, popperEl)
  const rect = (r: { x: number; y: number; width: number; height: number }) =>
    ({
      x: r.x,
      y: r.y,
      left: r.x,
      top: r.y,
      right: r.x + r.width,
      bottom: r.y + r.height,
      width: r.width,
      height: r.height,
      toJSON: () => r,
    }) as DOMRect
  refEl.getBoundingClientRect = () => rect(args.reference)
  const initialX =
    args.placement === 'right-start'
      ? args.reference.x + args.reference.width
      : args.reference.x
  const initialY =
    args.placement === 'bottom-start'
      ? args.reference.y + args.reference.height
      : args.placement === 'top-start'
        ? args.reference.y - args.popper.height
        : args.reference.y
  popperEl.getBoundingClientRect = () =>
    rect({
      x: initialX,
      y: initialY,
      width: args.popper.width,
      height: args.popper.height,
    })
  Object.defineProperty(popperEl, 'offsetWidth', {
    configurable: true,
    value: args.popper.width,
  })
  Object.defineProperty(popperEl, 'offsetHeight', {
    configurable: true,
    value: args.popper.height,
  })

  try {
    const instance = createPopper(refEl, popperEl, {
      placement: args.placement,
      modifiers: [
        { name: 'flip', enabled: false },
        preventOverflow,
        { name: 'applyStyles', enabled: false },
      ],
    })
    instance.forceUpdate()
    const { popperOffsets, preventOverflow: shift } =
      instance.state.modifiersData
    instance.destroy()
    return {
      left: popperOffsets.x,
      right: popperOffsets.x + args.popper.width,
      top: popperOffsets.y,
      bottom: popperOffsets.y + args.popper.height,
      shift,
    }
  } finally {
    refEl.remove()
    popperEl.remove()
    if (prevWidth) Object.defineProperty(docEl, 'clientWidth', prevWidth)
    if (prevHeight) Object.defineProperty(docEl, 'clientHeight', prevHeight)
    if (prevInnerWidth)
      Object.defineProperty(window, 'innerWidth', prevInnerWidth)
    if (prevInnerHeight)
      Object.defineProperty(window, 'innerHeight', prevInnerHeight)
  }
}

describe('nested menu and conversion error containment (#285)', function () {
  afterEach(function () {
    cleanup()
  })

  it('configures flip fallbacks and preventOverflow on both axes without tether', function () {
    expect(popperDir).to.be.a('string')
    for (const [drop, expectedFirst] of [
      ['end', 'left-start'],
      ['start', 'right-start'],
    ] as const) {
      const config = getNestedMenuPopperConfig(drop)
      const flip = config.modifiers.find(m => m.name === 'flip')
      const preventOverflow = config.modifiers.find(
        m => m.name === 'preventOverflow'
      )
      expect(flip?.options).to.deep.equal({
        fallbackPlacements: [expectedFirst, 'bottom-start', 'top-start'],
        padding: 8,
      })
      expect(preventOverflow?.options).to.deep.equal({
        padding: 8,
        altAxis: true,
        tether: false,
      })
    }
  })

  it('keeps right-start submenus inside 390px and 500px viewports when altAxis is x', function () {
    const narrow = runPreventOverflow({
      placement: 'right-start',
      viewportWidth: 390,
      viewportHeight: 844,
      reference: { x: 48, y: 200, width: 240, height: 36 },
      popper: { width: 265, height: 220 },
    })
    expect(narrow.left).to.be.at.least(8)
    expect(narrow.right).to.be.at.most(382)

    const landscape = runPreventOverflow({
      placement: 'right-start',
      viewportWidth: 500,
      viewportHeight: 390,
      reference: { x: 48, y: 160, width: 240, height: 36 },
      popper: { width: 265, height: 220 },
    })
    expect(landscape.left).to.be.at.least(8)
    expect(landscape.right).to.be.at.most(492)
    expect(landscape.top).to.be.at.least(8)
    expect(landscape.bottom).to.be.at.most(382)
  })

  it('keeps bottom-start and top-start submenus inside short or narrow viewports and leaves desktop unchanged', function () {
    const shortBottom = runPreventOverflow({
      placement: 'bottom-start',
      viewportWidth: 390,
      viewportHeight: 420,
      reference: { x: 48, y: 240, width: 240, height: 36 },
      popper: { width: 265, height: 220 },
    })
    expect(shortBottom.top).to.be.at.least(8)
    expect(shortBottom.bottom).to.be.at.most(412)

    const topTether = runPreventOverflow({
      placement: 'top-start',
      viewportWidth: 390,
      viewportHeight: 844,
      reference: { x: 400, y: 300, width: 20, height: 36 },
      popper: { width: 265, height: 220 },
    })
    expect(topTether.left).to.be.at.least(8)
    expect(topTether.right).to.be.at.most(382)

    const desktop = runPreventOverflow({
      placement: 'right-start',
      viewportWidth: 1440,
      viewportHeight: 900,
      reference: { x: 48, y: 200, width: 240, height: 36 },
      popper: { width: 265, height: 220 },
    })
    expect(desktop.shift).to.deep.equal({ x: 0, y: 0 })
    expect(desktop.left).to.equal(288)
    expect(desktop.top).to.equal(200)
  })

  it('keeps nested Download menu rendering and touch pointerleave open', function () {
    let clicked = 0
    render(
      <MenuBar id="test-menu">
        <MenuBarDropdown title="File" id="file">
          <NestedMenuBarDropdown title="Download" id="download">
            <MenuBarOption
              title="Export as Markdown (.md)"
              onClick={() => {
                clicked += 1
              }}
            />
          </NestedMenuBarDropdown>
        </MenuBarDropdown>
      </MenuBar>
    )
    fireEvent.click(screen.getByRole('button', { name: 'File' }))
    const download = screen.getByRole('menuitem', { name: 'Download' })
    fireEvent.click(download)
    const option = screen.getByRole('menuitem', {
      name: 'Export as Markdown (.md)',
    })
    expect(option.closest('.nested-menu-bar-menu')).to.not.equal(null)
    fireEvent.pointerLeave(download.closest('li')!, { pointerType: 'touch' })
    fireEvent.click(option)
    expect(clicked).to.equal(1)
  })
  ;[
    { layout: 'a phone', phone: true },
    { layout: 'a computer', phone: false },
  ].forEach(({ layout, phone }) =>
    it(`${phone ? 'keeps' : 'closes'} the nested menu when the pointer leaves on ${layout}`, async function () {
      const originalMatchMedia = window.matchMedia
      window.matchMedia = query =>
        ({
          matches: phone && query === PHONE_LAYOUT_QUERY,
          media: query,
          addEventListener() {},
          removeEventListener() {},
        }) as unknown as MediaQueryList
      try {
        render(
          <MenuBar id="leave-menu">
            <MenuBarDropdown title="File" id="file">
              <NestedMenuBarDropdown title="Download" id="download">
                <MenuBarOption title="Export as Markdown (.md)" />
              </NestedMenuBarDropdown>
            </MenuBarDropdown>
          </MenuBar>
        )
        fireEvent.click(screen.getByRole('button', { name: 'File' }))
        const download = screen.getByRole('menuitem', { name: 'Download' })
        fireEvent.click(download)
        expect(document.querySelector('.nested-menu-bar-menu')).to.not.equal(
          null
        )
        fireEvent.pointerLeave(download.closest('li')!, {
          pointerType: 'mouse',
        })
        await act(() => new Promise(resolve => setTimeout(resolve, 250)))
        expect(
          Boolean(document.querySelector('.nested-menu-bar-menu'))
        ).to.equal(phone)
      } finally {
        window.matchMedia = originalMatchMedia
      }
    })
  )

  it('caps menu bar height to visualViewport and opens nested menus inline on phones', async function () {
    const originalMatchMedia = window.matchMedia
    const originalVV = Object.getOwnPropertyDescriptor(window, 'visualViewport')
    const mqlTarget = new EventTarget()
    let matches = true
    const vvTarget = new EventTarget()
    const vv = {
      height: 260,
      offsetTop: 40,
      addEventListener: vvTarget.addEventListener.bind(vvTarget),
      removeEventListener: vvTarget.removeEventListener.bind(vvTarget),
      dispatchEvent: vvTarget.dispatchEvent.bind(vvTarget),
    }
    window.matchMedia = query =>
      ({
        get matches() {
          return query === PHONE_LAYOUT_QUERY ? matches : false
        },
        media: query,
        onchange: null,
        addListener() {},
        removeListener() {},
        addEventListener: mqlTarget.addEventListener.bind(mqlTarget),
        removeEventListener: mqlTarget.removeEventListener.bind(mqlTarget),
        dispatchEvent: mqlTarget.dispatchEvent.bind(mqlTarget),
      }) as MediaQueryList
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      value: vv,
    })

    let clicked = 0
    try {
      render(
        <MenuBar id="phone-menu">
          <MenuBarDropdown title="File" id="file">
            <NestedMenuBarDropdown title="Download" id="download">
              <MenuBarOption
                title="Export as Markdown (.md)"
                onClick={() => {
                  clicked += 1
                }}
              />
            </NestedMenuBarDropdown>
            <MenuBarOption title="Settings" />
          </MenuBarDropdown>
        </MenuBar>
      )

      const fileButton = screen.getByRole('button', { name: 'File' })
      fileButton.getBoundingClientRect = () =>
        ({
          x: 48,
          y: 4,
          left: 48,
          top: 4,
          right: 88,
          bottom: 48,
          width: 40,
          height: 44,
          toJSON: () => ({}),
        }) as DOMRect

      fireEvent.click(fileButton)
      const menu = screen.getByRole('menu')
      expect(menu.className).to.include('menu-bar-dropdown-menu')
      await waitFor(() => {
        // visualViewport bottom = 40 + 260 = 300; menu top = 48 + 2 = 50; 300 - 50 - 8 = 242
        expect(menu.style.maxHeight).to.equal('242px')
      })

      // Shrinking the visualViewport while open updates maxHeight live.
      vv.height = 250
      vv.offsetTop = 0
      vv.dispatchEvent(new Event('resize'))
      await waitFor(() => {
        // 250 - 50 - 8 = 192
        expect(menu.style.maxHeight).to.equal('192px')
      })

      const download = screen.getByRole('menuitem', { name: 'Download' })
      fireEvent.click(download)
      const option = screen.getByRole('menuitem', {
        name: 'Export as Markdown (.md)',
      })
      const nestedMenu = option.closest('.nested-menu-bar-menu')!
      expect(nestedMenu.className).to.include('nested-menu-bar-menu-inline')
      expect(nestedMenu.getAttribute('data-popper-placement')).to.equal(null)
      expect(nestedMenu.getAttribute('aria-labelledby')).to.equal(download.id)
      expect(nestedMenu.previousElementSibling).to.equal(download)
      expect(menu.contains(nestedMenu)).to.equal(true)
      // Switching back to desktop while open clears maxHeight and uses Popper for submenus.
      matches = false
      act(() => {
        mqlTarget.dispatchEvent(new Event('change'))
      })
      const desktopMenu = screen.getByRole('menu')
      await waitFor(() => {
        expect(desktopMenu.style.maxHeight).to.equal('')
      })
      fireEvent.click(screen.getByRole('menuitem', { name: 'Download' }))
      const desktopNested = screen
        .getByRole('menuitem', { name: 'Export as Markdown (.md)' })
        .closest('.nested-menu-bar-menu')!
      expect(desktopNested.className).to.not.include(
        'nested-menu-bar-menu-inline'
      )

      // Switching back to phone while open applies maxHeight and inline submenu again.
      matches = true
      act(() => {
        mqlTarget.dispatchEvent(new Event('change'))
      })
      const phoneMenuAgain = screen.getByRole('menu')
      await waitFor(() => {
        expect(phoneMenuAgain.style.maxHeight).to.equal('192px')
      })
      const downloadAgain = screen.getByRole('menuitem', { name: 'Download' })
      fireEvent.click(downloadAgain)
      const optionAgain = screen.getByRole('menuitem', {
        name: 'Export as Markdown (.md)',
      })
      const phoneNestedAgain = optionAgain.closest('.nested-menu-bar-menu')!
      expect(phoneNestedAgain.className).to.include(
        'nested-menu-bar-menu-inline'
      )

      // Touch pointerleave leaves inline nested menu open; Escape closes parent menu.
      fireEvent.pointerLeave(downloadAgain.closest('li')!, {
        pointerType: 'touch',
      })
      expect(
        screen.getByRole('menuitem', { name: 'Export as Markdown (.md)' })
      ).to.not.equal(null)
      fireEvent.keyDown(optionAgain, { key: 'Escape' })
      expect(screen.queryByRole('menu')).to.equal(null)

      // Reopening and clicking a nested option runs its handler and closes the parent menu.
      fireEvent.click(fileButton)
      fireEvent.click(screen.getByRole('menuitem', { name: 'Download' }))
      fireEvent.click(
        screen.getByRole('menuitem', { name: 'Export as Markdown (.md)' })
      )
      expect(clicked).to.equal(1)
      expect(screen.queryByRole('menu')).to.equal(null)
    } finally {
      window.matchMedia = originalMatchMedia
      if (originalVV) {
        Object.defineProperty(window, 'visualViewport', originalVV)
      } else {
        delete (window as { visualViewport?: unknown }).visualViewport
      }
    }
  })

  it('handles Hindi, very long unbroken labels, empty nested menu, and sibling switching on phones', function () {
    const originalMatchMedia = window.matchMedia
    const mqlTarget = new EventTarget()
    window.matchMedia = query =>
      ({
        matches: query === PHONE_LAYOUT_QUERY,
        media: query,
        onchange: null,
        addListener() {},
        removeListener() {},
        addEventListener: mqlTarget.addEventListener.bind(mqlTarget),
        removeEventListener: mqlTarget.removeEventListener.bind(mqlTarget),
        dispatchEvent: mqlTarget.dispatchEvent.bind(mqlTarget),
      }) as MediaQueryList
    const longLabel = 'x'.repeat(200)
    try {
      render(
        <MenuBar id="edge-menu">
          <MenuBarDropdown title="फ़ाइल" id="file">
            <NestedMenuBarDropdown title="डाउनलोड" id="download">
              <MenuBarOption title={`मार्कडाउन में निर्यात ${longLabel}`} />
            </NestedMenuBarDropdown>
            <NestedMenuBarDropdown title="खाली" id="empty" />
            <MenuBarOption title="सेटिंग्स" />
          </MenuBarDropdown>
        </MenuBar>
      )
      fireEvent.click(screen.getByRole('button', { name: 'फ़ाइल' }))
      fireEvent.click(screen.getByRole('menuitem', { name: 'डाउनलोड' }))
      const longOption = screen.getByRole('menuitem', {
        name: `मार्कडाउन में निर्यात ${longLabel}`,
      })
      expect(longOption.closest('.nested-menu-bar-menu-inline')).to.not.equal(
        null
      )
      // Opening a sibling nested menu switches cleanly even if it is empty.
      fireEvent.click(screen.getByRole('menuitem', { name: 'खाली' }))
      expect(
        screen.queryByRole('menuitem', {
          name: `मार्कडाउन में निर्यात ${longLabel}`,
        })
      ).to.equal(null)
      expect(
        document.querySelector('.nested-menu-bar-menu-inline')
      ).to.not.equal(null)
      // Clicking a sibling option closes the parent menu cleanly.
      fireEvent.click(screen.getByRole('menuitem', { name: 'सेटिंग्स' }))
      expect(screen.queryByRole('menu')).to.equal(null)
    } finally {
      window.matchMedia = originalMatchMedia
    }
  })

  it('compiles containment rules for global toasts, nested menus, and import error notifications', function () {
    // it compiles the whole stylesheet, beside other tests
    this.timeout(30_000)
    const stylesheetsDir = path.join(webRoot, 'frontend/stylesheets')
    const bsDir = path.dirname(requireFromWeb.resolve('bootstrap/package.json'))
    const mainCss = sass.compileString(
      fs.readFileSync(path.join(stylesheetsDir, 'main-style.scss'), 'utf8'),
      {
        loadPaths: [stylesheetsDir, path.dirname(bsDir)],
        url: new URL(
          pathToFileURL(path.join(stylesheetsDir, 'main-style.scss')).href
        ),
        quietDeps: true,
        importers: [
          {
            findFileUrl(url) {
              if (url.startsWith('bootstrap/')) {
                const clean = url.slice('bootstrap/'.length)
                for (const candidate of [
                  path.join(bsDir, clean),
                  path.join(bsDir, `${clean}.scss`),
                  path.join(
                    bsDir,
                    path.dirname(clean),
                    `_${path.basename(clean)}.scss`
                  ),
                ]) {
                  if (fs.existsSync(candidate))
                    return new URL(pathToFileURL(candidate).href)
                }
              }
              if (url.endsWith('.css')) return new URL('data:text/css,')
              return null
            },
          },
        ],
      }
    ).css

    const globalToasts = getBlock(mainCss, '.global-toasts')
    expect(globalToasts).to.include('width: max-content;')
    expect(globalToasts).to.include(
      'max-width: calc(100% - 2 * var(--spacing-04));'
    )
    expect(
      getBlock(
        mainCss,
        '.global-toasts .notification-content-and-cta,\n.global-toasts .notification-content'
      )
    ).to.include('overflow-wrap: anywhere;')

    const nestedMenu = getBlock(mainCss, '.nested-menu-bar-menu')
    expect(nestedMenu).to.include(
      'max-height: calc(100dvh - 2 * var(--spacing-04));'
    )
    expect(nestedMenu).to.include('overflow-y: auto;')

    const phoneMediaStart = mainCss.indexOf(
      '@media (max-width: 767.98px), (max-width: 991.98px) and (max-height: 499.98px) and (pointer: coarse) {\n  .dropdown-menu.menu-bar-dropdown-menu'
    )
    expect(phoneMediaStart).to.be.greaterThan(-1)
    const phoneSlice = mainCss.slice(phoneMediaStart)
    const phoneMenu = getBlock(
      phoneSlice,
      '.dropdown-menu.menu-bar-dropdown-menu'
    )
    expect(phoneMenu).to.include(
      'max-width: calc(100vw - 2 * var(--spacing-04));'
    )
    expect(phoneMenu).to.include('overflow-y: auto;')
    expect(phoneMenu).to.include('overflow-x: hidden;')

    const inlineNested = getBlock(
      phoneSlice,
      '.dropdown-menu.nested-menu-bar-menu-inline'
    )
    expect(inlineNested).to.include('position: static;')
    expect(inlineNested).to.include('transform: none;')
    expect(inlineNested).to.include('max-height: none;')
    expect(inlineNested).to.include('overflow: visible;')
    expect(
      getBlock(
        phoneSlice,
        '.nested-dropdown-toggle.nested-dropdown-toggle-shown > .material-symbols'
      )
    ).to.include('transform: rotate(90deg);')

    const importContent = getBlock(
      mainCss,
      '.import-error-notification .notification-content-and-cta,\n.import-error-notification .notification-content'
    )
    expect(importContent).to.include('min-width: 0;')
    expect(importContent).to.include('overflow-wrap: anywhere;')
    expect(
      getBlock(
        mainCss,
        '.import-error-notification .notification-icon,\n.import-error-notification .notification-close-btn'
      )
    ).to.include('flex-shrink: 0;')
  })
})
