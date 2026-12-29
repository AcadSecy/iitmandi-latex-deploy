import { beforeEach, describe, expect, it, vi } from 'vitest'

const MODULE_PATH = '../../../app/src/OIDCRouter.mjs'
const FEATURES = '../../../../../../app/src/Features'

describe('OIDCRouter', function () {
  beforeEach(async function (ctx) {
    vi.doMock(`${FEATURES}/User/UserController.mjs`, () => ({
      default: { logout: 'logout' },
    }))
    vi.doMock(
      `${FEATURES}/Authentication/AuthenticationController.mjs`,
      () => ({
        default: {
          requireLogin: () => 'requireLogin',
          addEndpointToLoginWhitelist: vi.fn(),
        },
      })
    )
    vi.doMock('../../../app/src/OIDCAuthenticationController.mjs', () => ({
      default: {
        passportLogin: 'passportLogin',
        passportLoginCallback: 'passportLoginCallback',
        passportLogoutCallback: 'passportLogoutCallback',
        unlinkAccount: 'unlinkAccount',
      },
    }))
    vi.doMock('../../../../logout.mjs', () => ({ default: 'externalLogout' }))

    ctx.webRouter = { get: vi.fn(), post: vi.fn() }
    const { default: router } = await import(MODULE_PATH)
    router.apply(ctx.webRouter)
  })

  it('requires login before unlinking an identity', function (ctx) {
    expect(ctx.webRouter.post).toHaveBeenCalledWith(
      '/user/oauth-unlink',
      'requireLogin',
      'unlinkAccount'
    )
  })
})
