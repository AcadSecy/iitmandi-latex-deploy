// Acceptance matrix for #51: unsynced-source recovery across network loss,
// access changes and account switches, run against a loopback test stack.
// LATEX_PREVIEW_ACCOUNTS holds three "login password" lines: project owner,
// invited collaborator, unrelated account. Results go to LATEX_PREVIEW_OUT;
// passwords are never printed. The collaborator must not be a site admin:
// the server image gives admins owner access to every project, so S7 and S8
// could not take that access away.
// A site that is not on 127.0.0.1, such as the release hostname behind its
// proxy, needs LATEX_PREVIEW_ALLOW_REMOTE=1. Then the projects the run makes
// are deleted at the end, PUT and DELETE are sent as POST ?_method= when the
// site asks for it, and LATEX_PREVIEW_PROXY (optional) is Chromium's proxy.
import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import zlib from 'node:zlib'

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright')
const endpoint = new URL(process.env.LATEX_PREVIEW_URL || 'http://127.0.0.1:18082')
const remote = process.env.LATEX_PREVIEW_ALLOW_REMOTE === '1'
if (!remote) assert.equal(endpoint.hostname, '127.0.0.1')
const url = endpoint.origin
const out = process.env.LATEX_PREVIEW_OUT
assert.ok(out, 'LATEX_PREVIEW_OUT is required')
await mkdir(out, { recursive: true })
const accounts = (await readFile(process.env.LATEX_PREVIEW_ACCOUNTS, 'utf8'))
  .trim()
  .split('\n')
  .map(line => line.split(' '))
assert.equal(accounts.length, 3, 'three accounts: owner, collaborator, other')
const [OWNER, COLLAB, OTHER] = accounts

const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
const results = []
function record(id, check, result, detail = '') {
  const row = { id, check, result, detail }
  results.push(row)
  console.log(`RESULT ${result} [${id}] ${check}${detail ? ' :: ' + detail : ''}`)
}
const only = (process.env.LATEX_PREVIEW_ONLY || '').split(',').filter(Boolean)
async function scenario(id, fn) {
  if (only.length && !only.some(prefix => id.startsWith(prefix))) return
  const started = Date.now()
  try {
    await fn()
  } catch (error) {
    record(id, 'scenario completed', 'FAIL', String(error?.message || error).split('\n').slice(0, 6).join(' | ').slice(0, 600))
    for (const a of [collab, owner]) {
      if (!a) continue
      await shot(a, `${id}-error-${a.label}`)
      const modal = await a.page.locator('.modal.show').allInnerTexts().catch(() => [])
      if (modal.length) console.log(`NOTE ${a.label} open modal: ${modal.join(' / ').replace(/\s+/g, ' ').slice(0, 300)}`)
    }
    await recover(collab).catch(e => console.log(`NOTE recovery failed: ${String(e?.message || e).slice(0, 200)}`))
    await recover(owner).catch(() => {})
  }
  console.log(`-- ${id} took ${Math.round((Date.now() - started) / 1000)} s`)
}
async function recover(a) {
  if (!a || !projectUrl) return
  a.state.dropOt = false
  if (a.state.offline) await goOnline(a, { waitJoined: false })
  a.state.acceptDialogs = true
  await a.page.goto(projectUrl).catch(() => {})
  a.state.acceptDialogs = false
  await a.page.locator('.cm-content').first().waitFor({ timeout: 45_000 })
  if ((await openDocName(a)) !== 'main.tex') {
    await a.page.getByRole('treeitem', { name: 'main.tex' }).click()
    await a.page.waitForFunction(() => window.overleaf?.unstable?.store?.get('editor.open_doc_name') === 'main.tex', null, { timeout: 20_000 })
  }
  await delay(1500)
}
function check(id, name, ok, detail) {
  record(id, name, ok ? 'PASS' : 'FAIL', detail)
  return ok
}

const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN,
  headless: true,
  args: ['--disable-dev-shm-usage'],
  proxy: process.env.LATEX_PREVIEW_PROXY ? { server: process.env.LATEX_PREVIEW_PROXY } : undefined,
})
// The email of each login, read from the page: logins may be usernames.
const emailOf = new Map()
let methodOverride = false

async function actor(label, account, { video = false } = {}) {
  const state = { offline: false, dropOt: false, dropped: 0, sockets: [], dialogs: [] }
  const context = await browser.newContext({
    acceptDownloads: true,
    viewport: { width: 1280, height: 800 },
    recordVideo: video && process.env.LATEX_PREVIEW_VIDEO_DIR ? { dir: process.env.LATEX_PREVIEW_VIDEO_DIR, size: { width: 1280, height: 800 } } : undefined,
  })
  await context.routeWebSocket(/\/socket\.io\//, ws => {
    if (state.offline) return ws.close({ code: 1001, reason: 'synthetic outage' })
    const server = ws.connectToServer()
    ws.onMessage(message => {
      if (state.dropOt && typeof message === 'string' && message.includes('"name":"applyOtUpdate"')) {
        state.dropped++
        return
      }
      server.send(message)
    })
    state.sockets.push({ ws, server })
  })
  const page = await context.newPage()
  page.on('dialog', dialog => {
    state.dialogs.push(dialog.type())
    if (state.acceptDialogs) dialog.accept().catch(() => {})
    else dialog.dismiss().catch(() => {})
  })
  const a = { label, account, state, context, page }
  a.csrf = () => a.page.locator('meta[name="ol-csrfToken"]').getAttribute('content')
  return a
}

async function login(a, account = a.account) {
  await a.page.goto(`${url}/login`)
  const token = await a.csrf()
  const response = await a.context.request.post(`${url}/login`, {
    headers: { 'X-Csrf-Token': token, Accept: 'application/json' },
    data: { email: account[0], password: account[1] },
  })
  assert.equal(response.status(), 200, `login status for ${a.label}`)
  await a.page.goto(`${url}/project`)
  emailOf.set(account[0], await a.page.locator('meta[name="ol-usersEmail"]').getAttribute('content'))
  const exposed = JSON.parse((await a.page.locator('meta[name="ol-ExposedSettings"]').getAttribute('content')) || '{}')
  methodOverride = exposed.methodOverride === true
}

async function api(a, method, path, data) {
  const token = await a.csrf()
  if (methodOverride && (method === 'PUT' || method === 'DELETE')) {
    path += `${path.includes('?') ? '&' : '?'}_method=${method}`
    method = 'POST'
  }
  const response = await a.context.request.fetch(`${url}${path}`, {
    method,
    headers: { 'X-Csrf-Token': token, Accept: 'application/json' },
    data,
  })
  return response
}

