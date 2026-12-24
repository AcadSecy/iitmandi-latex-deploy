// Campus LDAP sign-in and account isolation, through the real login route:
// HTTP -> Passport -> LDAPS to the synthetic campus directory -> Mongoose ->
// MongoDB -> session. run.sh runs it in three phases against one database:
//
//   off       campus LDAP not configured (as deployed today)
//   on        campus LDAP configured
//   rollback  campus LDAP removed again after campus accounts exist
//
// It runs in the app image (for its mongodb package) on the test network.
// Passwords come from run.sh's files in /work or are made here; no assertion
// message or log line includes one, and every response is checked for them.
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import { after, before, describe, test } from 'node:test'
import { MongoClient } from 'mongodb'

const APP = 'http://sharelatex'
const DIRECTORY = 'http://campus-directory:8080'
const WORK = '/work'
const PHASE = process.env.CAMPUS_PHASE
const STATE_FILE = `${WORK}/state.json`
const DOMAIN = 'students.iitmandi.ac.in'

assert.ok(['off', 'on', 'rollback'].includes(PHASE), 'CAMPUS_PHASE is off, on or rollback')

// ---- inputs and state shared by the phases

function lines(name) {
  return fs
    .readFileSync(`${WORK}/${name}`, 'utf8')
    .split('\n')
    .filter(line => line.trim() && !line.startsWith('#'))
    .map(line => line.trim().split(/\s+/))
}
const localPasswords = Object.fromEntries(lines('local-accounts.txt').map(([e, p]) => [e, p]))
const testPasswords = Object.fromEntries(lines('ldap-users.txt').map(([u, p]) => [u, p]))
const directoryEnv = Object.fromEntries(
  lines('directory.env').map(([line]) => [line.split('=')[0], line.slice(line.indexOf('=') + 1)])
)

const state = fs.existsSync(STATE_FILE)
  ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))
  : { campus: {}, ids: {}, record: {} }
function saveState() {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), { mode: 0o600 })
}

// Every credential the stack knows. No response may repeat one.
function secrets() {
  return [
    ...Object.values(localPasswords),
    ...Object.values(testPasswords),
    directoryEnv.CAMPUS_BIND_PASSWORD,
    ...Object.values(state.campus).map(entry => entry.password),
  ].filter(Boolean)
}
function assertNoSecrets(text, where) {
  for (const secret of secrets()) {
    assert.ok(!text.includes(secret), `a password or credential appeared in ${where}`)
  }
}

function newPassword() {
  return crypto.randomBytes(18).toString('base64url')
}
function record(key, value) {
  state.record[`${PHASE}: ${key}`] = value
  console.log(`# record ${PHASE}: ${key}: ${JSON.stringify(value)}`)
}

// ---- the app, as a browser uses it

class Session {
  cookies = new Map()

  async request(method, path, { json, headers = {}, timeout = 60_000 } = {}) {
    const h = { Accept: 'application/json, text/html', ...headers }
    if (this.cookies.size) {
      h.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ')
    }
    let body
    if (json) {
      h['Content-Type'] = 'application/json'
      body = JSON.stringify(json)
    }
    const started = Date.now()
    const res = await fetch(APP + path, {
      method,
      headers: h,
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(timeout),
    })
    for (const cookie of res.headers.getSetCookie()) {
      const pair = cookie.split(';')[0]
      const i = pair.indexOf('=')
      this.cookies.set(pair.slice(0, i), pair.slice(i + 1))
    }
    const text = await res.text()
    assertNoSecrets(text, `${method} ${path}`)
    return { status: res.status, text, location: res.headers.get('location'), ms: Date.now() - started }
  }

  async csrf(path = '/login') {
    const page = await this.request('GET', path)
    const m = page.text.match(/name="ol-csrfToken" content="([^"]+)"/)
    assert.ok(m, `CSRF token on ${path} (HTTP ${page.status})`)
    this.token = m[1]
    return page
  }

  postLogin(email, password, provider) {
    const json = { email, password, _csrf: this.token }
    if (provider) json.ldapProvider = provider
    return this.request('POST', '/login', {
      json,
      headers: { 'X-Csrf-Token': this.token },
    })
  }

  // The account this session is signed in to, or null
  async userId() {
    const page = await this.request('GET', '/project')
    if (page.status !== 200) return null
    return page.text.match(/name="ol-user_id" content="([^"]*)"/)?.[1] || null
  }
}

// A sign-in from a new browser session. provider is "campus", "existing" or
// undefined (a client that sends no account type).
async function signIn(email, password, provider) {
  await clearRateLimits()
  const session = new Session()
  await session.csrf()
  const res = await session.postLogin(email, password, provider)
  let body = {}
  try {
    body = JSON.parse(res.text)
  } catch {}
  return { ...res, body, session, userId: await session.userId() }
}

