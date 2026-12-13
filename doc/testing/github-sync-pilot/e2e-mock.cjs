// Browser checks of the github-sync module against mock-github.py on a
// disposable stack. Run by run-mock-checks.sh inside the Playwright image.
// Writes out/results.json and screenshots; prints pass/fail lines only.
// Passwords and tokens are never printed.
'use strict'
const fs = require('fs')
const crypto = require('crypto')
const { chromium } = require('playwright')
const { MongoClient } = require('mongodb')

const BASE = process.env.PILOT_URL || 'http://127.0.0.1:18050'
const ADMIN = `http://${process.env.MOCK_IP}:8081`
const MODE = process.env.MODE || 'full' // 'link-only' or 'full'
const OUT = process.env.OUT || '/work/out'
const CLIENT_SECRET_MARK = 'mock-client-secret-not-real'
const REPO = 'alice/pilot-paper'
fs.mkdirSync(OUT, { recursive: true })

const results = []
// result: 'pass', 'fail', or 'finding' (the safety checks held, but the
// behaviour needs a decision; a finding is not counted as a pass).
function record(id, check, result, detail = '') {
  results.push({ id, check, result, detail })
  console.log(`${result.toUpperCase()} ${id} ${check}${detail ? ' :: ' + detail : ''}`)
}
async function step(id, check, fn) {
  try {
    const r = await fn()
    if (r && typeof r === 'object' && 'pass' in r) {
      record(id, check, !r.pass ? 'fail' : r.finding ? 'finding' : 'pass', r.detail)
    } else record(id, check, 'pass', typeof r === 'string' ? r : '')
  } catch (err) {
    record(id, check, 'fail', String(err && err.message ? err.message : err).slice(0, 300))
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg)
}

async function admin(path, body) {
  const res = await fetch(ADMIN + path, body === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const text = await res.text() // 204 replies have no body
  return text ? JSON.parse(text) : null
}
let logCursor = 0
async function newLog() {
  const { next, entries } = await admin(`/admin/log?since=${logCursor}`)
  logCursor = next
  return entries
}

// ------------------------------------------------------------ leak watch
const leaks = []
async function secrets() {
  const toks = await admin('/admin/tokens')
  return toks.map(t => t.token)
}
function watch(page, who) {
  page.on('console', msg => {
    const text = msg.text()
    if (/ghu_mock|ghr_mock/.test(text) || text.includes(CLIENT_SECRET_MARK)) {
      leaks.push({ who, where: 'console', url: page.url() })
    }
  })
  page.on('response', async res => {
    try {
      const ct = res.headers()['content-type'] || ''
      if (!/json|text|javascript|html/.test(ct)) return
      const body = await res.text()
      if (/ghu_mock|ghr_mock/.test(body) || body.includes(CLIENT_SECRET_MARK)) {
        leaks.push({ who, where: 'response', url: res.url().split('?')[0] })
      }
    } catch {}
  })
}

// ------------------------------------------------------------- helpers
const users = JSON.parse(fs.readFileSync('/work/users.json', 'utf8'))
const passwords = {}
let browser, db

async function newSession(role) {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1360, height: 900 } })
  const page = await ctx.newPage()
  watch(page, role)
  return { ctx, page, role }
}

async function activate(role) {
  const s = await newSession(role)
  passwords[role] = crypto.randomBytes(18).toString('base64url')
  await s.page.goto(users[role].url)
  await s.page.fill('#passwordField', passwords[role])
  await Promise.all([
    s.page.waitForURL(u => !u.pathname.startsWith('/user/activate') && !u.pathname.startsWith('/user/password/set'), { timeout: 30000 }).catch(() => {}),
    s.page.click('button[type=submit]'),
  ])
  const path = new URL(s.page.url()).pathname
  if (path.startsWith('/user/activate') || path.startsWith('/user/password/set')) {
    await shot(s, `activate-failed-${role}`)
    throw new Error(`activation of the ${role} account stayed on ${path}`)
  }
  await s.ctx.close()
}

async function login(role) {
  const s = await newSession(role)
  await s.page.goto(`${BASE}/login`)
  await s.page.fill('input[name=email]', users[role].email)
  await s.page.fill('input[name=password]', passwords[role])
  try {
    await Promise.all([
      s.page.waitForURL(u => u.pathname.startsWith('/project'), { timeout: 30000 }),
      s.page.click('button[type=submit]'),
    ])
  } catch (err) {
    await shot(s, `login-failed-${role}`)
    throw new Error(`login as ${role} stayed on ${new URL(s.page.url()).pathname}`)
  }
  return s
}

async function csrf(page) {
  return page.evaluate(() => document.querySelector('meta[name="ol-csrfToken"]')?.content)
}
async function api(s, method, path, body) {
  if (!s.page.url().startsWith(BASE)) await s.page.goto(`${BASE}/project`)
  const token = await csrf(s.page)
  const res = await s.page.request.fetch(BASE + path, {
    method,
    headers: { 'X-Csrf-Token': token, Accept: 'application/json', 'Content-Type': 'application/json' },
    data: body ? JSON.stringify(body) : undefined,
    maxRedirects: 0,
    failOnStatusCode: false,
  })
  let json = null
  const text = await res.text()
  try { json = JSON.parse(text) } catch {}
  return { status: res.status(), json, text }
}

