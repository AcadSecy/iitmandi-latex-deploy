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

    const checkNested = async () => {
      await page.waitForTimeout(450)
      const result = await page.evaluate(width => {
        const round = n => Math.round(n)
        const rectOf = el => {
          const r = el.getBoundingClientRect()
          return {
            left: r.left,
            top: r.top,
            right: r.right,
            bottom: r.bottom,
            width: r.width,
            height: r.height,
          }
        }
        const menu = document.querySelector(
          '.dropdown-menu.show:not(.nested-menu-bar-menu)'
        )
        const nested = menu?.querySelector('.nested-menu-bar-menu.show')
        const toggle = nested?.previousElementSibling
        if (!menu || !nested || !toggle) {
          return { ok: false, detail: 'nested download menu is missing' }
        }
        const problems = []
        const mr = rectOf(menu)
        const nr = rectOf(nested)
        const tr = rectOf(toggle)
        if (width < 768) {
          if (nr.top < tr.bottom - 1) {
            problems.push(
              `nested top ${round(nr.top)} above toggle bottom ${round(tr.bottom)}`
            )
          }
          if (nr.left < mr.left - 1 || nr.right > mr.right + 1) {
            problems.push(
              `nested x [${round(nr.left)},${round(nr.right)}] outside menu [${round(mr.left)},${round(mr.right)}]`
            )
          }
        }
        const scroller = width < 768 ? menu : nested
        const items = [...nested.querySelectorAll('.dropdown-item')]
        if (!items.length) problems.push('no nested items')
        const savedScroll = scroller.scrollTop
        for (const item of items) {
          const before = rectOf(item)
          const cur = rectOf(scroller)
          if (before.height >= cur.height) {
            scroller.scrollTop += before.top - cur.top
          } else {
            scroller.scrollTop +=
              before.top - cur.top - (cur.height - before.height) / 2
          }
          const r = rectOf(item)
          const s = rectOf(scroller)
          const probeX = r.left + r.width / 2
          const probeY =
            Math.max(r.top, s.top) +
            (Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top)) / 2
          const hit =
            r.width > 0 && r.height > 0
              ? document.elementFromPoint(probeX, probeY)
              : null
          const itemBox = item.closest('li') ?? item
          const disabled = getComputedStyle(item).pointerEvents === 'none'
          const hitOk = Boolean(
            hit && (disabled ? itemBox.contains(hit) : item.contains(hit))
          )
          if (
            !r.width ||
            !r.height ||
            r.left < Math.max(-1, s.left - 1) ||
            r.right > Math.min(width, s.right) + 1 ||
            r.top < Math.max(-1, s.top - 1) ||
            r.bottom > Math.min(844, s.bottom) + 1 ||
            !hitOk
          ) {
            const label = (item.textContent ?? '').trim().slice(0, 40)
            problems.push(
              `${label}: [${[r.left, r.top, r.right, r.bottom].map(round)}] scroller=[${[s.left, s.top, s.right, s.bottom].map(round)}] hit=${hitOk}`
            )
          }
        }
        scroller.scrollTop = savedScroll
        return {
          ok: problems.length === 0,
          detail: problems.length
            ? problems.join('; ')
            : `${items.length} items`,
        }
      }, width)
      check(
        `${width}: nested download menu is reachable`,
        result.ok,
        result.detail
      )
    }

    await step(page, `${width} file menu`, async () => {
      const file = page.locator('.menu-bar-toggle', { hasText: /^File$/ })
      await visible(
        file.or(page.getByRole('button', { name: /^(file|menu)$/i }))
      ).tap()
      await inside('file menu', '.dropdown-menu.show')
      await visible(page.getByRole('menuitem', { name: /download/i })).tap()
      await inside('download menu', '.dropdown-menu.show')
      await checkNested()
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
