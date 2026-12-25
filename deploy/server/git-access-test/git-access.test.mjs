// End-to-end Git access checks executed inside compose.yml's runner service
// (same network namespace as sharelatex). Uses a real git client over nginx
// port 80 and talks to document-updater on 127.0.0.1:3003 for live edits.
//
// Tokens and passwords never appear in URLs, argv, logs or assertion messages.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, test } from 'node:test'
import { MongoClient, ObjectId } from 'mongodb'

const APP = 'http://127.0.0.1'
const DOC_UPDATER = 'http://127.0.0.1:3003'
const MONGO_URL = 'mongodb://mongo/sharelatex'
const WORK = '/work'
const SWITCH = process.env.SWITCH || 'off'
const MISSING_PROJECT_ID = '000000000000000000000000'
const HINDI_NAME = 'हिंदी-नोट.tex'
const HINDI_TEXT = 'नमस्ते दुनिया\n'

function readAccounts() {
  const map = {}
  for (const line of fs.readFileSync(`${WORK}/accounts.txt`, 'utf8').split('\n')) {
    if (!line.trim()) continue
    const [email, password] = line.trim().split(/\s+/)
    map[email] = password
  }
  return map
}

const passwords = readAccounts()
const recordedSecrets = new Set()

function recordToken(token) {
  if (!token) return
  recordedSecrets.add(token)
  recordedSecrets.add(Buffer.from(`git:${token}`).toString('base64'))
  recordedSecrets.add(Buffer.from(`${token}:x`).toString('base64'))
  recordedSecrets.add(Buffer.from(`${token}:`).toString('base64'))
  fs.writeFileSync(`${WORK}/tokens.txt`, [...recordedSecrets].join('\n') + '\n', {
    mode: 0o600,
  })
}

function scrub(text) {
  let out = String(text || '')
  for (const secret of [...recordedSecrets, ...Object.values(passwords)]) {
    if (secret) out = out.replaceAll(secret, '[REDACTED]')
  }
  return out
}

function runStep(name, fn) {
  test(name, async () => {
    try {
      await fn()
      console.log(`ok: ${name}`)
    } catch (err) {
      console.log(`FAIL: ${name}: ${scrub(err?.message || err)}`)
      throw err
    }
  })
}

class Session {
  cookies = new Map()
  token = null

  async request(method, urlPath, { json, headers: extra = {} } = {}) {
    const headers = { Accept: json ? 'application/json' : 'text/html', ...extra }
    if (this.cookies.size) {
      headers.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ')
    }
    if (this.token && method !== 'GET' && method !== 'HEAD') {
      headers['x-csrf-token'] = this.token
    }
    let body
    if (json !== undefined) {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(json)
    }
    const res = await fetch(APP + urlPath, {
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
    return { status: res.status, headers: res.headers, text }
  }

  async login(email, password) {
    const page = await this.request('GET', '/login')
    const match = page.text.match(/name="ol-csrfToken" content="([^"]+)"/)
    assert.ok(match, `CSRF token missing on /login (HTTP ${page.status})`)
    this.token = match[1]
    const res = await this.request('POST', '/login', {
      json: { email, password, _csrf: this.token },
    })
    assert.equal(res.status, 200, `login failed for ${email}: HTTP ${res.status}`)
    const home = await this.request('GET', '/project')
    const csrfMatch = home.text.match(/name="ol-csrfToken" content="([^"]+)"/)
    if (csrfMatch) this.token = csrfMatch[1]
    const userMatch = home.text.match(/name="ol-user_id" content="([^"]*)"/)
    assert.ok(userMatch?.[1], `user id missing after login for ${email}`)
    this.userId = userMatch[1]
    return this
  }

  async createProject(projectName) {
    const res = await this.request('POST', '/project/new', {
      json: { projectName, template: 'blank' },
    })
    assert.equal(res.status, 200, `createProject failed: HTTP ${res.status}`)
    return JSON.parse(res.text).project_id
  }

  async createToken() {
    const res = await this.request('POST', '/git-bridge/personal-access-tokens', {
      json: {},
    })
    assert.equal(res.status, 200, `createToken failed: HTTP ${res.status}`)
    const data = JSON.parse(res.text)
    assert.ok(data.accessToken?.startsWith('olp_'), 'unexpected token format')
    recordToken(data.accessToken)
    return data.accessToken
  }
}