// Start a link without following GitHub's redirect and return the state the
// module put in the authorization URL. It is a single-use value kept in the
// session, not the page's CSRF token.
async function oauthState(s) {
  if (!s.page.url().startsWith(BASE)) await s.page.goto(`${BASE}/project`)
  const res = await s.page.request.fetch(`${BASE}/user/github-sync/oauth2`, {
    method: 'GET',
    maxRedirects: 0,
    failOnStatusCode: false,
  })
  const location = res.headers().location || ''
  return new URL(location, BASE).searchParams.get('state')
}

async function shot(s, name) {
  await s.page.screenshot({ path: `${OUT}/${name}.png` }).catch(() => {})
}

async function linkGithub(s, ghLogin) {
  await admin('/admin/config', { browser_user: ghLogin })
  await s.page.goto(`${BASE}/user/settings`)
  const link = s.page.locator('a[href="/user/github-sync/oauth2"]').first()
  await link.waitFor({ timeout: 30000 })
  let callbackStatus = null
  const onResp = r => { if (r.url().includes('/user/github-sync/oauth2/callback')) callbackStatus = r.status() }
  s.page.on('response', onResp)
  // Wait for the whole redirect chain: settings page after a link, or the
  // callback's error page. The host can be slow when it is busy.
  await Promise.all([
    s.page.waitForURL(u => (u.pathname === '/user/settings' && u.searchParams.has('oauth-complete')) ||
      u.pathname.startsWith('/user/github-sync/oauth2/callback'), { timeout: 90000 }).catch(() => {}),
    link.click(),
  ])
  await s.page.waitForLoadState('load').catch(() => {})
  await s.page.waitForTimeout(1500)
  s.page.off('response', onResp)
  return { callbackStatus, url: s.page.url() }
}

async function userId(role) {
  const u = await db.collection('users').findOne({ email: users[role].email })
  return u._id
}
async function credCount(role) {
  return db.collection('githubSyncUserCredentials').countDocuments({ userId: await userId(role) })
}
async function syncState(projectId) {
  return db.collection('githubSyncProjectStates').findOne({ projectId })
}
async function docLines(projectId, name) {
  const docs = await db.collection('docs').find({ project_id: projectId }).toArray()
  const project = await db.collection('projects').findOne({ _id: projectId })
  const ids = []
  const walk = (folder, prefix) => {
    for (const d of folder.docs || []) ids.push({ id: String(d._id), path: prefix + d.name })
    for (const f of folder.folders || []) walk(f, prefix + f.name + '/')
  }
  walk(project.rootFolder[0], '')
  const target = ids.find(x => x.path === name)
  if (!target) return null
  const doc = docs.find(d => String(d._id) === target.id)
  return doc ? doc.lines.join('\n') : null
}

async function openEditor(s, projectId) {
  await s.page.goto(`${BASE}/project/${projectId}`)
  await s.page.locator('.cm-content').first().waitFor({ timeout: 60000 })
}
async function openSyncModal(s) {
  const modalOpen = await s.page.locator('.modal-dialog').filter({ hasText: /GitHub/ }).count()
  if (modalOpen) return
  // Rail panels stay mounted when hidden, so check visibility, not presence.
  if (!(await s.page.locator('.integrations-panel').first().isVisible())) {
    await s.page.locator('button.ide-rail-tab-link[data-rr-ui-event-key="integrations"]')
      .or(s.page.locator('button.ide-rail-tab-link', { hasText: 'integration_instructions' }))
      .first().click()
  }
  // Move the pointer off the rail so the tab's tooltip cannot cover the card.
  await s.page.mouse.move(700, 600)
  const card = s.page.locator('.integrations-panel .integrations-panel-card-button', { hasText: 'GitHub' }).first()
  try {
    await card.click({ timeout: 10000 })
  } catch {
    await shot(s, 'integrations-card-blocked')
    await s.page.mouse.move(700, 600)
    await s.page.waitForTimeout(1000)
    await card.click({ timeout: 20000 })
  }
  await s.page.locator('.modal-dialog').first().waitFor({ timeout: 30000 })
}
// The Sync button carries an icon whose ligature text is "sync", so match
// it by its accessible name rather than its text content.
function syncButton(s) {
  return s.page.locator('.modal-footer').getByRole('button', { name: 'Sync', exact: true })
}
function linkPrompt(s) {
  return s.page.locator('.modal-dialog button', { hasText: 'Link to your GitHub account' }).first()
}
async function closeModal(s) {
  const close = s.page.locator('.modal-footer button', { hasText: /^Close$|^Cancel$/ }).first()
  if (await close.count()) await close.click().catch(() => {})
  await s.page.waitForTimeout(500)
}
// Open a file by its path, expanding folders in the file tree on the way.
async function openFile(s, path) {
  if (await s.page.locator('.modal-dialog').count()) await closeModal(s)
  if (!(await s.page.locator('.file-tree-inner').first().isVisible())) {
    await s.page.locator('button.ide-rail-tab-link[data-rr-ui-event-key="file-tree"]').first().click()
    await s.page.locator('.file-tree-inner').waitFor({ timeout: 30000 })
  }
  const parts = path.split('/')
  for (const folder of parts.slice(0, -1)) {
    const item = s.page.locator(`.file-tree-inner [role=treeitem][aria-label="${folder}"]`).first()
    if ((await item.getAttribute('aria-expanded')) !== 'true') await item.click()
  }
  await s.page.locator(`.file-tree-inner [role=treeitem][aria-label="${parts[parts.length - 1]}"]`).first().click()
  await s.page.waitForTimeout(1200)
}
async function typeAtEnd(s, path, text) {
  await openFile(s, path)
  const cm = s.page.locator('.cm-content').first()
  await cm.click()
  await s.page.keyboard.press('Control+End')
  await s.page.keyboard.type(text)
  await s.page.waitForTimeout(3000) // let the document updater flush
}
async function replaceLine(s, path, lineText, replacement) {
  await openFile(s, path)
  const line = s.page.locator('.cm-line', { hasText: lineText }).first()
  await line.click()
  await s.page.keyboard.press('Home')
  await s.page.keyboard.press('Shift+End')
  await s.page.keyboard.type(replacement)
  await s.page.waitForTimeout(3000)
}
async function runSync(s, message) {
  await openSyncModal(s)
  const syncBtn = syncButton(s)
  await syncBtn.waitFor({ timeout: 30000 })
  if (message) {
    // The message box appears once the overview has loaded and the project
    // has changes since the last sync.
    const box = s.page.locator('.modal-body textarea').first()
    await box.waitFor({ timeout: 30000 })
    await box.fill(message)
  }
  await syncBtn.click()
  // the modal goes back to the overview (clean) or to the conflict notice
  try {
    await syncButton(s).or(s.page.locator('.modal-footer button', { hasText: 'I have manually merged' }))
      .first().waitFor({ timeout: 120000 })
  } catch (err) {
    await shot(s, `sync-stuck-${Date.now()}`)
    const text = (await s.page.locator('.modal-dialog').first().innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200)
    const calls = (await newLog()).map(e => `${e.method} ${e.path.replace(/^\/repos\/[^/]+\/[^/]+/, '')} ${e.status}`).slice(-12)
    throw new Error(`sync did not finish; dialog: "${text}"; GitHub calls: ${calls.join(', ')}`)
  }
  await s.page.waitForTimeout(1500)
}

