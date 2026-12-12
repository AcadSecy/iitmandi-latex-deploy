// Session boundary check for #112 on a running site, for example the release
// hostname. One cookie jar plays one browser: sign in, refresh, sign out,
// replay the old cookie, a second account on the same browser, and the first
// account signing in over the second without signing out.
//
//   LATEX_URL        site to test (default https://latex.iitmandi.ac.in)
//   LATEX_ACCOUNTS   file with two "login password" lines (A, then B)
//   LATEX_OUT        directory for results.json
// Run with NODE_USE_ENV_PROXY=1 behind an HTTPS proxy. Passwords, cookies and
// session ids are never printed: sessions are named S1, S2, ... in order of
// first appearance. Exit code 1 when a check fails.
import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir } from 'node:fs/promises'

const base = (process.env.LATEX_URL || 'https://latex.iitmandi.ac.in').replace(/\/$/, '')
const out = process.env.LATEX_OUT
assert.ok(out, 'LATEX_OUT is required')
await mkdir(out, { recursive: true })
const [A, B] = (await readFile(process.env.LATEX_ACCOUNTS, 'utf8')).trim().split('\n').map(l => l.split(' '))
assert.ok(A && B, 'two accounts')

const jar = new Map()
let cookieName = null
const names = new Map()
const label = id => {
  if (!id) return '-'
  if (!names.has(id)) names.set(id, `S${names.size + 1}`)
  return names.get(id)
}
const sid = () => (cookieName ? jar.get(cookieName) : undefined)
const sidId = value => (value ? decodeURIComponent(value).replace(/^s:/, '').split('.')[0] : undefined)
let cookieFlags = ''
function keep(response) {
  for (const c of response.headers.getSetCookie()) {
    const [kv, ...attrs] = c.split(';')
    const i = kv.indexOf('=')
    const name = kv.slice(0, i).trim()
    if (/\.sid$/.test(name) || name === 'overleaf_session2' || name === 'sharelatex.sid') {
      cookieName = name
      cookieFlags = attrs.map(a => a.trim()).filter(a => !/^(expires|path|domain)\b/i.test(a)).join('; ')
      const expires = attrs.find(a => /^\s*expires=/i.test(a))
      if (expires) cookieFlags += `; expires in ${Math.round((Date.parse(expires.split('=')[1]) - Date.now()) / 86400e3)} days`
    }
    jar.set(name, kv.slice(i + 1))
  }
}
const cookie = (override = {}) => [...new Map([...jar, ...Object.entries(override)])].map(([k, v]) => `${k}=${v}`).join('; ')

async function get(path, { html = true, override } = {}) {
  const response = await fetch(base + path, {
    redirect: 'manual',
    headers: { Cookie: cookie(override), Accept: html ? 'text/html' : 'application/json' },
  })
  if (!override) keep(response)
  return response
}
async function csrf(path = '/login') {
  const response = await get(path)
  const text = await response.text()
  return text.match(/name="ol-csrfToken" content="([^"]+)"/)?.[1]
}
async function post(path, body, token) {
  const response = await fetch(base + path, {
    method: 'POST',
    redirect: 'manual',
    headers: { Cookie: cookie(), 'Content-Type': 'application/json', Accept: 'application/json', 'X-Csrf-Token': token },
    body: JSON.stringify(body || {}),
  })
  keep(response)
  return response
}
async function whoAmI(override) {
  const response = await get('/user/personal_info', { html: false, override })
  if (response.status !== 200) return { status: response.status }
  const json = await response.json()
  return { status: 200, email: json.email }
}
async function signIn(account) {
  const token = await csrf('/login')
  const response = await post('/login', { email: account[0], password: account[1] }, token)
  const json = await response.json().catch(() => ({}))
  return { status: response.status, redir: json.redir }
}
async function signOut() {
  const token = await csrf('/logout')
  const response = await post('/logout', {}, token)
  const json = await response.json().catch(() => ({}))
  return { status: response.status, redir: json.redir || response.headers.get('location') }
}
const where = r => (r.status >= 300 && r.status < 400 ? `${r.status} → ${new URL(r.headers.get('location'), base).pathname}` : `${r.status}`)

