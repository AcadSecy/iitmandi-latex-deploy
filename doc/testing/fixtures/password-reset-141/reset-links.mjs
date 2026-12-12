// #141: where "Forgot your password?" and the reset page lead, signed out.
// MODE=dcs expects the DCS page; MODE=local expects the app's own page.
import { chromium } from 'playwright'

const base = 'http://127.0.0.1:18141'
const dcs = 'https://dcs.iitmandi.ac.in/ldap/'
const mode = process.env.MODE
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ': ' + detail : ''}`)
}

const browser = await chromium.launch({ headless: true })
for (const [label, viewport] of [['desktop', { width: 1280, height: 800 }], ['phone', { width: 375, height: 740 }]]) {
  const page = await browser.newPage({ viewport })
  // Do not reach the real DCS site from a test: answer it with a stub.
  const outside = []
  await page.route('https://dcs.iitmandi.ac.in/**', route => {
    outside.push(route.request().url())
    route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>DCS stub</h1>' })
  })
  await page.goto(base + '/login')
  const forgot = page.getByRole('link', { name: /forgot your password/i })
  const href = await forgot.getAttribute('href')
  const rel = await forgot.getAttribute('rel')
  const support = (await page.locator('p.text-center').innerText()).trim()
  if (label === 'desktop') {
    const hint = await page.locator('[data-ol-custom-form-message="invalid-password-retry-or-reset"] a').getAttribute('href')
    if (mode === 'dcs') {
      check('forgot link goes to DCS', href === dcs, href)
      check('forgot link sends no referrer', rel === 'noreferrer', String(rel))
      check('wrong-password hint goes to DCS', hint === dcs, hint)
      check('support text says DCS manages passwords', /managed by DCS/.test(support), support)
    } else {
      check('forgot link stays on the app', href === '/user/password/reset', href)
      check('forgot link has no rel', rel === null, String(rel))
      check('wrong-password hint stays on the app', hint === '/user/password/reset', hint)
    }
  }
  await page.screenshot({ path: `/out/login-${mode}-${label}.png`, fullPage: true })
  await forgot.click()
  await page.waitForLoadState()
  const landed = page.url()
  if (mode === 'dcs') {
    check(`${label}: clicking it opens DCS`, landed === dcs && outside.length === 1, landed)
  } else {
    check(`${label}: clicking it opens the app's reset form`, landed === base + '/user/password/reset' && (await page.locator('form[name=passwordResetForm]').count()) === 1, landed)
  }
  // Someone with an old bookmark or a link from the settings page. Playwright
  // does not route the target of a redirect, so read the redirect itself.
  if (mode === 'dcs') {
    const r = await page.request.get(base + '/user/password/reset?error=token_expired', { maxRedirects: 0 })
    check(`${label}: the app's reset page redirects to DCS`, r.status() === 302 && r.headers().location === dcs, `${r.status()} ${r.headers().location}`)
  } else {
    await page.goto(base + '/user/password/reset?error=token_expired')
    check(`${label}: the app's reset page still renders`, (await page.locator('form[name=passwordResetForm]').count()) === 1, page.url())
  }
  await page.close()
}
await browser.close()
const failed = results.filter(r => !r.ok).length
console.log(`${results.length - failed}/${results.length} passed`)
process.exit(failed ? 1 : 0)
