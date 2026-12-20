// The Institute proxy in front of the public address refuses, with its own
// 403 or 413 page, PUT and DELETE, request bodies containing `${` or `$(`,
// and non-upload request bodies of 128 KiB or more (deploy/server/README.md,
// "Request methods" and "Request bodies"). These tests keep GitHub sync usable
// behind it: the browser code reaches the server only through the fetch-json
// helpers (which send DELETE as POST with `_method` and base64-encode risky
// bodies), and the module's routes accept what those helpers send.
import fs from 'node:fs'
import Path from 'node:path'
import { fileURLToPath } from 'node:url'
import express from 'express'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  BODY_ENCODING_BASE64,
  BODY_ENCODING_HEADER,
} from '../../../../shared/encoded-json-body.mjs'

const MODULE_ROOT = Path.resolve(
  Path.dirname(fileURLToPath(import.meta.url)),
  '../..'
)
const FRONTEND_ROOT = Path.join(MODULE_ROOT, 'frontend/js')
const APP_SRC = '../../../../app/src'

const NON_UPLOAD_BODY_LIMIT = 128 * 1024

function frontendSources(dir = FRONTEND_ROOT) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = Path.join(dir, entry.name)
    if (entry.isDirectory()) return frontendSources(path)
    return /\.(ts|tsx|js|jsx)$/.test(entry.name)
      ? [
          {
            name: Path.relative(MODULE_ROOT, path),
            text: fs.readFileSync(path, 'utf8'),
          },
        ]
      : []
  })
}

const HELPER_METHODS = {
  getJSON: 'GET',
  postJSON: 'POST',
  putJSON: 'PUT',
  deleteJSON: 'DELETE',
}

// `/project/${projectId}/github-sync` and `/project/:project_id/github-sync`
// both become `/project/:param/github-sync`
function routeShape(path) {
  return path
    .replace(/\$\{[^}]+\}/g, ':param')
    .replace(/:[A-Za-z_]+/g, ':param')
}

