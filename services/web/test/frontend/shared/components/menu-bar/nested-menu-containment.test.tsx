import { expect } from 'chai'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import * as sass from 'sass'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MenuBar } from '@/shared/components/menu-bar/menu-bar'
import {
  getNestedMenuPopperConfig,
  MenuBarDropdown,
  NestedMenuBarDropdown,
} from '@/shared/components/menu-bar/menu-bar-dropdown'
import { MenuBarOption } from '@/shared/components/menu-bar/menu-bar-option'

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
