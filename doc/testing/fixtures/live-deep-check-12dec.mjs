// Deep check of the live site after a deployment (#149), with the #109 and
// #112 regressions. Two signed-in Chromium sessions (owner, collaborator) go
// through the timed smoke steps in the browser, as a student would:
//   sign in, create a project, edit, compile and see the PDF, upload a small
//   file, download the source ZIP, open History, share with the second account
//   (which opens the project and sees a live edit), delete the project.
// Then both stay idle and edit again (#109), and the #112 session check
// (fixtures/live-sessions-112.mjs) runs on the third and fourth accounts.
//
//   node live-deep-check-12dec.mjs <accounts-file> [evidence-dir] [prefix]
//
// The accounts file holds one account per line: "login password". Lines
// ending in ":" or starting with # are skipped. Logins, emails, names and
// passwords are never printed or written: they are masked in the record, and
// screenshots are taken with the elements that show them painted over.
//
//   LATEX_URL            site (default https://latex.iitmandi.ac.in)
//   LATEX_PROXY          HTTP proxy for Chromium (default $HTTPS_PROXY)
//   LATEX_IDLE           idle seconds for the #109 check (default 90)
//   LATEX_EXPECT_COMMIT  commit the site should report (default f9143f0)
// Every project is named zz-check-<UTC time> and deleted at the end. Exit code
// 1 when a check fails.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { readFile, writeFile, mkdir, mkdtemp, open, rm } from 'node:fs/promises'
import os from 'node:os'
import { createRequire } from 'node:module'
import path from 'node:path'
import zlib from 'node:zlib'

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright')
const [accountsFile, outDir = path.resolve(import.meta.dirname, '../evidence'), prefix = 'live-deep-check-12dec'] = process.argv.slice(2)
assert.ok(accountsFile, 'usage: live-deep-check-12dec.mjs <accounts-file> [evidence-dir] [prefix]')
const base = (process.env.LATEX_URL || 'https://latex.iitmandi.ac.in').replace(/\/$/, '')
const host = new URL(base).host
const proxy = process.env.LATEX_PROXY || process.env.HTTPS_PROXY
const idleSeconds = Number(process.env.LATEX_IDLE || 90)
const expectCommit = process.env.LATEX_EXPECT_COMMIT || 'f9143f0'
await mkdir(outDir, { recursive: true })

const accounts = (await readFile(accountsFile, 'utf8'))
  .split('\n').map(l => l.trim())
  .filter(l => l && !l.startsWith('#') && !l.endsWith(':'))
  .map(l => l.split(/\s+/)).filter(t => t.length <= 2)
  .map(t => [t[0], t[1] ?? t[0]])
assert.ok(accounts.length >= 2, 'at least two accounts')

// --- masking ---------------------------------------------------------------
const secrets = new Set(accounts.flat())
const addSecret = s => { if (s && String(s).trim().length >= 3) secrets.add(String(s).trim()) }
function mask(text) {
  let s = String(text ?? '')
  for (const x of [...secrets].sort((a, b) => b.length - a.length)) s = s.split(x).join('***')
  return s
    .replace(/[\w.+*-]+@[\w-]+(\.[\w-]+)+/g, '***@***')
    .replace(/\/user\/[0-9a-f]{24}/g, '/user/…')
    .replace(/editorId=[\w-]+/g, 'editorId=…')
}

// --- record ----------------------------------------------------------------
const started = new Date()
const stamp = started.toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-')
const projectName = `zz-check-${stamp}`
const rows = []
const timings = []
const created = []
function record(section, step, result, pass, extra = {}) {
  const row = { section, step, result: mask(result), pass: pass === undefined ? null : !!pass, at: new Date().toISOString(), ...extra }
  rows.push(row)
  console.log(`${row.pass === null ? 'info' : row.pass ? 'ok  ' : 'FAIL'} [${section}] ${step}: ${row.result}`)
  return row.pass
}
async function timed(step, fn) {
  const t0 = Date.now()
  const at = new Date().toISOString()
  try {
    const detail = await fn()
    const ms = Date.now() - t0
    timings.push({ step, at, ms, pass: true, detail: mask(detail) })
    record('smoke', step, `${(ms / 1000).toFixed(1)} s; ${detail}`, true, { ms })
    return true
  } catch (error) {
    const ms = Date.now() - t0
    const detail = String(error?.message || error).split('\n')[0].slice(0, 300)
    timings.push({ step, at, ms, pass: false, detail: mask(detail) })
    record('smoke', step, `failed after ${(ms / 1000).toFixed(1)} s: ${detail}`, false, { ms })
    return false
  }
}
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))

