// Google sign-in through the real routes: HTTP -> Passport -> the stand-in for
// Google (provider.mjs) -> Mongoose -> MongoDB -> session. run.sh runs it once,
// in the app image (for its mongodb package) on the test network.
//
// Passwords and the client secret come from run.sh's files in /work. No
// assertion message or log line includes one, or a code or token, and every
// response is checked for the secrets.
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import { after, before, describe, test } from 'node:test'
import vm from 'node:vm'
import { MongoClient } from 'mongodb'

const APP = 'http://sharelatex'
const PROVIDER = 'http://google.test'
const CALLBACK = '/oidc/login/callback'
const WORK = '/work'

const STAFF = 'local-staff@iitmandi.ac.in'
const OTHER = 'local-other@iitmandi.ac.in'
const ALIAS_OWNER = 'alias-owner@example.test'
const ALIAS = 'alias@students.iitmandi.ac.in'
const SITE_ADMIN = 'site-admin@iitmandi.ac.in'
const RECOVERY_ADMIN = 'recovery-admin@example.test'

function lines(name) {
  return fs
    .readFileSync(`${WORK}/${name}`, 'utf8')
    .split('\n')
    .filter(line => line.trim())
}
const passwords = Object.fromEntries(
  lines('local-accounts.txt').map(line => line.split(' ').slice(0, 2))
)
const googleEnv = Object.fromEntries(
  lines('google.env').map(line => [line.split('=')[0], line.slice(line.indexOf('=') + 1)])
)
const secrets = [...Object.values(passwords), googleEnv.OVERLEAF_OIDC_CLIENT_SECRET]

function record(key, value) {
  console.log(`# record ${key}: ${JSON.stringify(value)}`)
}

// ---- the app, as a browser uses it

class Session {
  cookies = new Map()

  async request(method, path, { json, form } = {}) {
    const headers = { Accept: json ? 'application/json' : 'text/html' }
    if (this.cookies.size) {
      headers.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ')
    }
    let body
    if (json) {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(json)
    } else if (form) {
      body = new URLSearchParams(form)
    }
    const started = Date.now()
    const res = await fetch(APP + path, {
      method,
      headers,
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(60_000),
    })
    for (const cookie of res.headers.getSetCookie()) {
      const pair = cookie.split(';')[0]
      const i = pair.indexOf('=')
      this.cookies.set(pair.slice(0, i), pair.slice(i + 1))
    }
    const text = await res.text()
    const location = res.headers.get('location')
    for (const secret of secrets) {
      assert.ok(
        !text.includes(secret) && !location?.includes(secret),
        `a password or the client secret appeared in ${method} ${path.split('?')[0]}`
      )
    }
    return { status: res.status, headers: res.headers, text, location, ms: Date.now() - started }
  }

  async csrf(path = '/login?local=1') {
    const page = await this.request('GET', path)
    const m = page.text.match(/name="ol-csrfToken" content="([^"]+)"/)
    assert.ok(m, `CSRF token on ${path} (HTTP ${page.status})`)
    this.token = m[1]
    return page
  }

  // The account this session is signed in to, or null
  async userId() {
    const page = await this.request('GET', '/project')
    if (page.status !== 200) return null
    return page.text.match(/name="ol-user_id" content="([^"]*)"/)?.[1] || null
  }
}

// A local password sign-in from a new browser session
async function passwordSignIn(email, password) {
  await clearRateLimits()
  const session = new Session()
  await session.csrf()
  const res = await session.request('POST', '/login', {
    json: { email, password, _csrf: session.token },
  })
  return { ...res, session, userId: await session.userId() }
}

// ---- Google, as the browser meets it

async function provider(method, path, body) {
  const res = await fetch(PROVIDER + path, { method, body: body && JSON.stringify(body) })
  assert.equal(res.status, 200, `provider ${method} ${path}`)
  return res.json()
}
const setNext = next => provider('PUT', '/control/next', next)