function assertSignedIn(res, what) {
  assert.equal(res.status, 200, `${what}: HTTP ${res.status} ${res.text.slice(0, 200)}`)
  assert.ok(res.body.redir, `${what}: redirect after sign-in`)
  assert.ok(res.userId, `${what}: the session is signed in`)
}

// Campus failures all look the same, so they do not tell anyone whether an
// account or directory entry exists.
let campusFailureText
function assertRefused(res, what, status = 401) {
  assert.equal(res.status, status, `${what}: HTTP ${res.status} ${res.text.slice(0, 200)}`)
  assert.equal(res.userId, null, `${what}: no session`)
}
function assertCampusRefused(res, what) {
  assertRefused(res, what)
  campusFailureText ??= res.body.message?.text
  assert.ok(campusFailureText, `${what}: an error message`)
  assert.equal(res.body.message?.text, campusFailureText, `${what}: the same message as every campus failure`)
}

// ---- MongoDB, Redis and the directory

const mongo = new MongoClient('mongodb://mongo:27017/sharelatex', {
  serverSelectionTimeoutMS: 60_000,
})
const db = mongo.db('sharelatex')
const users = db.collection('users')
const projects = db.collection('projects')

async function snapshot(query) {
  const user = await users.findOne(query)
  assert.ok(user, `account ${JSON.stringify(query)} exists`)
  // `active` is not the sign-in's: a scheduled job clears it for projects that
  // have not been opened, and may do so in the middle of a test
  const owned = await projects
    .find({ owner_ref: user._id }, { projection: { active: 0 } })
    .toArray()
  return JSON.stringify({ user, owned })
}
const countUsers = query => users.countDocuments(query)

// The app's own web log, which the runner reads through the logs volume
const WEB_LOG = '/app-logs/web.log'
function webLogOffset() {
  return fs.existsSync(WEB_LOG) ? fs.statSync(WEB_LOG).size : 0
}
// The campus failure lines the app wrote after offset, each checked for
// credentials and directory names
function campusFailureLog(offset) {
  const text = fs.readFileSync(WEB_LOG).subarray(offset).toString('utf8')
  return text
    .split('\n')
    .filter(line => line.includes('Campus LDAP sign-in failed'))
    .map(line => {
      assertNoSecrets(line, 'the web log')
      assert.ok(!/dc=|uid=|ou=/i.test(line), 'no directory name in the web log')
      return JSON.parse(line)
    })
}

// Login rate limits are per address and per email; this suite signs in more
// often than they allow, so it clears them before each sign-in.
function redis(...args) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(6379, 'redis')
    let reply = ''
    socket.on('data', chunk => {
      reply += chunk
      if (reply.endsWith('\r\n')) {
        socket.end()
        resolve(reply)
      }
    })
    socket.on('error', reject)
    socket.write(
      `*${args.length}\r\n` + args.map(a => `$${Buffer.byteLength(a)}\r\n${a}\r\n`).join('')
    )
  })
}
async function clearRateLimits() {
  const reply = await redis(
    'EVAL',
    "for _, k in ipairs(redis.call('KEYS', 'rate-limit:*')) do redis.call('DEL', k) end return 1",
    '0'
  )
  assert.ok(reply.startsWith(':'), 'Redis cleared the login rate limits')
}

async function directory(method, path, body) {
  const res = await fetch(DIRECTORY + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  })
  assert.equal(res.status, 200, `directory ${method} ${path}`)
  return res.json()
}
const setMode = mode => directory('PUT', '/mode', { mode })

// Puts an entry in the campus directory with a new password (kept in state)
async function campusEntry(uid, attributes) {
  state.campus[uid] = { password: newPassword(), attributes }
  saveState()
  await directory('PUT', `/entries/${uid}`, { password: state.campus[uid].password, attributes })
  return state.campus[uid].password
}
const campusPassword = uid => state.campus[uid].password

async function waitFor(url, what) {
  const deadline = Date.now() + 300_000
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { redirect: 'manual' })
      if (res.status === 200) return
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 2000))
  }
  throw new Error(`${what} did not start`)
}

before(async () => {
  await waitFor(`${APP}/login`, 'the app')
  await waitFor(`${DIRECTORY}/health`, 'the campus directory')
  await mongo.connect()
})
after(async () => {
  saveState()
  await mongo.close()
})

// ---- accounts every phase signs in with

const LOCAL_STAFF = 'local-staff@iitmandi.ac.in'
const ALIAS_OWNER = 'alias-owner@example.test'
const ALIAS = `alias@${DOMAIN}`
const DCS_ADMIN = 'dcs-admin@iitmandi.ac.in'
const VISITOR = 'visitor@example.test'
const NULL_LOCAL = 'null-field@example.test'
const testEmail = user => `${user}@${DOMAIN}`

