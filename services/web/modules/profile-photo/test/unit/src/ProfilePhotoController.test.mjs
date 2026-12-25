import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as path from 'node:path'
import sinon from 'sinon'
import MockRequest from '../../../../../test/unit/src/helpers/MockRequest.mjs'
import MockResponse from '../../../../../test/unit/src/helpers/MockResponse.mjs'

const modulePath = path.join(
  import.meta.dirname,
  '../../../app/src/ProfilePhotoController.mjs'
)

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])

describe('ProfilePhotoController', function () {
  beforeEach(async function (ctx) {
    ctx.ProfilePhoto = {
      get: sinon.stub().resolves(JPEG),
      set: sinon.stub().resolves(),
      remove: sinon.stub().resolves(),
    }
    vi.doMock('../../../app/src/ProfilePhoto.mjs', () => ({
      default: ctx.ProfilePhoto,
    }))
    vi.doMock(
      '../../../../../app/src/Features/Authentication/SessionManager.mjs',
      () => ({ default: { getLoggedInUserId: () => 'user-1' } })
    )
    ctx.Controller = (await import(modulePath)).default
    ctx.req = new MockRequest(vi)
    ctx.res = new MockResponse(vi)
  })

  it('sends the photo of the logged-in user', async function (ctx) {
    await ctx.Controller.getPhoto(ctx.req, ctx.res)
    sinon.assert.calledWith(ctx.ProfilePhoto.get, 'user-1')
    expect(ctx.res.body).to.equal(JPEG)
  })

  it('sends 204 when there is no photo', async function (ctx) {
    ctx.ProfilePhoto.get.resolves(null)
    await ctx.Controller.getPhoto(ctx.req, ctx.res)
    expect(ctx.res.statusCode).to.equal(204)
  })

  it('stores a JPEG for the logged-in user', async function (ctx) {
    ctx.req.body = JPEG
    await ctx.Controller.setPhoto(ctx.req, ctx.res)
    sinon.assert.calledWith(ctx.ProfilePhoto.set, 'user-1', JPEG)
    expect(ctx.res.statusCode).to.equal(204)
  })

  it.for([
    ['another kind of file', Buffer.from('<svg onload="alert(1)"/>')],
    ['an empty body', Buffer.alloc(0)],
    ['a body that is not image/jpeg', {}],
  ])('refuses %s', async function ([, body], ctx) {
    ctx.req.body = body
    await ctx.Controller.setPhoto(ctx.req, ctx.res)
    expect(ctx.res.statusCode).to.equal(400)
    sinon.assert.notCalled(ctx.ProfilePhoto.set)
  })

  it('removes the photo of the logged-in user', async function (ctx) {
    await ctx.Controller.deletePhoto(ctx.req, ctx.res)
    sinon.assert.calledWith(ctx.ProfilePhoto.remove, 'user-1')
    expect(ctx.res.statusCode).to.equal(204)
  })
})
