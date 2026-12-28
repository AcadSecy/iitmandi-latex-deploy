import { beforeEach, describe, expect, it, vi } from 'vitest'
import path from 'node:path'
import sinon from 'sinon'
const modulePath = path.join(
  import.meta.dirname,
  '../../../../app/src/Features/Editor/EditorRealTimeController'
)

describe('EditorRealTimeController', function () {
  beforeEach(async function (ctx) {
    ctx.rclient = { publish: sinon.stub().resolves(1) }

    vi.doMock('../../../../app/src/infrastructure/RedisWrapper', () => ({
      default: {
        client: () => ctx.rclient,
      },
    }))

    vi.doMock('../../../../app/src/infrastructure/Server', () => ({
      default: {
        io: (ctx.io = {}),
      },
    }))

    vi.doMock('@overleaf/settings', () => ({
      default: { redis: {} },
    }))

    const { createHash } = await vi.importActual('node:crypto')
    vi.doMock('node:crypto', () => ({
      default: (ctx.crypto = {
        createHash,
        randomBytes: sinon
          .stub()
          .withArgs(4)
          .returns(Buffer.from([0x1, 0x2, 0x3, 0x4])),
      }),
    }))

    vi.doMock('node:os', () => ({
      default: (ctx.os = { hostname: sinon.stub().returns('somehost') }),
    }))

    ctx.EditorRealTimeController = (await import(modulePath)).default

    ctx.room_id = 'room-id'
    ctx.message = 'message-to-editor'
    return (ctx.payload = ['argument one', 42])
  })

  describe('closeEditorsOfSessions', function () {
    it('should send the hashes to all editors, and never a session id', function (ctx) {
      ctx.EditorRealTimeController.closeEditorsOfSessions(['a-session-id'])
      expect(ctx.rclient.publish).to.have.been.calledOnceWithExactly(
        'editor-events',
        JSON.stringify({
          message: 'sessionsEnded',
          // the same as in SessionSockets of the real-time service
          sessionHashes: [
            '3849eb96412530b2fdc7726774abeb7bc2bcbff7f4e6191a1c7121623df73269',
          ],
        })
      )
    })
  })

  describe('emitToRoom', function () {
    beforeEach(function (ctx) {
      ctx.message_id = 'web:somehost:01020304-0'
      return ctx.EditorRealTimeController.emitToRoom(
        ctx.room_id,
        ctx.message,
        ...Array.from(ctx.payload)
      )
    })

    it('should publish the message to redis', function (ctx) {
      return ctx.rclient.publish
        .calledWith(
          'editor-events',
          JSON.stringify({
            room_id: ctx.room_id,
            message: ctx.message,
            payload: ctx.payload,
            _id: ctx.message_id,
          })
        )
        .should.equal(true)
    })

    it('should track the payload size', function (ctx) {
      ctx.Metrics.summary
        .calledWith(
          'redis.publish.editor-events',
          JSON.stringify({
            room_id: ctx.room_id,
            message: ctx.message,
            payload: ctx.payload,
            _id: ctx.message_id,
          }).length
        )
        .should.equal(true)
    })

    it('logs a publish error and preserves rejection for callers awaiting it', async function (ctx) {
      const error = new Error('redis down')
      ctx.rclient.publish.rejects(error)
      const result = ctx.EditorRealTimeController.emitToRoom(
        ctx.room_id,
        ctx.message,
        ...Array.from(ctx.payload)
      )
      expect(await result.catch(err => err)).toBe(error)
      expect(ctx.logger.warn).toHaveBeenCalled()
    })
  })

  describe('emitToAll', function () {
    beforeEach(function (ctx) {
      ctx.EditorRealTimeController.emitToRoom = sinon.stub()
      return ctx.EditorRealTimeController.emitToAll(
        ctx.message,
        ...Array.from(ctx.payload)
      )
    })

    it("should emit to the room 'all'", function (ctx) {
      return ctx.EditorRealTimeController.emitToRoom
        .calledWith('all', ctx.message, ...Array.from(ctx.payload))
        .should.equal(true)
    })
  })
})