// A person's claims, as Google sends them
function person(email, claims = {}) {
  return {
    sub: String(crypto.randomInt(1e14, 2e14)),
    name: 'Test Person',
    given_name: 'Test',
    family_name: 'Person',
    email,
    email_verified: true,
    hd: email?.split('@').pop(),
    ...claims,
  }
}

const callbackPath = params => `${CALLBACK}?${new URLSearchParams(params)}`

// From "Sign in with Google" to Google's answer: the parameters it puts in the
// fragment of the callback address
async function authorize(session, path = '/oidc/login') {
  const start = await session.request('GET', path)
  assert.equal(start.status, 302, `/oidc/login: HTTP ${start.status}`)
  const request = new URL(start.location)
  const res = await fetch(request, { redirect: 'manual' })
  assert.equal(res.status, 302, `the provider accepts the request: HTTP ${res.status} ${await res.text()}`)
  const answer = new URL(res.headers.get('location'))
  assert.equal(answer.origin + answer.pathname, APP + CALLBACK)
  assert.equal(answer.search, '', 'the answer is in the fragment only')
  return {
    request,
    fragment: answer.hash,
    answer: Object.fromEntries(new URLSearchParams(answer.hash.slice(1))),
  }
}

// The browser first loads the callback address without the fragment
async function loadCallbackPage(session) {
  const page = await session.request('GET', CALLBACK)
  assert.equal(page.status, 200, `the callback page: HTTP ${page.status}`)
  assert.match(page.headers.get('content-type'), /^text\/html/)
  return page
}

// The callback request the page's script makes
async function finish(session, params) {
  const res = await session.request('GET', callbackPath(params))
  const url = res.location && new URL(res.location, APP)
  return {
    ...res,
    path: url ? url.pathname + url.search : null,
    sameSite: url?.origin === APP,
    session,
    userId: await session.userId(),
  }
}

// A whole sign-in from a new browser session. options as in provider.mjs.
async function googleSignIn(claims, options = {}) {
  await setNext({ claims, ...options })
  const session = new Session()
  const { answer } = await authorize(session)
  await loadCallbackPage(session)
  const { code, state, error } = answer
  return finish(session, error ? { error, state } : { code, state })
}

function assertSignedIn(res, what) {
  assert.equal(res.status, 302, `${what}: HTTP ${res.status}`)
  assert.equal(res.path, '/project', `${what}: goes to the project list`)
  assert.ok(res.sameSite, `${what}: stays on the site`)
  assert.ok(res.userId, `${what}: the session is signed in`)
}
function assertRefused(res, reason, what) {
  assert.equal(res.status, 302, `${what}: HTTP ${res.status}`)
  assert.equal(res.path, `/login?signin_error=${reason}`, what)
  assert.ok(res.sameSite, `${what}: stays on the site`)
  assert.equal(res.userId, null, `${what}: no session`)
}

// ---- MongoDB and Redis

const mongo = new MongoClient('mongodb://mongo:27017/sharelatex', {
  serverSelectionTimeoutMS: 60_000,
})
const db = mongo.db('sharelatex')
const users = db.collection('users')
const projects = db.collection('projects')

const countUsers = (query = {}) => users.countDocuments(query)
const linkedTo = sub => ({
  thirdPartyIdentifiers: { $elemMatch: { providerId: 'google', externalUserId: sub } },
})
const holding = email => ({
  $or: [{ email }, { 'emails.email': email }],
})
async function snapshot(query) {
  const user = await users.findOne(query)
  assert.ok(user, `account ${JSON.stringify(query)} exists`)
  const owned = await projects.find({ owner_ref: user._id }).toArray()
  return JSON.stringify({ user, owned })
}
function assertLinked(user, sub) {
  assert.deepEqual(
    user.thirdPartyIdentifiers.map(({ providerId, externalUserId }) => ({ providerId, externalUserId })),
    [{ providerId: 'google', externalUserId: sub }]
  )
}

