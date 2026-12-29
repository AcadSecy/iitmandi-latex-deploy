import EventEmitter from 'node:events'
import sinon from 'sinon'
import { vi, expect, describe, beforeEach, afterEach, it } from 'vitest'

const modulePath = '../../../app/js/Router.js'

describe('Router', function () {
  let clock
  let Router
  let session
  let app
  let io
  let WebsocketController

  beforeEach(async function () {
    clock = sinon.useFakeTimers()
    session = new EventEmitter()
    app = { set: sinon.stub(), get: sinon.stub(), post: sinon.stub() }
    io = { sockets: { clients: sinon.stub().returns([]) } }
    WebsocketController = {
      leaveProject: sinon.stub().callsArg(2),
      joinProject: sinon.stub(),
      getConnectedUsers: sinon.stub().callsArg(1),
      joinDoc: sinon.stub().callsArg(4),
    }

    vi.doMock('@overleaf/settings', () => ({
      default: { behindProxy: false, shutDownInProgress: false },
    }))
    vi.doMock('@overleaf/metrics', () => ({
      default: { inc: sinon.stub(), gauge: sinon.stub(), timing: sinon.stub() },
    }))
    vi.doMock('../../../app/js/WebsocketController.js', () => ({
      default: WebsocketController,
    }))
    vi.doMock('../../../app/js/HttpController.js', () => ({
      default: {
        getConnectedClients: sinon.stub(),
        getConnectedClient: sinon.stub(),
      },
    }))
    vi.doMock('../../../app/js/HttpApiController.js', () => ({
      default: {
        sendMessage: sinon.stub(),
        countConnectedClients: sinon.stub(),
        startDrain: sinon.stub(),
        disconnectClient: sinon.stub(),
      },
    }))
    vi.doMock('../../../app/js/WebsocketAddressManager.js', () => ({
      default: class {
        getRemoteIp() {
          return '127.0.0.1'
        }
      },
    }))

    Router = (await import(modulePath)).default
    Router.configure(app, io, session)
  })

  afterEach(function () {
    clock.restore()
  })

  it('clears pingTimer on disconnect even when client is debugging', function () {
    const client = new EventEmitter()
    client.id = 'debug-client-1'
    client.transport = 'websocket'
    client.handshake = {
      query: { esh: '1', ssp: '1', debugging: '1' },
      headers: {},
    }
    client.disconnect = sinon.stub()
    const origEmit = client.emit.bind(client)
    const serverPings = []
    client.emit = (event, ...args) => {
      if (event === 'serverPing') {
        serverPings.push(args)
        return true
      }
      return origEmit(event, ...args)
    }

    session.emit('connection', null, client, { user: { _id: 'user-1' } })
    expect(clock.countTimers()).to.equal(1)

    origEmit('disconnect')
    expect(clock.countTimers()).to.equal(0)

    clock.tick(60_000)
    expect(serverPings).to.have.lengthOf(0)
  })

  it('sends an empty list instead of undefined when getConnectedUsers stops early', function () {
    const client = new EventEmitter()
    client.id = 'client-1'
    client.transport = 'xhr-polling'
    client.handshake = {
      query: { esh: '1', ssp: '1', projectId: '507f1f77bcf86cd799439012' },
      headers: {},
    }
    client.disconnect = sinon.stub()

    session.emit('connection', null, client, { user: { _id: 'user-1' } })
    const callback = sinon.stub()
    client.emit('clientTracking.getConnectedUsers', callback)

    expect(callback.callCount).to.equal(1)
    expect(callback.firstCall.args).to.deep.equal([null, []])
  })

  it('does not send an empty success answer when joinDoc stops early', function () {
    const client = new EventEmitter()
    client.id = 'client-2'
    client.transport = 'xhr-polling'
    client.handshake = {
      query: { esh: '1', ssp: '1', projectId: '507f1f77bcf86cd799439012' },
      headers: {},
    }
    client.disconnect = sinon.stub()

    session.emit('connection', null, client, { user: { _id: 'user-1' } })
    const callback = sinon.stub()
    client.emit(
      'joinDoc',
      '507f1f77bcf86cd799439011',
      -1,
      { encodeRanges: true, supportsHistoryOT: true },
      callback
    )

    expect(callback.callCount).to.equal(0)
    expect(WebsocketController.joinDoc.callCount).to.equal(1)
  })
})