async function existingLoginsWork() {
  const ldapUser = await signIn('b00001', testPasswords.b00001, 'existing')
  assertSignedIn(ldapUser, 'test directory user b00001 (existing account choice)')
  const noChoice = await signIn('b00001', testPasswords.b00001)
  assertSignedIn(noChoice, 'test directory user b00001 (no account type sent)')
  assert.equal(noChoice.userId, ldapUser.userId)

  const local = await signIn(VISITOR, localPasswords[VISITOR], 'existing')
  assertSignedIn(local, 'local password account')
  assertRefused(await signIn(VISITOR, newPassword(), 'existing'), 'local account, wrong password')
  assertRefused(await signIn('b00001', newPassword(), 'existing'), 'test directory user, wrong password')
  assertRefused(await signIn('b00002', testPasswords.b00002, 'existing'), 'test directory user not on the allowlist')

  const admin = await signIn('latex-admin', testPasswords['latex-admin'], 'existing')
  assertSignedIn(admin, 'test directory admin')
  assert.equal((await users.findOne({ email: testEmail('latex-admin') })).isAdmin, true,
    'the configured admin attribute still makes a test directory user an admin')
}

// ======================================================================
describe('campus LDAP off', { skip: PHASE !== 'off' }, () => {
  test('the login form has no account type choice', async () => {
    const page = await new Session().csrf()
    assert.ok(!page.text.includes('name="ldapProvider"'))
  })

  test('test directory and local password sign-in work', existingLoginsWork)

  test('a campus sign-in is refused and makes no account', async () => {
    const before = await countUsers({})
    const res = await signIn('c1001', newPassword(), 'campus')
    assertRefused(res, 'campus choice while campus LDAP is off')
    assert.equal(await countUsers({}), before)
  })

  test('accounts the later phases compare against', async () => {
    for (const user of ['b00010', 'b00020']) {
      assertSignedIn(await signIn(user, testPasswords[user], 'existing'), `test directory user ${user}`)
    }
    // A project for the local account that shares an institute address
    const staff = await signIn(LOCAL_STAFF, localPasswords[LOCAL_STAFF], 'existing')
    assertSignedIn(staff, 'local account with an institute address')
    await staff.session.csrf('/project')
    const made = await staff.session.request('POST', '/project/new', {
      json: { projectName: 'Staff thesis', template: 'none', _csrf: staff.session.token },
      headers: { 'X-Csrf-Token': staff.session.token },
    })
    assert.equal(made.status, 200, `new project: HTTP ${made.status}`)
    const owner = await users.findOne({ email: LOCAL_STAFF })
    assert.equal(await projects.countDocuments({ owner_ref: owner._id }), 1)
    assert.ok((await users.findOne({ email: ALIAS_OWNER })).emails.some(e => e.email === ALIAS && e.confirmedAt))
    assert.equal((await users.findOne({ email: DCS_ADMIN })).isAdmin, true)
  })
})

