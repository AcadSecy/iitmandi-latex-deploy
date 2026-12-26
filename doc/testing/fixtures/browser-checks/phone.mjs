// The editor, its menus, the project list and an import error on phones and
// small tablets, 360 to 768 pixels wide: nothing scrolls sideways, and every
// menu and dialog is inside the screen. Takes about a minute.
// usage: CHECK_PASSWORD=... CHECK_OWNER=... [CHECK_BROWSER=webkit] node phone.mjs <base> <outdir>
import {
  base,
  check,
  iphone,
  isWebKit,
  newProject,
  run,
  shot,
  step,
} from './lib.mjs'

// the widths in one group run side by side
const WIDTHS = [
  [360, 390, 412],
  [500, 768],
]
const WORD =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

const NO_FIREFOX = 'Playwright Firefox does not support isMobile'
const OPTIONS = { accounts: ['owner'], noFirefox: NO_FIREFOX }

await run(OPTIONS, async ({ owner }, browser) => {
  const id = await newProject(owner, 'phone')
  const storageState = await owner.context.storageState()

  const one = async width => {
    const context = await browser.newContext({
      ...(isWebKit ? iphone : {}),
      viewport: { width, height: 844 },
      ...(isWebKit ? { screen: { width, height: 844 } } : {}),
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: isWebKit ? iphone.deviceScaleFactor : 2,
      storageState,
    })
    context.setDefaultTimeout(9000)
    const page = await context.newPage()
    const visible = locator => locator.locator('visible=true').first()

    // every visible element of that kind, as [left, right, bottom]
    const inside = async (name, selector) => {
      await page.waitForTimeout(450)
      const boxes = await page.evaluate(
        selector =>
          [...document.querySelectorAll(selector)]
            .filter(
              e =>
                e.getClientRects().length &&
                getComputedStyle(e).visibility !== 'hidden'
            )
            .map(e => e.getBoundingClientRect())
            .filter(r => r.width)
            .map(r => [r.left, r.right, r.bottom].map(Math.round)),
        selector
      )
      check(
        `${width}: ${name} is inside the screen`,
        boxes.length > 0 &&
          boxes.every(([left, right]) => left >= -1 && right <= width + 1),
        JSON.stringify(boxes)
      )
      await shot(page, `${width} ${name}`)
    }
    const fits = async name => {
      const wide = await page.evaluate(
        () => document.documentElement.scrollWidth
      )
      check(
        `${width}: ${name} does not scroll sideways`,
        wide <= width + 1,
        wide
      )
    }

    await step(page, `${width} editor`, async () => {
      await page.goto(`${base}/project/${id}`)
      const drawn = page.locator('.cm-content, canvas').first()
      await drawn.waitFor({ state: 'attached', timeout: 25000 })
      await page.waitForTimeout(1500)
      await fits('editor')
      await shot(page, `${width} editor`)
      const code = page
        .getByRole('tab', { name: /^code$/i })
        .or(page.getByRole('button', { name: /^code$/i }))
      if (await code.count()) await code.first().tap()
    })

    await step(page, `${width} mode menu`, async () => {
      await visible(page.getByRole('button', { name: /^editing/i })).tap()
      await inside('mode menu', '.dropdown-menu.show')
      await page.keyboard.press('Escape')
    })

    await step(page, `${width} file menu`, async () => {
      const file = page.locator('.menu-bar-toggle', { hasText: /^File$/ })
      await visible(
        file.or(page.getByRole('button', { name: /^(file|menu)$/i }))
      ).tap()
      await inside('file menu', '.dropdown-menu.show')
      await visible(page.getByRole('menuitem', { name: /download/i })).tap()
      await inside('download menu', '.dropdown-menu.show')
      await page.keyboard.press('Escape')
      await page.keyboard.press('Escape')
    })

    await step(page, `${width} project list`, async () => {
      await page.goto(`${base}/project`)
      await fits('project list')
      await visible(page.getByRole('button', { name: /new project/i })).tap()
      await inside('new project menu', '.dropdown-menu.show')
      await page
        .getByRole('menuitem', { name: 'Word document', exact: true })
        .tap()
      await page.locator('.modal input[type=file]').setInputFiles({
        name: 'broken.docx',
        mimeType: WORD,
        buffer: Buffer.from('this is no Word file'),
      })
      await page.getByRole('button', { name: 'Convert', exact: true }).tap()
      const error = page
        .locator('.modal .notification, .modal [role=alert]')
        .first()
      await error.waitFor({ timeout: 20000 })
      await inside('import error', '.modal-dialog, .modal .notification')
      await fits('import error')
    })
    await context.close()
  }

  for (const group of WIDTHS) await Promise.all(group.map(one))
})
