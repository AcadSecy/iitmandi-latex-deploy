// Live collaboration and transfer check for #109, through whatever proxy sits
// in front of the site. Two signed-in Chromium sessions open one throwaway
// project and edit it in turn; both stay idle long enough to outlast a proxy
// idle timeout, then edit again. The project is made by uploading a source
// ZIP from the browser and is downloaded again as a ZIP at the end. Every
// response is watched for signs of a proxy login loop (401, 407, a redirect
// to another host or back to /login). The project is deleted at the end.
//
//   LATEX_URL        site to test (default https://latex.iitmandi.ac.in)
//   LATEX_ACCOUNTS   file with two "login password" lines: owner, collaborator
//   LATEX_ZIP        source ZIP to upload (keep it under the proxy's 12.5 MiB)
//   LATEX_OUT        directory for results.json and screenshots
//   LATEX_IDLE       idle seconds (default 150)
//   LATEX_PROXY      optional HTTP proxy for Chromium, e.g. $HTTPS_PROXY
// The collaborator is invited by email, so that account gets one invite email.
// Passwords are never printed. Exit code 1 when a check fails.
import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright')
const base = (process.env.LATEX_URL || 'https://latex.iitmandi.ac.in').replace(/\/$/, '')
const host = new URL(base).host
const out = process.env.LATEX_OUT
assert.ok(out, 'LATEX_OUT is required')
await mkdir(out, { recursive: true })
const [OWNER, COLLAB] = (await readFile(process.env.LATEX_ACCOUNTS, 'utf8')).trim().split('\n').map(l => l.split(' '))
assert.ok(OWNER && COLLAB, 'two accounts')
const zipPath = process.env.LATEX_ZIP
assert.ok(zipPath, 'LATEX_ZIP is required')
const zipBytes = await readFile(zipPath)
const idleSeconds = Number(process.env.LATEX_IDLE || 150)
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))

const results = []
function record(step, result, pass) {
  const row = { step, result, pass: pass === undefined ? null : !!pass }
  results.push(row)
  console.log(`${row.pass === null ? 'info' : row.pass ? 'ok  ' : 'FAIL'} ${step}: ${result}`)
  return row.pass
}

// minimal ZIP central-directory reader: entry names and sizes
function zipEntries(buf) {
  let eocd = buf.length - 22
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--
  assert.ok(eocd >= 0, 'not a ZIP')
  const count = buf.readUInt16LE(eocd + 10)
  let p = buf.readUInt32LE(eocd + 16)
  const entries = new Map()
  for (let i = 0; i < count; i++) {
    const size = buf.readUInt32LE(p + 24)
    const nlen = buf.readUInt16LE(p + 28)
    const elen = buf.readUInt16LE(p + 30)
    const clen = buf.readUInt16LE(p + 32)
    const name = buf.subarray(p + 46, p + 46 + nlen).toString('utf8')
    if (!name.endsWith('/')) entries.set(name, size)
    p += 46 + nlen + elen + clen
  }
  return entries
}

const browser = await chromium.launch(process.env.LATEX_PROXY ? { proxy: { server: process.env.LATEX_PROXY } } : {})

async function actor(label, account) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  const a = { label, account, context, page, sockets: [], suspicious: [], loginNavigations: 0, polling: 0 }
  page.on('websocket', ws => {
    const s = { url: ws.url().replace(/[0-9a-zA-Z_-]{12,}/g, '…'), opened: Date.now(), closedAt: null, received: 0, sent: 0, heartbeats: 0 }
    a.sockets.push(s)
    ws.on('framereceived', f => {
      s.received++
      if (typeof f.payload === 'string' && f.payload.startsWith('2::')) s.heartbeats++
    })
    ws.on('framesent', () => s.sent++)
    ws.on('close', () => (s.closedAt = Date.now()))
  })
  page.on('response', r => {
    const u = new URL(r.url())
    if (u.pathname.startsWith('/socket.io/1/xhr-polling')) a.polling++
    if (u.host !== host) return
    const status = r.status()
    const location = r.headers()['location']
    if (status === 401 || status === 407 || r.headers()['www-authenticate']) a.suspicious.push(`${status} ${u.pathname}`)
    if (status >= 300 && status < 400 && location) {
      const to = new URL(location, base)
      if (to.host !== host) a.suspicious.push(`${status} ${u.pathname} → another host`)
    }
  })
  page.on('framenavigated', f => {
    if (f === page.mainFrame() && new URL(f.url()).pathname === '/login') a.loginNavigations++
  })
  return a
}

