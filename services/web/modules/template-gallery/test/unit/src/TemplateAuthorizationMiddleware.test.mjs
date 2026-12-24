import { beforeEach, describe, expect, it, vi } from 'vitest'

const MODULE_PATH = '../../../app/src/TemplateAuthorizationMiddleware.mjs'
const FEATURES = '../../../../../app/src/Features'

const USER_ID = '5f0c5b7e8a1d2c3b4a596871'
const TEMPLATE_ID = '5f0c5b7e8a1d2c3b4a596872'

describe('TemplateAuthorizationMiddleware', function () {
  beforeEach(async function (ctx) {
    ctx.settings = { templates: {} }
    ctx.hasAdminAccess = vi.fn().mockReturnValue(false)
    ctx.HttpErrorHandler = { forbidden: vi.fn(), notFound: vi.fn() }
    ctx.lean = vi.fn().mockResolvedValue({ owner: USER_ID })
    ctx.findById = vi.fn(() => ({ select: () => ({ lean: ctx.lean }) }))

    vi.doMock('@overleaf/settings', () => ({ default: ctx.settings }))
    vi.doMock(`${FEATURES}/Helpers/AdminAuthorizationHelper.mjs`, () => ({
      default: { hasAdminAccess: ctx.hasAdminAccess },
    }))
    vi.doMock(`${FEATURES}/Errors/HttpErrorHandler.mjs`, () => ({
      default: ctx.HttpErrorHandler,
    }))
    vi.doMock(`${FEATURES}/Authentication/SessionManager.mjs`, () => ({
      default: {
        getSessionUser: () => ({ _id: USER_ID }),
        getLoggedInUserId: () => USER_ID,
      },
    }))
    vi.doMock('../../../app/src/models/Template.mjs', () => ({
      Template: { findById: ctx.findById },
    }))

    const { default: middleware } = await import(MODULE_PATH)
    ctx.next = vi.fn()
    ctx.run = params =>
      middleware.ensureTemplateManagementAccess(
        { params, session: {} },
        {},
        ctx.next
      )
  })

  it('lets the owner of the template go on', async function (ctx) {
    await ctx.run({ template_id: TEMPLATE_ID })
    expect(ctx.next).toHaveBeenCalledExactlyOnceWith()
  })

  it('refuses someone else', async function (ctx) {
    ctx.lean.mockResolvedValue({ owner: TEMPLATE_ID })
    await ctx.run({ template_id: TEMPLATE_ID })
    expect(ctx.HttpErrorHandler.forbidden).toHaveBeenCalledOnce()
    expect(ctx.next).not.toHaveBeenCalled()
  })

  for (const id of ['undefined', 'abc', '5f0c5b7e8a1d']) {
    it(`answers "not found" for the address ${id}`, async function (ctx) {
      await ctx.run({ template_id: id })
      expect(ctx.HttpErrorHandler.notFound).toHaveBeenCalledOnce()
      expect(ctx.findById).not.toHaveBeenCalled()
      expect(ctx.next).not.toHaveBeenCalled()
    })
  }

  it('passes a database error on', async function (ctx) {
    const err = new Error('database is away')
    ctx.lean.mockRejectedValue(err)
    await ctx.run({ template_id: TEMPLATE_ID })
    expect(ctx.next).toHaveBeenCalledExactlyOnceWith(err)
  })
})
