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
    ctx.userId = USER_ID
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
        getSessionUser: () => ({ _id: ctx.userId }),
        getLoggedInUserId: () => ctx.userId,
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

  for (const id of ['undefined', 'abc', '5f0c5b7e8a1d', '', 'अ'.repeat(12)]) {
    it(`answers "not found" for the address ${id}`, async function (ctx) {
      await ctx.run({ template_id: id })
      expect(ctx.HttpErrorHandler.notFound).toHaveBeenCalledOnce()
      expect(ctx.findById).not.toHaveBeenCalled()
      expect(ctx.next).not.toHaveBeenCalled()
    })
  }

  it('answers "not found" for a wrong address even for an administrator', async function (ctx) {
    ctx.hasAdminAccess.mockReturnValue(true)
    await ctx.run({ template_id: 'undefined' })
    expect(ctx.HttpErrorHandler.notFound).toHaveBeenCalledOnce()
    expect(ctx.findById).not.toHaveBeenCalled()
    expect(ctx.next).not.toHaveBeenCalled()
  })

  it('lets an administrator manage a template and create one from a project', async function (ctx) {
    ctx.hasAdminAccess.mockReturnValue(true)
    await ctx.run({ template_id: TEMPLATE_ID })
    await ctx.run({ Project_id: TEMPLATE_ID })
    expect(ctx.next).toHaveBeenCalledTimes(2)
    expect(ctx.findById).not.toHaveBeenCalled()
  })

  it('lets the configured template manager pass', async function (ctx) {
    ctx.settings.templates.user_id = USER_ID
    await ctx.run({ template_id: TEMPLATE_ID })
    await ctx.run({ Project_id: TEMPLATE_ID })
    expect(ctx.next).toHaveBeenCalledTimes(2)
    expect(ctx.findById).not.toHaveBeenCalled()
  })

  it('refuses a missing user id even when no template manager is configured', async function (ctx) {
    ctx.userId = undefined
    await ctx.run({ Project_id: TEMPLATE_ID })
    expect(ctx.HttpErrorHandler.forbidden).toHaveBeenCalledOnce()
    expect(ctx.next).not.toHaveBeenCalled()
  })

  it('refuses a missing user id even when the template has no owner', async function (ctx) {
    ctx.userId = undefined
    ctx.lean.mockResolvedValue({})
    await ctx.run({ template_id: TEMPLATE_ID })
    expect(ctx.HttpErrorHandler.forbidden).toHaveBeenCalledOnce()
    expect(ctx.next).not.toHaveBeenCalled()
  })

  it('refuses a non-admin creating a template unless enabled', async function (ctx) {
    await ctx.run({ Project_id: TEMPLATE_ID })
    expect(ctx.HttpErrorHandler.forbidden).toHaveBeenCalledOnce()
    expect(ctx.next).not.toHaveBeenCalled()
  })

  it('lets a non-admin create a template when nonAdminCanManage is set', async function (ctx) {
    ctx.settings.templates.nonAdminCanManage = true
    await ctx.run({ Project_id: TEMPLATE_ID })
    expect(ctx.next).toHaveBeenCalledExactlyOnceWith()
    expect(ctx.findById).not.toHaveBeenCalled()
  })

  it('refuses a non-admin when the template does not exist', async function (ctx) {
    ctx.lean.mockResolvedValue(null)
    await ctx.run({ template_id: TEMPLATE_ID })
    expect(ctx.HttpErrorHandler.forbidden).toHaveBeenCalledOnce()
    expect(ctx.next).not.toHaveBeenCalled()
  })

  it('passes a database error on', async function (ctx) {
    const err = new Error('database is away')
    ctx.lean.mockRejectedValue(err)
    await ctx.run({ template_id: TEMPLATE_ID })
    expect(ctx.next).toHaveBeenCalledExactlyOnceWith(err)
  })
})
