import { vi, expect, describe, beforeEach, it } from 'vitest'
import { EventEmitter } from 'node:events'
import sinon from 'sinon'
const modulePath = '../../../app/js/SessionSockets'

describe('SessionSockets', function () {
  beforeEach(async function (ctx) {
    ctx.metrics = { inc: sinon.stub() }

    vi.doMock('@overleaf/metrics', () => ({
      default: ctx.metrics,
    }))

    ctx.SessionSocketsModule = (await import(modulePath)).default
    ctx.io = new EventEmitter()
    ctx.id1 = Math.random().toString()
    ctx.id2 = Math.random().toString()
    const redisResponses = {
      error: [new Error('Redis: something went wrong'), null],
      unknownId: [null, null],
    }
    redisResponses[ctx.id1] = [null, { user: { _id: '123' } }]
    redisResponses[ctx.id2] = [null, { user: { _id: 'abc' } }]

    ctx.sessionStore = {
      get: sinon
        .stub()
        .callsFake((id, fn) => fn.apply(null, redisResponses[id])),
    }
    ctx.cookieParser = function (req, res, next) {
      req.signedCookies = req._signedCookies
      return next()
    }
    ctx.SessionSockets = ctx.SessionSocketsModule(
      ctx.io,
      ctx.sessionStore,
      ctx.cookieParser,
      'ol.sid'
    )
    ctx.checkSocket = (socket, fn) => {
      ctx.SessionSockets.once('connection', fn)
      return ctx.io.emit('connection', socket)
    }
  })

  it('should keep the hash of the session before the session is looked up', function (ctx) {
    const socket = {
      handshake: { _signedCookies: { 'ol.sid': 'a-session-id' } },
    }
    ctx.sessionStore.get = sinon.stub()
    ctx.io.emit('connection', socket)
    expect(ctx.sessionStore.get).to.have.been.calledWith('a-session-id')
    // the same as in EditorRealTimeController of the web service
    expect(socket.sessionHash).to.equal(
      '3849eb96412530b2fdc7726774abeb7bc2bcbff7f4e6191a1c7121623df73269'
    )
  })

  describe('checkSessions', function () {
    beforeEach(async function (ctx) {
      const { checkSessions } = await import(modulePath)
      const client = (sessionId, userId, more) => ({
        sessionId,
        ol_context: { user_id: userId },
        transport: 'websocket',
        emit: sinon.stub(),
        disconnect: sinon.stub(),
        ...more,
      })
      ctx.gone = [client('unknownId', 'u1'), client('unknownId', 'u1')]
      ctx.kept = {
        'a session that is there': client(ctx.id1, 'u2'),
        'a session that cannot be looked up': client('error', 'u3'),
        'somebody without a login': client('unknownId', 'anonymous-user'),
        'an editor that has not joined yet': client('unknownId', undefined),
        'an editor that was turned away before': client('unknownId', 'u1', {
          sessionEnded: true,
        }),
      }
      checkSessions(
        {
          sockets: { clients: () => [...ctx.gone, ...Object.values(ctx.kept)] },
        },
        ctx.sessionStore
      )
    })

    it('should turn away each editor whose session is gone', function (ctx) {
      for (const client of ctx.gone) {
        expect(client.emit).to.have.been.calledOnceWith('connectionRejected', {
          message: 'invalid session',
        })
        expect(client.disconnect).to.have.been.calledOnce
      }
    })

    it('should ask once for each session', function (ctx) {
      expect(ctx.sessionStore.get.withArgs('unknownId')).to.have.been.calledOnce
    })

    it('should leave all others alone', function (ctx) {
      for (const [who, client] of Object.entries(ctx.kept)) {
        expect(client.emit.called, who).to.equal(false)
        expect(client.disconnect.called, who).to.equal(false)
      }
    })

    it('should turn away a client only once', async function () {
      const { turnAway } = await import(modulePath)
      const client = {
        transport: 'websocket',
        emit: sinon.stub(),
        disconnect: sinon.stub(),
      }
      turnAway(client)
      turnAway(client)
      expect(client.emit).to.have.been.calledOnceWith('connectionRejected', {
        message: 'invalid session',
      })
      expect(client.disconnect).to.have.been.calledOnce
    })
  })

  describe('without cookies', function () {
    beforeEach(function (ctx) {
      ctx.socket = { handshake: {} }
    })

    it('should return a lookup error', async function (ctx) {
      await new Promise((resolve, reject) => {
        ctx.checkSocket(ctx.socket, error => {
          expect(error).to.exist
          expect(error.message).to.equal('could not look up session by key')
          resolve()
        })
      })
    })

    it('should not query redis', async function (ctx) {
      await new Promise((resolve, reject) => {
        ctx.checkSocket(ctx.socket, () => {
          expect(ctx.sessionStore.get.called).to.equal(false)
          resolve()
        })
      })
    })

    it('should increment the session.cookie metric with status "none"', async function (ctx) {
      await new Promise((resolve, reject) => {
        ctx.checkSocket(ctx.socket, () => {
          expect(ctx.metrics.inc).to.be.calledWith('session.cookie', 1, {
            status: 'none',
          })
          resolve()
        })
      })
    })
  })

  describe('with a different cookie', function () {
    beforeEach(function (ctx) {
      ctx.socket = { handshake: { _signedCookies: { other: 1 } } }
    })

    it('should return a lookup error', async function (ctx) {
      await new Promise((resolve, reject) => {
        ctx.checkSocket(ctx.socket, error => {
          expect(error).to.exist
          expect(error.message).to.equal('could not look up session by key')
          resolve()
        })
      })
    })

    it('should not query redis', async function (ctx) {
      await new Promise((resolve, reject) => {
        ctx.checkSocket(ctx.socket, () => {
          expect(ctx.sessionStore.get.called).to.equal(false)
          resolve()
        })
      })
    })
  })

  describe('with a cookie with an invalid signature', function () {
    beforeEach(function (ctx) {
      ctx.socket = {
        handshake: { _signedCookies: { 'ol.sid': false } },
      }
    })

    it('should return a lookup error', async function (ctx) {
      await new Promise((resolve, reject) => {
        ctx.checkSocket(ctx.socket, error => {
          expect(error).to.exist
          expect(error.message).to.equal('could not look up session by key')
          resolve()
        })
      })
    })

    it('should not query redis', async function (ctx) {
      await new Promise((resolve, reject) => {
        ctx.checkSocket(ctx.socket, () => {
          expect(ctx.sessionStore.get.called).to.equal(false)
          resolve()
        })
      })
    })

    it('should increment the session.cookie metric with status=bad-signature', async function (ctx) {
      await new Promise((resolve, reject) => {
        ctx.checkSocket(ctx.socket, () => {
          expect(ctx.metrics.inc).to.be.calledWith('session.cookie', 1, {
            status: 'bad-signature',
          })
          resolve()
        })
      })
    })
  })

  describe('with a valid cookie and a failing session lookup', function () {
    beforeEach(function (ctx) {
      ctx.socket = {
        handshake: { _signedCookies: { 'ol.sid': 'error' } },
      }
    })

    it('should query redis', async function (ctx) {
      await new Promise((resolve, reject) => {
        ctx.checkSocket(ctx.socket, () => {
          expect(ctx.sessionStore.get.called).to.equal(true)
          resolve()
        })
      })
    })

    it('should return a redis error', async function (ctx) {
      await new Promise((resolve, reject) => {
        ctx.checkSocket(ctx.socket, error => {
          expect(error).to.exist
          expect(error.message).to.equal('Redis: something went wrong')
          resolve()
        })
      })
    })

    it('should increment the session.cookie metric with status=error', async function (ctx) {
      await new Promise((resolve, reject) => {
        ctx.checkSocket(ctx.socket, () => {
          expect(ctx.metrics.inc).to.be.calledWith('session.cookie', 1, {
            status: 'error',
          })
          resolve()
        })
      })
    })
  })

  describe('with a valid cookie and no matching session', function () {
    beforeEach(function (ctx) {
      ctx.socket = {
        handshake: { _signedCookies: { 'ol.sid': 'unknownId' } },
      }
    })

    it('should query redis', async function (ctx) {
      await new Promise((resolve, reject) => {
        ctx.checkSocket(ctx.socket, () => {
          expect(ctx.sessionStore.get.called).to.equal(true)
          resolve()
        })
      })
    })

    it('should return a lookup error', async function (ctx) {
      await new Promise((resolve, reject) => {
        ctx.checkSocket(ctx.socket, error => {
          expect(error).to.exist
          expect(error.message).to.equal('could not look up session by key')
          resolve()
        })
      })
    })

    it('should increment the session.cookie metric with status=missing', async function (ctx) {
      await new Promise((resolve, reject) => {
        ctx.checkSocket(ctx.socket, () => {
          expect(ctx.metrics.inc).to.be.calledWith('session.cookie', 1, {
            status: 'missing',
          })
          resolve()
        })
      })
    })
  })

  describe('with a valid cookie and a matching session', function () {
    beforeEach(function (ctx) {
      ctx.socket = {
        handshake: { _signedCookies: { 'ol.sid': ctx.id1 } },
      }
    })

    it('should query redis', async function (ctx) {
      await new Promise((resolve, reject) => {
        ctx.checkSocket(ctx.socket, () => {
          expect(ctx.sessionStore.get.called).to.equal(true)
          resolve()
        })
      })
    })

    it('should not return an error', async function (ctx) {
      await new Promise((resolve, reject) => {
        ctx.checkSocket(ctx.socket, error => {
          expect(error).to.not.exist
          resolve()
        })
      })
    })

    it('should return the session', async function (ctx) {
      await new Promise((resolve, reject) => {
        ctx.checkSocket(ctx.socket, (error, s, session) => {
          if (error) return reject(error)
          expect(session).to.deep.equal({ user: { _id: '123' } })
          resolve()
        })
      })
    })

    it('should increment the session.cookie metric with status=signed', async function (ctx) {
      await new Promise((resolve, reject) => {
        ctx.checkSocket(ctx.socket, () => {
          expect(ctx.metrics.inc).to.be.calledWith('session.cookie', 1, {
            status: 'signed',
          })
          resolve()
        })
      })
    })
  })

  describe('with a different valid cookie and matching session', function () {
    beforeEach(function (ctx) {
      ctx.socket = {
        handshake: { _signedCookies: { 'ol.sid': ctx.id2 } },
      }
    })

    it('should query redis', async function (ctx) {
      await new Promise((resolve, reject) => {
        ctx.checkSocket(ctx.socket, () => {
          expect(ctx.sessionStore.get.called).to.equal(true)
          resolve()
        })
      })
    })

    it('should not return an error', async function (ctx) {
      await new Promise((resolve, reject) => {
        ctx.checkSocket(ctx.socket, error => {
          expect(error).to.not.exist
          resolve()
        })
      })
    })

    it('should return the other session', async function (ctx) {
      await new Promise((resolve, reject) => {
        ctx.checkSocket(ctx.socket, (error, s, session) => {
          if (error) return reject(error)
          expect(session).to.deep.equal({ user: { _id: 'abc' } })
          resolve()
        })
      })
    })

    it('should increment the session.cookie metric with status=error', async function (ctx) {
      await new Promise((resolve, reject) => {
        ctx.checkSocket(ctx.socket, () => {
          expect(ctx.metrics.inc).to.be.calledWith('session.cookie', 1, {
            status: 'signed',
          })
          resolve()
        })
      })
    })
  })
})