async function signIn(a) {
  await a.page.goto(`${base}/login`, { timeout: 90_000 })
  await a.page.locator('#email').waitFor({ timeout: 90_000 })
  await a.page.fill('#email', a.account[0])
  await a.page.fill('#password', a.account[1])
  await Promise.all([
    a.page.waitForURL(u => !/\/login/.test(u.pathname), { timeout: 90_000 }),
    a.page.click('button[type=submit]'),
  ])
  a.loginNavigations = 0 // the sign-in itself
  a.email = await a.page.locator('meta[name="ol-usersEmail"]').getAttribute('content')
  a.userId = await a.page.locator('meta[name="ol-user_id"]').getAttribute('content')
}

// a request from the signed-in page, as the app's own fetch helper sends it
async function call(a, method, urlPath, body) {
  return a.page.evaluate(
    async ({ method, urlPath, body }) => {
      const csrf = document.querySelector('meta[name="ol-csrfToken"]')?.getAttribute('content')
      const exposed = JSON.parse(document.querySelector('meta[name="ol-ExposedSettings"]')?.getAttribute('content') || '{}')
      let target = urlPath
      let sent = method
      if (exposed.methodOverride && (method === 'PUT' || method === 'DELETE')) {
        target += `${urlPath.includes('?') ? '&' : '?'}_method=${method}`
        sent = 'POST'
      }
      const response = await fetch(target, {
        method: sent,
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-Csrf-Token': csrf },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      const text = await response.text()
      let json = null
      try {
        json = JSON.parse(text)
      } catch {}
      return { status: response.status, json }
    },
    { method, urlPath, body }
  )
}

const editorText = a => a.page.evaluate(() => [...document.querySelectorAll('.cm-content .cm-line')].map(l => l.textContent).join('\n'))
async function typeAtTop(a, text) {
  await a.page.locator('.cm-content').first().click()
  await a.page.keyboard.press('Control+Home')
  await a.page.keyboard.type(text)
  await a.page.keyboard.press('Enter')
}
async function seen(a, marker, timeout = 30_000) {
  const started = Date.now()
  await a.page.waitForFunction(m => document.querySelector('.cm-content')?.textContent.includes(m), marker, { timeout })
  return Date.now() - started
}
const connectionTrouble = async a =>
  ((await a.page.locator('body').innerText().catch(() => '')).match(/Lost connection|Reconnecting|Connection lost|Session expired|Please wait|try again later/i) || [null])[0]
const liveSockets = a => a.sockets.filter(s => !s.closedAt && /\/socket\.io\/1\/websocket\//.test(s.url))

let owner, collab, projectId
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-')
try {
  owner = await actor('owner', OWNER)
  collab = await actor('collaborator', COLLAB)
  await signIn(owner)
  await signIn(collab)
  record('both accounts signed in through the proxy', 'yes', owner.email && collab.email && owner.email !== collab.email)

  // Upload the source ZIP from the browser, as the New project → Upload dialog does
  await owner.page.goto(`${base}/project`)
  const upload = await owner.page.evaluate(
    async ({ b64, name }) => {
      const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0))
      const form = new FormData()
      form.append('name', name)
      form.append('type', 'application/zip')
      form.append('qqfile', new Blob([bytes], { type: 'application/zip' }), name)
      const csrf = document.querySelector('meta[name="ol-csrfToken"]')?.getAttribute('content')
      const started = performance.now()
      const response = await fetch('/project/new/upload', { method: 'POST', body: form, headers: { 'X-Csrf-Token': csrf, Accept: 'application/json' } })
      const text = await response.text()
      return { status: response.status, server: response.headers.get('server'), ms: Math.round(performance.now() - started), text: text.slice(0, 300) }
    },
    { b64: zipBytes.toString('base64'), name: `live-check-109-${stamp}.zip` }
  )
  try {
    projectId = JSON.parse(upload.text).project_id
  } catch {}
  record('upload the source ZIP as a new project', `${upload.status} from ${upload.server}, ${(zipBytes.length / 1048576).toFixed(1)} MiB in ${(upload.ms / 1000).toFixed(1)} s`, upload.status === 200 && !!projectId)
  if (!projectId) throw new Error(`upload refused: ${upload.status} ${upload.text.replace(/\s+/g, ' ').slice(0, 160)}`)
  const projectPath = `/project/${projectId}`

  // Invite the collaborator and accept from their notifications
  const invite = await call(owner, 'POST', `${projectPath}/invite`, { email: collab.email, privileges: 'readAndWrite' })
  assert.ok(invite.json?.invite?._id, `invite failed (${invite.status})`)
  await collab.page.goto(`${base}/project`)
  const notes = await call(collab, 'GET', '/notifications')
  const notice = (notes.json || []).find(n => n.messageOpts?.projectId === projectId && n.messageOpts?.token)
  assert.ok(notice, 'no invite notification')
  const accepted = await call(collab, 'POST', `${projectPath}/invite/token/${notice.messageOpts.token}/accept`, {})
  record('collaborator joins through an invite', `${accepted.status}`, accepted.status < 400)

  // Open the editor in both browsers; the owner's first compile is the long request
  const compile = owner.page.waitForResponse(r => /\/project\/[0-9a-f]{24}\/compile/.test(r.url()) && r.request().method() === 'POST', { timeout: 120_000 }).catch(() => null)
  const openStarted = Date.now()
  await owner.page.goto(`${base}${projectPath}`)
  await owner.page.locator('.cm-content[contenteditable="true"]').first().waitFor({ timeout: 60_000 })
  const compiled = await compile
  let compileResult = 'no compile request seen'
  if (compiled) {
    const body = await compiled.json().catch(() => ({}))
    compileResult = `${compiled.status()}, status "${body.status}", ${((Date.now() - openStarted) / 1000).toFixed(1)} s after opening, ${(body.outputFiles || []).length} output files`
  }
  record('first compile through the proxy', compileResult, compiled && compiled.status() === 200 && /success|failure/.test(compileResult))
  await collab.page.goto(`${base}${projectPath}`)
  await collab.page.locator('.cm-content[contenteditable="true"]').first().waitFor({ timeout: 60_000 })
  await delay(3000)
  for (const a of [owner, collab]) {
    const live = liveSockets(a)
    record(`${a.label}: real-time connection`, `${live.length} WebSocket open (${live.map(s => s.url).join(', ')}), ${a.polling} long-polling responses`, live.length === 1 && a.polling === 0)
  }

  // Edit in turn
  const m1 = `% LIVE109-OWNER-${stamp}`
  await typeAtTop(owner, m1)
  record('owner edit reaches the collaborator', `${await seen(collab, m1)} ms`, true)
  const m2 = `% LIVE109-COLLAB-${stamp}`
  await typeAtTop(collab, m2)
  record('collaborator edit reaches the owner', `${await seen(owner, m2)} ms`, true)

  // Stay idle past the proxy's idle timeout
  const before = { owner: { ...liveSockets(owner)[0] }, collab: { ...liveSockets(collab)[0] } }
  console.log(`idle for ${idleSeconds} s`)
  await delay(idleSeconds * 1000)
  for (const a of [owner, collab]) {
    const s = a.sockets.find(x => /\/socket\.io\/1\/websocket\//.test(x.url) && x.opened === before[a.label === 'owner' ? 'owner' : 'collab'].opened)
    const trouble = await connectionTrouble(a)
    record(
      `${a.label}: socket after ${idleSeconds} s idle`,
      `${s && !s.closedAt ? 'still open' : 'closed'}, ${s.heartbeats} heartbeats during the run, ${liveSockets(a).length} open now, message on screen: ${trouble || 'none'}`,
      s && !s.closedAt && !trouble
    )
  }
  const m3 = `% LIVE109-OWNER-AFTER-IDLE-${stamp}`
  await typeAtTop(owner, m3)
  record('owner edit after the idle period reaches the collaborator', `${await seen(collab, m3)} ms`, true)
  const m4 = `% LIVE109-COLLAB-AFTER-IDLE-${stamp}`
  await typeAtTop(collab, m4)
  record('collaborator edit after the idle period reaches the owner', `${await seen(owner, m4)} ms`, true)
  const [t1, t2] = [await editorText(owner), await editorText(collab)]
  record('both editors hold the same text', t1 === t2 ? 'identical' : 'different', t1 === t2)
  await owner.page.screenshot({ path: path.join(out, 'owner-after-idle.png') })
  await collab.page.screenshot({ path: path.join(out, 'collaborator-after-idle.png') })

  // Download the project as a ZIP and compare it with what was uploaded
  await delay(3000)
  const download = await owner.page.evaluate(async p => {
    const started = performance.now()
    const response = await fetch(`/Project/${p}/download/zip`)
    const bytes = new Uint8Array(await response.arrayBuffer())
    let bin = ''
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return { status: response.status, server: response.headers.get('server'), ms: Math.round(performance.now() - started), b64: btoa(bin) }
  }, projectId)
  const got = Buffer.from(download.b64, 'base64')
  const sent = zipEntries(zipBytes)
  let entries = new Map()
  try {
    entries = zipEntries(got)
  } catch {}
  const missing = [...sent.keys()].filter(n => !entries.has(n))
  const resized = [...sent.keys()].filter(n => entries.has(n) && entries.get(n) !== sent.get(n) && n !== 'main.tex')
  record('download the project as a ZIP', `${download.status} from ${download.server}, ${(got.length / 1048576).toFixed(1)} MiB in ${(download.ms / 1000).toFixed(1)} s, ${entries.size} files`, download.status === 200)
  record('the ZIP holds every uploaded file at its size (main.tex has the four edits)', `missing ${missing.length}, changed ${resized.length}`, missing.length === 0 && resized.length === 0)

  for (const a of [owner, collab]) {
    record(`${a.label}: signs of a proxy login loop`, `${a.suspicious.length} suspicious responses${a.suspicious.length ? ' (' + a.suspicious.slice(0, 5).join('; ') + ')' : ''}, ${a.loginNavigations} returns to /login`, a.suspicious.length === 0 && a.loginNavigations === 0)
  }
} catch (error) {
  record('run', `aborted: ${String(error?.message || error).split('\n')[0].slice(0, 300)}`, false)
  for (const a of [owner, collab]) {
    if (a) {
      console.log(`${a.label} was at ${a.page.url().replace(base, '')}`)
      await a.page.screenshot({ path: path.join(out, `error-${a.label}.png`) }).catch(() => {})
    }
  }
} finally {
  if (owner && projectId) {
    await owner.page.goto(`${base}/project`).catch(() => {})
    await call(owner, 'POST', `/project/${projectId}/trash`, {}).catch(() => null)
    const removed = await call(owner, 'DELETE', `/project/${projectId}`).catch(() => null)
    record('clean-up: test project deleted', `${removed?.status}`, removed && removed.status >= 200 && removed.status < 300)
  }
  await writeFile(path.join(out, 'results.json'), JSON.stringify({ base, at: new Date().toISOString(), idleSeconds, zipBytes: zipBytes.length, results }, null, 2))
  await browser.close()
  const failed = results.filter(r => r.pass === false).length
  console.log(failed ? `${failed} check(s) failed` : 'every check passed')
  process.exitCode = failed ? 1 : 0
}
