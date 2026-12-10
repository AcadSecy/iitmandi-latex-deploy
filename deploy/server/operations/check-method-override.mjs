#!/usr/bin/env node
// Post-deployment check for #231: the Institute proxy refuses PUT and DELETE,
// so with METHOD_OVERRIDE=true the app sends them as POST ?_method=PUT|DELETE.
// This signs in two accounts in a real browser against the public address and
// runs, through the proxy, each request the issue lists:
//   change a collaborator's role, remove the collaborator, revoke an invite,
//   delete a file, trash a project and restore it.
// Each request is sent as the app's fetch helper sends it (POST with _method,
// the CSRF header and a JSON body) from a signed-in page, and the answer and
// the server that gave it are recorded. One raw DELETE is sent for comparison:
// the proxy should still refuse it with Apache's 403.
//
// Everything happens in one new project named method-check-231-<time>, which
// is deleted at the end. The second account is invited by email twice (one
// invite is accepted, the other revoked), so it receives two invite emails.
//
// Usage (passwords come from the environment, never the command line):
//   OWNER_LOGIN=... OWNER_PASSWORD=... COLLAB_LOGIN=... COLLAB_PASSWORD=... \
//     node deploy/server/operations/check-method-override.mjs [--out DIR]
// LATEX_URL defaults to https://latex.iitmandi.ac.in. Needs Node 18+ and
// Playwright with Chromium (npm i playwright && npx playwright install chromium).
// Exit code 0 when every check passes, 1 when one fails, 2 on a setup error.

import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

// require() finds Playwright installed next to the repository, in the current
// directory or through NODE_PATH; a bare ESM import only looks next to this file.
function loadPlaywright() {
  for (const from of [import.meta.url, path.join(process.cwd(), 'noop.js')]) {
    try {
      return createRequire(from)('playwright')
    } catch {}
  }
  console.error('Playwright is not installed: npm i playwright && npx playwright install chromium')
  process.exit(2)
}
const { chromium } = loadPlaywright()

const BASE = (process.env.LATEX_URL || 'https://latex.iitmandi.ac.in').replace(/\/$/, '')
const outArg = process.argv.indexOf('--out')
const OUT = outArg > 0 ? process.argv[outArg + 1] : `method-check-231-${stamp()}`

function stamp() {
  return new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-')
}

function need(name) {
  const value = process.env[name]
  if (!value) {
    console.error(`Set ${name} (see the usage at the top of this file).`)
    process.exit(2)
  }
  return value
}

const accounts = {
  owner: { login: need('OWNER_LOGIN'), password: need('OWNER_PASSWORD') },
  collaborator: { login: need('COLLAB_LOGIN'), password: need('COLLAB_PASSWORD') },
}

const results = []
function record(step, expected, answer, note = '') {
  const pass = expected(answer.status, answer.server)
  results.push({ step, ...answer, pass, note })
  const mark = pass ? 'ok  ' : 'FAIL'
  console.log(`${mark} ${step}: ${answer.sent} -> ${answer.status} [${answer.server || '?'}]${note ? ' ' + note : ''}`)
  return pass
}
const is2xx = status => status >= 200 && status < 300
const refusedByProxy = (status, server) => status === 403 && /apache/i.test(server || '')

async function signIn(browser, who) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  await page.goto(`${BASE}/login`)
  await page.fill('#email', accounts[who].login)
  await page.fill('#password', accounts[who].password)
  await Promise.all([
    page.waitForURL(url => !/\/login/.test(url.pathname), { timeout: 30_000 }).catch(() => null),
    page.click('button[type=submit]'),
  ])
  if (/\/login/.test(new URL(page.url()).pathname)) {
    const alert = (await page.locator('[role=alert]:visible').allInnerTexts().catch(() => []))
      .join(' ').replace(/\s+/g, ' ').trim()
    throw new Error(`${who} could not sign in${alert ? ': ' + alert : ''}`)
  }
  await page.goto(`${BASE}/project`)
  const meta = await page.evaluate(() => {
    const get = name => document.querySelector(`meta[name="${name}"]`)?.getAttribute('content')
    let exposed = {}
    try {
      exposed = JSON.parse(get('ol-ExposedSettings') || '{}')
    } catch {}
    return {
      userId: get('ol-user_id'),
      email: get('ol-usersEmail'),
      methodOverride: exposed.methodOverride === true,
    }
  })
  return { context, page, ...meta }
}