const rows = []
let failed = 0
function row(step, request, result, expected) {
  const pass = expected === undefined ? null : !!expected
  if (pass === false) failed++
  rows.push({ step, request, result, session: label(sidId(sid())), pass })
  console.log(`${pass === null ? 'info' : pass ? 'ok  ' : 'FAIL'} ${step} | ${request} | ${result} | ${label(sidId(sid()))}`)
}

let emailA, emailB
{
  const r = await get('/project')
  row('Signed out, open a protected page', 'GET /project', where(r), where(r) === '302 → /login')
  const r2 = await get('/project?archived=1')
  row('Signed out, open a page with a return URL', 'GET /project?archived=1', where(r2), where(r2) === '302 → /login')
  const before = sidId(sid())
  const s = await signIn(A)
  row('A signs in', 'POST /login', `${s.status}, redirect to ${s.redir}`, s.status === 200 && s.redir === '/project?archived=1')
  row('A gets a new session id at sign-in', '-', sidId(sid()) !== before ? 'new id' : 'same id as before sign-in', sidId(sid()) !== before)
  const me = await whoAmI()
  emailA = me.email
  row('Signed in', 'GET /user/personal_info', `${me.status}, A`, me.status === 200)
  const sessionA = sid()
  await get('/project')
  const again = await whoAmI()
  row('Refresh', 'GET /project then /user/personal_info', `${again.status}, ${again.email === emailA ? 'still A' : 'someone else'}`, again.email === emailA && sid() === sessionA)
  const o = await signOut()
  row('Sign out', 'POST /logout', `${o.status}, redirect to ${o.redir}`, o.status === 200)
  const after = await whoAmI()
  row('After sign-out', 'GET /user/personal_info', `${after.status}`, after.status === 401)
  const p = await get('/project')
  row('After sign-out', 'GET /project', where(p), where(p) === '302 → /login')
  const replay = await whoAmI({ [cookieName]: sessionA })
  row('Old cookie replayed after sign-out', 'GET /user/personal_info with A\'s old cookie', `${replay.status}`, replay.status === 401)
  const sb = await signIn(B)
  row('B signs in on the same browser', 'POST /login', `${sb.status}, redirect to ${sb.redir}`, sb.status === 200)
  const meB = await whoAmI()
  emailB = meB.email
  row('Signed in as B', 'GET /user/personal_info', `${meB.status}, ${meB.email === emailB && emailB !== emailA ? 'B' : 'unexpected'}`, meB.status === 200 && emailB !== emailA)
  const sessionB = sid()
  const sa = await signIn(A)
  row('A signs in over B without signing out', 'POST /login', `${sa.status}, redirect to ${sa.redir}`, sa.status === 200)
  const meA = await whoAmI()
  row('Who is signed in', 'GET /user/personal_info', `${meA.status}, ${meA.email === emailA ? 'A' : meA.email === emailB ? 'B' : 'unexpected'}`, meA.email === emailA && sid() !== sessionB)
  const replayB = await whoAmI({ [cookieName]: sessionB })
  row('B\'s cookie from before A signed in over it', 'GET /user/personal_info with B\'s old cookie', `${replayB.status}${replayB.email ? ', ' + (replayB.email === emailB ? 'B' : 'other') : ''}`)
  const end = await signOut()
  row('A signs out at the end', 'POST /logout', `${end.status}`, end.status === 200)
}

await writeFile(`${out}/results.json`, JSON.stringify({ base, at: new Date().toISOString(), cookie: cookieName, cookieFlags, rows }, null, 2))
console.log(`cookie ${cookieName}: ${cookieFlags}`)
console.log(failed ? `${failed} check(s) failed` : 'every check passed')
process.exitCode = failed ? 1 : 0
