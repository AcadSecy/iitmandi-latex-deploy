import { beforeEach, describe, expect, it, vi } from 'vitest'

// Stand-ins that name themselves, so the order of each route's handlers can be read
vi.mock('../../../../app/src/Features/Authentication/AuthenticationController.mjs', () => ({
  default: { requireLogin: () => 'requireLogin' },
}))
vi.mock('../../../../app/src/Features/Authorization/AuthorizationMiddleware.mjs', () => ({
  default: { ensureUserCanWriteProjectContent: 'ensureUserCanWriteProjectContent' },
}))
vi.mock('../../../../app/src/Features/Security/RateLimiterMiddleware.mjs', () => ({
  default: { rateLimit: limiter => `rateLimit:${limiter.name}` },
}))
vi.mock('../../../../app/src/infrastructure/RateLimiter.mjs', () => ({
  RateLimiter: class {
    constructor(name, options) {
      this.name = name
      this.options = options
    }
  },
}))
vi.mock('../../app/src/GitHubSyncController.mjs', () => ({
  default: new Proxy({}, { get: (target, name) => `controller.${String(name)}` }),
}))

describe('GitHubSyncRouter', function () {
  let routes, router

  beforeEach(async function () {
    routes = new Map()
    const record = method => (path, ...handlers) =>
      routes.set(`${method} ${path}`, handlers)
    const webRouter = { get: record('GET'), post: record('POST'), delete: record('DELETE') }
    router = (await import('../../app/src/GitHubSyncRouter.mjs')).default
    router.apply(webRouter)
  })

  it('requires a signed-in user on every route', function () {
    expect(routes.size).toBe(12)
    for (const [route, handlers] of routes) {
      expect(handlers[0], route).toBe('requireLogin')
    }
  })

  it('requires write access on every project route', function () {
    for (const [route, handlers] of routes) {
      if (route.includes('/project/:project_id/')) {
        expect(handlers[1], route).toBe('ensureUserCanWriteProjectContent')
      }
    }
  })

  it('limits linking, import, export and sync per user', function () {
    expect(routes.get('GET /user/github-sync/oauth2')).to.deep.equal([
      'requireLogin',
      'rateLimit:github-sync-link',
      'controller.oauth2',
    ])
    expect(routes.get('POST /project/new/github-sync')).to.deep.equal([
      'requireLogin',
      'rateLimit:github-sync-import',
      'controller.importRepo',
    ])
    expect(routes.get('POST /project/:project_id/github-sync/export')).to.deep.equal([
      'requireLogin',
      'ensureUserCanWriteProjectContent',
      'rateLimit:github-sync-export',
      'controller.exportProject',
    ])
    expect(routes.get('POST /project/:project_id/github-sync/merge')).to.deep.equal([
      'requireLogin',
      'ensureUserCanWriteProjectContent',
      'rateLimit:github-sync-merge',
      'controller.gitMerge',
    ])
    for (const limiter of Object.values(router.rateLimiters)) {
      expect(limiter.options.duration).toBe(3600)
      expect(limiter.options.points).toBeLessThanOrEqual(60)
    }
  })
})
