import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as path from 'node:path'
import sinon from 'sinon'
import logger from '@overleaf/logger'
import { RequestLogger } from '@overleaf/metrics/http.js'
import MockRequest from '../../../../../test/unit/src/helpers/MockRequest.mjs'
import MockResponse from '../../../../../test/unit/src/helpers/MockResponse.mjs'

const modulePath = path.join(
  import.meta.dirname,
  '../../../app/src/StorageQuotaController.mjs'
)

const MB = 1024 * 1024
const TARGET_USER_ID = '507f191e810c19729de860ea'

describe('StorageQuotaController', function () {
  beforeEach(async function (ctx) {
    ctx.StorageQuota = {
      enabled: sinon.stub().returns(true),
      flexible: sinon.stub().returns(false),
      getStatus: sinon.stub().resolves({
        usedBytes: 100 * MB,
        quotaBytes: 500 * MB,
        maxBytes: 500 * MB,
        limitBytes: 500 * MB,
        serverLowOnSpace: false,
      }),
      addToUsage: sinon.stub().resolves(false),
      settleUsage: sinon.stub().resolves(),
      renewUsage: sinon.stub().resolves(),
      getProjectBytes: sinon.stub().resolves(10 * MB),
      getQuotaOverrideMB: sinon.stub().resolves(null),
      getUsage: sinon.stub().resolves(100 * MB),
      setQuotaMB: sinon.stub().resolves(),
    }
    ctx.getUser = sinon.stub().resolves({ _id: TARGET_USER_ID })
    vi.doMock('@overleaf/settings', () => ({
      default: { storageQuota: { defaultMB: 500, maxMB: 800 } },
    }))
    vi.doMock('../../../../../app/src/Features/User/UserGetter.mjs', () => ({
      default: { promises: { getUser: ctx.getUser } },
    }))
    ctx.ProjectGetter = {
      promises: {
        getProject: sinon.stub().resolves({ owner_ref: 'owner-1' }),
      },
    }
    vi.doMock('../../../app/src/StorageQuota.mjs', () => ({
      default: ctx.StorageQuota,
    }))
    vi.doMock(
      '../../../../../app/src/Features/Project/ProjectGetter.mjs',
      () => ({ default: ctx.ProjectGetter })
    )
    vi.doMock(
      '../../../../../app/src/Features/Authentication/SessionManager.mjs',
      () => ({ default: { getLoggedInUserId: () => 'user-1' } })
    )
    ctx.flushProjectToMongo = sinon.stub().resolves()
    vi.doMock(
      '../../../../../app/src/Features/DocumentUpdater/DocumentUpdaterHandler.mjs',
      () => ({
        default: { promises: { flushProjectToMongo: ctx.flushProjectToMongo } },
      })
    )

    ctx.Controller = (await import(modulePath)).default
    ctx.req = new MockRequest(vi)
    ctx.req.params = {
      Project_id: 'project-1',
      project_id: 'project-1',
      userId: TARGET_USER_ID,
    }
    ctx.req.headers['content-length'] = String(1 * MB)
    ctx.res = new MockResponse(vi)
    ctx.next = sinon.stub()
  })

  describe('admin storage quota', function () {
    beforeEach(function (ctx) {
      ctx.logInfo = vi.spyOn(logger, 'info').mockImplementation(() => {})
      ctx.req.logger = new RequestLogger(logger, 'debug')
    })

    afterEach(function (ctx) {
      ctx.logInfo.mockRestore()
    })

    it('returns the saved override separately from the site default', async function (ctx) {
      for (const quotaMB of [null, 0, 75]) {
        ctx.StorageQuota.getQuotaOverrideMB.resolves(quotaMB)
        await ctx.Controller.getAdminStorage(ctx.req, ctx.res, ctx.next)
        expect(JSON.parse(ctx.res.body)).to.deep.equal({
          enabled: true,
          quotaMB,
          defaultMB: 500,
          maxMB: null,
          usedBytes: 100 * MB,
        })
      }
      sinon.assert.alwaysCalledWithExactly(
        ctx.StorageQuota.getUsage,
        TARGET_USER_ID,
        { fresh: true }
      )
    })

    it('tells how far everybody may go when quotas are flexible', async function (ctx) {
      ctx.StorageQuota.flexible.returns(true)
      await ctx.Controller.getAdminStorage(ctx.req, ctx.res, ctx.next)
      expect(JSON.parse(ctx.res.body).maxMB).to.equal(800)
    })

    it('saves a positive limit, unlimited, and the default and logs the two IDs', async function (ctx) {
      for (const [input, quotaMB] of [
        ['75', 75],
        ['0', 0],
        ['', null],
      ]) {
        ctx.req.body = { quotaMB: input }
        await ctx.Controller.setAdminStorage(ctx.req, ctx.res, ctx.next)
        sinon.assert.notCalled(ctx.next)
        expect(JSON.parse(ctx.res.body)).to.deep.equal({ quotaMB })
        sinon.assert.calledWithExactly(
          ctx.StorageQuota.setQuotaMB,
          TARGET_USER_ID,
          quotaMB
        )
        expect(ctx.logInfo).toHaveBeenLastCalledWith(
          { actorUserId: 'user-1', userId: TARGET_USER_ID, quotaMB },
          'updated user storage quota'
        )
      }
    })

    it('rejects invalid input with an explanation before saving', async function (ctx) {
      for (const quotaMB of [
        '-1',
        '1.5',
        'wrong',
        '9007199254740992',
        null,
        undefined,
      ]) {
        ctx.req.body = { quotaMB }
        await ctx.Controller.setAdminStorage(ctx.req, ctx.res, ctx.next)
        expect(ctx.res.statusCode).to.equal(422)
        expect(JSON.parse(ctx.res.body)).to.deep.equal({
          message: 'storage_limit_invalid',
        })
      }
      sinon.assert.notCalled(ctx.StorageQuota.setQuotaMB)
      expect(ctx.logInfo).not.toHaveBeenCalled()
    })

    it('hides the quota and refuses writes when quotas are off', async function (ctx) {
      ctx.StorageQuota.enabled.returns(false)
      await ctx.Controller.getAdminStorage(ctx.req, ctx.res, ctx.next)
      expect(JSON.parse(ctx.res.body)).to.deep.equal({ enabled: false })
      ctx.req.body = { quotaMB: '75' }
      await ctx.Controller.setAdminStorage(ctx.req, ctx.res, ctx.next)
      expect(ctx.res.statusCode).to.equal(404)
      sinon.assert.notCalled(ctx.StorageQuota.getUsage)
      sinon.assert.notCalled(ctx.StorageQuota.setQuotaMB)
    })

    it('does not save an override for a missing user', async function (ctx) {
      ctx.getUser.resolves(null)
      ctx.req.body = { quotaMB: '75' }
      await ctx.Controller.setAdminStorage(ctx.req, ctx.res, ctx.next)
      expect(ctx.res.statusCode).to.equal(404)
      sinon.assert.notCalled(ctx.StorageQuota.setQuotaMB)
    })
  })

  describe('checkFileUpload', function () {
    it('runs the refusal cleanup before sending a response', async function (ctx) {
      ctx.StorageQuota.getStatus.resolves({ usedBytes: MB, limitBytes: MB })
      const cleaned = Promise.withResolvers()
      const cleanup = sinon.stub().returns(cleaned.promise)
      const refusal = ctx.Controller.refuseIfExceeds(
        ctx.req,
        ctx.res,
        'user-1',
        MB,
        cleanup
      )
      try {
        await new Promise(resolve => setImmediate(resolve))
        sinon.assert.calledOnce(cleanup)
        expect(ctx.res.returned).to.equal(false)
      } finally {
        cleaned.resolve()
        await refusal
      }
      expect(await refusal).to.equal(true)
      expect(ctx.res.statusCode).to.equal(422)
    })

    it('only credits the archive bytes from a successful reservation', async function (ctx) {
      ctx.StorageQuota.getStatus.onFirstCall().rejects(new Error('unavailable'))

      expect(
        await ctx.Controller.refuseIfExceeds(ctx.req, ctx.res, 'user-1', MB)
      ).to.equal(false)
      expect(ctx.req.quotaChargedBytes).to.equal(0)

      expect(
        await ctx.Controller.refuseIfExceeds(ctx.req, ctx.res, 'user-1', MB)
      ).to.equal(false)
      expect(ctx.req.quotaChargedBytes).to.equal(MB)
      await ctx.req.releaseQuota()
      sinon.assert.calledOnceWithExactly(
        ctx.StorageQuota.settleUsage,
        'user-1',
        0,
        ctx.StorageQuota.addToUsage.firstCall.args[3]
      )
    })

    it('keeps the reservation for an import that runs after the connection closes', async function (ctx) {
      ctx.res.destroyed = true

      expect(
        await ctx.Controller.refuseIfExceeds(ctx.req, ctx.res, 'user-1', MB)
      ).to.equal(false)

      expect(ctx.req.quotaChargedBytes).to.equal(MB)
      sinon.assert.notCalled(ctx.StorageQuota.settleUsage)
      await ctx.req.commitQuota()
      sinon.assert.calledOnceWithExactly(
        ctx.StorageQuota.settleUsage,
        'user-1',
        MB,
        ctx.StorageQuota.addToUsage.firstCall.args[3]
      )
    })

    it('returns a reservation when later middleware rejects the upload', async function (ctx) {
      const events = new Map()
      ctx.res.on = (event, handler) => events.set(event, handler)
      await ctx.Controller.checkFileUpload(ctx.req, ctx.res, ctx.next)

      await events.get('finish')()

      sinon.assert.calledOnceWithExactly(
        ctx.StorageQuota.settleUsage,
        'owner-1',
        0,
        ctx.StorageQuota.addToUsage.firstCall.args[3]
      )
      expect(ctx.req.quotaChargedBytes).to.equal(0)
    })

    it('returns the reservation when the full body arrived but the upload handler did not start', async function (ctx) {
      const events = new Map()
      ctx.res.on = (event, handler) => events.set(event, handler)
      ctx.req.complete = true
      await ctx.Controller.checkFileUpload(ctx.req, ctx.res, ctx.next)

      await events.get('close')()

      sinon.assert.calledOnceWithExactly(
        ctx.StorageQuota.settleUsage,
        'owner-1',
        0,
        ctx.StorageQuota.addToUsage.firstCall.args[3]
      )
    })

    it('keeps the reservation when the upload handler is writing after close', async function (ctx) {
      const events = new Map()
      ctx.res.on = (event, handler) => events.set(event, handler)
      ctx.req.complete = true
      await ctx.Controller.checkFileUpload(ctx.req, ctx.res, ctx.next)
      ctx.req.startQuotaUsage?.()

      await events.get('close')()
      sinon.assert.notCalled(ctx.StorageQuota.settleUsage)
      await ctx.req.commitQuota()
      sinon.assert.calledOnceWithExactly(
        ctx.StorageQuota.settleUsage,
        'owner-1',
        MB,
        ctx.StorageQuota.addToUsage.firstCall.args[3]
      )
    })

    it('returns a chunk reservation that arrives after the connection closes', async function (ctx) {
      const events = new Map()
      ctx.res.on = (event, handler) => events.set(event, handler)
      ctx.req.complete = true
      ctx.req.headers['x-overleaf-upload-finalize'] = 'upload-1'
      const reserving = Promise.withResolvers()
      const reserved = Promise.withResolvers()
      ctx.StorageQuota.addToUsage.callsFake(() => {
        reserving.resolve()
        return reserved.promise
      })
      await ctx.Controller.checkFileUpload(ctx.req, ctx.res, ctx.next)

      const check = ctx.req.refuseUploadOf(MB)
      await reserving.promise
      await events.get('close')()
      reserved.resolve(false)
      await check

      expect(ctx.req.quotaChargedBytes).to.equal(0)
      sinon.assert.calledOnceWithExactly(
        ctx.StorageQuota.settleUsage,
        'owner-1',
        0,
        ctx.StorageQuota.addToUsage.firstCall.args[3]
      )
      expect(ctx.req.startQuotaUsage()).to.equal(false)
    })

    it('uses the file size when multipart framing would cause a refusal', async function (ctx) {
      ctx.req.headers['content-type'] = 'multipart/form-data; boundary=test'
      ctx.req.headers['content-length'] = String(MB + 200)
      ctx.StorageQuota.getStatus.resolves({
        usedBytes: 499 * MB,
        limitBytes: 500 * MB,
      })

      await ctx.Controller.checkFileUpload(ctx.req, ctx.res, ctx.next)
      sinon.assert.calledOnce(ctx.next)
      expect(await ctx.req.refuseUploadOf(MB)).to.equal(null)
      sinon.assert.calledWith(ctx.StorageQuota.addToUsage, 'owner-1', MB)
      await ctx.req.commitQuota()
    })

    it('does not return another upload’s bytes after allowing an unchecked upload', async function (ctx) {
      ctx.StorageQuota.getStatus.onFirstCall().rejects(new Error('unavailable'))

      await ctx.Controller.checkFileUpload(ctx.req, ctx.res, ctx.next)
      sinon.assert.calledOnce(ctx.next)
      await ctx.Controller.reserveUsage('owner-1', MB)
      await ctx.req.releaseQuota?.()

      sinon.assert.calledOnce(ctx.StorageQuota.addToUsage)
      sinon.assert.notCalled(ctx.StorageQuota.settleUsage)
    })

    it('refuses a second reservation when two uploads fit separately', async function (ctx) {
      let usedBytes = 100 * MB
      const limitBytes = 101 * MB
      ctx.StorageQuota.getStatus.resolves({ usedBytes, limitBytes })
      ctx.StorageQuota.addToUsage.callsFake(async (_user, bytes, limit) => {
        if (usedBytes + bytes > limit) return true
        usedBytes += bytes
        return false
      })

      expect(
        (
          await Promise.all([
            ctx.Controller.reserveUsage('owner-1', MB),
            ctx.Controller.reserveUsage('owner-1', MB),
          ])
        ).map(reservation => reservation.exceeded)
      ).to.deep.equal([false, true])
      expect(usedBytes).to.equal(limitBytes)
    })

    it('does nothing when quotas are off', async function (ctx) {
      ctx.StorageQuota.enabled.returns(false)
      await ctx.Controller.checkFileUpload(ctx.req, ctx.res, ctx.next)
      expect(ctx.next.calledOnce).to.equal(true)
      expect(ctx.StorageQuota.getStatus.called).to.equal(false)
    })

    it("allows an upload that fits in the owner's quota", async function (ctx) {
      await ctx.Controller.checkFileUpload(ctx.req, ctx.res, ctx.next)
      expect(ctx.StorageQuota.getStatus.calledWith('owner-1')).to.equal(true)
      expect(ctx.next.calledOnce).to.equal(true)
      expect(ctx.StorageQuota.addToUsage.calledWith('owner-1', MB)).to.equal(
        true
      )
    })

    it("refuses an upload that would go past the owner's quota", async function (ctx) {
      ctx.StorageQuota.getStatus.resolves({
        usedBytes: 499.5 * MB,
        quotaBytes: 500 * MB,
        limitBytes: 500 * MB,
      })
      await ctx.Controller.checkFileUpload(ctx.req, ctx.res, ctx.next)
      expect(ctx.next.called).to.equal(false)
      expect(ctx.res.statusCode).to.equal(422)
      expect(JSON.parse(ctx.res.body)).to.deep.equal({
        success: false,
        error: 'storage-quota-exceeded',
      })
      expect(ctx.StorageQuota.addToUsage.called).to.equal(false)
    })

    it('counts again before refusing, for an owner who has just made room', async function (ctx) {
      ctx.StorageQuota.getStatus.resolves({
        usedBytes: 499.5 * MB,
        limitBytes: 500 * MB,
      })
      ctx.StorageQuota.getStatus
        .withArgs('owner-1', { refresh: true })
        .resolves({ usedBytes: 200 * MB, limitBytes: 500 * MB })
      await ctx.Controller.checkFileUpload(ctx.req, ctx.res, ctx.next)
      expect(ctx.next.calledOnce).to.equal(true)
      expect(ctx.StorageQuota.addToUsage.calledWith('owner-1', MB)).to.equal(
        true
      )
    })

    it('uses the kept figure while there is room, which is cheaper', async function (ctx) {
      await ctx.Controller.checkFileUpload(ctx.req, ctx.res, ctx.next)
      sinon.assert.calledOnceWithExactly(
        ctx.StorageQuota.getStatus,
        'owner-1',
        undefined
      )
    })

    it('allows uploads for users without a limit', async function (ctx) {
      ctx.StorageQuota.getStatus.resolves({
        usedBytes: 9000 * MB,
        quotaBytes: null,
        limitBytes: null,
      })
      await ctx.Controller.checkFileUpload(ctx.req, ctx.res, ctx.next)
      expect(ctx.next.calledOnce).to.equal(true)
    })

    it('allows the upload when usage cannot be worked out', async function (ctx) {
      ctx.StorageQuota.getStatus.rejects(new Error('history unavailable'))
      await ctx.Controller.checkFileUpload(ctx.req, ctx.res, ctx.next)
      expect(ctx.next.calledOnce).to.equal(true)
      expect(ctx.next.firstCall.args).to.deep.equal([])
    })
  })

  // The last request of an upload sent in parts is small, whatever the file is
  describe('an upload sent in parts', function () {
    beforeEach(function (ctx) {
      ctx.req.headers['x-overleaf-upload-finalize'] = 'upload-1'
      ctx.req.headers['content-length'] = '400'
      ctx.StorageQuota.getStatus.resolves({
        usedBytes: 460 * MB,
        quotaBytes: 500 * MB,
        limitBytes: 500 * MB,
      })
    })

    it("is refused by its own size, against the owner's quota", async function (ctx) {
      await ctx.Controller.checkFileUpload(ctx.req, ctx.res, ctx.next)
      expect(ctx.next.calledOnce).to.equal(true)
      expect(await ctx.req.refuseUploadOf(45 * MB)).to.deep.equal({
        success: false,
        error: 'storage-quota-exceeded',
      })
      expect(ctx.StorageQuota.getStatus.alwaysCalledWith('owner-1')).to.equal(
        true
      )
    })

    it('counts in full when it fits', async function (ctx) {
      await ctx.Controller.checkFileUpload(ctx.req, ctx.res, ctx.next)
      expect(await ctx.req.refuseUploadOf(30 * MB)).to.equal(null)
      expect(
        ctx.StorageQuota.addToUsage.lastCall.calledWith('owner-1', 30 * MB)
      ).to.equal(true)
    })

    it('is refused at once for a user at the limit', async function (ctx) {
      ctx.StorageQuota.getStatus.resolves({
        usedBytes: 500 * MB,
        limitBytes: 500 * MB,
      })
      await ctx.Controller.checkFileUpload(ctx.req, ctx.res, ctx.next)
      expect(ctx.next.called).to.equal(false)
      expect(ctx.res.statusCode).to.equal(422)
    })

    it('is checked for a new project too', async function (ctx) {
      ctx.req.i18n = { translate: key => key }
      await ctx.Controller.checkProjectUpload(ctx.req, ctx.res, ctx.next)
      expect(ctx.next.calledOnce).to.equal(true)
      expect(await ctx.req.refuseUploadOf(45 * MB)).to.deep.equal({
        success: false,
        error: 'storage_quota_exceeded',
      })
    })
  })

  describe('checkProjectUpload', function () {
    it("refuses a zip that would go past the user's quota", async function (ctx) {
      ctx.req.headers['content-length'] = String(450 * MB)
      await ctx.Controller.checkProjectUpload(ctx.req, ctx.res, ctx.next)
      expect(ctx.StorageQuota.getStatus.calledWith('user-1')).to.equal(true)
      expect(ctx.res.statusCode).to.equal(422)
      expect(JSON.parse(ctx.res.body)).to.deep.equal({
        success: false,
        error: 'storage_quota_exceeded',
      })
    })
  })

  describe('checkClone', function () {
    it('allows a copy that fits', async function (ctx) {
      await ctx.Controller.checkClone(ctx.req, ctx.res, ctx.next)
      expect(ctx.StorageQuota.getProjectBytes.calledWith('project-1')).to.equal(
        true
      )
      expect(ctx.next.calledOnce).to.equal(true)
    })

    it('refuses a copy that would go past the quota', async function (ctx) {
      ctx.StorageQuota.getProjectBytes.resolves(450 * MB)
      await ctx.Controller.checkClone(ctx.req, ctx.res, ctx.next)
      expect(ctx.next.called).to.equal(false)
      expect(ctx.res.statusCode).to.equal(400)
      expect(JSON.parse(ctx.res.body)).to.deep.equal({
        message: 'storage_quota_exceeded',
      })
    })

    it('checks the saved size again before refusing a copy of a recently shortened project', async function (ctx) {
      ctx.StorageQuota.getProjectBytes.resolves(450 * MB)
      ctx.flushProjectToMongo.callsFake(async () => {
        ctx.StorageQuota.getProjectBytes.resolves(5 * MB)
      })

      await ctx.Controller.checkClone(ctx.req, ctx.res, ctx.next)

      sinon.assert.calledOnceWithExactly(ctx.flushProjectToMongo, 'project-1')
      sinon.assert.calledOnce(ctx.next)
      sinon.assert.calledOnce(ctx.StorageQuota.addToUsage)
      sinon.assert.calledWith(ctx.StorageQuota.addToUsage, 'user-1', 5 * MB)
      await ctx.req.releaseQuota()
    })

    it('allows the copy when the project cannot be sized', async function (ctx) {
      ctx.StorageQuota.getProjectBytes.rejects(new Error('history unavailable'))
      await ctx.Controller.checkClone(ctx.req, ctx.res, ctx.next)
      expect(ctx.next.calledOnce).to.equal(true)
    })
  })

  describe('checkLinkedFile', function () {
    it('allows a linked file below the quota', async function (ctx) {
      await ctx.Controller.checkLinkedFile(ctx.req, ctx.res, ctx.next)
      expect(ctx.next.calledOnce).to.equal(true)
    })

    it('refuses a linked file once the owner is at the quota', async function (ctx) {
      ctx.StorageQuota.getStatus.resolves({
        usedBytes: 500 * MB,
        quotaBytes: 500 * MB,
        limitBytes: 500 * MB,
      })
      await ctx.Controller.checkLinkedFile(ctx.req, ctx.res, ctx.next)
      expect(ctx.next.called).to.equal(false)
      expect(ctx.res.statusCode).to.equal(400)
    })
  })

  describe('flexible storage', function () {
    it('allows uploads past the quota while the current limit allows them', async function (ctx) {
      ctx.StorageQuota.getStatus.resolves({
        usedBytes: 600 * MB,
        quotaBytes: 500 * MB,
        maxBytes: 5000 * MB,
        limitBytes: 5000 * MB,
        serverLowOnSpace: false,
      })
      await ctx.Controller.checkFileUpload(ctx.req, ctx.res, ctx.next)
      expect(ctx.next.calledOnce).to.equal(true)
    })

    it('refuses uploads past the quota when the server is low on space', async function (ctx) {
      ctx.StorageQuota.getStatus.resolves({
        usedBytes: 600 * MB,
        quotaBytes: 500 * MB,
        maxBytes: 5000 * MB,
        limitBytes: 500 * MB,
        serverLowOnSpace: true,
      })
      await ctx.Controller.checkFileUpload(ctx.req, ctx.res, ctx.next)
      expect(ctx.next.called).to.equal(false)
      expect(ctx.res.statusCode).to.equal(422)
    })
  })

  describe('getUserStorage', function () {
    it('reports fresh usage and the limits for the settings page', async function (ctx) {
      ctx.req.query = { fresh: 'true' }
      await ctx.Controller.getUserStorage(ctx.req, ctx.res)
      expect(
        ctx.StorageQuota.getStatus.calledWith('user-1', { fresh: true })
      ).to.equal(true)
      expect(JSON.parse(ctx.res.body)).to.deep.equal({
        enabled: true,
        usedBytes: 100 * MB,
        quotaBytes: 500 * MB,
        maxBytes: 500 * MB,
        limitBytes: 500 * MB,
        serverLowOnSpace: false,
      })
    })

    it('uses the cached usage otherwise', async function (ctx) {
      ctx.req.query = {}
      await ctx.Controller.getUserStorage(ctx.req, ctx.res)
      expect(
        ctx.StorageQuota.getStatus.calledWith('user-1', { fresh: false })
      ).to.equal(true)
    })

    it('says so when quotas are off', async function (ctx) {
      ctx.StorageQuota.enabled.returns(false)
      await ctx.Controller.getUserStorage(ctx.req, ctx.res)
      expect(JSON.parse(ctx.res.body)).to.deep.equal({ enabled: false })
    })
  })

  describe('reserveProjectUsage', function () {
    it('stops renewing after an hour when nobody releases it', async function (ctx) {
      vi.useFakeTimers()
      try {
        await ctx.Controller.reserveProjectUsage('project-1', 8)
        await vi.advanceTimersByTimeAsync(59 * 60_000)
        sinon.assert.callCount(ctx.StorageQuota.renewUsage, 59)
        await vi.advanceTimersByTimeAsync(60 * 60_000)
        sinon.assert.callCount(ctx.StorageQuota.renewUsage, 60)
      } finally {
        vi.useRealTimers()
      }
    })

    it('keeps a slow upload reserved past the cache lifetime and stops renewing on commit', async function (ctx) {
      vi.useFakeTimers()
      try {
        let usage = 90
        let expiry = Date.now() + 300_000
        let currentReservation
        ctx.StorageQuota.getStatus.callsFake(async () => ({
          usedBytes: Date.now() < expiry ? usage : 90,
          limitBytes: 100,
        }))
        ctx.StorageQuota.addToUsage.callsFake(
          async (_user, bytes, limit, id) => {
            if (Date.now() >= expiry) usage = 90
            if (usage + bytes > limit) return true
            usage += bytes
            currentReservation = id
            expiry = Date.now() + 300_000
            return false
          }
        )
        ctx.StorageQuota.renewUsage.callsFake(async (_user, id) => {
          if (id === currentReservation && Date.now() < expiry) {
            expiry = Date.now() + 300_000
          }
        })

        ctx.req.headers['content-length'] = '8'
        await ctx.Controller.checkFileUpload(ctx.req, ctx.res, ctx.next)
        await vi.advanceTimersByTimeAsync(301_000)

        expect(
          (await ctx.Controller.reserveProjectUsage('project-1', 8)).exceeded
        ).to.equal(true)
        await ctx.req.commitQuota()
        await ctx.req.releaseQuota()
        sinon.assert.calledOnceWithExactly(
          ctx.StorageQuota.settleUsage,
          'owner-1',
          8,
          currentReservation
        )
        ctx.StorageQuota.renewUsage.resetHistory()
        await vi.advanceTimersByTimeAsync(301_000)
        sinon.assert.notCalled(ctx.StorageQuota.renewUsage)
      } finally {
        vi.useRealTimers()
      }
    })

    it('refunds unused bytes to the owner who reserved them', async function (ctx) {
      const { release } = await ctx.Controller.reserveProjectUsage(
        'project-1',
        MB
      )
      ctx.ProjectGetter.promises.getProject.resolves({
        owner_ref: 'owner-2',
      })

      await release(MB / 2)

      sinon.assert.calledOnceWithExactly(
        ctx.StorageQuota.settleUsage,
        'owner-1',
        MB / 2,
        ctx.StorageQuota.addToUsage.firstCall.args[3]
      )
    })

    it('invalidates the count if the final size is unknown', async function (ctx) {
      const { release } = await ctx.Controller.reserveProjectUsage(
        'project-1',
        MB
      )
      await release(null)
      sinon.assert.calledOnceWithExactly(
        ctx.StorageQuota.settleUsage,
        'owner-1',
        null,
        ctx.StorageQuota.addToUsage.firstCall.args[3]
      )
    })

    it('returns false when quotas are off', async function (ctx) {
      ctx.StorageQuota.enabled.returns(false)
      expect(
        (await ctx.Controller.reserveProjectUsage('project-1', MB)).exceeded
      ).to.equal(false)
      expect(ctx.ProjectGetter.promises.getProject.called).to.equal(false)
    })

    it('returns false when the project has no owner', async function (ctx) {
      ctx.ProjectGetter.promises.getProject.resolves(null)
      expect(
        (await ctx.Controller.reserveProjectUsage('project-1', MB)).exceeded
      ).to.equal(false)
      expect(ctx.StorageQuota.getStatus.called).to.equal(false)
    })

    it("adds to cached usage and returns false when the push fits in the owner's quota", async function (ctx) {
      expect(
        (await ctx.Controller.reserveProjectUsage('project-1', MB)).exceeded
      ).to.equal(false)
      expect(ctx.StorageQuota.getStatus.calledWith('owner-1')).to.equal(true)
      expect(ctx.StorageQuota.addToUsage.calledWith('owner-1', MB)).to.equal(
        true
      )
    })

    it('refreshes once and returns true without adding when the push exceeds the quota', async function (ctx) {
      ctx.StorageQuota.getStatus.resolves({
        usedBytes: 499.5 * MB,
        quotaBytes: 500 * MB,
        limitBytes: 500 * MB,
      })
      expect(
        (await ctx.Controller.reserveProjectUsage('project-1', MB)).exceeded
      ).to.equal(true)
      sinon.assert.calledWithExactly(ctx.StorageQuota.getStatus, 'owner-1', {
        refresh: true,
      })
      expect(ctx.StorageQuota.addToUsage.called).to.equal(false)
    })
  })

  describe('getUserProjectSizes', function () {
    it("lists the sizes of the user's projects", async function (ctx) {
      const projects = [{ id: 'p1', name: 'Thesis', bytes: 10 * MB }]
      ctx.StorageQuota.getProjectSizes = sinon.stub().resolves(projects)
      await ctx.Controller.getUserProjectSizes(ctx.req, ctx.res)
      expect(ctx.StorageQuota.getProjectSizes.calledWith('user-1')).to.equal(
        true
      )
      expect(JSON.parse(ctx.res.body)).to.deep.equal({ projects })
    })
  })

  describe('base64 and missing content-length uploads', function () {
    it('defers quota check for base64-encoded uploads instead of refusing on the larger wire size', async function (ctx) {
      ctx.req.headers['x-overleaf-upload-encoding'] = 'base64'
      ctx.req.headers['content-length'] = String(Math.ceil(6.7 * MB))
      ctx.StorageQuota.getStatus.resolves({
        usedBytes: 494.5 * MB,
        quotaBytes: 500 * MB,
        limitBytes: 500 * MB,
      })
      await ctx.Controller.checkFileUpload(ctx.req, ctx.res, ctx.next)
      expect(ctx.next.calledOnce).to.equal(true)
      expect(ctx.StorageQuota.addToUsage.called).to.equal(false)
      expect(await ctx.req.refuseUploadOf(5 * MB)).to.equal(null)
      expect(
        ctx.StorageQuota.addToUsage.calledWith('owner-1', 5 * MB)
      ).to.equal(true)
      // one-shot: calling again does not double-count
      expect(await ctx.req.refuseUploadOf(5 * MB)).to.equal(null)
      expect(ctx.StorageQuota.addToUsage.callCount).to.equal(1)
    })

    it('defers quota check when Content-Length is missing instead of bypassing on size 0', async function (ctx) {
      delete ctx.req.headers['content-length']
      ctx.StorageQuota.getStatus.resolves({
        usedBytes: 495 * MB,
        quotaBytes: 500 * MB,
        limitBytes: 500 * MB,
      })
      await ctx.Controller.checkFileUpload(ctx.req, ctx.res, ctx.next)
      expect(ctx.next.calledOnce).to.equal(true)
      expect(await ctx.req.refuseUploadOf(10 * MB)).to.deep.equal({
        success: false,
        error: 'storage-quota-exceeded',
      })
      expect(ctx.StorageQuota.addToUsage.called).to.equal(false)
    })

    it('defers quota check when Transfer-Encoding is chunked even if Content-Length is present', async function (ctx) {
      ctx.req.headers['transfer-encoding'] = 'chunked'
      ctx.req.headers['content-length'] = '10'
      ctx.StorageQuota.getStatus.resolves({
        usedBytes: 495 * MB,
        quotaBytes: 500 * MB,
        limitBytes: 500 * MB,
      })
      await ctx.Controller.checkFileUpload(ctx.req, ctx.res, ctx.next)
      expect(ctx.next.calledOnce).to.equal(true)
      expect(await ctx.req.refuseUploadOf(10 * MB)).to.deep.equal({
        success: false,
        error: 'storage-quota-exceeded',
      })
      expect(ctx.StorageQuota.addToUsage.called).to.equal(false)
    })

    it('exposes releaseQuota on upload and clone requests and releases once', async function (ctx) {
      await ctx.Controller.checkFileUpload(ctx.req, ctx.res, ctx.next)
      expect(ctx.req.quotaChargedBytes).to.equal(MB)
      await ctx.req.releaseQuota()
      await ctx.req.releaseQuota()
      expect(
        ctx.StorageQuota.settleUsage.calledOnceWithExactly(
          'owner-1',
          0,
          ctx.StorageQuota.addToUsage.firstCall.args[3]
        )
      ).to.equal(true)

      ctx.StorageQuota.settleUsage.resetHistory()
      await ctx.Controller.checkClone(ctx.req, ctx.res, ctx.next)
      await ctx.req.releaseQuota()
      expect(
        ctx.StorageQuota.settleUsage.calledOnceWithExactly(
          'user-1',
          0,
          ctx.StorageQuota.addToUsage.secondCall.args[3]
        )
      ).to.equal(true)
    })

    it('allows exactly at the limit and refuses 1 byte over', async function (ctx) {
      ctx.StorageQuota.getStatus.resolves({
        usedBytes: 499 * MB,
        quotaBytes: 500 * MB,
        limitBytes: 500 * MB,
      })
      ctx.req.headers['content-length'] = String(MB)
      await ctx.Controller.checkFileUpload(ctx.req, ctx.res, ctx.next)
      expect(ctx.next.calledOnce).to.equal(true)

      ctx.next.resetHistory()
      ctx.req.headers['content-length'] = String(MB + 1)
      await ctx.Controller.checkFileUpload(ctx.req, ctx.res, ctx.next)
      expect(ctx.next.called).to.equal(false)
      expect(ctx.res.statusCode).to.equal(422)
    })

    it('defers malformed, fractional, scientific, zero, array, and unsafe Content-Length values', async function (ctx) {
      for (const bad of [
        '0',
        '-5',
        '123.9',
        '1e5',
        '999999999999999999999999',
        ['10', '20'],
      ]) {
        ctx.next.resetHistory()
        delete ctx.req.refuseUploadOf
        ctx.StorageQuota.addToUsage.resetHistory()
        ctx.req.headers['content-length'] = bad
        await ctx.Controller.checkFileUpload(ctx.req, ctx.res, ctx.next)
        expect(ctx.next.calledOnce).to.equal(true)
        expect(typeof ctx.req.refuseUploadOf).to.equal('function')
        expect(ctx.StorageQuota.addToUsage.called).to.equal(false)
      }
    })
  })
})
