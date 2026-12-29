import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as path from 'node:path'
import sinon from 'sinon'

const modulePath = path.join(
  import.meta.dirname,
  '../../../app/src/SAMLAuthenticationManager.mjs'
)

describe('SAMLAuthenticationManager', function () {
  beforeEach(async function (ctx) {
    ctx.settings = {
      saml: {
        attUserId: 'uid',
        attEmail: 'mail',
        attFirstName: 'givenName',
        attLastName: 'sn',
        attAdmin: 'role',
        valAdmin: 'admin',
        updateUserDetailsOnLogin: true,
      },
    }
    ctx.SAMLIdentityManager = { getUser: sinon.stub().resolves(null) }
    ctx.UserCreator = { promises: { createNewUser: sinon.stub() } }
    ctx.User = {
      findOne: sinon.stub().returns({ exec: async () => null }),
      updateOne: sinon
        .stub()
        .returns({ exec: async () => ({ modifiedCount: 1 }) }),
    }
    vi.doMock('@overleaf/settings', () => ({ default: ctx.settings }))
    vi.doMock(
      '../../../../../../app/src/Features/User/SAMLIdentityManager.mjs',
      () => ({ default: ctx.SAMLIdentityManager })
    )
    vi.doMock(
      '../../../../../../app/src/Features/User/UserCreator.mjs',
      () => ({ default: ctx.UserCreator })
    )
    vi.doMock('../../../../../../app/src/models/User.mjs', () => ({
      User: ctx.User,
    }))
    ctx.Manager = (await import(modulePath)).default.promises
    ctx.profile = {
      uid: 'ext-1',
      mail: 'student@example.com',
      givenName: 'Asha',
      sn: 'Verma',
      role: 'student',
    }
  })

  it('returns a suspended linked account without changing it', async function (ctx) {
    const user = {
      _id: 'user-1',
      email: 'student@example.com',
      suspended: true,
      loginEpoch: 2,
    }
    ctx.SAMLIdentityManager.getUser.resolves(user)
    const result = await ctx.Manager.findOrCreateUser(ctx.profile, {})
    expect(result).to.equal(user)
    sinon.assert.notCalled(ctx.User.updateOne)
  })

  it('returns a suspended unlinked account without linking or changing it', async function (ctx) {
    const user = {
      _id: 'user-2',
      email: 'student@example.com',
      suspended: true,
      loginEpoch: 3,
    }
    ctx.User.findOne.returns({ exec: async () => user })
    const result = await ctx.Manager.findOrCreateUser(ctx.profile, {})
    expect(result).to.equal(user)
    sinon.assert.notCalled(ctx.User.updateOne)
    sinon.assert.notCalled(ctx.UserCreator.promises.createNewUser)
  })

  it('updates an active linked account on sign-in', async function (ctx) {
    const user = {
      _id: 'user-3',
      email: 'student@example.com',
      suspended: false,
      loginEpoch: 1,
    }
    ctx.SAMLIdentityManager.getUser.resolves(user)
    const result = await ctx.Manager.findOrCreateUser(ctx.profile, {})
    expect(result).to.equal(user)
    sinon.assert.calledOnce(ctx.User.updateOne)
  })
})
