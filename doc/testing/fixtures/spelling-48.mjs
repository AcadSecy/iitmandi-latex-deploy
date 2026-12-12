// Running-editor checks for #48, against a loopback test stack: the spelling
// shortcut, removing a word learned in an earlier session, and the menu in
// the dark and light themes. It makes its own project and leaves the account's
// theme as it found it. Results go to LATEX_PREVIEW_OUT; the password is never
// printed.
//
//   LATEX_PREVIEW_URL=http://127.0.0.1:8080 LATEX_PREVIEW_LOGIN=b00001 \
//   LATEX_PREVIEW_PASSWORD=... LATEX_PREVIEW_OUT=/tmp/spelling-48 \
//   node doc/testing/fixtures/spelling-48.mjs
//
// A site that is not on 127.0.0.1, such as the release hostname, needs
// LATEX_PREVIEW_ALLOW_REMOTE=1; the project is then deleted at the end.
// LATEX_PREVIEW_PROXY (optional) is Chromium's proxy.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright')
const endpoint = new URL(process.env.LATEX_PREVIEW_URL || 'http://127.0.0.1:8080')
const remote = process.env.LATEX_PREVIEW_ALLOW_REMOTE === '1'
if (!remote) assert.equal(endpoint.hostname, '127.0.0.1')
const base = endpoint.origin
const out = process.env.LATEX_PREVIEW_OUT
assert.ok(out, 'LATEX_PREVIEW_OUT is required')
assert.ok(process.env.LATEX_PREVIEW_LOGIN && process.env.LATEX_PREVIEW_PASSWORD, 'LATEX_PREVIEW_LOGIN and LATEX_PREVIEW_PASSWORD are required')
fs.mkdirSync(out, { recursive: true })

const LEARN = 'hyperplasmotron'
const DOC = `\\documentclass{article}\n\\begin{document}\nThe adress of the ${LEARN} is here.\n\nAnother line.\n\\end{document}\n`
const results = []
function check(id, name, ok, detail = '') {
  results.push({ id, check: name, result: ok ? 'PASS' : 'FAIL', detail })
  console.log(`RESULT ${ok ? 'PASS' : 'FAIL'} [${id}] ${name}${detail ? ' :: ' + detail : ''}`)
}

const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN,
  proxy: process.env.LATEX_PREVIEW_PROXY ? { server: process.env.LATEX_PREVIEW_PROXY } : undefined,
})
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 })).newPage()
if (remote) page.setDefaultTimeout(90_000)
const shot = name => page.screenshot({ path: `${out}/${name}.png` })
const delay = ms => page.waitForTimeout(ms)

await page.goto(base + '/login')
await page.fill('#email', process.env.LATEX_PREVIEW_LOGIN)
await page.fill('#password', process.env.LATEX_PREVIEW_PASSWORD)
await Promise.all([page.waitForURL(/\/project/), page.click('button[type=submit]')])

const post = (path, body) =>
  page.evaluate(async ([path, body]) => {
    const token = document.querySelector('meta[name="ol-csrfToken"]').content
    const r = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Csrf-Token': token },
      body: JSON.stringify(body),
    })
    return { status: r.status, json: r.headers.get('content-type')?.includes('json') ? await r.json() : null }
  }, [path, body])

const created = await post('/project/new', { projectName: `Spelling check 48 ${Date.now()}`, template: 'none' })
assert.equal(created.status, 200)
const projectUrl = `${base}/project/${created.json.project_id}`
// Start with the word not learned.
assert.ok([200, 204].includes((await post('/spelling/unlearn', { word: LEARN })).status))

const openEditor = async () => {
  await page.goto(projectUrl)
  await page.locator('.cm-content').first().waitFor()
  await delay(3000)
}
const marks = () => page.$$eval('.ol-cm-spelling-error', els => els.map(e => e.textContent))
const word = w => page.locator('.ol-cm-spelling-error', { hasText: w }).first()
const opened = () =>
  page.evaluate(() => {
    const shown = e => e && e.offsetParent !== null
    const menu = [...document.querySelectorAll('.dropdown-menu.show')].find(e => shown(e) && e.innerText.includes('Add to dictionary'))
    if (menu) return 'spelling menu: ' + menu.innerText.split('\n').filter(Boolean).slice(0, 3).join(', ')
    return shown(document.querySelector('.cm-tooltip-autocomplete')) ? 'autocomplete' : 'nothing'
  })
