import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as path from 'node:path'
import sinon from 'sinon'

const modulePath = path.join(
  import.meta.dirname,
  '../../../app/src/LDAPAuthenticationManager.mjs'
)

describe('LDAPAuthenticationManager', function () {
  beforeEach(async function (ctx) {
    ctx.settings = {
      ldap: {
        attEmail: 'mail',
        attFirstName: 'givenName',
        attLastName: 'sn',
        attAdmin: 'role',
        valAdmin: 'admin',
        updateUserDetailsOnLogin: true,
      },
    }
    ctx.user = {
      _id: 'user-1',
      email: 'asha@iitmandi.ac.in',
      loginEpoch: 3,
      isAdmin: false,
      hashedPassword: 'hash',
      suspended: false,
    }
    ctx.User = {
      findOne: sinon.stub().returns({ exec: sinon.stub().resolves(ctx.user) }),
      exists: sinon.stub().resolves(null),
      updateOne: sinon
        .stub()
        .returns({ exec: sinon.stub().resolves({ modifiedCount: 1 }) }),
    }
    ctx.UserCreator = {
      promises: { createNewUser: sinon.stub() },
    }

    vi.doMock('@overleaf/settings', () => ({ default: ctx.settings }))
    vi.doMock('../../../../../../app/src/models/User.mjs', () => ({
      User: ctx.User,
    }))
    vi.doMock(
      '../../../../../../app/src/Features/User/UserCreator.mjs',
      () => ({ default: ctx.UserCreator })
    )

    ctx.Manager = (await import(modulePath)).default.promises
    ctx.profile = {
      mail: 'asha@iitmandi.ac.in',
      givenName: 'Asha',
      sn: 'Rao',
      role: 'admin',
    }
  })

  it('leaves a suspended LDAP account untouched', async function (ctx) {
    ctx.user.suspended = true
    const result = await ctx.Manager.findOrCreateUser(ctx.profile, {}, false)
    expect(result).to.equal(ctx.user)
    expect(result.isAdmin).to.equal(false)
    sinon.assert.notCalled(ctx.User.updateOne)
    sinon.assert.notCalled(ctx.UserCreator.promises.createNewUser)
  })

  it('leaves a suspended campus LDAP account untouched', async function (ctx) {
    ctx.user.suspended = true
    ctx.user.campusLdapId = '11111111-1111-4111-8111-111111111111'
    const result = await ctx.Manager.findOrCreateUser(
      {
        ...ctx.profile,
        entryUUID: ctx.user.campusLdapId,
      },
      {},
      true
    )
    expect(result).to.equal(ctx.user)
    sinon.assert.notCalled(ctx.User.updateOne)
    sinon.assert.notCalled(ctx.UserCreator.promises.createNewUser)
  })
})