// This suite signs in more often than the login rate limits allow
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
  await waitFor(`${APP}/status`, 'the app')
  await waitFor(`${PROVIDER}/health`, 'the provider')
  await mongo.connect()
})
after(async () => {
  // run.sh looks for these in the logs
  const { codes, tokens } = await provider('GET', '/control/issued')
  const list = values => values.map(value => `${value}\n`).join('')
  fs.writeFileSync(`${WORK}/issued-codes.txt`, list(codes), { mode: 0o600 })
  fs.writeFileSync(`${WORK}/issued-tokens.txt`, list(tokens), { mode: 0o600 })
  await mongo.close()
})

// ======================================================================
describe('the login page', () => {
  test('offers Google and does not send people to the DCS password page', async () => {
    const page = await new Session().request('GET', '/login?signed_out=1')
    assert.equal(page.status, 200)
    assert.match(page.text, /href="\/oidc\/login"/)
    assert.ok(page.text.includes('Sign in with Google'))
    assert.ok(!page.text.includes('dcs.iitmandi.ac.in'))
  })

  test('shows the password form only at ?local', async () => {
    for (const [path, shown] of [['/login?signed_out=1', false], ['/login?local=1', true]]) {
      const page = await new Session().request('GET', path)
      assert.equal(page.status, 200, path)
      assert.equal(/name="password"/.test(page.text), shown, path)
      assert.match(page.text, /href="\/oidc\/login"/, path)
    }
  })

  test('goes on to Google by itself, without the account chooser', async () => {
    await setNext({ claims: person('unused@iitmandi.ac.in') })
    const session = new Session()
    const res = await session.request('GET', '/login')
    assert.equal(res.status, 302)
    assert.equal(res.location, '/oidc/login?auto=1')
    const { request } = await authorize(session, res.location)
    assert.equal(request.searchParams.get('prompt'), null)
    assert.equal(request.searchParams.get('hd'), '*')
  })

  test('a page that needs a login is reached after signing in by itself', async () => {
    const claims = person('opens-a-page@iitmandi.ac.in', { given_name: 'Opens', family_name: 'Page' })
    await setNext({ claims })
    const session = new Session()
    assert.equal((await session.request('GET', '/user/settings')).location, '/login')
    const { answer } = await authorize(session, (await session.request('GET', '/login')).location)
    const res = await finish(session, { code: answer.code, state: answer.state })
    assert.equal(res.path, '/user/settings')
    const user = await users.findOne({ email: claims.email })
    assert.deepEqual([user.first_name, user.last_name], ['Opens', 'Page'])
    assert.equal((await session.request('GET', '/login')).location, '/project')
  })

  test('answers 200 for each reason a sign-in was refused', async () => {
    for (const reason of ['account_not_allowed', 'account_conflict', 'cancelled', 'failed']) {
      const page = await new Session().request('GET', `/login?signin_error=${reason}`)
      assert.equal(page.status, 200, reason)
      assert.match(page.text, /href="\/oidc\/login"/, reason)
    }
  })

  test('does not repeat an unknown reason', async () => {
    for (const reason of ['zz-unknown-reason', '<b>zz-unknown-reason</b>']) {
      const page = await new Session().request('GET', `/login?signin_error=${encodeURIComponent(reason)}`)
      assert.equal(page.status, 200)
      assert.ok(!page.text.includes('zz-unknown-reason'))
    }
  })
})