// ---------------------------------------------------------------- main
async function main() {
  const mockIp = process.env.MOCK_IP
  browser = await chromium.launch({
    headless: true,
    args: [`--host-resolver-rules=MAP github.com ${mockIp}, MAP api.github.com ${mockIp}`],
  })
  const mongo = new MongoClient(`mongodb://${process.env.MONGO_IP}:27017/sharelatex?directConnection=true`)
  await mongo.connect()
  db = mongo.db('sharelatex')

  await admin('/admin/reset', {})
  await admin('/admin/config', { strict_accept: process.env.STRICT !== '0' })
  await admin('/admin/repo', {
    full_name: REPO,
    files: {
      'main.tex': '\\documentclass{article}\n\\begin{document}\n\\input{sections/intro}\nTitle line: original\n\\end{document}\n',
      'sections/intro.tex': 'Introduction paragraph.\n',
      'refs.bib': '@misc{seed, title={Seed}}\n',
    },
    perms: { alice: 'admin', bob: 'push', carol: 'pull' },
  })
  for (const role of Object.keys(users)) await activate(role)
  await newLog()

  const owner = await login('owner')

  await step('L1', 'Settings shows the GitHub widget with a Link button', async () => {
    await owner.page.goto(`${BASE}/user/settings`)
    await owner.page.locator('a[href="/user/github-sync/oauth2"]').first().waitFor({ timeout: 30000 })
    await shot(owner, 'settings-link')
  })

  let linkOk = false
  const expectLink = process.env.EXPECT_LINK !== 'fail'
  await step('L2', `Link account ${expectLink ? 'succeeds' : 'fails (expected for this run)'}; token response ${process.env.STRICT !== '0' ? 'form-encoded unless Accept is application/json, as on github.com' : 'always JSON'}`, async () => {
    const r = await linkGithub(owner, 'alice')
    const log = await newLog()
    const auth = log.find(e => e.path === '/login/oauth/authorize')
    const exch = log.find(e => e.path === '/login/oauth/access_token')
    const creds = await credCount('owner')
    linkOk = creds === 1 && r.url.includes('/user/settings')
    await shot(owner, linkOk ? 'settings-linked' : 'link-failed')
    const detail = `callback HTTP ${r.callbackStatus}; credential saved: ${creds === 1}; ` +
      `authorize client_id ok: ${auth?.client_id_ok}; redirect_uri: ${auth?.redirect_uri}; scope param: ${auth?.scope}; ` +
      `state sent: ${auth?.state_present}; exchange Accept: ${exch?.accept}; JSON reply: ${exch?.json_reply}; client credentials ok: ${exch?.client_ok}`
    return { pass: linkOk === expectLink, detail }
  })

  if (MODE === 'link-only' || !linkOk) {
    await finish(mongo)
    return
  }

  await step('L3', 'Stored credential is encrypted (token text absent from MongoDB document)', async () => {
    const doc = await db.collection('githubSyncUserCredentials').findOne({ userId: await userId('owner') })
    const toks = await secrets()
    const raw = JSON.stringify(doc)
    assert(!toks.some(t => raw.includes(t)), 'token found in stored credential')
    assert(!/ghu_mock/.test(raw), 'token prefix found in stored credential')
    return `stored field length ${doc.github.length}`
  })

  await step('L4', 'OAuth callback rejects a wrong state with 403', async () => {
    const r = await api(owner, 'GET', '/user/github-sync/oauth2/callback?code=abc&state=wrong')
    assert(r.status === 403, `status ${r.status}`)
    return `HTTP ${r.status}`
  })

  await step('L5', 'OAuth callback with a bad code gives a generic 400 and keeps the existing link', async () => {
    await owner.page.goto(`${BASE}/user/settings`)
    const state = await oauthState(owner)
    assert(state && state !== (await csrf(owner.page)), 'state missing or equal to the CSRF token')
    const r = await api(owner, 'GET', `/user/github-sync/oauth2/callback?code=not-a-code&state=${encodeURIComponent(state)}`)
    assert(r.status === 400, `status ${r.status}`)
    assert(!/bad_verification_code|incorrect/.test(r.text), 'provider error text exposed')
    assert((await credCount('owner')) === 1, 'credential changed')
    // the state is single-use: the same callback again is refused before any exchange
    const again = await api(owner, 'GET', `/user/github-sync/oauth2/callback?code=not-a-code&state=${encodeURIComponent(state)}`)
    assert(again.status === 403, `reused state: status ${again.status}`)
    return `HTTP ${r.status}, provider error text not shown; reused state HTTP ${again.status}`
  })

  await step('L6', 'Connection status is true for the linked account', async () => {
    const r = await api(owner, 'GET', '/user/github-sync/status')
    assert(r.status === 200 && r.json === true, `status ${r.status} body ${r.text.slice(0, 50)}`)
  })

  // ------------------------------------------------------------ import
  let projectId = null
  await step('I1', 'Import from GitHub lists the repository and creates a project', async () => {
    await owner.page.goto(`${BASE}/project`)
    await owner.page.getByRole('button', { name: /New project/i }).first().click()
    await owner.page.getByText('Import from GitHub', { exact: true }).first().click()
    const row = owner.page.locator('.modal-dialog').getByText('pilot-paper').first()
    await row.waitFor({ timeout: 30000 })
    await shot(owner, 'import-modal')
    await Promise.all([
      owner.page.waitForURL(/\/project\/[0-9a-f]{24}/, { timeout: 120000 }),
      owner.page.locator('.modal-dialog button, .modal-dialog a', { hasText: /^Import to/ }).first().click(),
    ])
    const id = owner.page.url().match(/project\/([0-9a-f]{24})/)[1]
    const { ObjectId } = require('mongodb')
    projectId = new ObjectId(id)
    await owner.page.locator('.cm-content').first().waitFor({ timeout: 60000 })
    await shot(owner, 'imported-editor')
    const main = await docLines(projectId, 'main.tex')
    const intro = await docLines(projectId, 'sections/intro.tex')
    assert(main && main.includes('Title line: original'), 'main.tex missing or different')
    assert(intro && intro.includes('Introduction paragraph.'), 'sections/intro.tex missing')
    const st = await syncState(projectId)
    const head = (await admin(`/admin/ref?full_name=${REPO}`)).sha
    assert(st && st.mergeStatus === 'clean' && st.lastSyncCommit === head && st.repoFullName === REPO, 'sync state wrong')
    return 'files imported; sync state clean at the repository head'
  })
  if (!projectId) return finish(mongo)

  // ------------------------------------------------------------ pull
  await step('P1', 'Pull: a GitHub commit is listed in the overview and applied by Sync', async () => {
    const c = await admin('/admin/commit', { full_name: REPO, files: { 'sections/intro.tex': 'Introduction paragraph.\nAdded on GitHub.\n' }, message: 'Remote: extend intro' })
    await newLog()
    await openEditor(owner, projectId)
    await openSyncModal(owner)
    await owner.page.locator('.modal-dialog').getByText('Remote: extend intro').first().waitFor({ timeout: 30000 })
    await shot(owner, 'overview-incoming-commit')
    await runSync(owner)
    const intro = await docLines(projectId, 'sections/intro.tex')
    assert(intro.includes('Added on GitHub.'), 'remote change not applied')
    const st = await syncState(projectId)
    assert(st.lastSyncCommit === c.sha && st.mergeStatus === 'clean', 'state not advanced')
    const writes = (await newLog()).filter(e => e.method !== 'GET')
    assert(writes.length === 0, `unexpected GitHub writes: ${writes.map(e => e.method + ' ' + e.path).join(', ')}`)
    await closeModal(owner)
    return 'applied; no writes to GitHub'
  })

  // ------------------------------------------------------------ push
  await step('U1', 'Push: an editor change is committed as a fast-forward with the typed message', async () => {
    const before = (await admin(`/admin/ref?full_name=${REPO}`)).sha
    await typeAtEnd(owner, 'main.tex', '\n% pushed from the editor')
    await runSync(owner, 'Editor: add comment')
    const after = (await admin(`/admin/ref?full_name=${REPO}`)).sha
    assert(after !== before, 'branch did not move')
    const hist = await admin(`/admin/history?full_name=${REPO}`)
    assert(hist[0].parents.length === 1 && hist[0].parents[0].sha === before, 'not a single fast-forward commit')
    assert(hist[0].message === 'Editor: add comment', `message ${hist[0].message}`)
    const file = await admin(`/admin/file?full_name=${REPO}&path=main.tex`)
    assert(file.content.includes('% pushed from the editor'), 'content missing in repository')
    const patches = (await newLog()).filter(e => e.method === 'PATCH')
    assert(patches.length >= 1 && patches.every(p => p.force === false && p.fast_forward), 'ref update not force:false fast-forward')
    await closeModal(owner)
    return `${patches.length} ref update(s), all force:false and fast-forward`
  })

  // --------------------------------------------- both sides, other files
  await step('U2', 'Both sides changed different files: merged on GitHub without force, both changes kept', async () => {
    const remote = await admin('/admin/commit', { full_name: REPO, files: { 'refs.bib': '@misc{seed, title={Seed}}\n@misc{remote, title={Remote}}\n' }, message: 'Remote: add reference' })
    await typeAtEnd(owner, 'main.tex', '\n% second editor change')
    await runSync(owner, 'Editor: second change')
    const hist = await admin(`/admin/history?full_name=${REPO}`)
    const anc = await admin(`/admin/is-ancestor?full_name=${REPO}&a=${remote.sha}&b=${hist[0].sha}`)
    assert(anc.result, 'remote commit no longer in branch history')
    const bib = await docLines(projectId, 'refs.bib')
    assert(bib.includes('Remote'), 'remote file change not applied to project')
    const file = await admin(`/admin/file?full_name=${REPO}&path=main.tex`)
    assert(file.content.includes('% second editor change'), 'editor change missing in repository')
    const log = await newLog()
    const patches = log.filter(e => e.method === 'PATCH')
    assert(patches.every(p => p.force === false && p.fast_forward), 'non fast-forward update')
    const branches = await admin(`/admin/branches?full_name=${REPO}`)
    await closeModal(owner)
    return `head has ${hist[0].parents.length} parent(s); merge result ${log.filter(e => e.path.endsWith('/merges')).map(e => e.result).join(',') || 'none'}; branches: ${Object.keys(branches).join(',')}`
  })

  // ------------------------------------------------------------ conflict
  let conflictBranch = null
  await step('C1', 'Same line changed on both sides: conflict notice names a branch; default branch keeps the GitHub version', async () => {
    const remote = await admin('/admin/commit', { full_name: REPO, files: { 'main.tex': (await admin(`/admin/file?full_name=${REPO}&path=main.tex`)).content.replace('Title line: original', 'Title line: GitHub edit') }, message: 'Remote: retitle' })
    await openEditor(owner, projectId)
    await replaceLine(owner, 'main.tex', 'Title line: original', 'Title line: editor edit')
    await runSync(owner, 'Editor: retitle')
    const notice = owner.page.locator('.modal-dialog').getByText(/could not be automatically merged/)
    await notice.waitFor({ timeout: 30000 })
    conflictBranch = (await owner.page.locator('.modal-dialog b').first().textContent()).trim()
    await shot(owner, 'conflict-notice')
    const head = (await admin(`/admin/ref?full_name=${REPO}`)).sha
    assert(head === remote.sha, 'default branch changed during conflict')
    const branches = await admin(`/admin/branches?full_name=${REPO}`)
    assert(branches[conflictBranch], `branch ${conflictBranch} not on GitHub`)
    const temp = await admin(`/admin/file?full_name=${REPO}&ref=${conflictBranch}&path=main.tex`)
    assert(temp.content.includes('Title line: editor edit'), 'editor version not on conflict branch')
    const st = await syncState(projectId)
    assert(st.mergeStatus === 'conflict', `state ${st.mergeStatus}`)
    const main = await docLines(projectId, 'main.tex')
    assert(main.includes('Title line: editor edit'), 'editor text was overwritten')
    await newLog()
    return `branch ${conflictBranch}; default branch unchanged; editor text kept`
  })

  await step('C2', 'After a manual merge on GitHub, Continue applies the merged version and clears the conflict', async () => {
    assert(conflictBranch, 'no conflict branch')
    const tempHead = (await admin(`/admin/ref?full_name=${REPO}&branch=${conflictBranch}`)).sha
    const content = (await admin(`/admin/file?full_name=${REPO}&path=main.tex`)).content.replace('Title line: GitHub edit', 'Title line: merged by hand')
    await admin('/admin/commit', { full_name: REPO, files: { 'main.tex': content }, message: 'Merge conflict branch by hand', parents_extra: [tempHead] })
    await owner.page.locator('.modal-footer button', { hasText: 'I have manually merged' }).click()
    await syncButton(owner).waitFor({ timeout: 120000 })
    const main = await docLines(projectId, 'main.tex')
    assert(main.includes('Title line: merged by hand'), 'merged text not applied')
    const st = await syncState(projectId)
    assert(st.mergeStatus === 'clean' && !st.unmergedBranchName, 'state not clean')
    await admin('/admin/delete-branch', { full_name: REPO, branch: conflictBranch })
    await closeModal(owner)
    return 'project shows merged text; state clean; conflict branch deleted as in the browser plan'
  })

  // ------------------------------------------------------- force-pushed
  await step('D1', 'Force-pushed default branch: overview warns of rewritten history; Sync without local edits re-anchors without writing', async () => {
    const hist = await admin(`/admin/history?full_name=${REPO}`)
    const base = hist[0].parents[0].sha
    const content = (await admin(`/admin/file?full_name=${REPO}&ref=${base}&path=sections/intro.tex`)).content + 'Rewritten on GitHub.\n'
    await admin('/admin/commit', { full_name: REPO, parent: base, files: { 'sections/intro.tex': content }, message: 'Remote: rewritten history' })
    await newLog()
    await openEditor(owner, projectId)
    await openSyncModal(owner)
    await owner.page.locator('.modal-dialog').getByText(/has been force-pushed/).first().waitFor({ timeout: 30000 })
    await shot(owner, 'overview-diverged')
    await runSync(owner)
    const intro = await docLines(projectId, 'sections/intro.tex')
    assert(intro.includes('Rewritten on GitHub.'), 'rewritten content not applied')
    const writes = (await newLog()).filter(e => e.method !== 'GET')
    assert(writes.length === 0, `writes: ${writes.map(e => e.method + ' ' + e.path).join(', ')}`)
    await closeModal(owner)
    return 'warning shown; project follows GitHub; no writes'
  })

  await step('D2', 'Force-pushed branch plus conflicting editor edit: no force update, editor text and GitHub content kept; record what is written before the user resolves', async () => {
    const before = (await admin(`/admin/ref?full_name=${REPO}`)).sha
    const hist = await admin(`/admin/history?full_name=${REPO}`)
    const base = hist[0].parents[0].sha
    const cur = (await admin(`/admin/file?full_name=${REPO}&path=sections/intro.tex`)).content
    await admin('/admin/commit', { full_name: REPO, parent: base, files: { 'sections/intro.tex': cur.replace('Rewritten on GitHub.', 'Rewritten twice on GitHub.') }, message: 'Remote: rewrite again' })
    const forced = (await admin(`/admin/ref?full_name=${REPO}`)).sha
    const forcedTree = (await admin(`/admin/history?full_name=${REPO}`))[0].tree.sha
    await openEditor(owner, projectId)
    await replaceLine(owner, 'sections/intro.tex', 'Rewritten on GitHub.', 'Editor version of the rewritten line.')
    await newLog()
    await runSync(owner, 'Editor: change rewritten line')
    const log = await newLog()
    const after = (await admin(`/admin/ref?full_name=${REPO}`)).sha
    const afterHist = await admin(`/admin/history?full_name=${REPO}`)
    const sameContent = afterHist[0].tree.sha === forcedTree
    const written = []
    for (const c of afterHist) {
      if (c.sha === forced) break
      written.push(c.message.split('\n')[0])
    }
    const conflict = await owner.page.locator('.modal-dialog').getByText(/could not be automatically merged/).count()
    const patches = log.filter(e => e.method === 'PATCH')
    const intro = await docLines(projectId, 'sections/intro.tex')
    await shot(owner, 'diverged-conflict')
    await closeModal(owner)
    const safe = patches.every(p => p.force === false && p.fast_forward) && intro.includes('Editor version') && sameContent
    return {
      pass: safe,
      finding: after !== forced,
      detail: `default branch moved by the app before resolution: ${after !== forced}; commits written to it: ${written.join(' | ') || 'none'}; ` +
        `its content equals the force-pushed commit: ${sameContent}; ref updates ${patches.length} (all force:false and fast-forward: ${patches.every(p => p.force === false && p.fast_forward)}); ` +
        `conflict notice: ${conflict > 0}; editor text kept: ${intro.includes('Editor version')}; head before the force-push ${before.slice(0, 7)}`,
    }
  })

  // ------------------------------------------------------- access matrix
  const pid = String(projectId)
  const editorId = await userId('editor')
  const readerId = await userId('reader')
  await db.collection('projects').updateOne({ _id: projectId }, { $addToSet: { collaberator_refs: editorId, readOnly_refs: readerId } })
  const editor = await login('editor')
  const reader = await login('reader')
  const outsider = await login('outsider')

  await step('A1', 'Read-only collaborator and unrelated user are refused on every project sync route', async () => {
    const codes = []
    for (const s of [reader, outsider]) {
      for (const [m, p] of [['GET', 'state'], ['GET', 'merge/overview'], ['POST', 'merge'], ['POST', 'export'], ['DELETE', '']]) {
        const r = await api(s, m, `/project/${pid}/github-sync${p ? '/' + p : ''}`, m === 'GET' ? undefined : {})
        codes.push(`${s.role} ${m} ${p || '(unlink)'}=${r.status}`)
        assert(r.status === 403 || r.status === 404, `${s.role} ${m} ${p} -> ${r.status}`)
        assert(!r.text.includes(REPO), `${s.role} ${m} ${p} exposed the repository name`)
      }
    }
    return codes.join('; ')
  })

  await step('A2', 'Editor without a GitHub link: status false, sync modal asks to link', async () => {
    const r = await api(editor, 'GET', '/user/github-sync/status')
    assert(r.json === false, `status ${r.text.slice(0, 40)}`)
    await openEditor(editor, projectId)
    await openSyncModal(editor)
    await linkPrompt(editor).waitFor({ timeout: 30000 })
    await shot(editor, 'editor-need-auth')
    const st = await api(editor, 'GET', `/project/${pid}/github-sync/state`)
    assert(!st.text.includes(REPO), 'state exposed repository to unlinked editor')
    await closeModal(editor)
    return `state route HTTP ${st.status} without repository details`
  })

  await step('A3', 'Editor linked to a GitHub account without write access gets need-permission and no repository details', async () => {
    await admin('/admin/config', { perms: { [REPO]: { bob: 'pull' } } })
    const r = await linkGithub(editor, 'bob')
    assert((await credCount('editor')) === 1, `link failed (callback ${r.callbackStatus})`)
    const st = await api(editor, 'GET', `/project/${pid}/github-sync/state`)
    assert(st.json && st.json.mergeStatus === 'need-permission', `state ${st.text.slice(0, 80)}`)
    assert(!st.text.includes(REPO), 'repository exposed')
    const ov = await api(editor, 'GET', `/project/${pid}/github-sync/merge/overview`)
    const mg = await api(editor, 'POST', `/project/${pid}/github-sync/merge`, {})
    assert(ov.status === 403 && mg.status === 403, `overview ${ov.status} merge ${mg.status}`)
    assert(!ov.text.includes(REPO) && !mg.text.includes(REPO), 'repository exposed in error')
    await openEditor(editor, projectId)
    await openSyncModal(editor)
    await editor.page.waitForTimeout(2000)
    await shot(editor, 'editor-need-permission')
    await closeModal(editor)
    return `state need-permission with owner contact: ${Boolean(st.json.ownerEmail)}; overview ${ov.status}; merge ${mg.status}`
  })

  await step('A4', 'Editor with write access sees the linked state; cannot export or unlink the owner\'s project', async () => {
    await admin('/admin/config', { perms: { [REPO]: { bob: 'push' } } })
    const st = await api(editor, 'GET', `/project/${pid}/github-sync/state`)
    assert(st.json && ['clean', 'conflict', 'diverged'].includes(st.json.mergeStatus), `state ${st.text.slice(0, 80)}`)
    const ex = await api(editor, 'POST', `/project/${pid}/github-sync/export`, { name: 'x' })
    const un = await api(editor, 'DELETE', `/project/${pid}/github-sync`)
    assert(ex.status === 403, `export ${ex.status}`)
    assert(un.status === 403 && un.json && un.json.ownerEmail, `unlink ${un.status}`)
    assert(await syncState(projectId), 'project unlinked by editor')
    return `state ${st.json.mergeStatus}; export ${ex.status}; unlink ${un.status} with owner contact`
  })

  await step('A5', 'Unrelated user linked to a GitHub account without access cannot import the private repository', async () => {
    await linkGithub(outsider, 'dave')
    const before = await db.collection('projects').countDocuments({ owner_ref: await userId('outsider') })
    const r = await api(outsider, 'POST', '/project/new/github-sync', { name: 'grab', fullName: REPO, defaultBranchName: 'main' })
    const after = await db.collection('projects').countDocuments({ owner_ref: await userId('outsider') })
    assert(r.status >= 400 && after === before, `HTTP ${r.status}, projects ${before}->${after}`)
    const repos = await api(outsider, 'GET', '/user/github-sync/repos')
    assert(!repos.text.includes('pilot-paper'), 'repository listed')
    return `import HTTP ${r.status} (${(r.json && r.json.message) || ''}); no project created; repository not listed`
  })

  // -------------------------------------------------- unlink and revoke
  await step('R1', 'Owner unlinks in Settings: credential deleted and GitHub revocation called with app credentials', async () => {
    await newLog()
    await owner.page.goto(`${BASE}/user/settings`)
    await owner.page.locator('.settings-widget-container button', { hasText: /^Unlink$/ }).first().click()
    await owner.page.locator('.modal-footer button', { hasText: /^Unlink$/ }).click()
    await owner.page.locator('a[href="/user/github-sync/oauth2"]').first().waitFor({ timeout: 30000 })
    await shot(owner, 'settings-unlinked')
    await owner.page.waitForTimeout(1500)
    assert((await credCount('owner')) === 0, 'credential still stored')
    const del = (await newLog()).find(e => e.method === 'DELETE' && e.path.startsWith('/applications/'))
    assert(del, 'no revocation request')
    assert(del.basic_ok && del.path_client_ok && del.token_known && del.login === 'alice', JSON.stringify(del))
    const toks = await admin('/admin/tokens')
    assert(toks.filter(t => t.login === 'alice').every(t => t.revoked), 'token still valid at the provider')
    return `revocation HTTP ${del.status}; token revoked`
  })

  await step('R2', 'After unlink, the project sync modal asks to link again', async () => {
    await openEditor(owner, projectId)
    await openSyncModal(owner)
    await linkPrompt(owner).waitFor({ timeout: 30000 })
    await closeModal(owner)
  })

  await step('R3', 'Revocation failing at GitHub still disconnects locally', async () => {
    await admin('/admin/config', { revoke_status: 500 })
    await newLog()
    const r = await api(editor, 'POST', '/user/github-sync/unlink', {})
    await editor.page.waitForTimeout(1500)
    const del = (await newLog()).find(e => e.method === 'DELETE' && e.path.startsWith('/applications/'))
    await admin('/admin/config', { revoke_status: 204 })
    assert(r.status === 200, `unlink HTTP ${r.status}`)
    assert((await credCount('editor')) === 0, 'credential still stored')
    return `unlink HTTP ${r.status}; provider answered ${del && del.status}; local credential removed`
  })

  await step('R4', 'Reconnect, then access revoked on GitHub: status false and the modal asks to link; relinking restores sync', async () => {
    const r1 = await linkGithub(owner, 'alice')
    assert((await credCount('owner')) === 1, `relink failed (callback ${r1.callbackStatus})`)
    await admin('/admin/revoke', { login: 'alice' })
    const s1 = await api(owner, 'GET', '/user/github-sync/status')
    const st = await api(owner, 'GET', `/project/${pid}/github-sync/state`)
    assert(s1.json === false, `status ${s1.text.slice(0, 30)}`)
    assert(!st.text.includes('ghu_'), 'token text in error')
    await linkGithub(owner, 'alice')
    const s2 = await api(owner, 'GET', '/user/github-sync/status')
    assert(s2.json === true, 'relink did not restore status')
    return `status after provider revocation false; project state route HTTP ${st.status}; after relink true`
  })

  // ------------------------------------------------------------- export
  await step('E0', 'With the pilot app permissions (no Administration), export shows a permission message and creates nothing', async () => {
    await admin('/admin/config', { app_permissions: 'pilot' })
    try {
      const created = await api(owner, 'POST', '/project/new', { projectName: 'Export refused', template: 'example' })
      const newId = created.json && (created.json.project_id || created.json.projectId)
      assert(newId, `project create HTTP ${created.status}`)
      await openEditor(owner, newId)
      await openSyncModal(owner)
      await owner.page.locator('.modal-dialog input[type=text]').first().fill('export-refused')
      await newLog()
      await owner.page.locator('.modal-footer button', { hasText: 'Create a GitHub repository' }).click()
      await owner.page.locator('.modal-dialog').getByText('Please check that you have permission to create the repository.').waitFor({ timeout: 60000 })
      await shot(owner, 'export-refused')
      const writes = (await newLog()).filter(e => e.method !== 'GET')
      const { ObjectId } = require('mongodb')
      const st = await syncState(new ObjectId(newId))
      const repo = (await admin('/admin/ref?full_name=alice/export-refused')).sha
      assert(!st && !repo, 'repository or sync state created')
      await closeModal(owner)
      return `GitHub writes: ${writes.map(e => `${e.method} ${e.path} ${e.status}`).join(', ')}; no repository, no sync state`
    } finally {
      await admin('/admin/config', { app_permissions: 'full' })
    }
  })

  await step('E1', 'Owner exports a new project: repository created, export commit is a fast-forward of the initial commit', async () => {
    const created = await api(owner, 'POST', '/project/new', { projectName: 'Export pilot', template: 'example' })
    const newId = created.json && (created.json.project_id || created.json.projectId)
    assert(newId, `project create HTTP ${created.status}`)
    await openEditor(owner, newId)
    await openSyncModal(owner)
    await owner.page.locator('.modal-dialog input').first().waitFor({ timeout: 30000 })
    const nameInput = owner.page.locator('.modal-dialog input[type=text]').first()
    await nameInput.fill('export-pilot')
    await shot(owner, 'export-form')
    await newLog()
    await owner.page.locator('.modal-footer button', { hasText: 'Create a GitHub repository' }).click()
    await syncButton(owner).waitFor({ timeout: 120000 })
    const hist = await admin('/admin/history?full_name=alice/export-pilot')
    const log = await newLog()
    const patches = log.filter(e => e.method === 'PATCH')
    assert(hist.length === 2 && hist[0].parents[0].sha === hist[1].sha, 'unexpected history')
    assert(patches.every(p => p.force === false && p.fast_forward), 'non fast-forward update')
    await closeModal(owner)
    return `commits: ${hist.map(c => c.message.split('\n')[0]).join(' <- ')}; ref updates fast-forward`
  })

  await step('Z1', 'Project ZIP download has no token or client secret', async () => {
    const res = await owner.page.request.get(`${BASE}/project/${pid}/download/zip`)
    const buf = await res.body()
    const toks = await secrets()
    const s = buf.toString('latin1')
    assert(res.status() === 200, `HTTP ${res.status()}`)
    assert(!toks.some(t => s.includes(t)) && !s.includes(CLIENT_SECRET_MARK), 'secret in ZIP')
    return `${buf.length} bytes checked`
  })

  await step('O1', 'Owner unlinks the project from the repository; GitHub is not changed', async () => {
    const before = (await admin(`/admin/ref?full_name=${REPO}`)).sha
    const r = await api(owner, 'DELETE', `/project/${pid}/github-sync`)
    assert(r.status === 200, `HTTP ${r.status}`)
    assert(!(await syncState(projectId)), 'state still present')
    const after = (await admin(`/admin/ref?full_name=${REPO}`)).sha
    assert(before === after, 'repository changed')
  })

  await finish(mongo)
}

async function finish(mongo) {
  await step('S1', 'No token, refresh token or client secret in any browser response or console message', async () => {
    assert(leaks.length === 0, JSON.stringify(leaks.slice(0, 5)))
    return 'all captured responses and console messages checked'
  })
  fs.writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 2))
  const count = k => results.filter(r => r.result === k).length
  const failed = count('fail')
  console.log(`${count('pass')} passed, ${failed} failed, ${count('finding')} finding(s)`)
  process.exitCode = failed ? 1 : 0
  await mongo.close().catch(() => {})
  await browser.close().catch(() => {})
}

main().catch(async err => {
  console.log('FATAL', err && err.message)
  fs.writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 2))
  process.exit(1)
})