const editorSel = '.cm-content'
async function openProject(a, projectUrl, writable = true) {
  await a.page.goto(projectUrl)
  await a.page.locator(writable ? '.cm-content[contenteditable="true"]' : '.cm-content').first().waitFor({ timeout: 45_000 })
  await delay(1500)
}
const cmText = a =>
  a.page.evaluate(() => {
    const view = document.querySelector('.cm-content')?.cmView?.view
    return view ? view.state.doc.toString() : null
  })
const openDocId = a => a.page.evaluate(() => window.overleaf?.unstable?.store?.get('editor.open_doc_id'))
const openDocName = a => a.page.evaluate(() => window.overleaf?.unstable?.store?.get('editor.open_doc_name'))

async function focusEditor(a) {
  const editor = a.page.locator(editorSel).first()
  try {
    await editor.click({ timeout: 5000 })
  } catch {
    const blocker = await a.page.evaluate(() => {
      const el = document.querySelector('.cm-content')
      if (!el) return 'no editor'
      const r = el.getBoundingClientRect()
      const top = document.elementFromPoint(r.left + Math.min(r.width / 2, 200), Math.max(r.top + 5, Math.min(r.top + r.height / 2, innerHeight / 2)))
      return top ? `${top.tagName.toLowerCase()}.${String(top.className).replace(/\s+/g, '.')}`.slice(0, 160) : 'nothing'
    })
    console.log(`NOTE ${a.label} editor click did not land (top element ${blocker}); focusing the editor view`)
    await a.page.evaluate(() => document.querySelector('.cm-content')?.cmView?.view?.focus())
  }
}
async function insertTop(a, text) {
  await focusEditor(a)
  await a.page.keyboard.press('Control+Home')
  await a.page.keyboard.insertText(text)
}
async function replaceFirstLine(a, text) {
  await focusEditor(a)
  await a.page.keyboard.press('Control+Home')
  await a.page.keyboard.press('Shift+End')
  await a.page.keyboard.insertText(text)
}

async function goOffline(a) {
  a.state.offline = true
  await a.context.setOffline(true)
  for (const { ws, server } of a.state.sockets.splice(0)) {
    await ws.close({ code: 1001, reason: 'synthetic outage' }).catch(() => {})
    await server.close({ code: 1001, reason: 'synthetic outage' }).catch(() => {})
  }
  await delay(1500)
}
async function goOnline(a, { waitJoined = true } = {}) {
  a.state.offline = false
  await a.context.setOffline(false)
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    const retry = a.page.locator('#try-reconnect-now-button')
    if (await retry.isVisible().catch(() => false)) await retry.click().catch(() => {})
    if (!waitJoined) return
    if (a.state.sockets.length > 0 && !(await a.page.getByText(/Reconnecting|Lost connection|Not connected|Disconnected/i).first().isVisible().catch(() => false))) {
      await delay(1000)
      return
    }
    await delay(1000)
  }
}

async function inviteAndJoin(id) {
  const invite = await api(owner, 'POST', `/project/${projectId}/invite`, { email: emailOf.get(COLLAB[0]), privileges: 'readAndWrite' })
  check(id, 'owner invites collaborator through the invite route (readAndWrite)', invite.status() === 200, `status ${invite.status()}`)
  await collab.page.goto(`${url}/project`)
  const join = collab.page.getByRole('button', { name: 'Join Project' })
  await join.waitFor({ timeout: 20_000 })
  await join.click()
  await collab.page.getByText(/You.ve joined/).waitFor({ timeout: 20_000 })
  const members = await (await api(owner, 'GET', `/project/${projectId}/members`)).json()
  const member = members.members.find(m => m.email === emailOf.get(COLLAB[0]))
  collabId = member?._id
  check(id, 'collaborator accepted the invite from the dashboard notification', member?.privileges === 'readAndWrite', `privileges ${member?.privileges}`)
}

let projectId
let observer // owner's request context, never offline
async function serverDoc(docId) {
  const response = await observer.context.request.get(`${url}/Project/${projectId}/doc/${docId}/download`)
  assert.equal(response.status(), 200, `server doc status ${response.status()}`)
  return Buffer.from(await response.body())
}
async function waitServer(docId, predicate, timeout = 45_000) {
  const deadline = Date.now() + timeout
  let last
  while (Date.now() < deadline) {
    last = (await serverDoc(docId)).toString('utf8')
    if (predicate(last)) return last
    await delay(1000)
  }
  throw new Error(`server text did not reach expected state; last head: ${JSON.stringify(last?.slice(0, 120))}`)
}
async function zipMain(a) {
  const response = await a.context.request.get(`${url}/Project/${projectId}/download/zip`)
  assert.equal(response.status(), 200)
  const body = Buffer.from(await response.body())
  return unzipEntry(body, 'main.tex')
}
// minimal ZIP reader (stored or deflated entries)
function unzipEntry(buf, name) {
  let eocd = buf.length - 22
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--
  const count = buf.readUInt16LE(eocd + 10)
  let p = buf.readUInt32LE(eocd + 16)
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10)
    const csize = buf.readUInt32LE(p + 20)
    const nlen = buf.readUInt16LE(p + 28)
    const elen = buf.readUInt16LE(p + 30)
    const clen = buf.readUInt16LE(p + 32)
    const local = buf.readUInt32LE(p + 42)
    const entry = buf.subarray(p + 46, p + 46 + nlen).toString('utf8')
    if (entry === name) {
      const lnlen = buf.readUInt16LE(local + 26)
      const lelen = buf.readUInt16LE(local + 28)
      const data = buf.subarray(local + 30 + lnlen + lelen, local + 30 + lnlen + lelen + csize)
      return method === 0 ? Buffer.from(data) : zlib.inflateRawSync(data)
    }
    p += 46 + nlen + elen + clen
  }
  throw new Error(`no ${name} in zip`)
}

