import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import * as path from 'node:path'
import sinon from 'sinon'
import mongodb from 'mongodb-legacy'

const { ObjectId } = mongodb

const modulePath = path.join(
  import.meta.dirname,
  '../../../app/src/StorageQuota.mjs'
)

const MB = 1024 * 1024
const USER_ID = '5a9414f259776c7900b300e6'
const RESERVATION_ID = 'reservation-1'

function balance(usage, countedAt = Date.now(), reservations = {}) {
  return JSON.stringify({
    usage,
    countedAt,
    reservations,
    revision: 'initial',
  })
}

describe('StorageQuota', function () {
  beforeEach(async function (ctx) {
    ctx.Settings = { storageQuota: { defaultMB: 500 } }
    ctx.projects = [
      {
        _id: new ObjectId(),
        overleaf: { history: { id: 'history-1' } },
        rootFolder: [
          {
            fileRefs: [{ hash: 'aaa' }],
            folders: [{ fileRefs: [{ hash: 'bbb' }], folders: [] }],
          },
        ],
      },
      {
        _id: new ObjectId(),
        overleaf: { history: { id: 'history-2' } },
        rootFolder: [{ fileRefs: [], folders: [] }],
      },
    ]
    ctx.db = {
      projects: {
        find: sinon.stub().returns({ toArray: async () => ctx.projects }),
        findOne: sinon.stub().resolves(ctx.projects[0]),
      },
      docs: {
        aggregate: sinon.stub().returns({
          toArray: async () => [
            { _id: ctx.projects[0]._id, bytes: 2 * MB, archivedDocIds: [] },
          ],
        }),
      },
    }
    ctx.overrides = {
      findOne: sinon.stub().resolves(null),
      updateOne: sinon.stub().resolves(),
      deleteOne: sinon.stub().resolves(),
    }
    ctx.rclient = {
      get: sinon.stub().resolves(null),
      eval: sinon
        .stub()
        .callsFake(async (_script, _keys, _key, _revision, usage, countedAt) =>
          balance(usage, countedAt)
        ),
    }
    ctx.HistoryManager = {
      promises: {
        getBlobStats: sinon.stub().resolves({ totalBytes: 30 * MB }),
      },
    }
    ctx.DocstoreManager = { promises: { getDoc: sinon.stub() } }

    vi.doMock('@overleaf/settings', () => ({ default: ctx.Settings }))
    vi.doMock('../../../../../app/src/infrastructure/mongodb.mjs', () => ({
      db: ctx.db,
      ObjectId,
      getCollectionInternal: async () => ctx.overrides,
    }))
    vi.doMock('../../../../../app/src/infrastructure/RedisWrapper.mjs', () => ({
      default: { client: () => ctx.rclient },
    }))
    vi.doMock(
      '../../../../../app/src/Features/History/HistoryManager.mjs',
      () => ({ default: ctx.HistoryManager })
    )
    vi.doMock(
      '../../../../../app/src/Features/Docstore/DocstoreManager.mjs',
      () => ({ default: ctx.DocstoreManager })
    )

    ctx.StorageQuota = (await import(modulePath)).default
  })

  it('collects file hashes from nested folders', function (ctx) {
    expect(
      ctx.StorageQuota.collectFileHashes(ctx.projects[0].rootFolder[0])
    ).to.deep.equal(['aaa', 'bbb'])
  })

  describe('getUsage', function () {
    it('counts archived text still belonging to a live project', async function (ctx) {
      const projectId = ctx.projects[0]._id
      const docId = new ObjectId()
      ctx.db.docs.aggregate.returns({
        toArray: async () => [
          { _id: projectId, bytes: 2 * MB, archivedDocIds: [docId] },
        ],
      })
      ctx.DocstoreManager.promises.getDoc.resolves({ lines: ['é', 'x'] })

      expect(await ctx.StorageQuota.getUsage(USER_ID)).to.equal(32 * MB + 5)
      expect(await ctx.StorageQuota.getProjectBytes(projectId)).to.equal(
        32 * MB + 5
      )
      const [project] = await ctx.StorageQuota.getProjectSizes(USER_ID)
      expect(project.bytes).to.equal(32 * MB + 5)
      sinon.assert.alwaysCalledWithExactly(
        ctx.DocstoreManager.promises.getDoc,
        projectId,
        docId,
        { peek: true }
      )
    })

    it('adds up current files and documents of owned projects', async function (ctx) {
      const usage = await ctx.StorageQuota.getUsage(USER_ID)
      // Only the first project has files; the second is skipped
      expect(ctx.HistoryManager.promises.getBlobStats.callCount).to.equal(1)
      expect(
        ctx.HistoryManager.promises.getBlobStats.calledWith('history-1', [
          'aaa',
          'bbb',
        ])
      ).to.equal(true)
      expect(usage).to.equal(32 * MB)
      sinon.assert.calledOnce(ctx.rclient.eval)
    })

    it('uses the cached figure when there is one', async function (ctx) {
      ctx.rclient.get.resolves(balance(7 * MB))
      expect(await ctx.StorageQuota.getUsage(USER_ID)).to.equal(7 * MB)
      expect(ctx.db.projects.find.called).to.equal(false)
    })

    it('recomputes when asked for a fresh figure', async function (ctx) {
      ctx.rclient.get.resolves(String(7 * MB))
      expect(
        await ctx.StorageQuota.getUsage(USER_ID, { fresh: true })
      ).to.equal(32 * MB)
    })

    it('refreshes counted bytes while keeping reservations out of the fresh figure', async function (ctx) {
      const now = Date.now()
      const reservations = {
        [RESERVATION_ID]: { bytes: 3 * MB, expiresAt: now + 300_000 },
      }
      ctx.rclient.get.resolves(balance(40 * MB, now, reservations))
      ctx.rclient.eval.callsFake(
        async (_script, _keys, _key, _revision, usage, countedAt) => {
          const refreshed = balance(usage, countedAt, reservations)
          ctx.rclient.get.resolves(refreshed)
          return refreshed
        }
      )

      expect(
        await ctx.StorageQuota.getUsage(USER_ID, { fresh: true })
      ).to.equal(32 * MB)
      expect(await ctx.StorageQuota.getUsage(USER_ID)).to.equal(35 * MB)
      sinon.assert.calledOnce(ctx.db.projects.find)
    })

    it('recounts at five minutes even if an upload recently renewed its reservation', async function (ctx) {
      const now = Date.now()
      const reservations = {
        [RESERVATION_ID]: { bytes: 3 * MB, expiresAt: now + 300_000 },
      }
      ctx.rclient.get
        .onFirstCall()
        .resolves(balance(40 * MB, now - 240_000, reservations))
        .onSecondCall()
        .resolves(balance(40 * MB, now - 300_000, reservations))
      ctx.rclient.eval.callsFake(
        async (_script, _keys, _key, revision, usage, countedAt) => {
          expect(revision).to.equal('initial')
          return balance(usage, countedAt, reservations)
        }
      )

      expect(await ctx.StorageQuota.getUsage(USER_ID)).to.equal(43 * MB)
      sinon.assert.notCalled(ctx.db.projects.find)
      expect(await ctx.StorageQuota.getUsage(USER_ID)).to.equal(35 * MB)
      sinon.assert.calledOnce(ctx.db.projects.find)
    })

    it('recounts before refusing even while another reservation is active', async function (ctx) {
      const now = Date.now()
      const reservations = {
        [RESERVATION_ID]: { bytes: 3 * MB, expiresAt: now + 300_000 },
      }
      ctx.rclient.get.resolves(balance(40 * MB, now, reservations))
      ctx.rclient.eval.callsFake(
        async (_script, _keys, _key, _revision, usage, countedAt) =>
          balance(usage, countedAt, reservations)
      )

      expect(
        await ctx.StorageQuota.getUsage(USER_ID, { refresh: true })
      ).to.equal(35 * MB)
      sinon.assert.calledOnce(ctx.db.projects.find)
    })

    it('retries a count if a reservation commits during it', async function (ctx) {
      ctx.rclient.eval.onFirstCall().resolves(null)
      ctx.rclient.get.onSecondCall().resolves(
        JSON.stringify({
          usage: 40 * MB,
          countedAt: Date.now() - 300_000,
          revision: 'committed',
          reservations: {},
        })
      )

      expect(await ctx.StorageQuota.getUsage(USER_ID)).to.equal(32 * MB)
      sinon.assert.calledTwice(ctx.db.projects.find)
      expect(ctx.rclient.eval.secondCall.args[3]).to.equal('committed')
    })
  })

  describe('getQuotaBytes', function () {
    it('uses the default quota', async function (ctx) {
      expect(await ctx.StorageQuota.getQuotaBytes(USER_ID)).to.equal(500 * MB)
    })

    it('uses a per-user quota set by an admin', async function (ctx) {
      ctx.overrides.findOne.resolves({ quotaMB: 2000 })
      expect(await ctx.StorageQuota.getQuotaBytes(USER_ID)).to.equal(2000 * MB)
    })

    it('treats a per-user quota of 0 as no limit', async function (ctx) {
      ctx.overrides.findOne.resolves({ quotaMB: 0 })
      expect(await ctx.StorageQuota.getQuotaBytes(USER_ID)).to.equal(null)
    })
  })

  describe('getStatus', function () {
    it('uses a new override on the next check even with cached usage', async function (ctx) {
      ctx.rclient.get.resolves(balance(7 * MB))
      ctx.overrides.updateOne.callsFake(async (_filter, update) => {
        ctx.overrides.findOne.resolves(update.$set)
      })

      expect((await ctx.StorageQuota.getStatus(USER_ID)).limitBytes).to.equal(
        500 * MB
      )
      await ctx.StorageQuota.setQuotaMB(USER_ID, 6)
      const status = await ctx.StorageQuota.getStatus(USER_ID)
      expect(status.limitBytes).to.equal(6 * MB)
      expect(status.usedBytes).to.equal(7 * MB)
      sinon.assert.notCalled(ctx.db.projects.find)
    })

    it('holds users to their quota when storage is not flexible', async function (ctx) {
      expect(await ctx.StorageQuota.getStatus(USER_ID)).to.deep.equal({
        usedBytes: 32 * MB,
        quotaBytes: 500 * MB,
        maxBytes: 500 * MB,
        limitBytes: 500 * MB,
        serverLowOnSpace: false,
      })
    })

    describe('with flexible storage', function () {
      beforeEach(function (ctx) {
        Object.assign(ctx.Settings.storageQuota, {
          maxMB: 5000,
          diskPath: '/var/lib/overleaf/data',
          diskReservePercent: 15,
        })
        ctx.statfs = vi
          .spyOn(fs.promises, 'statfs')
          .mockResolvedValue({ blocks: 1000, bavail: 500, bsize: 4096 })
      })

      afterEach(function (ctx) {
        ctx.statfs.mockRestore()
      })

      it('lets users go up to the maximum while the disk has room', async function (ctx) {
        expect(await ctx.StorageQuota.getStatus(USER_ID)).to.deep.equal({
          usedBytes: 32 * MB,
          quotaBytes: 500 * MB,
          maxBytes: 5000 * MB,
          limitBytes: 5000 * MB,
          serverLowOnSpace: false,
        })
        expect(ctx.statfs).toHaveBeenCalledWith('/var/lib/overleaf/data')
      })

      it('holds users to their quota when the disk is low on space', async function (ctx) {
        ctx.statfs.mockResolvedValue({ blocks: 1000, bavail: 100, bsize: 4096 })
        const status = await ctx.StorageQuota.getStatus(USER_ID)
        expect(status.limitBytes).to.equal(500 * MB)
        expect(status.serverLowOnSpace).to.equal(true)
      })

      it('keeps a quota set by an admin above the maximum', async function (ctx) {
        ctx.overrides.findOne.resolves({ quotaMB: 8000 })
        const status = await ctx.StorageQuota.getStatus(USER_ID)
        expect(status.quotaBytes).to.equal(8000 * MB)
        expect(status.maxBytes).to.equal(8000 * MB)
      })

      it('counts the disk as having room when it cannot be checked', async function (ctx) {
        ctx.statfs.mockRejectedValue(new Error('ENOENT'))
        const status = await ctx.StorageQuota.getStatus(USER_ID)
        expect(status.serverLowOnSpace).to.equal(false)
        expect(status.limitBytes).to.equal(5000 * MB)
      })

      it('checks the disk at most once a minute', async function (ctx) {
        await ctx.StorageQuota.getStatus(USER_ID)
        await ctx.StorageQuota.getStatus(USER_ID)
        expect(ctx.statfs).toHaveBeenCalledTimes(1)
      })
    })
  })

  describe('getProjectSizes', function () {
    it('sizes each owned project, largest first', async function (ctx) {
      const owner = new ObjectId(USER_ID)
      ctx.projects[0].name = 'Thesis'
      ctx.projects[0].trashed = []
      ctx.projects[1].name = 'Notes'
      ctx.projects[1].trashed = [owner]
      ctx.db.docs.aggregate.returns({
        toArray: async () => [
          { _id: ctx.projects[0]._id, bytes: 2 * MB, archivedDocIds: [] },
          { _id: ctx.projects[1]._id, bytes: 1 * MB, archivedDocIds: [] },
        ],
      })
      const sizes = await ctx.StorageQuota.getProjectSizes(USER_ID)
      expect(
        sizes.map(({ name, bytes, trashed }) => ({ name, bytes, trashed }))
      ).to.deep.equal([
        { name: 'Thesis', bytes: 32 * MB, trashed: false },
        { name: 'Notes', bytes: 1 * MB, trashed: true },
      ])
    })
  })

  describe('setQuotaMB', function () {
    it('stores a per-user quota', async function (ctx) {
      await ctx.StorageQuota.setQuotaMB(USER_ID, 1000)
      const [filter, update, options] = ctx.overrides.updateOne.firstCall.args
      expect(filter.userId.toString()).to.equal(USER_ID)
      expect(update.$set.quotaMB).to.equal(1000)
      expect(options).to.deep.equal({ upsert: true })
    })

    it('removes the per-user quota to go back to the default', async function (ctx) {
      await ctx.StorageQuota.setQuotaMB(USER_ID, null)
      expect(ctx.overrides.deleteOne.calledOnce).to.equal(true)
    })
  })

  describe('addToUsage', function () {
    it('returns the outcome of checking and reserving against the cached figure', async function (ctx) {
      ctx.rclient.eval.onFirstCall().resolves(0)
      ctx.rclient.eval.onSecondCall().resolves(1)
      expect(
        await ctx.StorageQuota.addToUsage(USER_ID, MB, 40 * MB, RESERVATION_ID)
      ).to.equal(false)
      expect(
        await ctx.StorageQuota.addToUsage(USER_ID, MB, 40 * MB, RESERVATION_ID)
      ).to.equal(true)
      const [script, numberOfKeys, key, bytes, limit, reservationId, expiry] =
        ctx.rclient.eval.firstCall.args
      expect(script).to.match(/GET/)
      expect(numberOfKeys).to.equal(1)
      expect(key).to.equal(`storage-usage:${USER_ID}`)
      expect(bytes).to.equal(MB)
      expect(limit).to.equal(40 * MB)
      expect(reservationId).to.equal(RESERVATION_ID)
      expect(expiry).to.equal(300)
    })

    it('recounts if the balance expires before a reservation', async function (ctx) {
      ctx.rclient.eval.onFirstCall().resolves(-1)
      ctx.rclient.eval.onThirdCall().resolves(1)

      expect(
        await ctx.StorageQuota.addToUsage(USER_ID, MB, 32 * MB, RESERVATION_ID)
      ).to.equal(true)
      sinon.assert.calledOnce(ctx.db.projects.find)
      sinon.assert.calledThrice(ctx.rclient.eval)
    })

    it('ignores empty uploads', async function (ctx) {
      await ctx.StorageQuota.addToUsage(USER_ID, 0)
      expect(ctx.rclient.eval.called).to.equal(false)
    })

    it('rounds fractional bytes up to a positive integer and ignores invalid values', async function (ctx) {
      await ctx.StorageQuota.addToUsage(USER_ID, 100.2, null, RESERVATION_ID)
      expect(ctx.rclient.eval.firstCall.args[3]).to.equal(101)
      ctx.rclient.eval.resetHistory()
      await ctx.StorageQuota.addToUsage(USER_ID, Number.NaN)
      await ctx.StorageQuota.addToUsage(USER_ID, -5)
      expect(ctx.rclient.eval.called).to.equal(false)
    })
  })

  describe('settleUsage', function () {
    it('settles only against the original reservation', async function (ctx) {
      await ctx.StorageQuota.settleUsage(USER_ID, MB, RESERVATION_ID)
      const [script, numberOfKeys, key, bytes, reservationId, expiry] =
        ctx.rclient.eval.firstCall.args
      expect(script).to.match(/GET/)
      expect(numberOfKeys).to.equal(1)
      expect(key).to.equal(`storage-usage:${USER_ID}`)
      expect(bytes).to.equal(MB)
      expect(reservationId).to.equal(RESERVATION_ID)
      expect(expiry).to.equal(300)
      expect(script).to.match(/balance.reservations\[ARGV\[2\]\]/)
    })

    it('invalidates the count when the retained size is unknown', async function (ctx) {
      await ctx.StorageQuota.settleUsage(USER_ID, null, RESERVATION_ID)
      expect(ctx.rclient.eval.firstCall.args.slice(3)).to.deep.equal([
        '',
        RESERVATION_ID,
        300,
      ])
    })

    it('can settle without retaining any charge', async function (ctx) {
      for (const bytes of [0, -10, Number.NaN]) {
        await ctx.StorageQuota.settleUsage(USER_ID, bytes, RESERVATION_ID)
        expect(ctx.rclient.eval.lastCall.args.slice(3)).to.deep.equal([
          0,
          RESERVATION_ID,
          300,
        ])
      }
    })
  })

  describe('getUsage with corrupted cache value', function () {
    it('recomputes an old or invalid cache value', async function (ctx) {
      for (const bad of [
        'NaN',
        '-100',
        'Infinity',
        '-Infinity',
        '',
        '   ',
        '12abc',
      ]) {
        ctx.rclient.get.resolves(bad)
        expect(await ctx.StorageQuota.getUsage(USER_ID)).to.equal(32 * MB)
      }
      ctx.rclient.get.resolves('-0')
      expect(Object.is(await ctx.StorageQuota.getUsage(USER_ID), 0)).to.equal(
        true
      )
    })
  })

  describe('getUsage with history id 0', function () {
    it('still counts files when the history id is 0', async function (ctx) {
      ctx.projects[0].overleaf.history.id = 0
      const usage = await ctx.StorageQuota.getUsage(USER_ID)
      expect(
        ctx.HistoryManager.promises.getBlobStats.calledWith(0, ['aaa', 'bbb'])
      ).to.equal(true)
      expect(usage).to.equal(32 * MB)
    })
  })

  describe('edge cases and randomized inputs', function () {
    it('collects hashes from very deeply nested folders including empty and missing entries', function (ctx) {
      let folder = { fileRefs: [{ hash: 'h0' }], folders: [] }
      const root = folder
      for (let i = 1; i <= 50; i++) {
        const next = {
          fileRefs: i % 2 === 0 ? [{ hash: `h${i}` }, {}] : [],
          folders: [],
        }
        folder.folders.push(next)
        folder = next
      }
      const hashes = ctx.StorageQuota.collectFileHashes(root)
      expect(hashes.length).to.equal(26)
      expect(hashes[0]).to.equal('h0')
      expect(hashes[25]).to.equal('h50')
      expect(ctx.StorageQuota.collectFileHashes(null)).to.deep.equal([])
    })

    it('handles randomized valid and malformed usage deltas safely', async function (ctx) {
      let seed = 42
      const rand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0
        return seed / 0x100000000
      }
      const badValues = [
        0,
        -0,
        -1,
        -999999,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
        '',
        'abc',
        null,
        undefined,
        Number.MAX_SAFE_INTEGER + 1024,
        1e30,
      ]
      for (const bad of badValues) {
        await ctx.StorageQuota.addToUsage(USER_ID, bad)
      }
      expect(ctx.rclient.eval.called).to.equal(false)

      for (let i = 0; i < 40; i++) {
        const raw = rand() * 100000 + 0.01
        await ctx.StorageQuota.addToUsage(USER_ID, raw)
        const arg = ctx.rclient.eval.lastCall.args[3]
        expect(Number.isSafeInteger(arg) && arg >= Math.ceil(raw)).to.equal(
          true
        )
        await ctx.StorageQuota.settleUsage(USER_ID, raw, RESERVATION_ID)
        const subArg = ctx.rclient.eval.lastCall.args[3]
        expect(Number.isSafeInteger(subArg) && subArg === arg).to.equal(true)
      }
    })
  })
})
