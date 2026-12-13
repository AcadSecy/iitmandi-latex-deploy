import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as path from 'node:path'

const routerPath = path.join(
  import.meta.dirname,
  '../../../app/src/MySnippetsRouter.mjs'
)

describe('MySnippetsRouter', function () {
  beforeEach(async function (ctx) {
    ctx.requireLogin = function requireLogin() {}
    ctx.rateLimit = function rateLimit() {}
    vi.doMock(
      '../../../../../app/src/Features/Authentication/AuthenticationController.mjs',
      () => ({ default: { requireLogin: () => ctx.requireLogin } })
    )
    vi.doMock(
      '../../../../../app/src/Features/Security/RateLimiterMiddleware.mjs',
      () => ({ default: { rateLimit: () => ctx.rateLimit } })
    )
    vi.doMock('../../../../../app/src/infrastructure/RateLimiter.mjs', () => ({
      RateLimiter: class {},
    }))
    ctx.Controller = (
      await import('../../../app/src/MySnippetsController.mjs')
    ).default
    ctx.Router = (await import(routerPath)).default
    ctx.routes = []
    ctx.webRouter = Object.fromEntries(
      ['get', 'post', 'put', 'delete'].map(method => [
        method,
        (url, ...handlers) => ctx.routes.push({ method, url, handlers }),
      ])
    )
    ctx.Router.apply(ctx.webRouter)
  })

  it('needs a login for every route, and limits the rate of changes', function (ctx) {
    expect(
      ctx.routes.map(({ method, url, handlers }) => [
        method,
        url,
        handlers.map(handler => handler.name || 'handler'),
      ])
    ).to.deep.equal([
      ['get', '/user/snippets', ['requireLogin', 'handler']],
      ['post', '/user/snippets', ['requireLogin', 'rateLimit', 'handler']],
      [
        'put',
        '/user/snippets/:snippetId',
        ['requireLogin', 'rateLimit', 'handler'],
      ],
      [
        'delete',
        '/user/snippets/:snippetId',
        ['requireLogin', 'rateLimit', 'handler'],
      ],
    ])
    expect(ctx.routes.map(route => route.handlers.at(-1))).to.deep.equal([
      ctx.Controller.listSnippets,
      ctx.Controller.createSnippet,
      ctx.Controller.updateSnippet,
      ctx.Controller.deleteSnippet,
    ])
  })

  it('registers its routes once, as router.mjs applies routers more than once', function (ctx) {
    ctx.Router.apply(ctx.webRouter)
    expect(ctx.routes).to.have.length(4)
  })
})