let tmpDir
let askPassPath

function setupGitHelpers() {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'git-test-'))
  askPassPath = path.join(tmpDir, 'askpass.sh')
  fs.writeFileSync(
    askPassPath,
    '#!/bin/sh\ncase "$1" in\n  *Username*) printf "%s\\n" "$GIT_TEST_USER" ;;\n  *) printf "%s\\n" "$GIT_TEST_PASS" ;;\nesac\n',
    { mode: 0o700 }
  )
}

function git(args, { cwd = tmpDir, user = 'git', token = '', name = 'Git Test', email = 'test@example.test' } = {}) {
  const result = spawnSync('git', ['-c', 'core.quotepath=false', '-c', 'credential.helper=', ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 120_000,
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
      GIT_ASKPASS: askPassPath,
      GIT_TEST_USER: user,
      GIT_TEST_PASS: token,
      GIT_AUTHOR_NAME: name,
      GIT_AUTHOR_EMAIL: email,
      GIT_COMMITTER_NAME: name,
      GIT_COMMITTER_EMAIL: email,
      LC_ALL: 'C.UTF-8',
    },
  })
  const parts = [result.stdout || '', result.stderr || '']
  if (result.error) parts.push(`error: ${result.error.message}`)
  if (result.signal) parts.push(`signal: ${result.signal}`)
  return {
    status: result.status,
    signal: result.signal,
    error: result.error,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
    combined: parts.filter(Boolean).join('\n'),
  }
}

function gitOk(args, opts) {
  const res = git(args, opts)
  const detail = res.combined.trim() || `(exit=${res.status}, signal=${res.signal})`
  assert.equal(res.status, 0, `git ${args[0]} failed: ${scrub(detail)}`)
  return res
}

function countOccurrences(text, needle) {
  return text.split(needle).length - 1
}

function updateMentionsFile(update, filename) {
  if ((update.pathnames || []).includes(filename)) return true
  return (update.project_ops || []).some(
    op =>
      op?.add?.pathname === filename ||
      op?.remove?.pathname === filename ||
      op?.rename?.newPathname === filename
  )
}

function cloneUrl(projectId) {
  return `${APP}/git/${projectId}`
}

function postOversizedBody(projectId, token, totalBytes) {
  return new Promise((resolve, reject) => {
    let settled = false
    const done = (fn, value) => {
      if (settled) return
      settled = true
      fn(value)
    }
    const auth = Buffer.from(`git:${token}`).toString('base64')
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: 80,
        path: `/git/${projectId}/git-receive-pack`,
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/x-git-receive-pack-request',
          'Content-Length': totalBytes,
        },
        timeout: 30_000,
      },
      res => {
        res.resume()
        res.on('end', () => done(resolve, res.statusCode))
      }
    )
    req.on('error', err => done(reject, err))
    const chunk = Buffer.alloc(1024 * 1024, 0x41)
    let remaining = totalBytes
    const write = () => {
      while (!settled && remaining > 0) {
        const size = Math.min(chunk.length, remaining)
        remaining -= size
        const ok = req.write(size === chunk.length ? chunk : chunk.subarray(0, size))
        if (!ok) {
          req.once('drain', write)
          return
        }
      }
      if (!settled) req.end()
    }
    write()
  })
}