describe('the way to Google and back', () => {
  test('/oidc/login asks Google for what the sign-in needs', async () => {
    await setNext({ claims: person('unused@iitmandi.ac.in') })
    const { request } = await authorize(new Session())
    const query = request.searchParams
    assert.equal(request.origin + request.pathname, googleEnv.OVERLEAF_OIDC_AUTHORIZATION_URL)
    assert.equal(query.get('client_id'), googleEnv.OVERLEAF_OIDC_CLIENT_ID)
    assert.equal(query.get('response_type'), 'code id_token')
    assert.equal(query.get('hd'), '*')
    assert.equal(query.get('prompt'), 'select_account')
    assert.equal(query.get('redirect_uri'), APP + CALLBACK)
    const scope = query.get('scope').split(' ')
    for (const name of ['openid', 'profile', 'email']) assert.ok(scope.includes(name), `scope ${name}`)
    assert.ok(query.get('state')?.length >= 16, 'a state')
    assert.ok(query.get('nonce')?.length >= 16, 'a nonce')

    const again = (await authorize(new Session())).request.searchParams
    assert.notEqual(again.get('state'), query.get('state'), 'a new state each time')
    assert.notEqual(again.get('nonce'), query.get('nonce'), 'a new nonce each time')
  })

  // Runs the page's own script with the given fragment and returns the address
  // it sends the browser to
  function runCallbackScript(page, fragment) {
    const scripts = [...page.text.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)].filter(
      ([, attributes, code]) => !/\ssrc=/.test(attributes) && /location/.test(code) && /hash/.test(code)
    )
    assert.equal(scripts.length, 1, 'one inline script reads the fragment')
    const [[, attributes, code]] = scripts
    const nonces = page.headers.get('content-security-policy')?.match(/'nonce-[^']+'/g)
    if (nonces) {
      const nonce = attributes.match(/nonce="([^"]+)"/)?.[1]
      assert.ok(nonces.includes(`'nonce-${nonce}'`), 'the content security policy allows the script')
    }

    const targets = []
    const go = target => targets.push(String(target))
    const location = {
      origin: APP,
      pathname: CALLBACK,
      search: '',
      hash: fragment,
      get href() {
        return APP + CALLBACK + fragment
      },
      set href(target) {
        go(target)
      },
      replace: go,
      assign: go,
    }
    const context = { location, URL, URLSearchParams }
    context.window = context
    vm.runInNewContext(code, context, { timeout: 5000 })
    assert.equal(targets.length, 1, 'the script goes to one address')
    return new URL(targets[0], APP + CALLBACK)
  }

  test('the callback page passes on only the code and the state', async () => {
    await setNext({ claims: person('unused@iitmandi.ac.in') })
    const session = new Session()
    const { fragment, answer } = await authorize(session)
    assert.match(answer.scope, /userinfo\.profile/, 'Google also sends what the proxy refuses')
    assert.ok(answer.id_token, 'and an id token')
    const target = runCallbackScript(await loadCallbackPage(session), fragment)
    assert.equal(target.origin + target.pathname, APP + CALLBACK)
    assert.equal(target.hash, '')
    const passedOn = Object.fromEntries(target.searchParams)
    assert.ok(
      Object.keys(passedOn).sort().join() === 'code,state' &&
        passedOn.code === answer.code &&
        passedOn.state === answer.state,
      'the code and the state, unchanged, and nothing else'
    )
  })

  test('the callback page passes on an error', async () => {
    await setNext({ deny: true })
    const session = new Session()
    const { fragment, answer } = await authorize(session)
    const target = runCallbackScript(await loadCallbackPage(session), fragment)
    assert.equal(target.origin + target.pathname, APP + CALLBACK)
    assert.deepEqual(Object.fromEntries(target.searchParams), {
      error: 'access_denied',
      state: answer.state,
    })
  })
})