// --- browser and actors ----------------------------------------------------
const browser = await chromium.launch({ ...(proxy ? { proxy: { server: proxy } } : {}), args: ['--disable-features=DnsOverHttps'] })

async function actor(label, account) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  page.setDefaultTimeout(90_000)
  const a = { label, account, context, page, sockets: [], console: [], badResponses: [], suspicious: [], loginNavigations: 0, polling: 0, sent: new Map(), acked: new Set() }
  page.on('console', m => { if (m.type() === 'error') a.console.push({ at: Date.now(), page: new URL(page.url()).pathname.replace(/[0-9a-f]{24}/g, '…'), text: mask(`${m.text()} @ ${m.location()?.url || ''}`).slice(0, 300) }) })
  page.on('pageerror', e => a.console.push({ at: Date.now(), page: new URL(page.url()).pathname.replace(/[0-9a-f]{24}/g, '…'), text: mask(`pageerror ${e.message}`).slice(0, 300) }))
  page.on('websocket', ws => {
    const s = { url: ws.url().replace(/[0-9a-zA-Z_-]{12,}/g, '…'), opened: Date.now(), closedAt: null, received: 0, heartbeats: 0 }
    a.sockets.push(s)
    ws.on('framesent', f => {
      const m = typeof f.payload === 'string' && f.payload.match(/^5:(\d+)\+::\{"name":"applyOtUpdate"/)
      if (m) a.sent.set(m[1], Date.now())
    })
    ws.on('framereceived', f => {
      s.received++
      if (typeof f.payload !== 'string') return
      if (f.payload.startsWith('2::')) s.heartbeats++
      const m = f.payload.match(/^6:::(\d+)/)
      if (m) a.acked.add(m[1])
    })
    ws.on('close', () => (s.closedAt = Date.now()))
  })
  page.on('response', r => {
    let u
    try { u = new URL(r.url()) } catch { return }
    if (u.pathname.startsWith('/socket.io/1/xhr-polling')) a.polling++
    if (u.host !== host) return
    const status = r.status()
    const server = r.headers()['server'] || ''
    if (status >= 500 || (status === 403 && /apache/i.test(server))) a.badResponses.push({ at: Date.now(), status, server, path: mask(u.pathname.replace(/[0-9a-f]{24}/g, '…')) })
    const location = r.headers()['location']
    if (status === 401 || status === 407 || r.headers()['www-authenticate']) a.suspicious.push(`${status} ${u.pathname}`)
    if (status >= 300 && status < 400 && location && new URL(location, base).host !== host) a.suspicious.push(`${status} ${u.pathname} → another host`)
  })
  page.on('framenavigated', f => { if (f === page.mainFrame() && new URL(f.url()).pathname === '/login') a.loginNavigations++ })
  return a
}

