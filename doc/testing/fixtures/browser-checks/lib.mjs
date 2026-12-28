// What the browser checks share: the settings, signing in, requests to the
// app, test projects that are removed at the end, and the PASS and FAIL lines.
// The README says how to run them.
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
const { chromium, firefox, webkit, devices } = createRequire(import.meta.url)(
  'playwright'
)
const BROWSERS = { chromium, firefox, webkit }

const env = process.env
const args = process.argv.slice(2)
export const browserName = env.CHECK_BROWSER?.trim().toLowerCase() || 'chromium'
export const isFirefox = browserName === 'firefox'
export const isWebKit = browserName === 'webkit'
export const iphone = { ...devices['iPhone 14'] }
delete iphone.defaultBrowserType
export const base = (args[0] ?? env.CHECK_BASE ?? '').replace(/\/+$/, '')
const out = args[1] ?? env.CHECK_OUT
const fixtures = args[2] ?? env.CHECK_FIXTURES

export const output = file => path.join(out, file)
export const fixture = file => path.join(fixtures, file)

let failed = 0
export function check(name, ok, detail = '') {
  if (!ok) failed++
  const line = String(detail).replace(/\s+/g, ' ').slice(0, 420)
  console.log(ok ? 'PASS' : 'FAIL', name, '|', line)
}

const plain = name => name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()
export const shot = (page, name) =>
  page.screenshot({ path: output(`${plain(name)}.png`) })

// One part of a check. If it breaks, it is a FAIL and the next part still runs.
export async function step(page, name, fn) {
  try {
    await fn()
  } catch (error) {
    check(name, false, error)
    await shot(page, `fail-${name}`).catch(() => {})
    await page.keyboard.press('Escape').catch(() => {})
  }
}

// Signs in the accounts that a script names, runs it, removes the projects it
// made, also after a fault, and ends with 1 if something failed.
// accounts: any of owner, second, invited. files: what it needs as fixtures.
// chromiumOnly: reason string when a check needs a Chromium-only feature.
// noFirefox: reason string when a check uses a feature Playwright Firefox lacks.
export async function run(
  { accounts, files = [], chromiumOnly, noFirefox },
  script
) {
  if (!Object.hasOwn(BROWSERS, browserName)) {
    console.error(
      `CHECK_BROWSER must be chromium, firefox or webkit, not ${browserName}`
    )
    process.exit(2)
  }
  if (chromiumOnly && browserName !== 'chromium') {
    const file = path.basename(process.argv[1])
    console.error(`${file} runs in chromium only (${chromiumOnly})`)
    process.exit(2)
  }
  if (noFirefox && isFirefox) {
    const file = path.basename(process.argv[1])
    console.error(`${file} does not run in firefox (${noFirefox})`)
    process.exit(2)
  }
  const needed = ['CHECK_PASSWORD', ...accounts.map(variable)]
  const unset = needed.filter(name => !env[name])
  if (!base || !out || unset.length || (files.length && !fixtures)) {
    const settings = needed.map(name => `${name}=...`).join(' ')
    const file = path.basename(process.argv[1])
    const last = files.length ? ' <fixtures>' : ''
    console.error(`usage: ${settings} node ${file} <base> <outdir>${last}`)
    if (unset.length) console.error('not set:', unset.join(', '))
    process.exit(2)
  }
  const absent = files.filter(file => !fs.existsSync(fixture(file)))
  if (absent.length) {
    console.error(
      `not in ${fixtures}: ${absent.join(', ')}. The README says how to make them.`
    )
    process.exit(2)
  }
  fs.mkdirSync(out, { recursive: true })
  const browser = await BROWSERS[browserName].launch()
  try {
    const people = await Promise.all(
      accounts.map(name => signIn(browser, name))
    )
    await script(
      Object.fromEntries(people.map(person => [person.name, person])),
      browser
    )
  } catch (error) {
    check('the script runs to its end', false, error)
  }
  const pages = browser.contexts().flatMap(context => context.pages())
  await Promise.all(pages.map(page => page.close().catch(() => {})))
  await removeProjects()
  await browser.close()
  process.exit(failed ? 1 : 0)
}

const variable = name => `CHECK_${name.toUpperCase()}`