function frontendRequests() {
  const requests = []
  for (const { name, text } of frontendSources()) {
    const call = /\b(getJSON|postJSON|putJSON|deleteJSON)\(\s*(['`])(.*?)\2/g
    for (const [, helper, , path] of text.matchAll(call)) {
      requests.push({ file: name, method: HELPER_METHODS[helper], path })
    }
    for (const [, path] of text.matchAll(/href="(\/[^"]*)"/g)) {
      requests.push({ file: name, method: 'GET', path })
    }
  }
  return requests
}

// What the Institute proxy lets through, as measured (see the README)
function instituteProxyRefuses({ method, body }) {
  if (method !== 'GET' && method !== 'POST') return `${method} is refused`
  if (body == null) return null
  if (/\$\{|\$\(/.test(body)) return 'body contains ${ or $('
  if (Buffer.byteLength(body) >= NON_UPLOAD_BODY_LIMIT) return 'body too large'
  return null
}

// The request fetch-json.ts sends for a call, with METHOD_OVERRIDE=true:
// PUT and DELETE as POST with `_method`, a body containing `${` or `$(`
// base64-encoded inside `{ payload }` with the encoding header.
function asBrowserSendsIt(method, path, body) {
  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  }
  let sentMethod = method
  let sentPath = path
  if (method === 'PUT' || method === 'DELETE') {
    sentMethod = 'POST'
    sentPath = `${path}${path.includes('?') ? '&' : '?'}_method=${method}`
  }
  let sentBody
  if (body !== undefined) {
    const json = JSON.stringify(body)
    if (/\$\{|\$\(/.test(json)) {
      headers[BODY_ENCODING_HEADER] = BODY_ENCODING_BASE64
      sentBody = JSON.stringify({
        payload: Buffer.from(json, 'utf8').toString('base64'),
      })
    } else {
      sentBody = json
    }
  }
  return { method: sentMethod, path: sentPath, headers, body: sentBody }
}

describe('GitHub sync behind the Institute proxy', function () {
  const routes = []
  let server, origin

  beforeAll(async function () {
    vi.resetModules()
    const pass = (req, res, next) => next()
    vi.doMock('@overleaf/settings', () => ({
      default: { appName: 'Overleaf' },
    }))
    vi.doMock(
      `${APP_SRC}/Features/Authentication/AuthenticationController.mjs`,
      () => ({
        default: { requireLogin: () => pass },
      })
    )
    vi.doMock(
      `${APP_SRC}/Features/Authorization/AuthorizationMiddleware.mjs`,
      () => ({
        default: { ensureUserCanWriteProjectContent: pass },
      })
    )
    vi.doMock(`${APP_SRC}/Features/Security/RateLimiterMiddleware.mjs`, () => ({
      default: { rateLimit: () => pass },
    }))
    vi.doMock(`${APP_SRC}/infrastructure/RateLimiter.mjs`, () => ({
      RateLimiter: class {},
    }))
    // Each controller action answers with what it received
    vi.doMock('../../app/src/GitHubSyncController.mjs', () => ({
      default: new Proxy(
        {},
        {
          get: (target, action) => (req, res) =>
            res.json({
              action,
              method: req.method,
              params: req.params,
              query: req.query,
              body: req.body,
            }),
        }
      ),
    }))

    const { default: bodyParser } = await import(
      `${APP_SRC}/infrastructure/BodyParserWrapper.mjs`
    )
    const { default: encodedJsonBody } = await import(
      `${APP_SRC}/infrastructure/EncodedJsonBody.mjs`
    )
    const { default: methodOverride } = await import(
      `${APP_SRC}/infrastructure/MethodOverride.mjs`
    )
    const { default: GitHubSyncRouter } =
      await import('../../app/src/GitHubSyncRouter.mjs')

    // The same order as app/src/infrastructure/Server.mjs
    const app = express()
    app.use(bodyParser.urlencoded({ extended: true, limit: '2mb' }))
    app.use(bodyParser.json())
    app.use(encodedJsonBody)
    app.use(methodOverride)
    const webRouter = express.Router()
    const recording = {}
    for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
      recording[method] = (path, ...handlers) => {
        routes.push({ method: method.toUpperCase(), path })
        webRouter[method](path, ...handlers)
      }
    }
    GitHubSyncRouter.apply(recording)
    app.use(webRouter)

    await new Promise(resolve => {
      server = app.listen(0, '127.0.0.1', resolve)
    })
    origin = `http://127.0.0.1:${server.address().port}`
  })

  afterAll(async function () {
    await new Promise(resolve => server.close(resolve))
    vi.resetModules()
  })

  async function send(method, path, body) {
    const request = asBrowserSendsIt(method, path, body)
    expect(instituteProxyRefuses(request), `${method} ${path}`).toBe(null)
    const response = await fetch(`${origin}${request.path}`, {
      method: request.method,
      headers: request.headers,
      body: request.body,
    })
    expect(response.status, `${method} ${path}`).toBe(200)
    return await response.json()
  }

  describe('browser code', function () {
    it('sends every request through the fetch-json helpers or a plain link', function () {
      for (const { name, text } of frontendSources()) {
        expect(text, name).not.toMatch(/(^|[^.\w])fetch\s*\(/)
        expect(text, name).not.toMatch(
          /XMLHttpRequest|sendBeacon|axios|\$\.ajax/
        )
        expect(text, name).not.toMatch(/<form\b[^>]*\bmethod=/i)
        expect(text, name).not.toMatch(/\bmethod:\s*['"`]/)
      }
    })

    it('calls only routes the module registers, with their method', function () {
      const registered = new Set(
        routes.map(({ method, path }) => `${method} ${routeShape(path)}`)
      )
      const calls = frontendRequests().filter(({ path }) =>
        path.includes('github-sync')
      )
      expect(calls.length).toBeGreaterThan(10)
      for (const { file, method, path } of calls) {
        expect(registered, `${file}: ${method} ${path}`).toContain(
          `${method} ${routeShape(path)}`
        )
      }
    })

    it('needs PUT or DELETE only where deleteJSON or putJSON sends it', function () {
      const viaHelper = new Set(
        frontendRequests()
          .filter(({ method }) => method === 'PUT' || method === 'DELETE')
          .map(({ method, path }) => `${method} ${routeShape(path)}`)
      )
      for (const { method, path } of routes) {
        if (method === 'GET' || method === 'POST') continue
        expect(viaHelper, `${method} ${path}`).toContain(
          `${method} ${routeShape(path)}`
        )
      }
    })
  })

  describe('calls from the server to GitHub', function () {
    // From the Institute server, github.com and api.github.com answer, and
    // so does codeload.github.com, where api.github.com redirects zipball
    // downloads. GitHub's content hosts (raw.githubusercontent.com,
    // objects.githubusercontent.com and the other *.githubusercontent.com
    // names) time out there since 20 December 2026. File contents therefore
    // have to come from the API with the raw media type, never from a
    // download_url.
    const REACHABLE_HOSTS = ['api.github.com', 'github.com']

    function serverSources(dir = Path.join(MODULE_ROOT, 'app/src')) {
      return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const path = Path.join(dir, entry.name)
        if (entry.isDirectory()) return serverSources(path)
        return /\.(js|mjs)$/.test(entry.name)
          ? [
              {
                name: Path.relative(MODULE_ROOT, path),
                text: fs.readFileSync(path, 'utf8'),
              },
            ]
          : []
      })
    }

    it('name only hosts the server can reach', function () {
      const hosts = new Set()
      for (const { name, text } of serverSources()) {
        expect(text, name).not.toMatch(/githubusercontent\.com/)
        expect(text, name).not.toMatch(/\bdownload_url\b/)
        for (const [, host] of text.matchAll(/https?:\/\/([^/\s'"`]+)/g)) {
          hosts.add(host)
        }
      }
      expect([...hosts].sort()).to.deep.equal(REACHABLE_HOSTS)
    })
  })

  describe('server routes', function () {
    it('unlinks a repository from a POST with _method=DELETE', async function () {
      const reply = await send('DELETE', '/project/abc123/github-sync')

      expect(reply).to.deep.equal({
        action: 'unlinkRepo',
        method: 'DELETE',
        params: { project_id: 'abc123' },
        query: {},
        body: {},
      })
    })

    it('gets a sync commit message with ${...} and $(...) intact', async function () {
      const body = {
        message: 'Use ${\\jobname} in $(make) and \\newcommand{\\x}{$(y)}',
        claimConflictIsResolved: false,
      }

      const reply = await send(
        'POST',
        '/project/abc123/github-sync/merge',
        body
      )

      expect(reply.action).toBe('gitMerge')
      expect(reply.body).to.deep.equal(body)
    })

    it('gets an export description with ${...} and $(...) intact', async function () {
      const body = {
        name: 'thesis',
        description: 'Thesis built with $(latexmk) and ${TEXINPUTS}',
        isPublic: false,
      }

      const reply = await send(
        'POST',
        '/project/abc123/github-sync/export',
        body
      )

      expect(reply.action).toBe('exportProject')
      expect(reply.body).to.deep.equal(body)
    })

    it('gets an import request for a branch named with ${...} intact', async function () {
      const body = {
        name: 'thesis',
        fullName: 'student/thesis',
        defaultBranchName: 'draft-${chapter}',
      }

      const reply = await send('POST', '/project/new/github-sync', body)

      expect(reply.action).toBe('importRepo')
      expect(reply.body).to.deep.equal(body)
    })

    it('needs no request body for the other actions', async function () {
      for (const [method, path, action] of [
        ['GET', '/user/github-sync/oauth2', 'oauth2'],
        [
          'GET',
          '/user/github-sync/oauth2/callback?code=abc&state=def',
          'oauth2Callback',
        ],
        ['POST', '/user/github-sync/unlink', 'unlink'],
        ['GET', '/user/github-sync/status', 'getConnectionStatus'],
        ['GET', '/user/github-sync/orgs', 'getUserAndOrgs'],
        ['GET', '/user/github-sync/repos', 'listUserRepos'],
        ['GET', '/project/abc123/github-sync/state', 'getProjectState'],
        [
          'GET',
          '/project/abc123/github-sync/merge/overview',
          'getMergeOverview',
        ],
      ]) {
        expect((await send(method, path)).action, path).toBe(action)
      }
    })
  })
})