describe('a new Google account', () => {
  const claims = person('New.Person@Students.IITMandi.ac.in', { given_name: 'New', family_name: 'Person' })
  const email = 'new.person@students.iitmandi.ac.in'
  let account

  test('the first sign-in makes one linked account', async () => {
    const count = await countUsers()
    const res = await googleSignIn(claims)
    assertSignedIn(res, 'first sign-in')
    const user = await users.findOne(linkedTo(claims.sub))
    assert.ok(user, 'an account linked to the Google id')
    account = String(user._id)
    assert.equal(res.userId, account, 'the session belongs to the new account')
    assert.equal(user.email, email, 'the address is in lower case')
    assert.deepEqual(user.emails.map(e => e.email), [email])
    assert.ok(user.emails[0].confirmedAt, 'the address is confirmed')
    assertLinked(user, claims.sub)
    assert.equal(user.first_name, 'New')
    assert.equal(user.last_name, 'Person')
    assert.equal(user.isAdmin, false)
    assert.equal(user.hashedPassword, undefined, 'no local password')
    assert.equal(await countUsers(), count + 1)
  })

  test('the next sign-in reaches the same account', async () => {
    const count = await countUsers()
    const res = await googleSignIn(claims)
    assertSignedIn(res, 'second sign-in')
    assert.equal(res.userId, account)
    assert.equal(await countUsers(), count)
  })

  test('so does one after Google changed the address, which stays as stored', async () => {
    const count = await countUsers()
    // The second address is another account's: the Google id still decides
    const other = await snapshot({ email: OTHER })
    for (const changed of ['renamed.person@iitmandi.ac.in', OTHER]) {
      const res = await googleSignIn({ ...claims, email: changed })
      assertSignedIn(res, 'sign-in with a changed address')
      assert.equal(res.userId, account)
    }
    const user = await users.findOne(linkedTo(claims.sub))
    assert.equal(user.email, email)
    assert.deepEqual(user.emails.map(e => e.email), [email])
    assert.equal(await snapshot({ email: OTHER }), other, 'the other account is untouched')
    assert.equal(await countUsers(), count)
  })

  test('a linked identity is refused once its address is not allowed or not verified', async () => {
    const before = await snapshot(linkedTo(claims.sub))
    const count = await countUsers()
    for (const change of [
      { email: 'new.person@example.com' },
      { email_verified: false },
      { email: undefined },
    ]) {
      assertRefused(await googleSignIn({ ...claims, ...change }), 'account_not_allowed', Object.keys(change)[0])
    }
    assert.equal(await snapshot(linkedTo(claims.sub)), before)
    assert.equal(await countUsers(), count)
  })

  test('another Google id with the same address is a conflict', async () => {
    const before = await snapshot(linkedTo(claims.sub))
    const count = await countUsers()
    const second = person(email)
    assertRefused(await googleSignIn(second), 'account_conflict', 'a reassigned address')
    assert.equal(await snapshot(linkedTo(claims.sub)), before)
    assert.equal(await countUsers(linkedTo(second.sub)), 0)
    assert.equal(await countUsers(), count)
  })

  test('a suspended account gets no session', async () => {
    await users.updateOne(linkedTo(claims.sub), { $set: { suspended: true } })
    try {
      const res = await googleSignIn(claims)
      assert.equal(res.userId, null, 'no session')
      assert.notEqual(res.path, '/project')
      record('suspended account (HTTP status, address)', [res.status, res.path])
    } finally {
      await users.updateOne(linkedTo(claims.sub), { $unset: { suspended: '' } })
    }
    assertSignedIn(await googleSignIn(claims), 'sign-in once the account is active again')
  })
})