const copyButton = (a, docname) => a.page.getByRole('button', { name: `Download local copy of ${docname}` })
async function downloadCopy(a, docname) {
  const button = copyButton(a, docname)
  await button.waitFor({ timeout: 25_000 })
  const [download] = await Promise.all([a.page.waitForEvent('download'), button.click()])
  const buf = await readFile(await download.path())
  return { name: download.suggestedFilename(), buf }
}
async function beforeUnloadPrevented(a) {
  return a.page.evaluate(() => {
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    return event.defaultPrevented
  })
}
async function storageScan(a, needles) {
  return a.page.evaluate(async needles => {
    const blobs = []
    for (const store of [localStorage, sessionStorage]) {
      for (let i = 0; i < store.length; i++) blobs.push(String(store.key(i)) + '=' + String(store.getItem(store.key(i))))
    }
    const dbs = indexedDB.databases ? await indexedDB.databases() : []
    for (const info of dbs) {
      const db = await new Promise((resolve, reject) => {
        const r = indexedDB.open(info.name)
        r.onsuccess = () => resolve(r.result)
        r.onerror = () => reject(r.error)
      })
      for (const storeName of db.objectStoreNames) {
        const all = await new Promise(resolve => {
          const r = db.transaction(storeName).objectStore(storeName).getAll()
          r.onsuccess = () => resolve(r.result)
          r.onerror = () => resolve([])
        })
        blobs.push(JSON.stringify(all))
      }
      db.close()
    }
    let cacheHits = 0
    if (self.caches) {
      for (const key of await caches.keys()) {
        const cache = await caches.open(key)
        for (const req of await cache.keys()) {
          const body = await (await cache.match(req)).text().catch(() => '')
          if (needles.some(n => body.includes(n))) cacheHits++
        }
      }
    }
    const joined = blobs.join('\n')
    return {
      entries: blobs.length,
      idbDatabases: dbs.map(d => d.name).length,
      hits: needles.filter(n => joined.includes(n)),
      cacheHits,
    }
  }, needles)
}
const count = (text, needle) => text.split(needle).length - 1
const noBom = buf => !(buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf)
const shot = (a, name) => a.page.screenshot({ path: `${out}/${name}.png` }).catch(() => {})

