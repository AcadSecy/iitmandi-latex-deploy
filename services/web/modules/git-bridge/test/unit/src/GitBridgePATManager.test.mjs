import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as path from 'node:path'
import sinon from 'sinon'

const APP = path.join(import.meta.dirname, '../../../../../app/src')
const modulePath = path.join(
  import.meta.dirname,
  '../../../app/src/GitBridgePATManager.mjs'
)
const USER_ID = '507f1f77bcf86cd799439012'
const TOKEN = `olp_${'a'.repeat(36)}`

describe('GitBridgePATManager.getUserId', function () {
  beforeEach(async function (ctx) {
    ctx.user = { _id: USER_ID }
    ctx.db = {
      oauthAccessTokens: {
        findOne: sinon.stub().resolves({ _id: 'token-1', user_id: USER_ID }),
        updateOne: sinon.stub().resolves(),
      },
      users: {
        // as MongoDB does for the one condition that matters here
        findOne: async query =>
          query.suspended?.$ne === true && ctx.user.suspended ? null : ctx.user,
      },
    }
    vi.doMock(path.join(APP, 'infrastructure/mongodb.mjs'), () => ({
      db: ctx.db,
    }))
    vi.doMock(path.join(APP, 'models/OauthApplication.mjs'), () => ({
      OauthApplication: {},
    }))
    ctx.Manager = (await import(modulePath)).default
  })

  it('accepts the token of an active account', async function (ctx) {
    expect(await ctx.Manager.getUserId(TOKEN)).to.equal(USER_ID)
    sinon.assert.calledOnce(ctx.db.oauthAccessTokens.updateOne)
  })

  it('refuses the token of a suspended account', async function (ctx) {
    ctx.user.suspended = true
    expect(await ctx.Manager.getUserId(TOKEN)).to.equal(null)
    sinon.assert.notCalled(ctx.db.oauthAccessTokens.updateOne)
  })
})