describe('an existing local account', () => {
  test('is linked on the first Google sign-in and keeps its data', async () => {
    const local = await passwordSignIn(STAFF, passwords[STAFF])
    assert.ok(local.userId, 'local sign-in')
    await local.session.csrf('/project')
    const made = await local.session.request('POST', '/project/new', {
      json: { projectName: 'Staff thesis', template: 'none', _csrf: local.session.token },
    })
    assert.equal(made.status, 200, `new project: HTTP ${made.status}`)

    const kept = user => {
      const { _id, email, isAdmin, signUpDate } = user
      const emails = user.emails.map(e => e.email)
      return JSON.stringify({ _id, email, emails, isAdmin, signUpDate })
    }
    const before = await users.findOne({ email: STAFF })
    const owned = () => projects.find({ owner_ref: before._id }).toArray()
    const projectsBefore = JSON.stringify(await owned())
    const count = await countUsers()
    // Google may write the address in another letter case
    const claims = person('Local-Staff@IITMandi.ac.in')
    for (const what of ['first Google sign-in', 'second Google sign-in']) {
      const res = await googleSignIn(claims)
      assertSignedIn(res, what)
      assert.equal(res.userId, String(before._id))
    }
    const linked = await users.findOne({ email: STAFF })
    assertLinked(linked, claims.sub)
    assert.ok(kept(linked) === kept(before), 'address and rights are kept')
    assert.equal(linked.hashedPassword, undefined, 'the old password is removed')
    // OVERLEAF_OIDC_UPDATE_USER_DETAILS_ON_LOGIN, as on the server
    assert.equal(linked.first_name, 'Test')
    assert.equal(linked.last_name, 'Person')
    assert.equal((await owned()).length, 1)
    assert.equal(JSON.stringify(await owned()), projectsBefore, 'the project is kept')
    assert.equal(await countUsers(), count)

    const again = await passwordSignIn(STAFF, passwords[STAFF])
    assert.equal(again.userId, null, 'and signs nobody in')
    const old = await local.session.request('GET', '/project')
    assert.notEqual(old.status, 200, 'the old session has ended')
  })

  test('an administrator stays one', async () => {
    const claims = person(SITE_ADMIN)
    const res = await googleSignIn(claims)
    assertSignedIn(res, 'administrator')
    const user = await users.findOne({ email: SITE_ADMIN })
    assert.equal(res.userId, String(user._id))
    assertLinked(user, claims.sub)
    assert.equal(user.isAdmin, true)
    assert.equal((await res.session.request('GET', '/admin')).status, 200)
  })

  test('an address that is only a secondary one of an account is a conflict', async () => {
    const before = await snapshot({ email: ALIAS_OWNER })
    const count = await countUsers()
    assertRefused(await googleSignIn(person(ALIAS)), 'account_conflict', 'secondary address')
    assert.equal(await snapshot({ email: ALIAS_OWNER }), before)
    assert.equal(await countUsers(), count)
  })

  test('an address stored in another letter case gets no second account', async () => {
    const stored = 'Legacy.Case@Students.IITMandi.ac.in'
    await users.insertOne({
      email: stored,
      emails: [{ email: stored, createdAt: new Date() }],
      first_name: 'Legacy',
      last_name: 'Case',
      loginEpoch: 0,
    })
    const count = await countUsers()
    assertRefused(await googleSignIn(person(stored)), 'account_conflict', 'another letter case')
    assert.equal(await countUsers(), count)
    assert.equal(await countUsers(holding(stored.toLowerCase())), 0)
  })
})

describe('no Google claim makes an administrator', () => {
  const adminClaims = {
    isAdmin: true,
    is_admin: true,
    admin: true,
    role: 'admin',
    roles: ['admin'],
    groups: ['admin', 'administrators'],
  }

  test('neither for a new account nor for an existing one', async () => {
    const admins = await countUsers({ isAdmin: true })
    for (const email of ['would-be-admin@iitmandi.ac.in', OTHER]) {
      const res = await googleSignIn(person(email, adminClaims))
      assertSignedIn(res, email)
      assert.notEqual((await users.findOne({ email })).isAdmin, true)
      assert.notEqual((await res.session.request('GET', '/admin')).status, 200, `${email} on /admin`)
    }
    assert.equal(await countUsers({ isAdmin: true }), admins)
  })
})

