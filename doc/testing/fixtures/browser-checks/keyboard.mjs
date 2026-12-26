// Typing on a phone while the keyboard takes the lower part of the screen:
// the line being typed, the suggestions, the menus and the symbol palette stay
// inside the part that is left. In Chromium (360 and 412 pixels) the keyboard
// is played by making the page shorter, as Chrome on Android does. In WebKit
// (CHECK_BROWSER=webkit, as an iPhone 14) the page keeps its height while
// window.visualViewport gets shorter and shifts offsetTop, as Safari on an
// iPhone does. A real phone is still needed for keyboard animation and native
// touch focus. Takes about a minute.
// usage: CHECK_PASSWORD=... CHECK_OWNER=... [CHECK_BROWSER=webkit] node keyboard.mjs <base> <outdir>
import {
  base,
  check,
  iphone,
  isWebKit,
  newProject,
  run,
  shot,
  step,
  text,
} from './lib.mjs'

const WIDTHS = isWebKit ? [iphone.viewport.width] : [360, 412]
const TALL = isWebKit ? iphone.viewport.height : 780
const SHORT = isWebKit ? 360 : 430
const OFFSET_TOP = isWebKit ? 40 : 0
const VISIBLE_BOTTOM = OFFSET_TOP + SHORT

const NO_FIREFOX = 'Playwright Firefox does not support isMobile'
const OPTIONS = { accounts: ['owner'], noFirefox: NO_FIREFOX }