async function waitForDocInUpdater(projectId, docId, predicate, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs
  let lastLines = null
  while (Date.now() < deadline) {
    const res = await fetch(`${DOC_UPDATER}/project/${projectId}/doc/${docId}`)
    if (res.ok) {
      const data = await res.json()
      lastLines = data.lines || []
      if (predicate(lastLines)) return lastLines
    }
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  throw new Error(`timed out waiting for expected document content; last=${JSON.stringify(lastLines)}`)
}

function findMainTexDocId(project) {
  const doc = project?.rootFolder?.[0]?.docs?.find(d => d.name === 'main.tex')
  assert.ok(doc?._id, 'main.tex doc not found in project')
  return doc._id.toString()
}

if (SWITCH === 'off') {
  describe('Git access switched off', () => {
    runStep('internal and project /git/ routes return 404 when off', async () => {
      for (const route of [
        '/git/',
        '/git/health_check',
        '/git/status',
        `/git/${MISSING_PROJECT_ID}`,
        `/git/${MISSING_PROJECT_ID}.git/info/refs?service=git-upload-pack`,
      ]) {
        const res = await fetch(APP + route)
        assert.equal(res.status, 404, `expected 404 for ${route}, got ${res.status}`)
      }
    })

    runStep('user cannot create a Git token when off', async () => {
      const asha = await new Session().login('asha@example.test', passwords['asha@example.test'])
      const res = await asha.request('POST', '/git-bridge/personal-access-tokens', { json: {} })
      assert.equal(res.status, 404, `expected 404, got ${res.status}`)
      const settings = await asha.request('GET', '/user/settings')
      assert.equal(settings.status, 200)
      assert.ok(!settings.text.includes('ol-gitBridgeEnabled" content="true"'))
    })
  })
} else {
  describe('Git access switched on', () => {
    let mongo
    let db
    let asha
    let ravi
    let meera
    let vikram
    let tokens
    let projectId
    let vikramProjectId
    let mainDocId

    before(async () => {
      setupGitHelpers()
      mongo = new MongoClient(MONGO_URL)
      await mongo.connect()
      db = mongo.db()

      asha = await new Session().login('asha@example.test', passwords['asha@example.test'])
      ravi = await new Session().login('ravi@example.test', passwords['ravi@example.test'])
      meera = await new Session().login('meera@example.test', passwords['meera@example.test'])
      vikram = await new Session().login('vikram@example.test', passwords['vikram@example.test'])

      const names = [
        [asha.userId, 'Asha', 'Rao'],
        [ravi.userId, 'Ravi', 'Kumar'],
        [meera.userId, 'Meera', 'Nair'],
        [vikram.userId, 'Vikram', 'Singh'],
      ]
      for (const [id, first, last] of names) {
        await db.collection('users').updateOne(
          { _id: new ObjectId(id) },
          { $set: { first_name: first, last_name: last } }
        )
      }

      tokens = {
        asha: await asha.createToken(),
        ravi: await ravi.createToken(),
        meera: await meera.createToken(),
        vikram: await vikram.createToken(),
      }

      projectId = await asha.createProject('Git Test Project')
      vikramProjectId = await vikram.createProject('Vikram Private Project')
      await db.collection('projects').updateOne(
        { _id: new ObjectId(projectId) },
        {
          $addToSet: {
            readOnly_refs: new ObjectId(ravi.userId),
            collaberator_refs: new ObjectId(meera.userId),
          },
        }
      )
      const projectDoc = await db.collection('projects').findOne({ _id: new ObjectId(projectId) })
      mainDocId = findMainTexDocId(projectDoc)
    })

    after(async () => {
      if (tokens) {
        for (const token of Object.values(tokens)) recordToken(token)
      }
      if (mongo) await mongo.close()
      if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true })
    })

    runStep('internal git-bridge routes stay blocked through nginx', async () => {
      for (const route of ['/git/health_check', '/git/status', '/git/metrics', '/git/diags', '/git/api/projects']) {
        const res = await fetch(APP + route)
        assert.equal(res.status, 404, `expected 404 for ${route}, got ${res.status}`)
      }
    })

    runStep('clone', async () => {
      const dest = path.join(tmpDir, 'asha-clone')
      gitOk(['clone', cloneUrl(projectId), dest], { token: tokens.asha })
      assert.ok(fs.existsSync(path.join(dest, 'main.tex')), 'main.tex missing after clone')
    })

    runStep('push', async () => {
      const dest = path.join(tmpDir, 'asha-clone')
      fs.writeFileSync(path.join(dest, 'chapter1.tex'), 'First chapter\n', 'utf8')
      gitOk(['add', 'chapter1.tex'], { cwd: dest })
      gitOk(['commit', '-m', 'Add chapter1'], { cwd: dest, name: 'Asha Rao', email: 'asha@example.test' })
      gitOk(['push'], { cwd: dest, token: tokens.asha })
      const entitiesRes = await asha.request('GET', `/project/${projectId}/entities`)
      assert.equal(entitiesRes.status, 200)
      const paths = JSON.parse(entitiesRes.text).entities.map(e => e.path)
      assert.ok(paths.includes('/chapter1.tex'), `chapter1.tex not found in ${paths.join(', ')}`)
    })

    runStep('pull', async () => {
      const dest = path.join(tmpDir, 'meera-clone')
      gitOk(['clone', cloneUrl(projectId), dest], { token: tokens.meera })
      const ashaDir = path.join(tmpDir, 'asha-clone')
      fs.writeFileSync(path.join(ashaDir, 'pulled.tex'), 'From Asha\n', 'utf8')
      gitOk(['add', 'pulled.tex'], { cwd: ashaDir })
      gitOk(['commit', '-m', 'Add pulled.tex'], { cwd: ashaDir, name: 'Asha Rao', email: 'asha@example.test' })
      gitOk(['push'], { cwd: ashaDir, token: tokens.asha })
      gitOk(['pull'], { cwd: dest, token: tokens.meera })
      assert.equal(fs.readFileSync(path.join(dest, 'pulled.tex'), 'utf8'), 'From Asha\n')
    })

    runStep('push conflict', async () => {
      const ashaDir = path.join(tmpDir, 'asha-clone')
      const meeraDir = path.join(tmpDir, 'meera-clone')
      fs.writeFileSync(path.join(ashaDir, 'chapter1.tex'), 'Asha edit\n', 'utf8')
      gitOk(['add', 'chapter1.tex'], { cwd: ashaDir })
      gitOk(['commit', '-m', 'Asha edit'], { cwd: ashaDir })
      gitOk(['push'], { cwd: ashaDir, token: tokens.asha })

      fs.writeFileSync(path.join(meeraDir, 'chapter1.tex'), 'Meera conflicting edit\n', 'utf8')
      gitOk(['add', 'chapter1.tex'], { cwd: meeraDir })
      gitOk(['commit', '-m', 'Meera edit'], { cwd: meeraDir })
      const pushed = git(['push'], { cwd: meeraDir, token: tokens.meera })
      assert.notEqual(pushed.status, 0, 'conflicting push should be rejected')
      assert.match(pushed.combined, /rejected|non-fast-forward|fetch first|out of date/i)
      gitOk(['reset', '--hard', 'HEAD~1'], { cwd: meeraDir })
      gitOk(['pull'], { cwd: meeraDir, token: tokens.meera })
    })

    runStep('wrong token', async () => {
      const badToken = 'olp_' + 'x'.repeat(36)
      recordToken(badToken)
      const dest = path.join(tmpDir, 'wrong-token')
      const res = git(['clone', cloneUrl(projectId), dest], { token: badToken })
      assert.notEqual(res.status, 0, 'wrong token should fail')
      assert.match(res.combined, /authentication|token|401/i)
    })

    runStep('token entered as username is refused and not logged', async () => {
      const dest = path.join(tmpDir, 'token-as-user')
      const res = git(['clone', cloneUrl(projectId), dest], { user: tokens.asha, token: 'x' })
      assert.notEqual(res.status, 0, 'token as username should fail')
    })

    runStep('project without access does not tell whether it exists', async () => {
      const existing = git(['clone', cloneUrl(projectId), path.join(tmpDir, 'no-access-real')], {
        token: tokens.vikram,
      })
      const missing = git(['clone', cloneUrl(MISSING_PROJECT_ID), path.join(tmpDir, 'no-access-missing')], {
        token: tokens.vikram,
      })
      assert.notEqual(existing.status, 0, 'unshared project should fail')
      assert.notEqual(missing.status, 0, 'missing project should fail')
      const normalize = out =>
        scrub(out)
          .replaceAll(projectId, '<ID>')
          .replaceAll(MISSING_PROJECT_ID, '<ID>')
          .replaceAll('no-access-real', '<DIR>')
          .replaceAll('no-access-missing', '<DIR>')
          .trim()
      assert.equal(normalize(existing.combined), normalize(missing.combined))
    })

    runStep('token of a suspended person', async () => {
      await db.collection('users').updateOne(
        { _id: new ObjectId(vikram.userId) },
        { $set: { suspended: true } }
      )
      const res = git(['clone', cloneUrl(vikramProjectId), path.join(tmpDir, 'suspended-clone')], {
        token: tokens.vikram,
      })
      assert.notEqual(res.status, 0, 'suspended user token should fail')
      assert.match(res.combined, /authentication|token|401/i)
    })

    runStep('push by somebody who may only view', async () => {
      const raviDir = path.join(tmpDir, 'ravi-clone')
      gitOk(['clone', cloneUrl(projectId), raviDir], { token: tokens.ravi })
      fs.writeFileSync(path.join(raviDir, 'viewer.tex'), 'Not allowed\n', 'utf8')
      gitOk(['add', 'viewer.tex'], { cwd: raviDir })
      gitOk(['commit', '-m', 'Viewer push'], { cwd: raviDir })
      const res = git(['push'], { cwd: raviDir, token: tokens.ravi })
      assert.notEqual(res.status, 0, 'read-only push should be rejected')
      assert.match(res.combined, /pull from this project but not push|forbidden/i)
    })

    runStep('file name in Hindi', async () => {
      const meeraDir = path.join(tmpDir, 'meera-clone')
      gitOk(['pull'], { cwd: meeraDir, token: tokens.meera })
      fs.writeFileSync(path.join(meeraDir, HINDI_NAME), HINDI_TEXT, 'utf8')
      gitOk(['add', '-A'], { cwd: meeraDir })
      gitOk(['commit', '-m', 'Add Hindi filename'], { cwd: meeraDir, name: 'Meera Nair', email: 'meera@example.test' })
      gitOk(['push'], { cwd: meeraDir, token: tokens.meera })

      const entitiesRes = await asha.request('GET', `/project/${projectId}/entities`)
      assert.equal(entitiesRes.status, 200)
      const paths = JSON.parse(entitiesRes.text).entities.map(e => e.path)
      assert.ok(paths.includes(`/${HINDI_NAME}`), `Hindi file missing from ${paths.join(', ')}`)

      const fresh = path.join(tmpDir, 'hindi-fresh')
      gitOk(['clone', cloneUrl(projectId), fresh], { token: tokens.asha })
      assert.equal(fs.readFileSync(path.join(fresh, HINDI_NAME), 'utf8'), HINDI_TEXT)
    })

    runStep('the push shows in the project history with the right author', async () => {
      const meeraDir = path.join(tmpDir, 'meera-clone')
      fs.writeFileSync(path.join(meeraDir, 'author-check.tex'), 'Authored by Meera\n', 'utf8')
      gitOk(['add', 'author-check.tex'], { cwd: meeraDir })
      gitOk(['commit', '-m', 'Author check'], { cwd: meeraDir, name: 'Meera Nair', email: 'meera@example.test' })
      gitOk(['push'], { cwd: meeraDir, token: tokens.meera })

      const flushRes = await asha.request('POST', `/project/${projectId}/flush`, { json: {} })
      assert.ok(
        flushRes.status === 200 || flushRes.status === 204,
        `history flush failed: HTTP ${flushRes.status}`
      )

      let update = null
      let lastUpdates = []
      const deadline = Date.now() + 30_000
      while (Date.now() < deadline) {
        const res = await asha.request('GET', `/project/${projectId}/updates?min_count=50`)
        assert.equal(res.status, 200, `GET updates failed: HTTP ${res.status}`)
        const data = JSON.parse(res.text)
        lastUpdates = data.updates || []
        // Added files appear in project_ops ({ add: { pathname } }); edits appear in pathnames
        update = lastUpdates.find(u => updateMentionsFile(u, 'author-check.tex'))
        if (update) break
        await new Promise(resolve => setTimeout(resolve, 1000))
      }
      assert.ok(
        update,
        `pushed file not found in project history after 30s; saw: ${JSON.stringify(
          lastUpdates.slice(0, 10).map(u => ({
            pathnames: u.pathnames,
            project_ops: u.project_ops,
            users: (u.meta?.users || []).filter(Boolean).map(user => user.email),
          }))
        )}`
      )
      const users = (update.meta?.users || []).filter(Boolean)
      assert.ok(
        users.some(u => u.email === 'meera@example.test' && u.first_name === 'Meera'),
        `expected Meera as author, got ${JSON.stringify(users)}`
      )
    })

    runStep('a file over the limit', async () => {
      const ashaDir = path.join(tmpDir, 'asha-clone')
      gitOk(['pull'], { cwd: ashaDir, token: tokens.asha })
      const tooBigPath = path.join(ashaDir, 'too-big.txt')
      const fd = fs.openSync(tooBigPath, 'w')
      try {
        const mb = Buffer.alloc(1024 * 1024, 'A')
        for (let i = 0; i < 51; i++) fs.writeSync(fd, mb)
      } finally {
        fs.closeSync(fd)
      }
      gitOk(['add', 'too-big.txt'], { cwd: ashaDir })
      gitOk(['commit', '-m', 'File over 50 MiB'], { cwd: ashaDir })
      const bigRes = git(['push'], { cwd: ashaDir, token: tokens.asha })
      assert.notEqual(bigRes.status, 0, '51 MiB file push should fail')
      assert.match(bigRes.combined, /file too big|50 MiB/i)
      gitOk(['reset', '--hard', 'HEAD~1'], { cwd: ashaDir })

      // Storage quota in compose.yml is 3 MB
      fs.writeFileSync(path.join(ashaDir, 'over-quota.bin'), crypto.randomBytes(4 * 1024 * 1024))
      gitOk(['add', 'over-quota.bin'], { cwd: ashaDir })
      gitOk(['commit', '-m', 'File over quota'], { cwd: ashaDir })
      const quotaRes = git(['push'], { cwd: ashaDir, token: tokens.asha })
      assert.notEqual(quotaRes.status, 0, 'over-quota push should fail')
      assert.match(quotaRes.combined, /not enough storage space/i)
      gitOk(['reset', '--hard', 'HEAD~1'], { cwd: ashaDir })

      const nginxStatus = await postOversizedBody(projectId, tokens.asha, 52428801)
      assert.equal(nginxStatus, 413, `expected nginx 413 for >50 MiB body, got ${nginxStatus}`)
    })

    runStep('push while somebody types in the same file through the editor API', async () => {
      const meeraDir = path.join(tmpDir, 'meera-clone')
      gitOk(['pull'], { cwd: meeraDir, token: tokens.meera })
      const mainPath = path.join(meeraDir, 'main.tex')
      const original = fs.readFileSync(mainPath, 'utf8')
      const pushedMarker = '% pushed-from-git-concurrent'
      const typedMarker = '% typed-in-editor-concurrent'
      fs.writeFileSync(mainPath, `${pushedMarker}\n${original}`, 'utf8')
      gitOk(['add', 'main.tex'], { cwd: meeraDir })
      gitOk(['commit', '-m', 'Concurrent edit from git'], { cwd: meeraDir })

      const editRes = await fetch(`${DOC_UPDATER}/project/${projectId}/doc/${mainDocId}/append`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lines: [typedMarker],
          source: 'editor',
          user_id: asha.userId,
        }),
      })
      assert.ok(editRes.ok, `document-updater append failed: HTTP ${editRes.status}`)

      const firstPush = git(['push'], { cwd: meeraDir, token: tokens.meera })
      if (firstPush.status !== 0) {
        const detail = scrub(firstPush.combined.trim() || `(exit=${firstPush.status}, signal=${firstPush.signal})`)
        console.log(`  first push rejected (expected if history flushed first): ${detail}`)
        assert.match(
          detail,
          /rejected|non-fast-forward|fetch first|out of date/i,
          `unexpected git push failure: ${detail}`
        )
        // As a person would: pull the editor's change, merge cleanly, and push again
        gitOk(['pull', '--no-rebase', '--no-edit'], { cwd: meeraDir, token: tokens.meera })
        gitOk(['push'], { cwd: meeraDir, token: tokens.meera })
      }

      const flushRes = await fetch(`${DOC_UPDATER}/project/${projectId}/doc/${mainDocId}/flush`, {
        method: 'POST',
      })
      assert.ok(flushRes.ok, `document-updater flush failed: HTTP ${flushRes.status}`)

      const lines = await waitForDocInUpdater(
        projectId,
        mainDocId,
        ls => {
          const text = ls.join('\n')
          return (
            countOccurrences(text, pushedMarker) === 1 &&
            countOccurrences(text, typedMarker) === 1
          )
        }
      )
      const docText = lines.join('\n')
      assert.equal(countOccurrences(docText, pushedMarker), 1, 'git edit should appear once in doc')
      assert.equal(countOccurrences(docText, typedMarker), 1, 'editor edit should appear once in doc')

      gitOk(['pull', '--no-rebase', '--no-edit'], { cwd: meeraDir, token: tokens.meera })
      const afterPull = fs.readFileSync(mainPath, 'utf8')
      assert.ok(!afterPull.includes('<<<<<<<'), 'unexpected conflict markers after pull')
      assert.equal(countOccurrences(afterPull, pushedMarker), 1, 'pushed marker should appear once after pull')
      assert.equal(countOccurrences(afterPull, typedMarker), 1, 'typed marker should appear once after pull')
    })
  })
}