describe('refused sign-ins make no account and no session', () => {
  let count
  before(async () => {
    count = await countUsers()
  })
  async function refused(reason, claims, options) {
    const res = await googleSignIn(claims, options)
    assertRefused(res, reason, `${claims.email} ${JSON.stringify(options || {})}`)
    assert.equal(await countUsers(), count, 'no new account')
    assert.equal(await countUsers(linkedTo(claims.sub)), 0, 'no new link')
    return res
  }

  test('an address outside the allowed domains', async () => {
    for (const email of [
      'someone@gmail.com',
      'someone@example.com',
      'someone@iitmandi.ac.in.example.com',
      'someone@not-iitmandi.ac.in',
      'someone@other.iitmandi.ac.in',
      'someone@iitmandi.ac.in@example.com',
    ]) {
      // The hosted domain alone must not let the address in
      await refused('account_not_allowed', person(email, { hd: 'iitmandi.ac.in' }))
    }
  })

  test('a missing or unverified address', async () => {
    await refused('account_not_allowed', person(undefined))
    for (const verified of [false, 'false', undefined, null]) {
      await refused('account_not_allowed', person('unverified@iitmandi.ac.in', { email_verified: verified }))
    }
    // It must not reach the local account that has the address either
    const before = await snapshot({ email: RECOVERY_ADMIN })
    // A personal Google account made on an Institute address has no hd
    await refused('account_not_allowed', person('personal@iitmandi.ac.in', { hd: undefined }))
    await refused('account_not_allowed', person('other@iitmandi.ac.in', { hd: 'example.com' }))
    await refused('account_not_allowed', person(RECOVERY_ADMIN))
    assert.equal(await snapshot({ email: RECOVERY_ADMIN }), before)
    const admin = await snapshot({ email: SITE_ADMIN })
    await refused('account_not_allowed', person(SITE_ADMIN, { email_verified: false }))
    assert.equal(await snapshot({ email: SITE_ADMIN }), admin)
  })

  test('the person cancels', async () => {
    await refused('cancelled', person('cancels@iitmandi.ac.in'), { deny: true })
  })

  test('an id token for someone else', async () => {
    const claims = person('wrong-token@iitmandi.ac.in')
    const anHourAgo = Math.floor(Date.now() / 1000) - 3600
    for (const idToken of [
      { nonce: 'another-nonce' },
      { nonce: null },
      { aud: 'another-client.apps.google.test' },
      { iss: 'http://not-google.test' },
      { iat: anHourAgo - 3600, exp: anHourAgo },
    ]) {
      await refused('failed', claims, { idToken })
    }
    // OpenID Connect Core 5.3.2: userinfo must be about the same person
    await refused('failed', claims, { userInfo: { sub: '100000000000001' } })
  })

  test('the token endpoint fails', async () => {
    for (const token of ['error', 'reset', 'no-id-token', 'hang']) {
      const res = await refused('failed', person('token-fails@iitmandi.ac.in'), { token })
      assert.ok(res.ms < 30_000, `${token}: answered in ${res.ms} ms`)
      record(`token endpoint ${token}: answer time (ms)`, res.ms)
    }
  })

  test('a wrong or missing state', async () => {
    await setNext({ claims: person('wrong-state@iitmandi.ac.in') })
    const attempts = [
      ['a wrong state', ({ code }) => ({ code, state: 'wrong-state' })],
      ['no state', ({ code }) => ({ code })],
      ['an empty state', ({ code }) => ({ code, state: '' })],
    ]
    for (const [what, params] of attempts) {
      const session = new Session()
      const { answer } = await authorize(session)
      assertRefused(await finish(session, params(answer)), 'failed', what)
    }
    assert.equal(await countUsers(), count)
  })

  test("another browser's code and state", async () => {
    await setNext({ claims: person('other-browser@iitmandi.ac.in') })
    const { code, state } = (await authorize(new Session())).answer
    assertRefused(await finish(new Session(), { code, state }), 'failed', 'a browser that asked for nothing')
    const session = new Session()
    await authorize(session)
    assertRefused(await finish(session, { code, state }), 'failed', 'a browser with a sign-in of its own')
    assert.equal(await countUsers(), count)
  })
})