// ======================================================================
describe('campus LDAP on', { skip: PHASE !== 'on' }, () => {
  before(() => directory('POST', '/reset'))

  test('the login form offers both account types', async () => {
    const page = await new Session().csrf()
    assert.ok(page.text.includes('name="ldapProvider"'))
    assert.ok(page.text.includes('value="campus"'))
    assert.ok(page.text.includes('value="existing"'))
  })

  test('test directory and local password sign-in still work', existingLoginsWork)

  describe('first sign-in and sign-in again', () => {
    const id = crypto.randomUUID()

    test('a first campus sign-in over LDAPS makes one campus account', async () => {
      state.ids.c1001 = id
      await campusEntry('c1001', {
        mail: 'C1001@Students.IITMandi.ac.in',
        entryUUID: id.toUpperCase(),
        givenName: 'Campus',
        sn: 'First',
      })
      const before = await directory('GET', '/stats')
      const res = await signIn('c1001', campusPassword('c1001'), 'campus')
      assertSignedIn(res, 'first campus sign-in')

      const user = await users.findOne({ campusLdapId: id })
      assert.ok(user, 'the account is bound to the lower-case entryUUID')
      assert.equal(res.userId, String(user._id), 'the session belongs to the new account')
      assert.equal(user.email, testEmail('c1001'))
      assert.deepEqual(user.emails.map(e => e.email), [testEmail('c1001')])
      assert.ok(user.emails[0].confirmedAt, 'the directory email is confirmed')
      assert.equal(user.first_name, 'Campus')
      assert.equal(user.last_name, 'First')
      assert.equal(user.isAdmin, false)
      assert.equal(user.hashedPassword, undefined, 'no local password')
      assert.equal(await countUsers({ campusLdapId: id }), 1)

      const after = await directory('GET', '/stats')
      assert.ok(after.trusted.serviceBinds > before.trusted.serviceBinds, 'search account bound over TLS')
      assert.ok(after.trusted.userBinds > before.trusted.userBinds, 'user bound over TLS')
      state.ids.c1001Account = String(user._id)
      state.ids.c1001Email = user.email
    })

    test('signing in again by username or email reaches the same account by entryUUID', async () => {
      const before = await users.findOne({ campusLdapId: id })
      for (const login of ['c1001', 'c1001@students.iitmandi.ac.in', 'C1001@STUDENTS.IITMANDI.AC.IN']) {
        const res = await signIn(login, campusPassword('c1001'), 'campus')
        assertSignedIn(res, `campus sign-in as ${login}`)
        assert.equal(res.userId, String(before._id))
      }
      const after = await users.findOne({ campusLdapId: id })
      assert.equal(after.loginEpoch, before.loginEpoch + 3)
      assert.equal(await countUsers({ campusLdapId: id }), 1)
    })

    test('after the directory changes the email, the same entryUUID reaches the same account', async () => {
      const count = await countUsers({})
      await directory('PUT', '/entries/c1001', {
        password: campusPassword('c1001'),
        attributes: { ...state.campus.c1001.attributes, mail: testEmail('c1001.renamed') },
      })
      const res = await signIn(testEmail('c1001.renamed'), campusPassword('c1001'), 'campus')
      assertSignedIn(res, 'campus sign-in with the changed email')
      assert.equal(res.userId, state.ids.c1001Account)
      assert.equal(await countUsers({}), count, 'no new account')
      assert.equal((await users.findOne({ campusLdapId: id })).email, testEmail('c1001'),
        'the account keeps its address until it is reconciled')
      assert.equal(await countUsers({ 'emails.email': testEmail('c1001.renamed') }), 0)
    })
  })

  describe('an address that another account already holds', () => {
    test('a test directory account with the same email is refused and left unchanged', async () => {
      const id = crypto.randomUUID()
      const before = await snapshot({ email: testEmail('b00010') })
      await campusEntry('b00010', { mail: testEmail('b00010'), entryUUID: id })
      assertCampusRefused(await signIn('b00010', campusPassword('b00010'), 'campus'), 'campus b00010')
      assertCampusRefused(await signIn(testEmail('b00010'), campusPassword('b00010'), 'campus'), 'campus b00010 by email')
      assert.equal(await snapshot({ email: testEmail('b00010') }), before)
      assert.equal(await countUsers({ campusLdapId: id }), 0)
      assertSignedIn(await signIn('b00010', testPasswords.b00010, 'existing'), 'b00010 still signs in to the test directory')
    })

    test('a local password account with the same email keeps its projects and password', async () => {
      const id = crypto.randomUUID()
      const before = await snapshot({ email: LOCAL_STAFF })
      await campusEntry('local-staff', { mail: LOCAL_STAFF, entryUUID: id })
      assertCampusRefused(await signIn('local-staff', campusPassword('local-staff'), 'campus'), 'campus local-staff')
      assertCampusRefused(await signIn(LOCAL_STAFF, campusPassword('local-staff'), 'campus'), 'campus local-staff by email')
      assert.equal(await snapshot({ email: LOCAL_STAFF }), before, 'account and projects unchanged')
      assert.equal(await countUsers({ campusLdapId: id }), 0)
      state.ids.localStaffCampus = id
    })

    test('an account holding the address as a secondary email is refused', async () => {
      const id = crypto.randomUUID()
      const before = await snapshot({ email: ALIAS_OWNER })
      await campusEntry('alias', { mail: ALIAS, entryUUID: id })
      assertCampusRefused(await signIn('alias', campusPassword('alias'), 'campus'), 'campus alias')
      assert.equal(await snapshot({ email: ALIAS_OWNER }), before)
      assert.equal(await countUsers({ campusLdapId: id }), 0)
    })

    test('a different entryUUID reusing a campus account email is refused', async () => {
      const first = crypto.randomUUID()
      const second = crypto.randomUUID()
      await campusEntry('c1002', { mail: testEmail('c1002'), entryUUID: first })
      assertSignedIn(await signIn('c1002', campusPassword('c1002'), 'campus'), 'first holder of c1002')
      const before = await snapshot({ campusLdapId: first })

      // The Institute reassigns the address to a new directory entry
      await directory('DELETE', '/entries/c1002')
      await campusEntry('c1003', { mail: testEmail('c1002'), entryUUID: second })
      assertCampusRefused(await signIn('c1003', campusPassword('c1003'), 'campus'), 'new entry with the old address')
      assertCampusRefused(await signIn(testEmail('c1002'), campusPassword('c1003'), 'campus'), 'new entry, by email')
      assert.equal(await snapshot({ campusLdapId: first }), before)
      assert.equal(await countUsers({ campusLdapId: second }), 0)
      assert.equal(await countUsers({ email: testEmail('c1002') }), 1)
    })

    test('an account whose address differs only in letter case is refused', async () => {
      // Stored as an older record might be, in mixed case. The exact-case
      // check misses it; the case-insensitive unique index refuses the new
      // account, and the sign-in is refused rather than retried.
      const stored = 'Legacy.Case@Students.IITMandi.ac.in'
      await users.insertOne({
        email: stored,
        emails: [{ email: stored, createdAt: new Date() }],
        first_name: 'Legacy',
        last_name: 'Case',
        loginEpoch: 0,
      })
      const before = await snapshot({ email: stored })
      const id = crypto.randomUUID()
      await campusEntry('legacy.case', { mail: stored.toLowerCase(), entryUUID: id })
      const res = await signIn('legacy.case', campusPassword('legacy.case'), 'campus')
      assertCampusRefused(res, 'campus entry for a mixed-case stored address')
      record('campus sign-in for an address held in another letter case (HTTP status)', res.status)
      assert.equal(await snapshot({ email: stored }), before)
      assert.equal(await countUsers({ campusLdapId: id }), 0)
    })
  })

  describe('a campus failure never falls back to the local password', () => {
    // The local account's own password is tried through the campus choice. A
    // local password check would increase its loginEpoch, so an unchanged
    // account shows that none happened.
    const attempts = [
      ['up', 'wrong campus password (the local one)'],
      ['down', 'directory refuses connections'],
      ['reset', 'directory drops connections'],
      ['hang', 'directory never answers'],
      ['untrusted', 'self-signed certificate'],
      ['wronghost', 'test-CA certificate for another host'],
      ['bind-error', 'search account refused'],
    ]
    // The directory answers these two with invalid credentials, as for a
    // wrong user password, so nothing is logged. The others are failures
    // passport-ldapauth reports with status 500, and each is logged.
    const notLogged = ['up', 'bind-error']
    for (const [mode, what] of attempts) {
      test(`${mode}: ${what}`, async () => {
        const staff = await snapshot({ email: LOCAL_STAFF })
        const visitor = await snapshot({ email: VISITOR })
        const stats = await directory('GET', '/stats')
        const logStart = webLogOffset()
        await setMode(mode)
        try {
          const res = await signIn(LOCAL_STAFF, localPasswords[LOCAL_STAFF], 'campus')
          assertCampusRefused(res, `${mode}: local-staff with the local password`)
          assert.ok(res.ms < 30_000, `${mode}: answered in ${res.ms} ms`)
          record(`campus sign-in answer time, mode ${mode} (ms)`, res.ms)
          assertCampusRefused(await signIn(VISITOR, localPasswords[VISITOR], 'campus'), `${mode}: an address the directory does not hold`)
          assertCampusRefused(await signIn('b00001', testPasswords.b00001, 'campus'), `${mode}: a test directory login through the campus choice`)
        } finally {
          await setMode('up')
        }
        assert.equal(await snapshot({ email: LOCAL_STAFF }), staff)
        assert.equal(await snapshot({ email: VISITOR }), visitor)
        const logged = campusFailureLog(logStart)
        record(`web log for mode ${mode} (status errorName errorCode)`, [
          ...new Set(logged.map(e => `${e.status} ${e.errorName} ${e.errorCode}`)),
        ])
        assert.ok(logged.every(e => e.name === 'web'), `${mode}: the logger's own name is kept`)
        if (notLogged.includes(mode)) {
          assert.equal(logged.length, 0, `${mode}: not logged`)
        } else {
          assert.ok(logged.length > 0, `${mode}: logged as a campus sign-in failure`)
          assert.ok(logged.every(e => e.status === 500 && e.errorName), `${mode}: logged with status 500 and an error name`)
        }
        if (mode === 'untrusted' || mode === 'wronghost') {
          const after = await directory('GET', '/stats')
          assert.equal(after[mode].serviceBinds, stats[mode].serviceBinds, `${mode}: the app sent no credentials`)
          assert.equal(after[mode].userBinds, stats[mode].userBinds, `${mode}: the app sent no password`)
        }
      })
    }

    test('campus sign-in works again once the directory is back', async () => {
      const res = await signIn('c1001', campusPassword('c1001'), 'campus')
      assertSignedIn(res, 'campus sign-in after the outages')
      assert.equal(res.userId, state.ids.c1001Account)
    })

    test('a wrong campus password or an unknown username is refused', async () => {
      const before = await snapshot({ campusLdapId: state.ids.c1001 })
      assertCampusRefused(await signIn('c1001', newPassword(), 'campus'), 'wrong campus password')
      assertCampusRefused(await signIn('c1001', '', 'campus'), 'empty password')
      assertCampusRefused(await signIn('c9999', newPassword(), 'campus'), 'unknown username')
      assert.equal(await snapshot({ campusLdapId: state.ids.c1001 }), before)
    })
  })

  describe('campus accounts and existing sign-in stay apart', () => {
    test('a campus account cannot sign in with a local password', async () => {
      // As if a password had been set through the reset page
      const visitor = await users.findOne({ email: VISITOR })
      await users.updateOne({ campusLdapId: state.ids.c1001 }, { $set: { hashedPassword: visitor.hashedPassword } })
      const before = await snapshot({ campusLdapId: state.ids.c1001 })
      assertRefused(await signIn(state.ids.c1001Email, localPasswords[VISITOR], 'existing'), 'campus account, local password')
      assertRefused(await signIn(state.ids.c1001Email, localPasswords[VISITOR]), 'campus account, local password, no account type')
      assert.equal(await snapshot({ campusLdapId: state.ids.c1001 }), before)
    })

    test('the test directory cannot sign in to a campus account with its email', async () => {
      const id = crypto.randomUUID()
      state.ids.b00030 = id
      await campusEntry('b00030', { mail: testEmail('b00030'), entryUUID: id })
      assertSignedIn(await signIn('b00030', campusPassword('b00030'), 'campus'), 'campus b00030')
      const before = await snapshot({ campusLdapId: id })
      assertRefused(await signIn('b00030', testPasswords.b00030, 'existing'), 'test directory b00030')
      assertRefused(await signIn(testEmail('b00030'), testPasswords.b00030, 'existing'), 'test directory b00030 by email')
      assert.equal(await snapshot({ campusLdapId: id }), before)
    })

    test('an account whose campusLdapId is explicitly null keeps existing sign-in', async () => {
      // mayUseLDAPAccount treats null like a missing field; the update that
      // completes the sign-in must match it the same way.
      await users.updateOne({ email: testEmail('b00020') }, { $set: { campusLdapId: null } })
      await users.updateOne({ email: NULL_LOCAL }, { $set: { campusLdapId: null } })
      const ldapUser = await signIn('b00020', testPasswords.b00020, 'existing')
      assertSignedIn(ldapUser, 'test directory user with campusLdapId null')
      assertSignedIn(await signIn(NULL_LOCAL, localPasswords[NULL_LOCAL], 'existing'), 'local account with campusLdapId null')

      const id = crypto.randomUUID()
      const before = await snapshot({ email: testEmail('b00020') })
      await campusEntry('b00020', { mail: testEmail('b00020'), entryUUID: id })
      assertCampusRefused(await signIn('b00020', campusPassword('b00020'), 'campus'), 'campus entry for that address')
      assert.equal(await snapshot({ email: testEmail('b00020') }), before)
      assert.equal((await users.findOne({ email: testEmail('b00020') })).campusLdapId, null)
    })
  })

  describe('campus sign-in grants no admin rights', () => {
    test('a directory entry with the configured admin attribute is not an admin', async () => {
      await campusEntry('c1004', { mail: testEmail('c1004'), entryUUID: crypto.randomUUID(), givenName: 'latex-admin' })
      const res = await signIn('c1004', campusPassword('c1004'), 'campus')
      assertSignedIn(res, 'campus c1004')
      assert.equal((await users.findOne({ email: testEmail('c1004') })).isAdmin, false)
      const adminPage = await res.session.request('GET', '/admin')
      assert.notEqual(adminPage.status, 200, `campus account on /admin: HTTP ${adminPage.status}`)
      record('campus account on /admin (HTTP status)', adminPage.status)

      const admin = await signIn(DCS_ADMIN, localPasswords[DCS_ADMIN], 'existing')
      assertSignedIn(admin, 'local admin')
      assert.equal((await admin.session.request('GET', '/admin')).status, 200, 'the admin page is reachable for an admin')
    })

    test("a campus entry with an admin's address is refused", async () => {
      const before = await snapshot({ email: DCS_ADMIN })
      await campusEntry('dcs-admin', { mail: DCS_ADMIN, entryUUID: crypto.randomUUID() })
      assertCampusRefused(await signIn('dcs-admin', campusPassword('dcs-admin'), 'campus'), 'campus dcs-admin')
      assert.equal(await snapshot({ email: DCS_ADMIN }), before)
      assert.equal(await countUsers({ isAdmin: true, campusLdapId: { $type: 'string' } }), 0)
    })
  })

  describe('malformed directory entries', () => {
    const cases = [
      ['m-nomail', 'no mail', { entryUUID: crypto.randomUUID() }],
      ['m-twomail', 'two mail values', { mail: [testEmail('m-twomail'), testEmail('m-twomail2')], entryUUID: crypto.randomUUID() }],
      ['m-extmail', 'mail outside the institute', { mail: 'm-extmail@example.com', entryUUID: crypto.randomUUID() }],
      ['m-badmail', 'mail that is not an address', { mail: 'not an address', entryUUID: crypto.randomUUID() }],
      ['m-nouuid', 'no entryUUID', { mail: testEmail('m-nouuid') }],
      ['m-baduuid', 'entryUUID that is not a UUID', { mail: testEmail('m-baduuid'), entryUUID: 'm-baduuid' }],
      ['m-twouuid', 'two entryUUID values', { mail: testEmail('m-twouuid'), entryUUID: [crypto.randomUUID(), crypto.randomUUID()] }],
    ]
    for (const [uid, what, attributes] of cases) {
      test(`${what}: refused, no account`, async () => {
        const count = await countUsers({})
        await campusEntry(uid, attributes)
        assertCampusRefused(await signIn(uid, campusPassword(uid), 'campus'), what)
        assert.equal(await countUsers({}), count)
      })
    }

    test('two directory entries with the same mail: sign-in by that email is refused', async () => {
      const count = await countUsers({})
      await campusEntry('m-dup1', { mail: testEmail('m-dup'), entryUUID: crypto.randomUUID() })
      await campusEntry('m-dup2', { mail: testEmail('m-dup'), entryUUID: crypto.randomUUID() })
      const logStart = webLogOffset()
      assertCampusRefused(await signIn(testEmail('m-dup'), campusPassword('m-dup1'), 'campus'), 'ambiguous email')
      assert.equal(await countUsers({}), count)
      // ldapauth-fork reports this as text that names the username
      const logged = campusFailureLog(logStart)
      record('web log for two entries with the same mail', logged.map(e => `${e.status} ${e.errorName}`))
      assert.equal(logged.length, 1)
      assert.equal(logged[0].errorName, 'unexpected number of matches')
      assert.ok(!JSON.stringify(logged[0]).includes('m-dup'), 'the username is not logged')
    })

    test('two directory entries with the same entryUUID: one account', async () => {
      // A directory gives each entry its own entryUUID (RFC 4530). The app
      // takes entryUUID as the account's identity, so a second entry with
      // the same value is treated as the first one under a changed email:
      // it reaches the same account and no second account is made.
      const id = crypto.randomUUID()
      await campusEntry('m-sameid1', { mail: testEmail('m-sameid1'), entryUUID: id })
      const first = await signIn('m-sameid1', campusPassword('m-sameid1'), 'campus')
      assertSignedIn(first, 'first entry')
      const count = await countUsers({})
      await campusEntry('m-sameid2', { mail: testEmail('m-sameid2'), entryUUID: id })
      const second = await signIn('m-sameid2', campusPassword('m-sameid2'), 'campus')
      record('second entry with the same entryUUID (HTTP status, same account)', [
        second.status,
        second.userId === first.userId,
      ])
      assertSignedIn(second, 'second entry')
      assert.equal(second.userId, first.userId)
      assert.equal(await countUsers({}), count)
      assert.equal(await countUsers({ campusLdapId: id }), 1)
      assert.equal(await countUsers({ 'emails.email': testEmail('m-sameid2') }), 0)
    })

    test('several givenName values: the first is used', async () => {
      await campusEntry('c1006', { mail: testEmail('c1006'), entryUUID: crypto.randomUUID(), givenName: ['Multi', 'Valued'], sn: ['Name', 'Other'] })
      assertSignedIn(await signIn('c1006', campusPassword('c1006'), 'campus'), 'campus c1006')
      const user = await users.findOne({ email: testEmail('c1006') })
      assert.equal(user.first_name, 'Multi')
      assert.equal(user.last_name, 'Name')
    })
  })

  describe('parallel sign-ins and unique email', () => {
    // A parallel sign-in is asked to try again, not told its password is wrong
    function assertTryAgain(results) {
      for (const res of results.filter(r => r.status === 429)) {
        const text = JSON.parse(res.text).message?.text
        assert.ok(text, 'HTTP 429 has a message')
        assert.notEqual(text, campusFailureText, 'HTTP 429 is not the wrong password message')
        record('parallel sign-in message (HTTP 429)', text)
      }
    }

    test('MongoDB holds the unique email indexes the app relies on', async () => {
      const indexes = await users.indexes()
      const unique = indexes.filter(i => i.unique).map(i => i.name)
      for (const name of ['email_1', 'email_case_insensitive', 'emails_email_1', 'emails_email_case_insensitive']) {
        assert.ok(unique.includes(name), `unique index ${name}`)
      }
      record('unique users indexes', unique.sort())
      // Made by the web migration when the app starts
      const campusIndex = indexes.find(i => i.name === 'campusLdapId_1')
      assert.ok(campusIndex, 'the campusLdapId_1 index')
      assert.deepEqual(campusIndex.key, { campusLdapId: 1 })
      assert.equal(campusIndex.unique, true)
      assert.deepEqual(campusIndex.partialFilterExpression, { campusLdapId: { $type: 'string' } })
      record('index on campusLdapId', {
        name: campusIndex.name,
        unique: campusIndex.unique,
        partialFilterExpression: campusIndex.partialFilterExpression,
      })
    })

    test('eight parallel first sign-ins make one account', async () => {
      const id = crypto.randomUUID()
      await campusEntry('c1005', { mail: testEmail('c1005'), entryUUID: id })
      await clearRateLimits()
      const sessions = await Promise.all(
        Array.from({ length: 8 }, async () => {
          const s = new Session()
          await s.csrf()
          return s
        })
      )
      const results = await Promise.all(sessions.map(s => s.postLogin('c1005', campusPassword('c1005'), 'campus')))
      const statuses = results.map(r => r.status)
      record('parallel first sign-ins (HTTP statuses)', statuses)
      assert.ok(statuses.includes(200), 'at least one signs in')
      assert.ok(statuses.every(s => s === 200 || s === 429), 'the others are asked to try again')
      assertTryAgain(results)
      assert.equal(await countUsers({ campusLdapId: id }), 1)
      assert.equal(await countUsers({ 'emails.email': testEmail('c1005') }), 1)
      const account = String((await users.findOne({ campusLdapId: id }))._id)
      for (const [i, s] of sessions.entries()) {
        assert.equal(await s.userId(), statuses[i] === 200 ? account : null)
      }
      const again = await signIn('c1005', campusPassword('c1005'), 'campus')
      assertSignedIn(again, 'c1005 after the parallel attempts')
      assert.equal(again.userId, account)
    })

    test('parallel sign-ins to an existing campus account', async () => {
      const count = await countUsers({})
      await clearRateLimits()
      const sessions = await Promise.all(
        Array.from({ length: 6 }, async () => {
          const s = new Session()
          await s.csrf()
          return s
        })
      )
      const results = await Promise.all(sessions.map(s => s.postLogin('c1001', campusPassword('c1001'), 'campus')))
      const statuses = results.map(r => r.status)
      record('parallel sign-ins to one campus account (HTTP statuses)', statuses)
      assert.ok(statuses.every(s => s === 200 || s === 429))
      assertTryAgain(results)
      assert.equal(await countUsers({}), count)
    })

    test('the database refuses a second account for an address in another letter case', async () => {
      const error = await users
        .insertOne({ email: testEmail('C1005').toUpperCase(), emails: [] })
        .then(() => null, e => e)
      assert.equal(error?.code, 11000)
    })

    test('the database refuses a second account with the same campusLdapId', async () => {
      const error = await users
        .insertOne({ email: testEmail('c1001.copy'), emails: [], campusLdapId: state.ids.c1001 })
        .then(() => null, e => e)
      assert.equal(error?.code, 11000)
      assert.equal(await countUsers({ campusLdapId: state.ids.c1001 }), 1)
    })
  })

  test('campus accounts for the rollback phase', async () => {
    state.ids.campusAccounts = await countUsers({ campusLdapId: { $type: 'string' } })
    record('campus accounts made', state.ids.campusAccounts)
  })
})

