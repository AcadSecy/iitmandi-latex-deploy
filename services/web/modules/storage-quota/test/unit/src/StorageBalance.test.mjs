import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import redis from '@overleaf/redis-wrapper'
import mongodb from 'mongodb-legacy'

const { ObjectId } = mongodb
const host = process.env.TEST_REDIS_HOST
const USER_ID = '5a9414f259776c7900b300e7'
const KEY = `storage-usage:${USER_ID}`

// Runs the scripts of StorageQuota against a real Redis. CI provides one and
// sets TEST_REDIS_HOST; elsewhere these tests are skipped.
describe.skipIf(!host)('storage balance in Redis', function () {
  let client

  beforeAll(function () {
    client = redis.createClient({ host, port: 6379 })
  })

  afterAll(async function () {
    await client.disconnect()
  })

  beforeEach(async function (ctx) {
    await client.del(KEY)
    ctx.stored = 100
    ctx.counts = 0
    ctx.whileCounting = async () => {}
    const projectId = new ObjectId()
    vi.doMock('@overleaf/settings', () => ({
      default: { storageQuota: { defaultMB: 500 } },
    }))
    const infrastructure = '../../../../../app/src/infrastructure'
    vi.doMock(`${infrastructure}/mongodb.mjs`, () => ({
      db: {
        projects: {
          find: () => ({
            toArray: async () => [{ _id: projectId, rootFolder: [] }],
          }),
        },
        docs: {
          aggregate: () => ({
            toArray: async () => {
              ctx.counts++
              const bytes = ctx.stored
              await ctx.whileCounting()
              return [{ _id: projectId, bytes, archivedDocIds: [] }]
            },
          }),
        },
      },
      ObjectId,
      getCollectionInternal: async () => ({ findOne: async () => null }),
    }))
    vi.doMock(`${infrastructure}/RedisWrapper.mjs`, () => ({
      default: { client: () => client },
    }))
    const features = '../../../../../app/src/Features'
    vi.doMock(`${features}/History/HistoryManager.mjs`, () => ({ default: {} }))
    vi.doMock(`${features}/Docstore/DocstoreManager.mjs`, () => ({
      default: {},
    }))
    ctx.quota = (await import('../../../app/src/StorageQuota.mjs')).default
  })

  it('lets only as many uploads in as fit, also when they come together', async function (ctx) {
    const refused = await Promise.all(
      ['a', 'b', 'c', 'd'].map(id => ctx.quota.addToUsage(USER_ID, 30, 170, id))
    )
    expect(refused.filter(Boolean)).to.have.length(2)
    expect(await ctx.quota.getUsage(USER_ID)).to.equal(160)
  })

  it('keeps what was stored and gives back the rest', async function (ctx) {
    await ctx.quota.addToUsage(USER_ID, 30, null, 'a')
    await ctx.quota.addToUsage(USER_ID, 40, null, 'b')
    await ctx.quota.settleUsage(USER_ID, 30, 'a')
    await ctx.quota.settleUsage(USER_ID, 0, 'b')
    await ctx.quota.settleUsage(USER_ID, 30, 'a')
    expect(await ctx.quota.getUsage(USER_ID)).to.equal(130)
    expect(ctx.counts).to.equal(1)
  })

  it('does not count bytes twice when a count ran during the upload', async function (ctx) {
    await ctx.quota.addToUsage(USER_ID, 30, null, 'a')
    ctx.stored = 130
    expect(await ctx.quota.getUsage(USER_ID, { fresh: true })).to.equal(130)
    await ctx.quota.settleUsage(USER_ID, 30, 'a')
    expect(await ctx.quota.getUsage(USER_ID)).to.equal(130)
  })

  it('counts again when an upload ended during the count', async function (ctx) {
    await ctx.quota.addToUsage(USER_ID, 30, null, 'a')
    ctx.counts = 0
    ctx.whileCounting = async () => {
      ctx.whileCounting = async () => {}
      ctx.stored = 130
      await ctx.quota.settleUsage(USER_ID, 30, 'a')
    }
    expect(await ctx.quota.getUsage(USER_ID, { fresh: true })).to.equal(130)
    expect(ctx.counts).to.equal(2)
  })

  it('counts again after an upload that failed half way', async function (ctx) {
    await ctx.quota.addToUsage(USER_ID, 30, null, 'a')
    ctx.stored = 115
    await ctx.quota.settleUsage(USER_ID, null, 'a')
    expect(await ctx.quota.getUsage(USER_ID)).to.equal(115)
  })

  it('keeps a renewed reservation and goes on from the older plain figure', async function (ctx) {
    await client.set(KEY, '70', 'EX', 300)
    expect(await ctx.quota.getUsage(USER_ID)).to.equal(70)
    expect(await ctx.quota.addToUsage(USER_ID, 30, 200, 'a')).to.equal(false)
    await ctx.quota.renewUsage(USER_ID, 'a')
    await ctx.quota.renewUsage(USER_ID, 'gone')
    expect(await ctx.quota.getUsage(USER_ID)).to.equal(130)
    expect(await client.ttl(KEY)).to.be.within(290, 300)
  })
})