// Send a request from the signed-in page as the app's fetch helper does.
async function call(session, method, urlPath, body, { raw = false } = {}) {
  return session.page.evaluate(
    async ({ method, urlPath, body, raw }) => {
      const csrf = document.querySelector('meta[name="ol-csrfToken"]')?.getAttribute('content')
      let target = urlPath
      let sent = method
      if (!raw && (method === 'PUT' || method === 'DELETE')) {
        target = `${urlPath}${urlPath.includes('?') ? '&' : '?'}_method=${method}`
        sent = 'POST'
      }
      const response = await fetch(target, {
        method: sent,
        credentials: 'same-origin',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'X-Csrf-Token': csrf,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      const text = await response.text()
      let json = null
      try {
        json = JSON.parse(text)
      } catch {}
      return {
        sent: `${sent} ${target}`,
        status: response.status,
        server: response.headers.get('server'),
        json,
      }
    },
    { method, urlPath, body, raw }
  )
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true })
  const browser = await chromium.launch()
  let owner, collaborator, projectId
  try {
    owner = await signIn(browser, 'owner')
    collaborator = await signIn(browser, 'collaborator')
    console.log(`signed in: owner ${owner.userId}, collaborator ${collaborator.userId}`)
    record('the page tells the browser to use method override', () => owner.methodOverride,
      { sent: 'GET /project (ol-ExposedSettings.methodOverride)', status: owner.methodOverride ? 200 : 0, server: '' })

    const created = await call(owner, 'POST', '/project/new', {
      projectName: `method-check-231-${stamp()}`,
      template: 'none',
    })
    projectId = created.json?.project_id
    if (!projectId) throw new Error(`could not create the test project (${created.status})`)
    const p = `/project/${projectId}`
    console.log(`test project ${projectId}`)

    // Delete a file
    const doc = await call(owner, 'POST', `${p}/doc`, { name: 'delete-me.tex', parent_folder_id: null })
    if (!doc.json?._id) throw new Error(`could not add a file to delete (${doc.status})`)
    record('delete a file', is2xx, await call(owner, 'DELETE', `${p}/doc/${doc.json._id}`))

    // Invite the collaborator and accept, so there is someone to change and remove
    const invite = await call(owner, 'POST', `${p}/invite`, { email: collaborator.email, privileges: 'readOnly' })
    if (!invite.json?.invite?._id) throw new Error(`could not invite the collaborator (${invite.status} ${JSON.stringify(invite.json)})`)
    const notifications = await call(collaborator, 'GET', '/notifications')
    const notice = (notifications.json || []).find(n => n.messageOpts?.projectId === projectId && n.messageOpts?.token)
    if (!notice) throw new Error('the collaborator has no invite notification to accept')
    const accepted = await call(collaborator, 'POST', `${p}/invite/token/${notice.messageOpts.token}/accept`, {})
    if (accepted.status >= 400) throw new Error(`the collaborator could not accept the invite (${accepted.status})`)
    await collaborator.page.goto(`${BASE}${p}`)
    await collaborator.page.screenshot({ path: path.join(OUT, '1-collaborator-joined.png') })

    // Change the role, then remove the collaborator
    record('change a collaborator\'s role', is2xx,
      await call(owner, 'PUT', `${p}/users/${collaborator.userId}`, { privilegeLevel: 'readAndWrite' }))
    record('remove the collaborator', is2xx, await call(owner, 'DELETE', `${p}/users/${collaborator.userId}`))

    // Revoke a pending invite
    const second = await call(owner, 'POST', `${p}/invite`, { email: collaborator.email, privileges: 'readOnly' })
    if (!second.json?.invite?._id) throw new Error(`could not make an invite to revoke (${second.status})`)
    record('revoke a pending invite', is2xx, await call(owner, 'DELETE', `${p}/invite/${second.json.invite._id}`))

    // Trash and restore the project; then the raw DELETE for comparison
    const trashed = await call(owner, 'POST', `${p}/trash`, {})
    if (!is2xx(trashed.status)) throw new Error(`could not trash the test project (${trashed.status})`)
    record('restore a project from the trash', is2xx, await call(owner, 'DELETE', `${p}/trash`))
    await call(owner, 'POST', `${p}/trash`, {})
    record('a raw DELETE is still refused by the proxy (expected)', refusedByProxy,
      await call(owner, 'DELETE', `${p}/trash`, undefined, { raw: true }))
    await owner.page.goto(`${BASE}/project`)
    await owner.page.screenshot({ path: path.join(OUT, '2-owner-project-list.png') })
  } catch (error) {
    console.error(`setup error: ${error.message}`)
    results.push({ step: 'setup', pass: false, note: error.message })
  } finally {
    if (owner && projectId) {
      await call(owner, 'POST', `/project/${projectId}/trash`, {}).catch(() => null)
      const removed = await call(owner, 'DELETE', `/project/${projectId}`).catch(() => null)
      console.log(`cleanup: test project ${removed && is2xx(removed.status) ? 'deleted' : 'NOT deleted, remove it by hand'}`)
    }
    await browser.close()
  }

  const failed = results.filter(r => !r.pass)
  const lines = [
    `# Method override check (#231)`,
    '',
    `${new Date().toISOString()}, ${BASE}, two accounts in Chromium.`,
    '',
    '| Check | Sent | Answer | Server | Result |',
    '| --- | --- | --- | --- | --- |',
    ...results.map(r => `| ${r.step} | \`${r.sent || '-'}\` | ${r.status ?? '-'} | ${r.server || '-'} | ${r.pass ? 'pass' : 'FAIL' + (r.note ? ': ' + r.note.replace(/\s+/g, ' ').replace(/\|/g, '/') : '')} |`),
    '',
    failed.length ? `${failed.length} check(s) failed.` : 'Every check passed.',
  ]
  fs.writeFileSync(path.join(OUT, 'summary.md'), lines.join('\n') + '\n')
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results.map(({ json, ...r }) => r), null, 2))
  console.log(`\n${lines.at(-1)} Summary: ${path.join(OUT, 'summary.md')}`)
  process.exit(results.some(r => r.step === 'setup') ? 2 : failed.length ? 1 : 0)
}

main()