async function call(a, method, urlPath, body) {
  return a.page.evaluate(async ({ method, urlPath, body }) => {
    const csrf = document.querySelector('meta[name="ol-csrfToken"]')?.getAttribute('content')
    const exposed = JSON.parse(document.querySelector('meta[name="ol-ExposedSettings"]')?.getAttribute('content') || '{}')
    let target = urlPath
    let sent = method
    if (exposed.methodOverride && (method === 'PUT' || method === 'DELETE')) {
      target += `${urlPath.includes('?') ? '&' : '?'}_method=${method}`
      sent = 'POST'
    }
    const response = await fetch(target, { method: sent, headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-Csrf-Token': csrf }, body: body === undefined ? undefined : JSON.stringify(body) })
    const text = await response.text()
    let json = null
    try { json = JSON.parse(text) } catch {}
    return { status: response.status, json, headers: Object.fromEntries(response.headers) }
  }, { method, urlPath, body })
}

async function signIn(a) {
  await a.page.goto(`${base}/login`, { timeout: 90_000 })
  await a.page.locator('#email').waitFor()
  await a.page.fill('#email', a.account[0])
  await a.page.fill('#password', a.account[1])
  await Promise.all([a.page.waitForURL(u => !/\/login/.test(u.pathname)), a.page.click('button[type=submit]')])
  await a.page.locator('.new-project-button').first().waitFor()
  a.loginNavigations = 0
  a.email = await a.page.locator('meta[name="ol-usersEmail"]').getAttribute('content')
  addSecret(a.email)
  addSecret(a.email?.split('@')[0])
  const info = await call(a, 'GET', '/user/personal_info')
  addSecret(info.json?.first_name)
  addSecret(info.json?.last_name)
  addSecret([info.json?.first_name, info.json?.last_name].filter(Boolean).join(' '))
}

// --- screenshots: masked, then halved ---------------------------------------
async function shot(a, name) {
  const page = a.page
  const masks = ['.online-users', '.online-user', '.history-version-metadata-users', '.ds-nav-page-switcher-item.dropdown-toggle', '.project-member', '.toolbar-header .toolbar-right .online-users'].map(s => page.locator(s))
  for (const s of secrets) masks.push(page.getByText(s))
  masks.push(page.locator('.cm-line', { hasText: '\\author' }))
  const pdfText = await page.evaluate(() => [...document.querySelectorAll('.textLayer')].map(t => t.textContent).join(' ')).catch(() => '')
  if ([...secrets].some(s => pdfText.toLowerCase().includes(s.toLowerCase()))) masks.push(page.locator('.pdf-viewer'))
  const png = await page.screenshot({ mask: masks, maskColor: '#9e9e9e' })
  const half = await browser.newPage()
  const b64 = await half.evaluate(async src => {
    const img = new Image()
    img.src = src
    await img.decode()
    const c = document.createElement('canvas')
    c.width = Math.round(img.width / 2)
    c.height = Math.round(img.height / 2)
    const g = c.getContext('2d')
    g.imageSmoothingQuality = 'high'
    g.drawImage(img, 0, 0, c.width, c.height)
    return c.toDataURL('image/png').split(',')[1]
  }, `data:image/png;base64,${png.toString('base64')}`)
  await half.close()
  const file = path.join(outDir, `${prefix}-${name}.png`)
  await writeFile(file, Buffer.from(b64, 'base64'))
  return path.basename(file)
}

// --- small helpers ----------------------------------------------------------
const editorReady = a => a.page.locator('.cm-content[contenteditable="true"]').first().waitFor({ timeout: 90_000 })
const editorText = a => a.page.evaluate(() => [...document.querySelectorAll('.cm-content .cm-line')].map(l => l.textContent).join('\n'))
async function waitSaved(a, since, timeout = 30_000) {
  const t0 = Date.now()
  while (Date.now() - t0 < timeout) {
    const ids = [...a.sent].filter(([, t]) => t >= since).map(([id]) => id)
    if (ids.length && ids.every(id => a.acked.has(id))) {
      await delay(700)
      const again = [...a.sent].filter(([, t]) => t >= since).map(([id]) => id)
      if (again.every(id => a.acked.has(id))) return again.length
    }
    await delay(100)
  }
  throw new Error('the server did not acknowledge the edit')
}
async function typeLineAfter(a, lineText, text) {
  await a.page.locator('.cm-line', { hasText: lineText }).first().click()
  await a.page.keyboard.press('End')
  await a.page.keyboard.press('Enter')
  await a.page.keyboard.type(text)
}
async function seen(a, marker, timeout = 30_000) {
  const t0 = Date.now()
  await a.page.waitForFunction(m => document.querySelector('.cm-content')?.textContent.includes(m), marker, { timeout })
  return Date.now() - t0
}
const liveSockets = a => a.sockets.filter(s => !s.closedAt && /\/socket\.io\/1\/websocket\//.test(s.url))

// a 120×60 gradient PNG, made here so the upload is the same every run
function smallPng() {
  const w = 120, h = 60
  const raw = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0
    for (let x = 0; x < w; x++) {
      const o = y * (w * 3 + 1) + 1 + x * 3
      raw[o] = 40 + x; raw[o + 1] = 90 + y * 2; raw[o + 2] = 160
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
    const td = Buffer.concat([Buffer.from(type), data])
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0)
    return Buffer.concat([len, td, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

// ZIP reader: names, and the text of one entry
function zipRead(buf, want) {
  let eocd = buf.length - 22
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--
  assert.ok(eocd >= 0, 'not a ZIP')
  const count = buf.readUInt16LE(eocd + 10)
  let p = buf.readUInt32LE(eocd + 16)
  const names = []
  let text = null
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10)
    const csize = buf.readUInt32LE(p + 20)
    const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32)
    const local = buf.readUInt32LE(p + 42)
    const name = buf.subarray(p + 46, p + 46 + nlen).toString('utf8')
    names.push(name)
    if (name === want) {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
      const data = buf.subarray(start, start + csize)
      text = (method === 8 ? zlib.inflateRawSync(data) : data).toString('utf8')
    }
    p += 46 + nlen + elen + clen
  }
  return { names, text }
}

// --- run --------------------------------------------------------------------
const facts = { base, projectName, startedAt: started.toISOString(), idleSeconds, expectCommit }
const shots = []
let owner, collab, projectId
const markerOwner = `Smoke check owner edit ${stamp}`
const markerLive = `Smoke check live edit ${stamp}`
const markerBack = `Smoke check collaborator edit ${stamp}`

try {
  // Release: what the site says it runs (logged out, then signed in)
  owner = await actor('owner', accounts[0])
  collab = await actor('collaborator', accounts[1])
  {
    const r = await owner.page.goto(`${base}/report-problem`)
    const html = await owner.page.content()
    const version = html.match(/<code>([0-9a-f]{7,40})<\/code>/)?.[1] || null
    const mail = decodeURIComponent(html.match(/href="mailto:([^"?]+)/)?.[1] || '')
    facts.reportedVersion = version
    facts.server = r.headers()['server']
    facts.supportMailboxDomain = mail ? mail.split('@').pop() : null
    record('release', 'version on the Report a problem page', `${r.status()}, version ${version}`, version && (version.startsWith(expectCommit) || expectCommit.startsWith(version)))
    record('support', 'Report a problem mailbox', facts.supportMailboxDomain ? `mailbox at ${facts.supportMailboxDomain}` : 'no mailbox', facts.supportMailboxDomain && !/\.(test|example|invalid|localhost|local)$/.test(facts.supportMailboxDomain))
  }

  // 1. Sign in
  await timed('sign in', async () => {
    const t0 = Date.now()
    await signIn(owner)
    return `login page and project list loaded (${((Date.now() - t0) / 1000).toFixed(1)} s for the owner)`
  })
  await signIn(collab)
  record('smoke', 'second account signs in', 'yes', !!collab.email && collab.email !== owner.email)
  {
    const head = await owner.page.evaluate(async () => {
      const r = await fetch('/source', { method: 'HEAD' })
      return { status: r.status, revision: r.headers.get('x-source-revision'), disposition: r.headers.get('content-disposition'), length: r.headers.get('content-length') }
    })
    facts.sourceArchive = head
    record('release', 'source archive revision (HEAD /source, signed in)', `${head.status}, X-Source-Revision ${head.revision}, ${head.disposition}, ${Math.round(Number(head.length) / 1048576)} MiB`, head.status === 200 && !!head.revision?.startsWith(expectCommit))
    facts.assets = await owner.page.evaluate(() => [...document.querySelectorAll('script[src^="/js/"], link[href^="/stylesheets/"]')].map(e => e.getAttribute('src') || e.getAttribute('href')).filter((v, i, all) => all.indexOf(v) === i).slice(0, 6))
    facts.ownerAdminPage = await owner.page.evaluate(async () => (await fetch('/admin', { redirect: 'manual' })).status)
  }

  // 2. Create a project, from the New project menu
  let firstCompile
  await timed('create a project (editor open)', async () => {
    await owner.page.locator('.new-project-button').first().click()
    await owner.page.getByRole('menuitem', { name: 'Blank project' }).first().click()
    await owner.page.locator('.modal.show input#project-name').fill(projectName)
    firstCompile = owner.page.waitForResponse(r => /\/project\/[0-9a-f]{24}\/compile/.test(r.url()) && r.request().method() === 'POST', { timeout: 120_000 }).catch(() => null)
    await Promise.all([owner.page.waitForURL(/\/project\/[0-9a-f]{24}/), owner.page.locator('.modal.show').getByRole('button', { name: 'Create' }).click()])
    projectId = owner.page.url().match(/\/project\/([0-9a-f]{24})/)[1]
    created.push(projectId)
    await editorReady(owner)
    return 'blank project made from the New project menu, editor ready'
  })
  assert.ok(projectId, 'no project')
  const projectPath = `/project/${projectId}`
  const fc = await firstCompile
  if (fc) record('smoke', 'automatic first compile on opening', `${fc.status()}, ${(await fc.json().catch(() => ({}))).status}`, fc.status() === 200)

  // 3. Edit: replace the author line (it holds the account name) and add a line
  await timed('edit (saved on the server)', async () => {
    const since = Date.now()
    await owner.page.locator('.cm-line', { hasText: '\\author' }).first().click()
    await owner.page.keyboard.press('Home')
    await owner.page.keyboard.press('Shift+End')
    await owner.page.keyboard.insertText('\\author{Smoke check}')
    await typeLineAfter(owner, '\\section{Introduction}', markerOwner)
    const n = await waitSaved(owner, since)
    return `author line replaced and a line typed; ${n} updates acknowledged by the server`
  })

  // 4. Compile and see the PDF
  let pdfUrl
  await timed('compile and see the PDF', async () => {
    const compiled = owner.page.waitForResponse(r => /\/project\/[0-9a-f]{24}\/compile/.test(r.url()) && r.request().method() === 'POST', { timeout: 120_000 })
    await owner.page.getByRole('button', { name: 'Recompile' }).first().click()
    const response = await compiled
    const body = await response.json()
    if (body.status !== 'success') throw new Error(`compile answered ${response.status()} with status ${body.status}`)
    const pdf = body.outputFiles.find(f => f.path === 'output.pdf')
    pdfUrl = pdf.url
    await owner.page.waitForResponse(r => r.url().includes(`/build/${pdf.build}/output/output.pdf`), { timeout: 60_000 }).catch(() => null)
    await owner.page.waitForFunction(m => [...document.querySelectorAll('.pdf-viewer .textLayer')].some(t => t.textContent.replace(/\s+/g, ' ').includes(m)), markerOwner, { timeout: 60_000 })
    return `compile ${response.status()} "success"; the PDF page shows the edited line`
  })
  if (pdfUrl) {
    const dl = await owner.page.evaluate(async u => {
      const t0 = performance.now()
      const r = await fetch(u)
      const b = new Uint8Array(await r.arrayBuffer())
      return { status: r.status, bytes: b.length, magic: String.fromCharCode(...b.subarray(0, 5)), ms: Math.round(performance.now() - t0) }
    }, pdfUrl)
    record('smoke', 'PDF download', `${dl.status}, ${dl.magic}, ${Math.round(dl.bytes / 1024)} KB in ${(dl.ms / 1000).toFixed(1)} s`, dl.status === 200 && dl.magic === '%PDF-', { ms: dl.ms })
    timings.push({ step: 'PDF download', at: new Date().toISOString(), ms: dl.ms, pass: dl.status === 200 && dl.magic === '%PDF-', detail: `${Math.round(dl.bytes / 1024)} KB` })
  }
  await delay(1500)
  shots.push(await shot(owner, 'editor-pdf'))

  // 5. Upload a small file through the file tree's Upload dialog
  const png = smallPng()
  await timed('upload a small file', async () => {
    await owner.page.getByRole('button', { name: 'Upload' }).first().click()
    const input = owner.page.locator('.modal.show input.uppy-Dashboard-input[type=file]:not([webkitdirectory])').first()
    await input.waitFor({ state: 'attached', timeout: 30_000 })
    const uploaded = owner.page.waitForResponse(r => /\/project\/[0-9a-f]{24}\/upload/.test(r.url()) && r.request().method() === 'POST', { timeout: 60_000 })
    await input.setInputFiles({ name: 'zz-check-figure.png', mimeType: 'image/png', buffer: png })
    const r = await uploaded
    if (r.status() !== 200) throw new Error(`upload answered ${r.status()} (${r.headers()['server'] || 'no server header'})`)
    await owner.page.locator('.file-tree', { hasText: 'zz-check-figure.png' }).first().waitFor({ timeout: 30_000 })
    await owner.page.locator('.modal.show').waitFor({ state: 'detached', timeout: 10_000 }).catch(() => owner.page.keyboard.press('Escape'))
    return `${png.length}-byte PNG, upload answered 200, file listed in the file tree`
  })

  // 6. Download the source ZIP
  await timed('download the source ZIP', async () => {
    await delay(1000)
    const d = await owner.page.evaluate(async p => {
      const t0 = performance.now()
      const r = await fetch(`/Project/${p}/download/zip`)
      const bytes = new Uint8Array(await r.arrayBuffer())
      let bin = ''
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
      return { status: r.status, server: r.headers.get('server'), ms: Math.round(performance.now() - t0), b64: btoa(bin) }
    }, projectId)
    if (d.status !== 200) throw new Error(`ZIP answered ${d.status}`)
    const buf = Buffer.from(d.b64, 'base64')
    const { names, text } = zipRead(buf, 'main.tex')
    const ok = names.includes('main.tex') && names.includes('zz-check-figure.png') && text?.includes(markerOwner)
    if (!ok) throw new Error(`ZIP holds ${names.join(', ')}; edit ${text?.includes(markerOwner) ? 'present' : 'missing'}`)
    return `200 from ${d.server}, ${Math.round(buf.length / 1024)} KB, ${names.length} files (${names.join(', ')}); main.tex has the edit`
  })

  // 7. Open History
  await timed('open history', async () => {
    await owner.page.getByRole('button', { name: 'History' }).first().click()
    await owner.page.locator('.history-version-details').first().waitFor({ timeout: 60_000 })
    await owner.page.waitForFunction(() => document.querySelector('.history-version-list-container')?.textContent.includes('zz-check-figure.png'), null, { timeout: 30_000 }).catch(() => null)
    const versions = await owner.page.locator('.history-version-details').count()
    const listText = await owner.page.locator('.history-version-list-container').innerText()
    return `${versions} version entries; the upload is ${listText.includes('zz-check-figure.png') ? '' : 'not yet '}listed`
  })
  shots.push(await shot(owner, 'history'))
  await owner.page.locator('.back-to-editor-btn').first().click().catch(() => {})
  await editorReady(owner)

  // 8. Share with the second account, which opens the project and sees a live edit
  await timed('share; the second account opens the project and sees a live edit', async () => {
    const sub = []
    let t = Date.now()
    await owner.page.getByRole('button', { name: 'Share' }).first().click()
    const emailInput = owner.page.locator('.modal.show [data-testid=collaborator-email-input]')
    await emailInput.fill(collab.email)
    await emailInput.press('Enter').catch(() => {})
    const invited = owner.page.waitForResponse(r => r.url().endsWith(`${projectPath}/invite`) && r.request().method() === 'POST', { timeout: 30_000 })
    await owner.page.locator('.modal.show').getByRole('button', { name: 'Invite', exact: true }).click()
    const inv = await invited
    if (inv.status() !== 200) throw new Error(`invite answered ${inv.status()}`)
    await owner.page.locator('.modal.show').getByRole('button', { name: 'Close', exact: true }).click()
    await owner.page.locator('.modal.show').waitFor({ state: 'detached', timeout: 15_000 })
    sub.push(`invite ${((Date.now() - t) / 1000).toFixed(1)} s`)
    t = Date.now()
    await collab.page.goto(`${base}/project`)
    const join = collab.page.getByRole('button', { name: /Join project/i }).first()
    let how = 'Join project button'
    try {
      await join.waitFor({ timeout: 20_000 })
      await join.click()
      await collab.page.waitForResponse(r => /\/invite\/token\/.+\/accept/.test(r.url()), { timeout: 30_000 })
    } catch {
      how = 'invite accepted through the notifications API (no Join button seen)'
      const notes = await call(collab, 'GET', '/notifications')
      const notice = (notes.json || []).find(n => n.messageOpts?.projectId === projectId && n.messageOpts?.token)
      if (!notice) throw new Error('no invite notification for the second account')
      const accepted = await call(collab, 'POST', `${projectPath}/invite/token/${notice.messageOpts.token}/accept`, {})
      if (accepted.status >= 400) throw new Error(`accept answered ${accepted.status}`)
    }
    sub.push(`accept ${((Date.now() - t) / 1000).toFixed(1)} s (${how})`)
    t = Date.now()
    await collab.page.goto(`${base}${projectPath}`)
    try {
      await editorReady(collab)
    } catch {
      // a student would reload; the failed load is recorded as a failure
      const bad = collab.badResponses.map(b => `${b.status} ${b.server || 'no server header'} ${b.path}`).join(', ')
      record('smoke', 'collaborator editor loads on the first try', `no editor after 90 s (${bad || 'no 5xx seen'}); reloaded once`, false)
      await collab.page.reload()
      await editorReady(collab)
    }
    await collab.page.waitForFunction(m => document.querySelector('.cm-content')?.textContent.includes(m), markerOwner, { timeout: 30_000 })
    sub.push(`collaborator editor open ${((Date.now() - t) / 1000).toFixed(1)} s`)
    await delay(2000)
    await typeLineAfter(owner, markerOwner, markerLive)
    const ms = await seen(collab, markerLive)
    sub.push(`live edit seen by the collaborator ${(ms / 1000).toFixed(1)} s after typing`)
    return sub.join('; ')
  })
  shots.push(await shot(collab, 'collaborator-live-edit'))

  // #109: transport, edits both ways, idle, edits again, login loop signs
  if (collab.page.url().includes(projectPath)) {
    for (const a of [owner, collab]) {
      const live = liveSockets(a)
      record('#109', `${a.label}: real-time transport`, `${live.length} WebSocket open (${live.map(s => s.url).join(', ')}), ${a.polling} long-polling responses`, live.length === 1 && a.polling === 0)
    }
    await typeLineAfter(collab, markerLive, markerBack)
    record('#109', 'collaborator edit reaches the owner', `${((await seen(owner, markerBack)) / 1000).toFixed(1)} s`, true)
    const before = { owner: liveSockets(owner)[0]?.opened, collab: liveSockets(collab)[0]?.opened }
    console.log(`idle for ${idleSeconds} s`)
    await delay(idleSeconds * 1000)
    for (const a of [owner, collab]) {
      const s = a.sockets.find(x => x.opened === before[a === owner ? 'owner' : 'collab'])
      const trouble = ((await a.page.locator('body').innerText().catch(() => '')).match(/Lost connection|Reconnecting|Connection lost|Session expired|try again later/i) || [null])[0]
      record('#109', `${a.label}: socket after ${idleSeconds} s idle`, `${s && !s.closedAt ? 'still open' : 'closed'}, ${s?.heartbeats ?? 0} heartbeats, message on screen: ${trouble || 'none'}`, !!s && !s.closedAt && !trouble)
    }
    const m3 = `Smoke check owner after idle ${stamp}`
    await typeLineAfter(owner, markerBack, m3)
    record('#109', 'owner edit after idle reaches the collaborator', `${((await seen(collab, m3)) / 1000).toFixed(1)} s`, true)
    const m4 = `Smoke check collaborator after idle ${stamp}`
    await typeLineAfter(collab, m3, m4)
    record('#109', 'collaborator edit after idle reaches the owner', `${((await seen(owner, m4)) / 1000).toFixed(1)} s`, true)
    await delay(1500)
    const [t1, t2] = [await editorText(owner), await editorText(collab)]
    record('#109', 'both editors hold the same text', t1 === t2 ? 'identical' : 'different', t1 === t2)
  }
} catch (error) {
  record('run', 'aborted', String(error?.message || error).split('\n')[0].slice(0, 300), false)
  for (const a of [owner, collab]) if (a) shots.push(await shot(a, `error-${a.label}`).catch(() => null))
} finally {
  // 9. Delete the project, from the project list (Trash, then Delete in the Trash)
  if (owner && projectId) {
    const ok = await timed('delete the project', async () => {
      await owner.page.goto(`${base}/project`)
      const row = owner.page.locator('tr', { hasText: projectName }).first()
      await row.waitFor({ timeout: 30_000 })
      await row.getByRole('button', { name: 'Trash' }).click()
      await owner.page.locator('.modal.show').getByRole('button', { name: 'Confirm' }).click()
      await owner.page.locator('.modal.show').waitFor({ state: 'detached', timeout: 30_000 })
      await row.waitFor({ state: 'detached', timeout: 30_000 })
      await owner.page.locator('.ds-nav-page-switcher-item, .sidebar-filter-button', { hasText: /^Trash/ }).first().click()
      const trashed = owner.page.locator('tr', { hasText: projectName }).first()
      await trashed.waitFor({ timeout: 30_000 })
      await trashed.getByRole('button', { name: 'Delete' }).click()
      await owner.page.locator('.modal.show').getByRole('button', { name: 'Confirm' }).click()
      await owner.page.locator('.modal.show').waitFor({ state: 'detached', timeout: 30_000 })
      await trashed.waitFor({ state: 'detached', timeout: 30_000 })
      return 'trashed and deleted from the project list'
    })
    if (!ok) {
      await owner.page.goto(`${base}/project`).catch(() => {})
      await call(owner, 'POST', `/project/${projectId}/trash`, {}).catch(() => null)
      const removed = await call(owner, 'DELETE', `/project/${projectId}`).catch(() => null)
      record('cleanup', 'project deleted through the API instead', `${removed?.status}`, removed && removed.status < 300)
    }
  }
  // Every zz-check project gone, for both accounts (trashed ones included)
  for (const a of [owner, collab]) {
    if (!a?.email) continue
    await a.page.goto(`${base}/project`).catch(() => {})
    const list = await call(a, 'POST', '/api/project', { filters: {}, page: { size: 1000 }, sort: { by: 'lastUpdated', order: 'desc' } }).catch(() => null)
    const left = (list?.json?.projects || []).filter(p => /^zz-check-/.test(p.name))
    record('cleanup', `${a.label}: zz-check projects left`, `${list?.status}, ${left.length}${left.length ? ': ' + left.map(p => p.name + (p.trashed ? ' (trashed)' : '')).join(', ') : ''}`, list?.status === 200 && left.length === 0)
    if (a === owner && projectId) {
      const status = await a.page.evaluate(async p => (await fetch(`/project/${p}`, { redirect: 'manual' })).status, projectId)
      record('cleanup', 'the deleted project no longer opens', `${status}`, status === 404 || status === 403)
    }
  }

  // Editor console errors and proxy answers, per account
  for (const a of [owner, collab]) {
    if (!a) continue
    const editorErrors = a.console.filter(e => e.page.startsWith('/project/'))
    const known = editorErrors.filter(e => /403/.test(e.text) && /output\.log/.test(e.text))
    const other = editorErrors.filter(e => !known.includes(e))
    record('editor', `${a.label}: console errors in the editor`, `${editorErrors.length} (${known.length} the known proxy refusal of output.log)${other.length ? '; other: ' + other.map(e => e.text).join(' | ') : ''}`, other.length === 0)
    const offEditor = a.console.filter(e => !e.page.startsWith('/project/'))
    if (offEditor.length) record('editor', `${a.label}: console errors on other pages`, offEditor.map(e => `${e.page}: ${e.text}`).join(' | '))
    record('#109', `${a.label}: signs of a proxy login loop`, `${a.suspicious.length} suspicious responses, ${a.loginNavigations} returns to /login`, a.suspicious.length === 0 && a.loginNavigations === 0)
    if (a.badResponses.length) record('proxy', `${a.label}: 5xx or proxy 403 answers`, a.badResponses.map(b => `${b.status} ${b.server || 'no server header'} ${b.path}`).join(' | '))
  }
  await browser.close()

  // #112: the session check, run as it is, on two other accounts
  const pair = accounts.length >= 4 ? [accounts[2], accounts[3]] : [accounts[0], accounts[1]]
  // The accounts reach the child through a named pipe, so they are never
  // written to a file or put on a command line. Its rows go into the record.
  const fifoDir = await mkdtemp(path.join(os.tmpdir(), 'deep-check-'))
  const sessionOut = path.join(fifoDir, 'sessions-112')
  const fifo = path.join(fifoDir, 'accounts')
  execFileSync('mkfifo', ['-m', '600', fifo])
  const sessions = await new Promise(resolve => {
    const child = spawn(process.execPath, [path.resolve(import.meta.dirname, 'live-sessions-112.mjs')], {
      env: { ...process.env, NODE_USE_ENV_PROXY: '1', LATEX_URL: base, LATEX_ACCOUNTS: fifo, LATEX_OUT: sessionOut },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    child.stdout.on('data', d => (output += d))
    child.stderr.on('data', d => (output += d))
    open(fifo, 'w').then(async fh => {
      await fh.write(pair.map(p => p.join(' ')).join('\n') + '\n')
      await fh.close()
    })
    child.on('close', code => resolve({ code, output: mask(output) }))
  })
  let sessionRows = []
  try { sessionRows = JSON.parse(await readFile(path.join(sessionOut, 'results.json'), 'utf8')).rows } catch {}
  await rm(fifoDir, { recursive: true, force: true })
  facts.sessions112 = { exitCode: sessions.code, rows: sessionRows }
  record('#112', 'session boundary check (live-sessions-112.mjs, accounts 3 and 4)', `${sessionRows.filter(r => r.pass === true).length} rows passed, ${sessionRows.filter(r => r.pass === false).length} failed, exit ${sessions.code}`, sessions.code === 0 && sessionRows.length > 0)
  if (sessions.code !== 0) console.log(sessions.output.split('\n').slice(-15).join('\n'))

  facts.finishedAt = new Date().toISOString()
  const result = { ...facts, projectsCreated: created.length, timings, screenshots: shots.filter(Boolean), rows }
  await writeFile(path.join(outDir, `${prefix}-results.json`), mask(JSON.stringify(result, null, 2)) + '\n')
  const failed = rows.filter(r => r.pass === false).length
  console.log(failed ? `${failed} check(s) failed` : 'every check passed')
  process.exitCode = failed ? 1 : 0
}
