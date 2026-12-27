import { handleValidationError } from '@overleaf/validation-tools'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import MockResponse from '../../../../../test/unit/src/helpers/MockResponse.mjs'
import ProfilePhoto from '../../../app/src/ProfilePhoto.mjs'
import Controller from '../../../app/src/ProfilePhotoController.mjs'

vi.mock('../../../app/src/ProfilePhoto.mjs', () => ({
  default: { get: vi.fn(), set: vi.fn(), remove: vi.fn() },
}))

const jpeg = Buffer.from('ffd8ffe000104a46494600ffd9', 'hex')

describe('ProfilePhotoController', function () {
  beforeEach(function (ctx) {
    ctx.req = { session: { user: { _id: 'owner' } }, is: () => true }
    ctx.res = new MockResponse(vi)
  })

  it.for([jpeg, null])(
    'reads only the session owner’s photo (%#)',
    async (stored, { req, res }) => {
      req.query = { userId: 'other' }
      ProfilePhoto.get.mockResolvedValue(stored)
      await Controller.getPhoto(req, res)
      expect(ProfilePhoto.get).toHaveBeenCalledWith('owner')
      expect(res.headers['Cache-Control']).to.equal('private, no-store')
      expect(res.statusCode).to.equal(stored ? 200 : 204)
      expect(res.body).to.equal(stored ?? undefined)
    }
  )

  it('stores a JPEG for the session owner', async function ({ req, res }) {
    req.body = { photo: jpeg.toString('base64') }
    await Controller.setPhoto(req, res)
    expect(ProfilePhoto.set).toHaveBeenCalledWith('owner', jpeg)
    expect(res.statusCode).to.equal(204)
  })

  it.for([
    [42, 400],
    [Buffer.from('not a JPEG').toString('base64'), 400],
    [Buffer.from('<svg onload="x"/>').toString('base64'), 400],
    [Buffer.alloc(200 * 1024 + 1).toString('base64'), 413],
    [Buffer.alloc(201 * 1024).toString('base64'), 413],
  ])(
    'refuses invalid or oversized data (%#)',
    async function ([value, status], { req, res }) {
      req.body = { photo: value }
      await Controller.setPhoto(req, res, error =>
        handleValidationError(error, req, res, expect.fail)
      )
      expect(res.statusCode).to.equal(status)
      expect(ProfilePhoto.set).not.toHaveBeenCalled()
    }
  )

  it('removes the owner’s photo', async function ({ req, res }) {
    await Controller.deletePhoto(req, res)
    expect(ProfilePhoto.remove).toHaveBeenCalledWith('owner')
    expect(res.statusCode).to.equal(204)
  })
})