// ======================================================================
describe('campus LDAP removed again', { skip: PHASE !== 'rollback' }, () => {
  test('the login form has no account type choice', async () => {
    const page = await new Session().csrf()
    assert.ok(!page.text.includes('name="ldapProvider"'))
  })

  test('test directory and local password sign-in work', existingLoginsWork)

  test('campus accounts cannot sign in another way', async () => {
    const before = await snapshot({ campusLdapId: state.ids.c1001 })
    assertRefused(await signIn('c1001', campusPassword('c1001'), 'campus'), 'campus choice while off')
    const visitor = await users.findOne({ email: VISITOR })
    await users.updateOne({ campusLdapId: state.ids.c1001 }, { $set: { hashedPassword: visitor.hashedPassword } })
    assertRefused(await signIn(state.ids.c1001Email, localPasswords[VISITOR], 'existing'), 'campus account, local password')
    assertRefused(await signIn('b00030', testPasswords.b00030, 'existing'), 'test directory b00030')
    const after = await snapshot({ campusLdapId: state.ids.c1001 })
    assert.equal(JSON.parse(after).user.loginEpoch, JSON.parse(before).user.loginEpoch)
    assert.equal(await countUsers({ campusLdapId: { $type: 'string' } }), state.ids.campusAccounts)
  })
})