export async function signIn(browser, name) {
  const context = await browser.newContext({
    viewport: { width: 1700, height: 950 },
  })
  context.setDefaultTimeout(12000)
  const page = await context.newPage()
  try {
    await page.goto(`${base}/login`)
    await page.fill('#email', env[variable(name)])
    await page.fill('#password', env.CHECK_PASSWORD)
    await Promise.all([
      page.waitForURL(/\/project/),
      page.click('form button[type=submit]'),
    ])
  } catch (error) {
    // Only the first line: the rest of the message can show what was typed
    throw new Error(
      `cannot sign in as ${name}: ${String(error).split('\n')[0]}`
    )
  }
  const meta = key =>
    page.locator(`meta[name="${key}"]`).getAttribute('content')
  return {
    name,
    context,
    page,
    csrf: await meta('ol-csrfToken'),
    email: await meta('ol-usersEmail'),
  }
}

// Asks the page again and again until the answer is yes. The page forbids what
// waitForFunction does.
export async function until(page, question, detail, timeout = 15000) {
  const end = Date.now() + timeout
  while (!(await page.evaluate(question, detail))) {
    if (Date.now() > end)
      throw new Error(`not so after ${timeout} ms: ${detail}`)
    await page.waitForTimeout(100)
  }
}

// A request as the page would send it, without following a redirect
export async function api(person, method, url, data) {
  const response = await person.context.request.fetch(base + url, {
    method,
    data,
    headers: { 'x-csrf-token': person.csrf, accept: 'application/json' },
    maxRedirects: 0,
    timeout: 90000,
  })
  const body = await response.json().catch(() => null)
  return { status: response.status(), body }
}

const projects = []
export function removeLater(person, id) {
  projects.push({ person, id })
  return id
}

// Stops the end-of-run clean-up from deleting a project already removed in the UI
export function forgetProject(id) {
  for (let i = projects.length - 1; i >= 0; i--) {
    if (projects[i].id === id) projects.splice(i, 1)
  }
}

// A project from the example of the app, which has "Your abstract." in it
export async function newProject(person, title) {
  const { status, body } = await api(person, 'POST', '/project/new', {
    projectName: `Browser check: ${title}`,
    template: 'example',
  })
  if (!body?.project_id)
    throw new Error(`no project was made, the app answered ${status}`)
  return removeLater(person, body.project_id)
}

async function removeProjects() {
  if (!projects.length) return
  const left = []
  for (const { person, id } of projects) {
    const answer = await api(person, 'DELETE', `/project/${id}`).catch(
      error => ({ status: error })
    )
    if (answer.status !== 200) left.push(`${id}: ${answer.status}`)
  }
  check(
    'the test projects are removed',
    !left.length,
    left.join(', ') || projects.length
  )
}

// The owner invites somebody by address with edit rights, and that person
// accepts. The app shows an invitation on the project list too, so the link in
// the e-mail is not needed.
export async function invite(owner, guest, id) {
  const before = (await api(guest, 'GET', `/project/${id}`)).status
  const sent = await api(owner, 'POST', `/project/${id}/invite`, {
    email: guest.email,
    privileges: 'readAndWrite',
  })
  const notices = (await api(guest, 'GET', '/notifications')).body ?? []
  const notice = notices.find(
    n => n.messageOpts?.projectId === id && n.messageOpts.token
  )
  if (!notice) {
    throw new Error(
      `no invitation on the project list: ${sent.status} ${sent.body?.error ?? ''}`
    )
  }
  const { token } = notice.messageOpts
  const accepted = await api(
    guest,
    'POST',
    `/project/${id}/invite/token/${token}/accept`,
    {}
  )
  const members =
    (await api(owner, 'GET', `/project/${id}/members`)).body?.members ?? []
  const rights = members.find(
    member => member.email === guest.email
  )?.privileges
  // An administrator can open and change every project, invited or not, and
  // would make the checks that follow say nothing.
  check(
    'the invited person had no access and now has edit rights',
    before !== 200 && rights === 'readAndWrite',
    `opening it before: ${before}, accepting: ${accepted.status}, rights: ${rights}`
  )
}

export async function open(page, id) {
  await page.goto(`${base}/project/${id}`)
  await page.locator('.cm-content').first().waitFor({ timeout: 20000 })
  await page.waitForTimeout(1500)
}

// The editor's own document, not only the lines that are drawn on the screen
export const text = page =>
  page.evaluate(() =>
    document.querySelector('.cm-content').cmView.view.state.doc.toString()
  )