const dismiss = async () => {
  await page.keyboard.press('Escape')
  await delay(300)
  await page.keyboard.press('Escape')
  await delay(500)
}
const openSettings = async section => {
  await page.locator('[aria-label="Settings"], button:has-text("Settings")').first().click()
  await delay(800)
  await page.getByText(section, { exact: true }).first().click()
  await delay(500)
}

await openEditor()
await page.locator('.cm-content').first().click()
await page.keyboard.press('Control+a')
await page.keyboard.insertText(DOC)
await delay(4000)
check('setup', 'both misspellings are underlined', JSON.stringify(await marks()) === JSON.stringify(['adress', LEARN]), JSON.stringify(await marks()))

// ------------------------------------------------------------ shortcut
for (const key of ['Control+Space', 'Alt+Space']) {
  const cases = [
    ['inside "adress"', async () => word('adress').click(), 'spelling menu'],
    ['at the end of "adress"', async () => { await word('adress').click(); await page.keyboard.press('Control+ArrowRight') }, 'spelling menu'],
    ['at the end of "Another line."', async () => { await page.locator('.cm-line', { hasText: 'Another line.' }).click(); await page.keyboard.press('End') }, 'autocomplete'],
  ]
  for (const [where, place, expected] of cases) {
    await place()
    await page.keyboard.press(key)
    await delay(1200)
    const got = await opened()
    check('shortcut', `${key} ${where} opens the ${expected}`, got.startsWith(expected), got)
    if (key === 'Alt+Space' && where.startsWith('inside')) await shot('1-alt-space-in-word')
    await dismiss()
  }
}

// ------------------------------------------------------------ removal
await word(LEARN).click({ button: 'right' })
await delay(1000)
await page.locator('.dropdown-menu.show').getByText('Add to dictionary').click()
await delay(2500)
check('removal', 'Add to dictionary removes the underline', !(await marks()).includes(LEARN))
await openEditor()
check('removal', 'after reopening the project the learned word is still accepted', !(await marks()).includes(LEARN), JSON.stringify(await marks()))
await openSettings('Spelling and language')
await page.locator('#dictionary-settings').click()
await page.locator('.dictionary-entry').first().waitFor()
await delay(1200) // let the settings modal finish closing
const entries = await page.$$eval('.dictionary-entry-name', e => e.map(x => x.textContent))
check('removal', 'the dictionary lists the learned word', entries.includes(LEARN), JSON.stringify(entries))
await shot('2-dictionary-before-removal')
await page.locator('.dictionary-entry', { hasText: LEARN }).getByRole('button', { name: 'Remove from dictionary' }).click()
const started = Date.now()
let back = null
while (Date.now() - started < 15000) {
  if ((await marks()).includes(LEARN)) {
    back = Date.now() - started
    break
  }
  await delay(100)
}
check('removal', 'removing it underlines it again without a reload, within 5 s', back !== null && back < 5000, back === null ? 'not within 15 s' : `${back} ms`)
await page.getByRole('button', { name: 'Close', exact: true }).last().click()
await delay(800)
await shot('3-after-removal-no-reload')
await openEditor()
check('removal', 'after reopening the project the word is still underlined', (await marks()).includes(LEARN))

// ------------------------------------------------------------ themes
const setTheme = async value => {
  await openSettings('Appearance')
  const before = await page.$eval('#overallTheme', s => s.value)
  await page.selectOption('#overallTheme', value)
  await delay(2500)
  await page.keyboard.press('Escape')
  await delay(800)
  return before
}
const original = await setTheme('')
for (const [value, name] of [['', 'dark'], ['light-', 'light']]) {
  if (value) await setTheme(value)
  await word('adress').click({ button: 'right' })
  await delay(1200)
  const got = await opened()
  check('themes', `right-click opens the spelling menu in the ${name} theme`, got.startsWith('spelling menu'), got)
  await shot(`${name === 'dark' ? 4 : 5}-menu-${name}`)
  await dismiss()
}
await setTheme(original)

if (remote) {
  await page.goto(base + '/project')
  await post(`/project/${created.json.project_id}/trash`, {})
  // the release hostname takes DELETE as POST ?_method=DELETE (#231)
  const removed = await post(`/project/${created.json.project_id}?_method=DELETE`, {})
  check('cleanup', 'test project deleted', [200, 204].includes(removed.status), `status ${removed.status}`)
}
await browser.close()
fs.writeFileSync(`${out}/results.json`, JSON.stringify(results, null, 2) + '\n')
const failed = results.filter(r => r.result === 'FAIL').length
console.log(`${results.length - failed} passed, ${failed} failed`)
process.exitCode = failed ? 1 : 0
