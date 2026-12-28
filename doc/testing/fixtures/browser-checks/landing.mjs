// The page for people who are not logged in, and the way from there to the
// login page. Takes about half a minute.
// usage: CHECK_PASSWORD=... CHECK_OWNER=... node landing.mjs <base> <outdir>
import { base, check, run, shot, step } from './lib.mjs'

const SIZES = [
  ['phone', 360, 740],
  ['laptop', 1366, 768],
]

await run({ accounts: ['owner'] }, async ({ owner }, browser) => {
  const visitor = await browser.newContext()
  visitor.setDefaultTimeout(12000)
  const page = await visitor.newPage()
  const faults = []
  page.on('pageerror', error => faults.push(String(error)))
  page.on('response', response => {
    if (response.status() >= 400) {
      faults.push(`${response.status()} ${response.url()}`)
    }
  })
  const sideways = () =>
    page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth
    )

  for (const [size, width, height] of SIZES) {
    await step(page, `landing page ${size}`, async () => {
      await page.setViewportSize({ width, height })
      await page.goto(base)
      await page.locator('#mountain img').waitFor()
      check(`${size}: it opens without a login`, page.url() === `${base}/`)
      // Pictures further down load when they are reached
      for (const picture of await page.locator('picture img').all()) {
        await picture.scrollIntoViewIfNeeded()
      }
      await page.waitForTimeout(800)
      const missing = await page.evaluate(() =>
        Array.from(document.images)
          .filter(image => image.currentSrc && !image.naturalWidth)
          .map(image => image.currentSrc)
      )
      check(`${size}: every picture is there`, !missing.length, missing)
      check(`${size}: nothing scrolls sideways`, (await sideways()) <= 0)
      await page.evaluate(() => window.scrollTo(0, 0))
      await shot(page, `landing ${size}`)

      // On a phone the button in the header is left out
      await page.locator('#source-open').click()
      check(
        `${size}: the source opens`,
        await page.locator('#source-lines').isVisible()
      )
      if (size === 'phone') {
        const outside = []
        for (let i = 0; i < 6; i++) {
          await page.keyboard.press('Shift+Tab')
          const place = await page.evaluate(() => {
            const at = document.activeElement
            return at === document.body || at.closest('#source')
              ? null
              : at.outerHTML.slice(0, 80)
          })
          if (place) outside.push(place)
        }
        check(
          'phone: the keyboard stays in the source that covers the page',
          !outside.length,
          outside.join(' ')
        )
      }
      await page.keyboard.press('Escape')

      await page.locator('header a[href^="/login"]').click()
      await page.waitForURL(/\/login/)
      check(
        `${size}: the login page has its form`,
        await page.locator('#password').isVisible()
      )
      check(`${size}: the login page fits`, (await sideways()) <= 0)
      await shot(page, `login ${size}`)
    })
  }
  check('no errors on the way', !faults.length, faults.join(', '))
  await visitor.close()

  await step(owner.page, 'logged in', async () => {
    await owner.page.goto(base)
    check(
      'who is logged in goes to the projects',
      new URL(owner.page.url()).pathname === '/project',
      owner.page.url()
    )
    // It has the person's address on it
    const help = await owner.context.request.get(`${base}/learn`)
    check(
      'nobody keeps a copy of the help page of who is logged in',
      /no-store|no-cache/.test(help.headers()['cache-control'] ?? ''),
      help.headers()['cache-control']
    )
  })
})
