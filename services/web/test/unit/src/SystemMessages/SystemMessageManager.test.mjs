import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import sinon from 'sinon'

const modulePath =
  '../../../../app/src/Features/SystemMessages/SystemMessageManager.mjs'

describe('SystemMessageManager', function () {
  beforeEach(async function (ctx) {
    ctx.messages = ['messages-stub']
    ctx.SystemMessage = {
      find: sinon.stub().returns({
        exec: sinon.stub().resolves(ctx.messages),
      }),
    }
    ctx.Settings = {
      notifyOnSystemMessageChanges: false,
      redis: { web: {} },
    }
    ctx.disconnect = vi.fn().mockResolvedValue(undefined)
    ctx.publish = vi.fn().mockRejectedValue(new Error('redis down'))
    ctx.createClient = vi.fn().mockReturnValue({
      publish: ctx.publish,
      disconnect: ctx.disconnect,
    })

    vi.doMock('@overleaf/settings', () => ({ default: ctx.Settings }))
    vi.doMock('@overleaf/redis-wrapper', () => ({
      default: { createClient: ctx.createClient },
    }))
    vi.doMock('../../../../app/src/infrastructure/RedisWrapper.mjs', () => ({
      default: {
        client: () => ({
          subscribe: () => Promise.resolve(),
          on: () => {},
          unsubscribe: () => Promise.resolve(),
        }),
      },
    }))
    vi.doMock('../../../../app/src/models/SystemMessage', () => ({
      SystemMessage: ctx.SystemMessage,
    }))

    ctx.SystemMessageManager = (await import(modulePath)).default
  })

  afterEach(function () {
    vi.restoreAllMocks()
  })

  it('should look the messages up in the database on import', function (ctx) {
    sinon.assert.called(ctx.SystemMessage.find)
  })

  describe('getMessage', function () {
    beforeEach(function (ctx) {
      ctx.SystemMessageManager._cachedMessages = ctx.messages
      ctx.result = ctx.SystemMessageManager.getMessages()
    })

    it('should return the messages', function (ctx) {
      ctx.result.should.equal(ctx.messages)
    })
  })

  describe('clearMessages', function () {
    beforeEach(function (ctx) {
      ctx.SystemMessage.deleteMany = sinon.stub().returns({
        exec: sinon.stub().resolves(),
      })
      ctx.SystemMessageManager.promises.clearMessages()
    })

    it('should remove the messages from the database', function (ctx) {
      ctx.SystemMessage.deleteMany.calledWith({}).should.equal(true)
    })
  })

  describe('when redis pub/sub fails', function () {
    beforeEach(function (ctx) {
      ctx.Settings.notifyOnSystemMessageChanges = true
      ctx.SystemMessage.deleteMany = sinon.stub().returns({
        exec: sinon.stub().resolves(),
      })
      ctx.SystemMessage.find.resetHistory()
      ctx.SystemMessage.find.returns({
        exec: sinon.stub().resolves([]),
      })
    })

    it('still refreshes the local cache and resolves on clearMessages', async function (ctx) {
      await ctx.SystemMessageManager.promises.clearMessages()
      expect(ctx.SystemMessageManager.getMessages()).to.deep.equal([])
      sinon.assert.calledOnce(ctx.SystemMessage.find)
      expect(ctx.publish).toHaveBeenCalledTimes(1)
      expect(ctx.disconnect).toHaveBeenCalledTimes(1)
    })

    it('still refreshes the local cache and resolves on createMessage', async function (ctx) {
      function FakeSystemMessage(doc) {
        this.save = sinon.stub().resolves(doc)
      }
      FakeSystemMessage.find = sinon.stub().returns({
        exec: sinon.stub().resolves([{ _id: 'm1', content: 'Notice' }]),
      })
      vi.resetModules()
      vi.doMock('@overleaf/settings', () => ({ default: ctx.Settings }))
      vi.doMock('@overleaf/redis-wrapper', () => ({
        default: { createClient: ctx.createClient },
      }))
      vi.doMock('../../../../app/src/infrastructure/RedisWrapper.mjs', () => ({
        default: {
          client: () => ({
            subscribe: () => Promise.resolve(),
            on: () => {},
            unsubscribe: () => Promise.resolve(),
          }),
        },
      }))
      vi.doMock('../../../../app/src/models/SystemMessage', () => ({
        SystemMessage: FakeSystemMessage,
      }))
      const manager = (await import(modulePath)).default
      FakeSystemMessage.find.resetHistory()
      await manager.promises.createMessage('Notice')
      expect(manager.getMessages()).to.deep.equal([
        { _id: 'm1', content: 'Notice' },
      ])
      sinon.assert.calledOnce(FakeSystemMessage.find)
      expect(ctx.publish).toHaveBeenCalledTimes(1)
      expect(ctx.disconnect).toHaveBeenCalledTimes(1)
    })
  })
})
