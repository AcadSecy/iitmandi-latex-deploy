import { beforeEach, describe, expect, it, vi } from 'vitest'

describe('EditorWaitingRoomRouter', function () {
  beforeEach(async function (ctx) {
    vi.doMock(
      '../../../../../app/src/Features/Authentication/AuthenticationController.mjs',
      () => ({
        default: { requireLogin: () => 'requireLogin' },
      })
    )
    vi.doMock(
      '../../../../../app/src/Features/Authorization/AuthorizationMiddleware.mjs',
      () => ({
        default: {
          ensureUserCanReadProject: 'ensureUserCanReadProject',
          ensureUserIsSiteAdmin: 'ensureUserIsSiteAdmin',
        },
      })
    )
    vi.doMock('../../../app/src/EditorWaitingRoomController.mjs', () => ({
      default: {
        openEditor: 'openEditor',
        checkPlace: 'checkPlace',
        getStats: 'getStats',
      },
    }))
    ctx.routes = []
    const add =
      method =>
      (path, ...handlers) =>
        ctx.routes.push({ method, path, handlers })
    const { default: router } = await import(
      '../../../app/src/EditorWaitingRoomRouter.mjs'
    )
    router.apply({ get: add('get'), post: add('post') })
  })

  it('checks project read access before taking a waiting room place', function (ctx) {
    const route = ctx.routes.find(
      r => r.method === 'get' && r.path === '/Project/:Project_id([0-9a-f]{24})'
    )
    expect(route.handlers).to.deep.equal([
      'ensureUserCanReadProject',
      'openEditor',
    ])
  })
})
