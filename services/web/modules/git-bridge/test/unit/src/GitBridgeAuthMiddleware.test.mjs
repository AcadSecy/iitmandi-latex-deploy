import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as path from 'node:path'

const APP = path.join(import.meta.dirname, '../../../../../app/src')
const modulePath = path.join(
  import.meta.dirname,
  '../../../app/src/GitBridgeAuthMiddleware.mjs'
)

class NotFoundError extends Error {}

function makeRes() {
  return {
    statusCode: null,
    sendStatus(code) {
      this.statusCode = code
      return this
    },
  }
}

describe('ensureTokenProjectAccess', function () {
  beforeEach(async function (ctx) {
    ctx.canRead = vi.fn(async () => false)
    ctx.canWrite = vi.fn(async () => false)
    ctx.getUserId = vi.fn(async () => 'u1')

    vi.doMock(
      path.join(APP, 'Features/Authorization/AuthorizationManager.mjs'),
      () => ({
        default: {
          promises: {
            canUserReadProject: ctx.canRead,
            canUserWriteProjectContent: ctx.canWrite,
          },
        },
      })
    )
    vi.doMock(path.join(APP, 'Features/Errors/Errors.js'), () => ({
      default: { NotFoundError },
    }))
    vi.doMock(
      path.join(import.meta.dirname, '../../../app/src/GitBridgePATManager.mjs'),
      () => ({
        default: { getUserId: ctx.getUserId },
      })
    )
    ctx.ensureTokenProjectAccess = (await import(modulePath)).default
  })

  it('rejects missing, non-Bearer, empty and invalid tokens with 401', async function (ctx) {
    const mw = ctx.ensureTokenProjectAccess('read')
    for (const header of [undefined, 'Basic abc', 'Bearer   ']) {
      const req = { params: { project_id: 'p1' }, headers: { authorization: header } }
      const res = makeRes()
      const next = vi.fn()
      await mw(req, res, next)
      expect(res.statusCode).to.equal(401)
      expect(next).not.toHaveBeenCalled()
    }

    ctx.getUserId.mockResolvedValueOnce(null)
    const req = { params: { project_id: 'p1' }, headers: { authorization: 'Bearer bad' } }
    const res = makeRes()
    const next = vi.fn()
    await mw(req, res, next)
    expect(res.statusCode).to.equal(401)
    expect(next).not.toHaveBeenCalled()
  })

  it('returns 404 identically for missing and unshared projects', async function (ctx) {
    for (const permission of ['read', 'write']) {
      const mw = ctx.ensureTokenProjectAccess(permission)
      const req = { params: { project_id: 'p1' }, headers: { authorization: 'Bearer tok' } }

      ctx.canRead.mockRejectedValueOnce(new NotFoundError('missing'))
      ctx.canWrite.mockRejectedValueOnce(new NotFoundError('missing'))
      const missingRes = makeRes()
      await mw(req, missingRes, vi.fn())
      expect(missingRes.statusCode).to.equal(404)

      ctx.canRead.mockResolvedValueOnce(false)
      ctx.canWrite.mockResolvedValueOnce(false)
      const unsharedRes = makeRes()
      await mw(req, unsharedRes, vi.fn())
      expect(unsharedRes.statusCode).to.equal(404)
    }
  })

  it('returns 403 when a reader attempts to write', async function (ctx) {
    ctx.canWrite.mockResolvedValueOnce(false)
    ctx.canRead.mockResolvedValueOnce(true)
    const req = { params: { project_id: 'p1' }, headers: { authorization: 'Bearer tok' } }
    const res = makeRes()
    const next = vi.fn()
    await ctx.ensureTokenProjectAccess('write')(req, res, next)
    expect(res.statusCode).to.equal(403)
    expect(next).not.toHaveBeenCalled()
  })

  it('sets req.user_id and calls next when access is allowed', async function (ctx) {
    ctx.canRead.mockResolvedValueOnce(true)
    const req = { params: { project_id: 'p1' }, headers: { authorization: 'Bearer tok' } }
    const res = makeRes()
    const next = vi.fn()
    await ctx.ensureTokenProjectAccess('read')(req, res, next)
    expect(req.user_id).to.equal('u1')
    expect(next).toHaveBeenCalledOnce()
  })

  it('throws on an unknown permission', function (ctx) {
    expect(() => ctx.ensureTokenProjectAccess('admin')).to.throw(
      'Invalid permission: admin'
    )
  })
})