describe('parallel sign-ins', () => {
  async function parallel(claims, times) {
    await setNext({ claims })
    const ready = await Promise.all(
      Array.from({ length: times }, async () => {
        const session = new Session()
        const { code, state } = (await authorize(session)).answer
        return { session, params: { code, state } }
      })
    )
    const results = await Promise.all(ready.map(({ session, params }) => finish(session, params)))
    const signedIn = results.filter(res => res.userId)
    record('parallel sign-ins (signed in, of)', [signedIn.length, times])
    assert.ok(signedIn.length > 0, 'at least one signs in')
    for (const res of results) {
      if (res.userId) assertSignedIn(res, 'parallel sign-in')
      else {
        // One that looks between the account's making and its linking may see
        // a conflict instead
        const reason = res.path === '/login?signin_error=account_conflict' ? 'account_conflict' : 'failed'
        assertRefused(res, reason, 'parallel sign-in that lost')
      }
    }
    assert.equal(await countUsers(linkedTo(claims.sub)), 1, 'one linked account')
    const user = await users.findOne(linkedTo(claims.sub))
    assertLinked(user, claims.sub)
    assert.ok(signedIn.every(res => res.userId === String(user._id)), 'all in the same account')
    const again = await googleSignIn(claims)
    assertSignedIn(again, 'sign-in after the parallel ones')
    assert.equal(again.userId, String(user._id))
  }

  test('eight parallel first sign-ins make one account', async () => {
    const count = await countUsers()
    const claims = person('parallel@students.iitmandi.ac.in')
    await parallel(claims, 8)
    assert.equal(await countUsers(), count + 1)
    assert.equal(await countUsers(holding(claims.email)), 1)
  })
})

describe('local passwords', () => {
  test('a local administrator still signs in, for recovery', async () => {
    const res = await passwordSignIn(RECOVERY_ADMIN, passwords[RECOVERY_ADMIN])
    assert.equal(res.status, 200, `HTTP ${res.status}`)
    const user = await users.findOne({ email: RECOVERY_ADMIN })
    assert.equal(res.userId, String(user._id))
    assert.equal((await res.session.request('GET', '/admin')).status, 200)
    const wrong = await passwordSignIn(RECOVERY_ADMIN, crypto.randomBytes(12).toString('hex'))
    assert.equal(wrong.status, 401)
    assert.equal(wrong.userId, null)
  })

  test('a roll number is no longer a way in', async () => {
    const count = await countUsers()
    const res = await passwordSignIn('b00001', crypto.randomBytes(12).toString('hex'))
    assert.ok([400, 401].includes(res.status), `HTTP ${res.status}`)
    assert.equal(res.userId, null)
    assert.equal(await countUsers(), count)
  })
})

describe('log out', () => {
  test('ends the session on this site and shows no token', async () => {
    const signIns = {
      google: await googleSignIn(person('logs-out@iitmandi.ac.in')),
      local: await passwordSignIn(RECOVERY_ADMIN, passwords[RECOVERY_ADMIN]),
    }
    for (const [what, { session, userId }] of Object.entries(signIns)) {
      assert.ok(userId, `${what}: signed in`)
      await session.csrf('/project')
      const old = new Session()
      old.cookies = new Map(session.cookies)
      const res = await session.request('POST', '/logout', { form: { _csrf: session.token } })
      assert.equal(res.status, 302, `${what}: HTTP ${res.status}`)
      assert.equal(new URL(res.location, APP).href, `${APP}/login?signed_out=1`, `${what}: stays signed out`)
      assert.ok(!/id_token/.test(res.location), `${what}: no id token parameter`)
      const { tokens } = await provider('GET', '/control/issued')
      assert.ok(!tokens.some(token => res.location.includes(token)), `${what}: no token`)
      assert.equal(await session.userId(), null, `${what}: signed out`)
      assert.equal(await old.userId(), null, `${what}: the old cookies are signed out`)
    }
  })
})

// Last: every token request above went through the provider's checks
test('the app sent the right client, secret, redirect address and a fresh code each time', async () => {
  const { codes, tokens, tokenRefusals } = await provider('GET', '/control/issued')
  assert.ok(codes.length > 0 && tokens.length > 0)
  assert.deepEqual(tokenRefusals, [])
})