await run(OPTIONS, async ({ owner }, browser) => {
  const storageState = await owner.context.storageState()

  const one = async width => {
    const id = await newProject(owner, `keyboard ${width}`)
    const context = await browser.newContext(
      isWebKit
        ? { ...iphone, storageState }
        : {
            viewport: { width, height: TALL },
            isMobile: true,
            hasTouch: true,
            deviceScaleFactor: 2,
            storageState,
          }
    )
    context.setDefaultTimeout(9000)
    const page = await context.newPage()
    const keyboard = async open => {
      if (isWebKit) {
        await page.evaluate(
          ([open, height, offsetTop]) => {
            const vv = window.visualViewport
            if (!vv) throw new Error('window.visualViewport is missing')
            if (!window.__checkViewport) {
              const proto = Object.getPrototypeOf(vv)
              const getNative = key => {
                const desc =
                  Object.getOwnPropertyDescriptor(vv, key) ??
                  Object.getOwnPropertyDescriptor(proto, key)
                if (!desc?.get) {
                  throw new Error(
                    `window.visualViewport.${key} getter is missing`
                  )
                }
                return desc.get
              }
              const getHeight = getNative('height')
              const getOffsetTop = getNative('offsetTop')
              const state = { height: null, offsetTop: null }
              Object.defineProperty(vv, 'height', {
                configurable: true,
                get() {
                  return state.height ?? getHeight.call(this)
                },
              })
              Object.defineProperty(vv, 'offsetTop', {
                configurable: true,
                get() {
                  return state.offsetTop ?? getOffsetTop.call(this)
                },
              })
              window.__checkViewport = state
            }
            window.__checkViewport.height = open ? height : null
            window.__checkViewport.offsetTop = open ? offsetTop : null
            vv.dispatchEvent(new Event('resize'))
          },
          [open, SHORT, OFFSET_TOP]
        )
      } else {
        await page.setViewportSize({ width, height: open ? SHORT : TALL })
      }
      await page.waitForTimeout(700)
    }
    // where the cursor is on the screen, from the editor itself
    const cursor = () =>
      page.evaluate(() => {
        const { view } = document.querySelector('.cm-content').cmView
        const place = view.coordsAtPos(view.state.selection.main.head)
        const { top } = view.scrollDOM.getBoundingClientRect()
        return place && [top, place.top, place.bottom].map(Math.round)
      })
    const seen = async name => {
      const place = await cursor()
      check(
        `${width}: the cursor can be seen ${name}`,
        place &&
          place[1] >= Math.max(place[0], OFFSET_TOP) - 1 &&
          place[2] <= VISIBLE_BOTTOM + 1,
        `top of the editor, top and bottom of the cursor: ${place}, visible ${OFFSET_TOP}..${VISIBLE_BOTTOM}`
      )
      await shot(page, `${width} ${name}`)
    }
    const boxes = selector =>
      page.evaluate(
        selector =>
          [...document.querySelectorAll(selector)]
            .filter(e => getComputedStyle(e).visibility !== 'hidden')
            .map(e => e.getBoundingClientRect())
            .filter(r => r.width && r.height)
            .map(r => [r.left, r.top, r.right, r.bottom].map(Math.round)),
        selector
      )
    const inside = async (name, selector) => {
      await page.waitForTimeout(500)
      const found = await boxes(selector)
      check(
        `${width}: ${name} stays above the keyboard`,
        found.length > 0 &&
          found.every(
            ([left, top, right, bottom]) =>
              left >= -1 &&
              top >= OFFSET_TOP - 1 &&
              right <= width + 1 &&
              bottom <= VISIBLE_BOTTOM + 1
          ),
        JSON.stringify(found)
      )
      await shot(page, `${width} ${name}`)
    }

    await step(page, `${width} open the file`, async () => {
      await page.goto(`${base}/project/${id}`)
      const drawn = page.locator('.cm-content, canvas').first()
      await drawn.waitFor({ state: 'attached', timeout: 25000 })
      await page.waitForTimeout(1500)
      const code = page
        .getByRole('tab', { name: /^code$/i })
        .or(page.getByRole('button', { name: /^code$/i }))
      if (await code.count()) await code.first().tap()
      await page.locator('.cm-content').first().waitFor()
      await page.waitForTimeout(800)
    })

    await step(page, `${width} tap a low line`, async () => {
      const spot = await page.evaluate(() => {
        const lines = [...document.querySelectorAll('.cm-line')]
          .map(line => line.getBoundingClientRect())
          .filter(
            r => r.bottom < innerHeight - 70 && r.top > innerHeight * 0.65
          )
        const r = lines.at(-1)
        return r && [r.left + 60, r.top + r.height / 2]
      })
      if (!spot) throw new Error('no line in the lower part of the screen')
      await page.touchscreen.tap(...spot)
      await page.waitForTimeout(300)
      await keyboard(true)
      await seen('after the keyboard opens')
    })

    await step(page, `${width} write new lines`, async () => {
      const before = await text(page)
      for (let i = 1; i <= 6; i++) {
        await page.keyboard.press('Enter')
        await page.keyboard.type(`% line ${i} हिंदी`, { delay: 15 })
      }
      await page.waitForTimeout(500)
      const now = await text(page)
      check(
        `${width}: what was typed is there once`,
        [1, 2, 3, 4, 5, 6].every(
          i => now.split(`% line ${i} हिंदी`).length === 2
        ) && now.length > before.length,
        now.length - before.length
      )
      await seen('after six new lines')
    })

    await step(page, `${width} suggestions`, async () => {
      await page.keyboard.press('Enter')
      await page.keyboard.type('\\sec', { delay: 60 })
      await page.locator('.cm-tooltip-autocomplete').waitFor()
      await inside('the list of suggestions', '.cm-tooltip-autocomplete')
      await page.keyboard.press('Escape')
      for (let i = 0; i < 4; i++) await page.keyboard.press('Backspace')
    })

    await step(page, `${width} formula preview`, async () => {
      await page.keyboard.type('$a+b$', { delay: 40 })
      await page.keyboard.press('ArrowLeft')
      await page.keyboard.press('ArrowLeft')
      await page.waitForTimeout(700)
      if ((await boxes('.ol-cm-math-tooltip')).length) {
        await inside('the preview of a formula', '.ol-cm-math-tooltip')
      }
      await seen('inside a formula')
    })

    await step(page, `${width} toolbar`, async () => {
      const more = page.locator('#toolbar-more:visible').first()
      if (!(await more.count())) return
      await more.tap()
      await inside('the rest of the toolbar', '.popover')
      await page.keyboard.press('Escape')
    })

    await step(page, `${width} file menu`, async () => {
      const file = page.locator('.menu-bar-toggle', { hasText: /^File$/ })
      await file
        .or(page.getByRole('button', { name: /^(file|menu)$/i }))
        .locator('visible=true')
        .first()
        .tap()
      // Its entries, not its frame. On a phone with less than 350 pixels left
      // the last entries are behind the keyboard until it is closed.
      await inside('the file menu', '.dropdown-menu.show .dropdown-item')
      await page.keyboard.press('Escape')
    })

    await step(page, `${width} keyboard closes`, async () => {
      await keyboard(false)
      const wide = await page.evaluate(
        () => document.documentElement.scrollWidth
      )
      check(`${width}: nothing scrolls sideways`, wide <= width + 1, wide)
      const typed = await text(page)
      await page.reload()
      await page
        .locator('.cm-content, canvas')
        .first()
        .waitFor({ state: 'attached', timeout: 25000 })
      await page.waitForTimeout(1800)
      const code = page
        .getByRole('tab', { name: /^code$/i })
        .or(page.getByRole('button', { name: /^code$/i }))
      if (await code.count()) await code.first().tap()
      await page.locator('.cm-content').first().waitFor()
      await page.waitForTimeout(800)
      check(
        `${width}: a reload shows the same text`,
        (await text(page)) === typed,
        typed.length
      )
    })
    await context.close()
  }

  await Promise.all(WIDTHS.map(one))
})