let owner, collab, other, projectUrl, mainId, bibId, collabId
try {
  // ---------------------------------------------------------------- setup
  owner = await actor('owner', OWNER)
  collab = await actor('collab', COLLAB, { video: true })
  observer = owner
  await login(owner)
  await login(collab)
  const create = await api(owner, 'POST', '/project/new', { projectName: 'Synthetic reconnect matrix', template: 'example' })
  assert.equal(create.status(), 200)
  projectId = (await create.json()).project_id
  projectUrl = `${url}/project/${projectId}`
  await inviteAndJoin('setup')

  await openProject(owner, projectUrl)
  await openProject(collab, projectUrl)
  mainId = await openDocId(collab)
  assert.match(mainId || '', /^[0-9a-f]{24}$/)
  check('setup', 'collaborator editor opened main.tex writable', (await openDocName(collab)) === 'main.tex', `doc ${await openDocName(collab)}`)

  // ---------------------------------------------- S1 short outage, byte identical
  await scenario('S1-short-outage', async () => {
    const id = 'S1-short-outage'
    await insertTop(collab, '% R51-BEFORE\n')
    await waitServer(mainId, t => t.includes('R51-BEFORE'))
    await delay(2500)
    const before = (await serverDoc(mainId)).toString('utf8')
    check(id, 'no local-copy button while connected with acknowledged edits', (await copyButton(collab, 'main.tex').count()) === 0)
    await goOffline(collab)
    const typed = 'R51-S1 café नमस्ते 😀 ∑ – naïve Ω'
    // the editor's filter-characters extension replaces UTF-16 surrogates (astral characters) with U+FFFD
    const marker = typed.replace(/[\uD800-\uDFFF]/g, '\uFFFD')
    await insertTop(collab, `% ${typed}\n`)
    const expected = Buffer.from(`% ${marker}\n${before}`, 'utf8')
    await collab.page.getByText('Changes to main.tex are waiting to sync.', { exact: true }).waitFor({ timeout: 15_000 })
    check(id, 'disconnected warning names the document', true, 'Changes to main.tex are waiting to sync.')
    await shot(collab, 's1-offline-warning')
    const server = (await serverDoc(mainId)).toString('utf8')
    check(id, 'server copy lacks the offline edit during the outage', !server.includes('R51-S1'))
    check(id, 'synthetic beforeunload is cancelled while edits are unsaved', await beforeUnloadPrevented(collab))
    collab.state.dialogs.length = 0
    await collab.page.evaluate(() => { setTimeout(() => location.assign('/project'), 0) })
    await delay(2500)
    const stayed = collab.page.url().startsWith(projectUrl)
    check(id, 'real navigation away raises the browser leave-page dialog and staying keeps the editor', stayed && collab.state.dialogs.includes('beforeunload'), `dialogs ${JSON.stringify(collab.state.dialogs)} url ${collab.page.url().replace(url, '')}`)
    const local = await cmText(collab)
    const dl = await downloadCopy(collab, 'main.tex')
    check(id, 'download file name is unsaved-main.tex', dl.name === 'unsaved-main.tex', dl.name)
    check(id, 'download bytes equal expected local text (server text before outage plus offline line)', dl.buf.equals(expected), `download ${dl.buf.length} bytes, expected ${expected.length}`)
    check(id, 'download bytes equal the live editor buffer', local != null && dl.buf.equals(Buffer.from(local, 'utf8')), local == null ? 'editor view not readable' : `editor ${Buffer.byteLength(local)} bytes`)
    check(id, 'download is UTF-8 without BOM and round-trips the multi-byte marker (BMP characters kept, emoji shown as U+FFFD by the editor before buffering)', noBom(dl.buf) && dl.buf.toString('utf8').includes(marker) && dl.buf.toString('utf8').includes('café नमस्ते') && Buffer.from(dl.buf.toString('utf8'), 'utf8').equals(dl.buf))
    await writeFile(`${out}/s1-unsaved-main.tex`, dl.buf)
    await goOnline(collab)
    const merged = await waitServer(mainId, t => t.includes('R51-S1'))
    await delay(3000)
    const after = await serverDoc(mainId)
    check(id, 'after reconnect the server copy is byte-identical to the downloaded file', after.equals(dl.buf), `server ${after.length} bytes`)
    check(id, 'offline edit saved exactly once', count(merged, 'R51-S1') === 1)
    await delay(2000)
    check(id, 'local-copy button and warning clear after the edit is acknowledged', (await copyButton(collab, 'main.tex').count()) === 0 && (await collab.page.getByText('Changes to main.tex are waiting to sync.').count()) === 0)
    check(id, 'beforeunload no longer cancelled once saved', !(await beforeUnloadPrevented(collab)))
  })

  // ---------------------------------------------- S3 no buffer while disconnected
  await scenario('S3-no-buffer', async () => {
    const id = 'S3-no-buffer'
    await goOffline(collab)
    await delay(17_000)
    check(id, 'disconnected for 17 s with no edits: no unsaved warning and no download offered', (await copyButton(collab, 'main.tex').count()) === 0 && (await collab.page.getByText(/waiting to sync/).count()) === 0)
    check(id, 'beforeunload not cancelled with no buffered edits', !(await beforeUnloadPrevented(collab)))
    await goOnline(collab)
  })

  // ---------------------------------------------- S4 in-flight only, unacknowledged
  await scenario('S4-inflight-only', async () => {
    const id = 'S4-inflight-only'
    await delay(2000)
    const before = (await serverDoc(mainId)).toString('utf8')
    collab.state.dropOt = true
    collab.state.dropped = 0
    const marker = 'R51-S4 inflight ü 漢字'
    await insertTop(collab, `% ${marker}\n`)
    const expected = Buffer.from(`% ${marker}\n${before}`, 'utf8')
    await delay(3000)
    check(id, 'edit was sent to the server socket and withheld (in flight, no ack)', collab.state.dropped >= 1, `withheld frames ${collab.state.dropped}`)
    const button = copyButton(collab, 'main.tex')
    await button.waitFor({ timeout: 25_000 })
    const text = await collab.page.locator('.notification-list').filter({ hasText: 'main.tex' }).first().innerText()
    check(id, 'while still connected, the saving warning appears after 15 s with a download action', /Saving|unsaved/i.test(text), text.replace(/\s+/g, ' ').slice(0, 120))
    await shot(collab, 's4-inflight-warning')
    const dl = await downloadCopy(collab, 'main.tex')
    check(id, 'in-flight-only download is byte-identical to the local buffer', dl.buf.equals(expected), `${dl.buf.length} vs ${expected.length}`)
    check(id, 'server lacks the in-flight edit before release', !(await serverDoc(mainId)).toString('utf8').includes('R51-S4'))
    collab.state.dropOt = false
    const merged = await waitServer(mainId, t => t.includes('R51-S4'), 30_000)
    await delay(2500)
    check(id, 'released in-flight op saved exactly once and server equals download', count(merged, 'R51-S4') === 1 && (await serverDoc(mainId)).equals(dl.buf))
    check(id, 'download action cleared after acknowledgement', (await copyButton(collab, 'main.tex').count()) === 0)
  })

  // ---------------------------------------------- S2 two-account conflict
  await scenario('S2-two-account-conflict', async () => {
    const id = 'S2-two-account-conflict'
    await goOffline(collab)
    await insertTop(collab, '% R51-S2-COLLAB-OFFLINE ß\n')
    await insertTop(owner, '% R51-S2-OWNER-ONLINE\n')
    await waitServer(mainId, t => t.includes('R51-S2-OWNER-ONLINE'))
    const dl = await downloadCopy(collab, 'main.tex')
    const dtext = dl.buf.toString('utf8')
    check(id, 'offline download holds only the local view (own edit, not the concurrent server edit)', dtext.includes('R51-S2-COLLAB-OFFLINE ß') && !dtext.includes('R51-S2-OWNER-ONLINE'))
    await goOnline(collab)
    const merged = await waitServer(mainId, t => t.includes('R51-S2-COLLAB-OFFLINE'))
    await delay(3000)
    const server = (await serverDoc(mainId)).toString('utf8')
    check(id, 'after reconnect both edits are on the server exactly once', count(server, 'R51-S2-COLLAB-OFFLINE') === 1 && count(server, 'R51-S2-OWNER-ONLINE') === 1)
    const zip = await zipMain(owner)
    check(id, 'server ZIP main.tex is byte-identical to the live server document', zip.equals(Buffer.from(server, 'utf8')), `zip ${zip.length} bytes`)
    const collabView = await cmText(collab)
    const ownerView = await cmText(owner)
    check(id, 'both editors converge on the server text', collabView === server && ownerView === server)
    await collab.page.reload()
    await collab.page.locator('.cm-content[contenteditable="true"]').first().waitFor({ timeout: 45_000 })
    await delay(1500)
    const reloaded = await cmText(collab)
    check(id, 'after reload both edits persist', reloaded?.includes('R51-S2-COLLAB-OFFLINE') && reloaded?.includes('R51-S2-OWNER-ONLINE'))
    void merged
  })

  // ---------------------------------------------- S9 different document
  await scenario('S9-different-document', async () => {
    const id = 'S9-different-document'
    const openDoc = async name => {
      await collab.page.getByRole('treeitem', { name }).click()
      await collab.page.waitForFunction(n => window.overleaf?.unstable?.store?.get('editor.open_doc_name') === n, name, { timeout: 20_000 })
      await collab.page.locator('.cm-content[contenteditable="true"]').first().waitFor({ timeout: 20_000 })
      await delay(1500)
    }
    const visibleText = text => collab.page.getByText(text, { exact: true }).isVisible().catch(() => false)
    await openDoc('sample.bib')
    bibId = await openDocId(collab)
    await openDoc('main.tex')
    const mainBefore = (await serverDoc(mainId)).toString('utf8')
    const bibBefore = (await serverDoc(bibId)).toString('utf8')
    // part 1: main.tex has pending edits offline, the user selects sample.bib
    await goOffline(collab)
    await insertTop(collab, '% R51-S9-MAIN ä\n')
    await collab.page.getByText('Changes to main.tex are waiting to sync.', { exact: true }).waitFor({ timeout: 10_000 })
    await collab.page.getByRole('treeitem', { name: 'sample.bib' }).click()
    await delay(4000)
    const loading = await collab.page.locator('.loading-panel').isVisible().catch(() => false)
    record(id, 'selecting sample.bib while main.tex has unsaved edits offline', 'OBSERVED', `loading panel over the editor: ${loading}; open doc ${await openDocName(collab)}`)
    await shot(collab, 's9-offline-switch')
    check(id, 'warning still names main.tex after selecting another document', await visibleText('Changes to main.tex are waiting to sync.'))
    check(id, 'no warning or download is shown for sample.bib, which has no edits', !(await visibleText('Changes to sample.bib are waiting to sync.')) && (await copyButton(collab, 'sample.bib').count()) === 0)
    const mainDl = await downloadCopy(collab, 'main.tex')
    check(id, 'main.tex copy holds main.tex text after selecting sample.bib', mainDl.name === 'unsaved-main.tex' && mainDl.buf.equals(Buffer.from(`% R51-S9-MAIN ä\n${mainBefore}`, 'utf8')), `${mainDl.name}, ${mainDl.buf.length} bytes`)
    await goOnline(collab)
    const mainAfter = await waitServer(mainId, t => t.includes('R51-S9-MAIN'))
    await collab.page.waitForFunction(() => window.overleaf?.unstable?.store?.get('editor.open_doc_name') === 'sample.bib', null, { timeout: 20_000 })
    await collab.page.locator('.cm-content[contenteditable="true"][data-language="bibtex"]').first().waitFor({ timeout: 20_000 })
    await delay(2000)
    check(id, 'after reconnect main.tex saved once, equal to its download, and sample.bib opened', count(mainAfter, 'R51-S9-MAIN') === 1 && (await serverDoc(mainId)).equals(mainDl.buf))
    // part 2: the second document gets its own offline edit
    await goOffline(collab)
    await insertTop(collab, '% R51-S9-BIB ö\n')
    await collab.page.getByText('Changes to sample.bib are waiting to sync.', { exact: true }).waitFor({ timeout: 10_000 })
    check(id, 'only sample.bib is listed as waiting to sync', !(await visibleText('Changes to main.tex are waiting to sync.')) && (await copyButton(collab, 'main.tex').count()) === 0)
    await shot(collab, 's9-bib-offline')
    const bibDl = await downloadCopy(collab, 'sample.bib')
    check(id, 'sample.bib copy is named unsaved-sample.bib and holds only sample.bib text', bibDl.name === 'unsaved-sample.bib' && bibDl.buf.equals(Buffer.from(`% R51-S9-BIB ö\n${bibBefore}`, 'utf8')) && !bibDl.buf.toString('utf8').includes('R51-S9-MAIN'), `${bibDl.name}, ${bibDl.buf.length} bytes`)
    await goOnline(collab)
    const bibAfter = await waitServer(bibId, t => t.includes('R51-S9-BIB'))
    await delay(3000)
    check(id, 'sample.bib saved once after reconnect and equals its download', count(bibAfter, 'R51-S9-BIB') === 1 && (await serverDoc(bibId)).equals(bibDl.buf))
    check(id, 'no download remains after both documents are acknowledged', (await collab.page.getByRole('button', { name: /Download local copy/ }).count()) === 0)
    await openDoc('main.tex')
  })

  // ---------------------------------------------- S5 longer outage with lock
  await scenario('S5-longer-outage', async () => {
    const id = 'S5-longer-outage'
    const before = (await serverDoc(mainId)).toString('utf8')
    await goOffline(collab)
    const started = Date.now()
    const marker = 'R51-S5 long outage é'
    await insertTop(collab, `% ${marker}\n`)
    const expected = Buffer.from(`% ${marker}\n${before}`, 'utf8')
    await collab.page.getByText('Connection lost with unsaved changes.', { exact: true }).waitFor({ timeout: 45_000 })
    const lockedAt = Math.round((Date.now() - started) / 1000)
    const editable = await collab.page.locator('.cm-content').first().getAttribute('contenteditable')
    check(id, 'editor locks read-only after the unsaved threshold', editable === 'false', `locked after ~${lockedAt} s, contenteditable=${editable}`)
    await shot(collab, 's5-locked')
    const early = await downloadCopy(collab, 'main.tex')
    check(id, 'download still offered and byte-identical while locked', early.buf.equals(expected))
    while (Date.now() - started < 75_000) await delay(2000)
    const late = await downloadCopy(collab, 'main.tex')
    check(id, 'after 75 s offline the download is still byte-identical', late.buf.equals(expected))
    check(id, 'beforeunload still cancelled after 75 s offline', await beforeUnloadPrevented(collab))
    check(id, 'no out-of-sync modal during a pending-only outage', (await collab.page.getByText('Out of sync').count()) === 0)
    await goOnline(collab)
    const saved = await waitServer(mainId, t => t.includes('R51-S5'), 60_000)
    await delay(3000)
    check(id, 'after the long outage the edit is saved exactly once and the server equals the download', count(saved, 'R51-S5') === 1 && (await serverDoc(mainId)).equals(late.buf))
    await collab.page.locator('.cm-content[contenteditable="true"]').first().waitFor({ timeout: 20_000 }).catch(() => {})
    check(id, 'lock released and download cleared after save', (await collab.page.locator('.cm-content').first().getAttribute('contenteditable')) === 'true' && (await copyButton(collab, 'main.tex').count()) === 0)
  })

  // ---------------------------------------------- S5b in flight when the outage starts, past the 45 s op timeout
  await scenario('S5b-inflight-longer-outage', async () => {
    const id = 'S5b-inflight-longer-outage'
    const before = (await serverDoc(mainId)).toString('utf8')
    collab.state.dropOt = true
    const marker = 'R51-S5B inflight long'
    await insertTop(collab, `% ${marker}\n`)
    const started = Date.now()
    await delay(3000)
    await goOffline(collab)
    collab.state.dropOt = false
    const early = await downloadCopy(collab, 'main.tex')
    check(id, 'download offered for an edit in flight when the network dropped', early.buf.equals(Buffer.from(`% ${marker}\n${before}`, 'utf8')))
    while (Date.now() - started < 52_000) await delay(2000)
    const outOfSync = await collab.page.getByText(/out of sync/i).count()
    const buttons = await copyButton(collab, 'main.tex').count()
    record(id, 'state 52 s after an unacknowledged in-flight edit', 'OBSERVED', `out-of-sync text visible: ${outOfSync > 0}; local-copy button present: ${buttons > 0}`)
    await shot(collab, 's5b-after-op-timeout')
    const show = collab.page.getByRole('button', { name: /show local file contents/i })
    if (await show.count()) {
      await show.click()
      const shown = await collab.page.locator('textarea').first().inputValue().catch(() => '')
      record(id, 'out-of-sync dialog exposes the local text', shown.includes('R51-S5B') ? 'PASS' : 'FAIL', `textarea contains marker: ${shown.includes('R51-S5B')}`)
    }
    await goOnline(collab, { waitJoined: false })
    await collab.page.goto(projectUrl)
    await collab.page.locator('.cm-content[contenteditable="true"]').first().waitFor({ timeout: 45_000 })
    await delay(3000)
    const server = (await serverDoc(mainId)).toString('utf8')
    record(id, 'server copy after reopening', 'OBSERVED', `in-flight edit on server: ${server.includes('R51-S5B')} (count ${count(server, 'R51-S5B')})`)
    check(id, 'in-flight edit is never duplicated', count(server, 'R51-S5B') <= 1)
  })

  // ---------------------------------------------- S6 forced reload during outage, overlapping edits
  await scenario('S6-forced-reload', async () => {
    const id = 'S6-forced-reload'
    await openProject(owner, projectUrl)
    await goOffline(collab)
    await replaceFirstLine(collab, '% R51-S6-OVERLAP-COLLAB')
    await replaceFirstLine(owner, '% R51-S6-OVERLAP-OWNER')
    await waitServer(mainId, t => t.includes('R51-S6-OVERLAP-OWNER'))
    const dl = await downloadCopy(collab, 'main.tex')
    check(id, 'download holds the local overlapping replacement', dl.buf.toString('utf8').startsWith('% R51-S6-OVERLAP-COLLAB\n'))
    await writeFile(`${out}/s6-unsaved-main.tex`, dl.buf)
    check(id, 'beforeunload cancelled before the forced reload', await beforeUnloadPrevented(collab))
    collab.state.acceptDialogs = true
    collab.state.dialogs.length = 0
    await collab.page.reload({ timeout: 20_000 }).catch(error => {
      if (!/ERR_INTERNET_DISCONNECTED|net::/.test(error.message)) throw error
    })
    collab.state.acceptDialogs = false
    record(id, 'forced reload while offline', 'OBSERVED', `dialogs ${JSON.stringify(collab.state.dialogs)}`)
    await goOnline(collab, { waitJoined: false })
    await openProject(collab, projectUrl)
    const reopened = await cmText(collab)
    const server = (await serverDoc(mainId)).toString('utf8')
    check(id, 'after reload the server text wins: owner replacement kept, discarded local replacement absent', server.startsWith('% R51-S6-OVERLAP-OWNER\n') && !server.includes('R51-S6-OVERLAP-COLLAB') && reopened === server)
    check(id, 'no download offered after the reload', (await collab.page.getByRole('button', { name: /Download local copy/ }).count()) === 0)
    const scan = await storageScan(collab, ['R51-S6-OVERLAP-COLLAB', 'R51-S1', 'R51-S5', 'R51-S4'])
    check(id, 'no unsaved text persisted in localStorage, sessionStorage, IndexedDB or Cache Storage', scan.hits.length === 0 && scan.cacheHits === 0, JSON.stringify(scan))
  })

  // ---------------------------------------------- S6b overlapping replacements, reconnect without a reload
  await scenario('S6b-overlap-no-reload', async () => {
    const id = 'S6b-overlap-no-reload'
    await openProject(owner, projectUrl)
    await openProject(collab, projectUrl)
    const before = (await serverDoc(mainId)).toString('utf8')
    const oldFirst = before.slice(0, before.indexOf('\n'))
    const rest = before.slice(before.indexOf('\n'))
    // The editor sends a replacement as the smallest change: text the old and
    // new line share at either end stays in place. Each side's change is then
    // kept character by character, which for S6's "% R51-S6-OVERLAP-OWNER"
    // and "% R51-S6B-…" left the owner's change as the single letter B. These
    // lines share nothing with the old line after its "%", so each side's
    // whole replacement can be found afterwards.
    const collabText = '%s6b collab side'
    const ownerText = '%s6b owner side'
    await goOffline(collab)
    await replaceFirstLine(collab, collabText)
    await replaceFirstLine(owner, ownerText)
    await waitServer(mainId, t => t.includes('s6b owner side'))
    const dl = await downloadCopy(collab, 'main.tex')
    check(id, 'offline download holds the local replacement only', dl.buf.toString('utf8') === collabText + rest)
    await goOnline(collab)
    await waitServer(mainId, t => t.includes('s6b collab side'))
    await delay(3000)
    const server = (await serverDoc(mainId)).toString('utf8')
    const firstLine = server.slice(0, server.indexOf('\n'))
    record(id, 'first line after both replacements meet', 'OBSERVED', JSON.stringify(firstLine))
    check(id, 'both replacements are on the server exactly once and the old line is gone', count(server, 's6b collab side') === 1 && count(server, 's6b owner side') === 1 && !firstLine.includes(oldFirst.slice(1)))
    check(id, 'the rest of the document is unchanged', server.slice(server.indexOf('\n')) === rest)
    check(id, 'both editors converge on the server text without a reload', (await cmText(collab)) === server && (await cmText(owner)) === server)
    const zip = await zipMain(owner)
    check(id, 'server ZIP main.tex is byte-identical to the server document', zip.equals(Buffer.from(server, 'utf8')), `zip ${zip.length} bytes`)
    check(id, 'warning and download clear once the edit is acknowledged', (await collab.page.getByRole('button', { name: /Download local copy/ }).count()) === 0)
    await collab.page.reload()
    await collab.page.locator('.cm-content[contenteditable="true"]').first().waitFor({ timeout: 45_000 })
    await delay(1500)
    check(id, 'after a later reload the merged text persists', (await cmText(collab)) === server)
  })

  // ---------------------------------------------- S7 read-only transition through the permissions route
  await scenario('S7-read-only-transition', async () => {
    const id = 'S7-read-only-transition'
    await goOffline(collab)
    await insertTop(collab, '% R51-S7-READONLY-PENDING\n')
    check(id, 'download offered while offline before the access change is known', await copyButton(collab, 'main.tex').waitFor({ timeout: 10_000 }).then(() => true).catch(() => false))
    const put = await api(owner, 'PUT', `/project/${projectId}/users/${collabId}`, { privilegeLevel: 'readOnly' })
    check(id, 'owner changes collaborator to read-only through the permissions route', put.status() === 204, `status ${put.status()}`)
    await goOnline(collab, { waitJoined: false })
    await delay(15_000)
    await shot(collab, 's7-after-readonly')
    const server = (await serverDoc(mainId)).toString('utf8')
    check(id, 'read-only collaborator edit was not applied to the server', !server.includes('R51-S7'))
    const buttons = await collab.page.getByRole('button', { name: /Download local copy/ }).count()
    const editable = await collab.page.locator('.cm-content').first().getAttribute('contenteditable').catch(() => null)
    const bodyText = (await collab.page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ')
    const roModal = (await collab.page.locator('.modal.show').allInnerTexts().catch(() => [])).join(' / ').replace(/\s+/g, ' ').slice(0, 300)
    record(id, 'modal shown after reconnecting as read-only', 'OBSERVED', roModal || 'none')
    record(id, 'collaborator UI after reconnecting as read-only', 'OBSERVED', `download buttons ${buttons}; contenteditable ${editable}; notices: ${(bodyText.match(/(Out of sync[^.]*\.|read[- ]only[^.]*\.|waiting to sync[^.]*\.|Connection lost[^.]*\.|Saving[^.]*\.)/gi) || []).slice(0, 4).join(' / ')}`)
    check(id, 'no download offered after the read-only transition is applied', buttons === 0)
    check(id, 'beforeunload no longer cancelled once the read-only state is applied', !(await beforeUnloadPrevented(collab)))
    collab.state.acceptDialogs = true
    collab.state.dialogs.length = 0
    await collab.page.goto(projectUrl)
    collab.state.acceptDialogs = false
    record(id, 'dialogs while reloading as read-only', 'OBSERVED', JSON.stringify(collab.state.dialogs))
    await collab.page.locator('.cm-content').first().waitFor({ timeout: 45_000 })
    await delay(2000)
    check(id, 'after reload the collaborator is read-only with no download', (await collab.page.locator('.cm-content').first().getAttribute('contenteditable')) === 'false' && (await collab.page.getByRole('button', { name: /Download local copy/ }).count()) === 0)
    const restore = await api(owner, 'PUT', `/project/${projectId}/users/${collabId}`, { privilegeLevel: 'readAndWrite' })
    assert.equal(restore.status(), 204)
    await openProject(collab, projectUrl)
  })

  // ---------------------------------------------- S8a removed while connected, edit unacknowledged
  await scenario('S8a-revoked-online', async () => {
    const id = 'S8a-revoked-online'
    collab.state.dropOt = true
    await insertTop(collab, '% R51-S8A-INFLIGHT\n')
    await copyButton(collab, 'main.tex').waitFor({ timeout: 25_000 })
    check(id, 'connected collaborator with an unacknowledged edit is offered a local copy', true)
    collab.state.dialogs.length = 0
    const del = await api(owner, 'DELETE', `/project/${projectId}/users/${collabId}`)
    check(id, 'owner removes the collaborator through the members route', del.status() === 204, `status ${del.status()}`)
    await collab.page.getByText(/removed from this project/i).first().waitFor({ timeout: 10_000 })
    check(id, 'collaborator is told about the removal', true)
    await delay(1000)
    check(id, 'no download offered once the removal arrives', (await collab.page.getByRole('button', { name: /Download local copy/ }).count()) === 0)
    await shot(collab, 's8a-removed-online')
    collab.state.dropOt = false
    await delay(6000)
    const server = (await serverDoc(mainId)).toString('utf8')
    check(id, 'withheld edit from the removed collaborator never reached the server', !server.includes('R51-S8A'))
    record(id, 'collaborator page after the removal notice', 'OBSERVED', `url ${collab.page.url().replace(url, '')}; dialogs ${JSON.stringify(collab.state.dialogs)}; download buttons ${await collab.page.getByRole('button', { name: /Download local copy/ }).count()}`)
    collab.state.acceptDialogs = true
    await inviteAndJoin(id)
    collab.state.acceptDialogs = false
    await openProject(collab, projectUrl)
  })

  // ---------------------------------------------- S10b session ends or another account signs in while edits are pending
  // Another tab of the same browser changes the session during the outage.
  // The page still holds the first account's unsynced text when it reconnects.
  // member-account signs in as the owner, who is also a member of the project:
  // the page must not save the collaborator's text under the owner's name.
  for (const variant of ['signed-out', 'other-account', 'member-account']) {
    await scenario(`S10b-account-switch-pending-${variant}`, async () => {
      const id = `S10b-account-switch-pending-${variant}`
      const marker = `R51-S10B-${variant.toUpperCase()}`
      await goOffline(collab)
      await insertTop(collab, `% ${marker}\n`)
      check(id, 'download offered while offline before the session changes', await copyButton(collab, 'main.tex').waitFor({ timeout: 10_000 }).then(() => true).catch(() => false))
      // request context calls share the browser's cookies but not its offline emulation
      const signOut = await collab.context.request.post(`${url}/logout`, { headers: { 'X-Csrf-Token': await collab.csrf(), Accept: 'application/json' } })
      check(id, 'first account signs out from another tab', signOut.status() === 200, `status ${signOut.status()}`)
      if (variant !== 'signed-out') {
        const next = variant === 'other-account' ? OTHER : OWNER
        const html = await (await collab.context.request.get(`${url}/login`)).text()
        const token = html.match(/name="ol-csrfToken" content="([^"]+)"/)?.[1]
        const signIn = await collab.context.request.post(`${url}/login`, {
          headers: { 'X-Csrf-Token': token, Accept: 'application/json' },
          data: { email: next[0], password: next[1] },
        })
        check(id, `${variant === 'other-account' ? 'unrelated account' : 'project owner, also a member,'} signs in from another tab`, signIn.status() === 200, `status ${signIn.status()}`)
      }
      collab.state.acceptDialogs = false
      collab.state.dialogs.length = 0
      await goOnline(collab, { waitJoined: false })
      await delay(15_000)
      await shot(collab, `s10b-${variant}`)
      const modal = (await collab.page.locator('.modal.show').allInnerTexts().catch(() => [])).join(' / ').replace(/\s+/g, ' ').slice(0, 200)
      const buttons = await collab.page.getByRole('button', { name: /Download local copy/ }).count()
      record(id, 'editor after reconnecting with the changed session', 'OBSERVED', `modal: ${modal || 'none'}; dialogs ${JSON.stringify(collab.state.dialogs)}; download buttons ${buttons}`)
      check(id, 'no download offered once the server rejects the changed session', buttons === 0)
      const applied = (await serverDoc(mainId)).toString('utf8').includes(marker)
      check(id, 'pending edit was not applied to the server under any account', !applied)
      if (applied) {
        // Ask history who inserted the marker: flush, then diff the whole history of main.tex.
        await api(owner, 'POST', `/project/${projectId}/flush`)
        await delay(2000)
        const updates = await (await api(owner, 'GET', `/project/${projectId}/updates?min_count=50`)).json().catch(() => null)
        const toV = Math.max(...(updates?.updates || []).map(u => u.toV))
        const diff = await (await api(owner, 'GET', `/project/${projectId}/diff?pathname=main.tex&from=0&to=${toV}`)).json().catch(() => null)
        const chunk = (diff?.diff || []).find(c => c.i?.includes(marker))
        const who = (chunk?.meta?.users || []).map(u => (u.email === emailOf.get(OWNER[0]) ? 'owner' : u.email === emailOf.get(COLLAB[0]) ? 'collaborator' : u.email ? 'other' : JSON.stringify(u)))
        record(id, 'account history names for the inserted marker', 'OBSERVED', chunk ? JSON.stringify(who) : `marker not found in the diff to v${toV}`)
      }
      // restore the collaborator session for the next scenario
      collab.state.acceptDialogs = true
      await collab.page.goto(`${url}/login`).catch(() => {})
      if (variant !== 'signed-out') {
        await collab.context.request.post(`${url}/logout`, { headers: { 'X-Csrf-Token': await collab.csrf(), Accept: 'application/json' } })
      }
      collab.state.acceptDialogs = false
      await login(collab)
      await openProject(collab, projectUrl)
      check(id, 'after signing back in the discarded edit is absent from the editor and the server', !((await cmText(collab)) || '').includes(marker) && !(await serverDoc(mainId)).toString('utf8').includes(marker))
    })
  }

  // ---------------------------------------------- S8 revoked through the members route
  await scenario('S8-revoked', async () => {
    const id = 'S8-revoked'
    await goOffline(collab)
    await insertTop(collab, '% R51-S8-REVOKED-PENDING\n')
    check(id, 'download offered while offline before revocation is known', await copyButton(collab, 'main.tex').waitFor({ timeout: 10_000 }).then(() => true).catch(() => false))
    const del = await api(owner, 'DELETE', `/project/${projectId}/users/${collabId}`)
    check(id, 'owner removes the collaborator through the members route', del.status() === 204, `status ${del.status()}`)
    collab.state.acceptDialogs = false
    collab.state.dialogs.length = 0
    await goOnline(collab, { waitJoined: false })
    await delay(15_000)
    await shot(collab, 's8-after-revoke')
    const server = (await serverDoc(mainId)).toString('utf8')
    check(id, 'revoked collaborator edit was not applied to the server', !server.includes('R51-S8'))
    const buttons = await collab.page.getByRole('button', { name: /Download local copy/ }).count()
    const bodyText = (await collab.page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ')
    const rmModal = (await collab.page.locator('.modal.show').allInnerTexts().catch(() => [])).join(' / ').replace(/\s+/g, ' ').slice(0, 300)
    record(id, 'modal shown after reconnecting once removed', 'OBSERVED', rmModal || 'none')
    record(id, 'collaborator UI after reconnecting once removed', 'OBSERVED', `url ${collab.page.url().replace(url, '')}; download buttons ${buttons}; dialogs ${JSON.stringify(collab.state.dialogs)}; text: ${bodyText.slice(0, 160)}`)
    check(id, 'no download offered after revocation is applied', buttons === 0)
    const page = await collab.context.request.get(projectUrl, { maxRedirects: 0 })
    check(id, 'removed collaborator can no longer open the project', page.status() !== 200 || !(await page.text()).includes('ol-project_id'), `status ${page.status()}`)
  })

  // ---------------------------------------------- S10 different account on the same browser profile
  await scenario('S10-different-account', async () => {
    const id = 'S10-different-account'
    collab.state.acceptDialogs = true
    await collab.page.goto(`${url}/project`)
    const out1 = await api(collab, 'POST', '/logout')
    record(id, 'collaborator signs out', 'OBSERVED', `status ${out1.status()}`)
    collab.state.acceptDialogs = false
    await login(collab, OTHER)
    const create = await api(collab, 'POST', '/project/new', { projectName: 'Synthetic other account', template: 'blank' })
    const otherProject = (await create.json()).project_id
    await openProject(collab, `${url}/project/${otherProject}`)
    await goOffline(collab)
    await delay(17_000)
    check(id, 'other account on the same browser sees no unsaved warning or download', (await collab.page.getByRole('button', { name: /Download local copy/ }).count()) === 0 && (await collab.page.getByText(/waiting to sync/).count()) === 0)
    const scan = await storageScan(collab, ['R51-S1', 'R51-S2', 'R51-S4', 'R51-S5', 'R51-S6', 'R51-S7', 'R51-S8', 'R51-S9'])
    check(id, 'no earlier account text in browser storage', scan.hits.length === 0 && scan.cacheHits === 0, JSON.stringify(scan))
    await goOnline(collab, { waitJoined: false })
    const foreign = await collab.context.request.get(projectUrl, { maxRedirects: 0 })
    check(id, 'other account cannot open the first project', foreign.status() !== 200 || !(await foreign.text()).includes('ol-project_id'), `status ${foreign.status()}`)
    if (remote) {
      await api(collab, 'POST', `/project/${otherProject}/trash`)
      const removed = await api(collab, 'DELETE', `/project/${otherProject}`)
      record(id, 'clean-up: the other account\'s project deleted', 'OBSERVED', `status ${removed.status()}`)
    }
  })
} catch (error) {
  record('fatal', 'run aborted', 'FAIL', String(error?.stack || error).split('\n').slice(0, 5).join(' | '))
} finally {
  if (remote && owner && projectId) {
    await owner.page.goto(`${url}/project`).catch(() => {})
    await api(owner, 'POST', `/project/${projectId}/trash`).catch(() => null)
    const removed = await api(owner, 'DELETE', `/project/${projectId}`).catch(() => null)
    record('cleanup', 'test project deleted', removed?.status() === 204 || removed?.status() === 200 ? 'PASS' : 'FAIL', `status ${removed?.status()}`)
  }
  await writeFile(`${out}/results.json`, JSON.stringify(results, null, 2))
  for (const a of [owner, collab]) await a?.context.close().catch(() => {})
  await browser.close()
  const fails = results.filter(r => r.result === 'FAIL').length
  console.log(`SUMMARY pass=${results.filter(r => r.result === 'PASS').length} fail=${fails} observed=${results.filter(r => r.result === 'OBSERVED').length}`)
  process.exitCode = fails ? 1 : 0
}
