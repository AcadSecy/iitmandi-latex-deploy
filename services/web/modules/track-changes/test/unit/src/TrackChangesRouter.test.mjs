import { beforeEach, describe, expect, it, vi } from 'vitest'

const ROUTER = '../../../app/src/TrackChangesRouter.mjs'
const WEB = '../../../../../app/src/Features'

const READ = 'ensureUserCanReadProject'
const WRITE = 'ensureUserCanWriteProjectContent'
const OWN_THREAD = 'ensureUserCanDeleteOrResolveThread'
const THREAD = '/project/:project_id/thread/:thread_id'
const DOC = '/project/:project_id/doc/:doc_id'

// Who may use each route. The editor hides what a role may not do; the server
// has to refuse it as well.
const RULES = [
  ['post', '/project/:project_id/track_changes', WRITE],
  ['post', `${DOC}/changes/accept`, WRITE],
  ['get', '/project/:project_id/ranges', READ],
  ['get', '/project/:project_id/changes/users', READ],
  ['get', '/project/:project_id/threads', READ],
  ['post', `${THREAD}/messages`, READ],
  ['post', `${THREAD}/messages/:message_id/edit`, READ],
  ['delete', `${THREAD}/messages/:message_id`, WRITE],
  ['delete', `${THREAD}/own-messages/:message_id`, READ],
  ['post', `${DOC}/thread/:thread_id/resolve`, OWN_THREAD],
  ['post', `${DOC}/thread/:thread_id/reopen`, OWN_THREAD],
  ['delete', `${DOC}/thread/:thread_id`, OWN_THREAD],
]

describe('TrackChangesRouter', function () {
  beforeEach(async function (ctx) {
    vi.doMock(`${WEB}/Authorization/AuthorizationMiddleware.mjs`, () => ({
      default: {
        blockRestrictedUserFromProject: 'blockRestrictedUserFromProject',
        [READ]: READ,
        [WRITE]: WRITE,
        [OWN_THREAD]: OWN_THREAD,
      },
    }))
    vi.doMock('../../../app/src/TrackChangesController.mjs', () => ({
      default: new Proxy(
        {},
        { get: (_, name) => `controller.${String(name)}` }
      ),
    }))
    ctx.routes = []
    const add =
      method =>
      (path, ...handlers) =>
        ctx.routes.push({ method, path, handlers })
    const { default: router } = await import(ROUTER)
    router.apply({ get: add('get'), post: add('post'), delete: add('delete') })
  })

  for (const [method, path, permission] of RULES) {
    it(`${method} ${path} needs ${permission}`, function (ctx) {
      const route = ctx.routes.find(r => r.method === method && r.path === path)
      expect(route.handlers.slice(0, -1)).to.deep.equal([
        'blockRestrictedUserFromProject',
        permission,
      ])
    })
  }

  it('has no route without a rule here', function (ctx) {
    expect(ctx.routes).to.have.length(RULES.length)
  })
})
