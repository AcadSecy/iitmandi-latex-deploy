import { beforeEach, describe, expect, it, vi } from 'vitest'

const MODULE_PATH = '../../../app/src/TemplateGalleryRouter.mjs'
const FEATURES = '../../../../../app/src/Features'

describe('TemplateGalleryRouter', function () {
  beforeEach(async function (ctx) {
    vi.doMock(`${FEATURES}/Authentication/AuthenticationController.mjs`, () => ({
      default: { requireLogin: () => 'requireLogin' },
    }))
    vi.doMock(`${FEATURES}/Authorization/AuthorizationMiddleware.mjs`, () => ({
      default: { ensureUserCanReadProject: 'ensureUserCanReadProject' },
    }))
    vi.doMock(`${FEATURES}/Security/RateLimiterMiddleware.mjs`, () => ({
      default: { rateLimit: () => 'rateLimit' },
    }))
    vi.doMock('../../../../../app/src/infrastructure/RateLimiter.mjs', () => ({
      RateLimiter: class {},
    }))
    vi.doMock('../../../app/src/TemplateGalleryController.mjs', () => ({
      default: { createTemplateFromProject: 'createTemplateFromProject' },
    }))
    vi.doMock('../../../app/src/TemplateAuthorizationMiddleware.mjs', () => ({
      default: {
        ensureTemplateManagementAccess: 'ensureTemplateManagementAccess',
      },
    }))

    ctx.webRouter = { get: vi.fn(), post: vi.fn(), delete: vi.fn() }
    const { default: router } = await import(MODULE_PATH)
    router.apply(ctx.webRouter)
  })

  it('checks access to the project before publishing it', function (ctx) {
    expect(ctx.webRouter.post).toHaveBeenCalledWith(
      '/template/new/:Project_id',
      'requireLogin',
      'rateLimit',
      'ensureTemplateManagementAccess',
      'ensureUserCanReadProject',
      'createTemplateFromProject'
    )
  })
})
