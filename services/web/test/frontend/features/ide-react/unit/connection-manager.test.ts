import { expect } from 'chai'
import sinon from 'sinon'
import EventEmitter from '@/utils/EventEmitter'
import SocketIoShim from '@/ide/connection/SocketIoShim'
import { ConnectionManager } from '@/features/ide-react/connection/connection-manager'
import type { Socket } from '@/features/ide-react/connection/types/socket'

type FakeSocket = Socket & {
  trigger: (event: string, ...args: unknown[]) => void
  connectSpy: sinon.SinonSpy
  disconnectTransportSpy: sinon.SinonSpy
  disconnectSpy: sinon.SinonSpy
  forceDisconnectWithoutEventSpy: sinon.SinonSpy
}

function createFakeSocket(): FakeSocket {
  const emitter = new EventEmitter()
  const connectSpy = sinon.spy()
  const disconnectTransportSpy = sinon.spy()
  const disconnectSpy = sinon.spy()
  const forceDisconnectWithoutEventSpy = sinon.spy()

  const socket: FakeSocket = {
    publicId: '',
    on(event, callback) {
      emitter.on(event, callback)
    },
    removeListener(event, callback) {
      emitter.off(event, callback)
    },
    emit() {},
    socket: {
      connected: false,
      connecting: false,
      connect: connectSpy,
      disconnect: disconnectTransportSpy,
      sessionid: 'sid-1',
      transport: { name: 'websocket' },
      transports: [],
    },
    disconnect: disconnectSpy,
    forceDisconnectWithoutEvent: forceDisconnectWithoutEventSpy,
    trigger(event, ...args) {
      emitter.emit(event, ...args)
    },
    connectSpy,
    disconnectTransportSpy,
    disconnectSpy,
    forceDisconnectWithoutEventSpy,
  }
  return socket
}

describe('ConnectionManager', function () {
  let clock: sinon.SinonFakeTimers
  let fakeSocket: FakeSocket
  let originalIo: unknown
  let addedWindowListeners: Array<[string, EventListenerOrEventListenerObject]>

  beforeEach(function () {
    clock = sinon.useFakeTimers()
    originalIo = window.io
    window.io = {}

    window.metaAttributesCache.set('ol-project_id', '0123456789abcdef01234567')
    window.metaAttributesCache.set('ol-user_id', 'fedcba9876543210fedcba98')
    window.metaAttributesCache.set(
      'ol-maxReconnectGracefullyIntervalMs',
      60_000
    )

    addedWindowListeners = []
    const origAddEventListener = window.addEventListener.bind(window)
    sinon
      .stub(window, 'addEventListener')
      .callsFake(
        (
          type: string,
          listener: EventListenerOrEventListenerObject,
          options?: boolean | AddEventListenerOptions
        ) => {
          addedWindowListeners.push([type, listener])
          origAddEventListener(type, listener, options)
        }
      )

    fakeSocket = createFakeSocket()
    sinon.stub(SocketIoShim, 'connect').returns(fakeSocket as any)
  })

  afterEach(function () {
    sinon.restore()
    clock.restore()
    for (const [type, listener] of addedWindowListeners) {
      window.removeEventListener(type, listener)
    }
    window.io = originalIo
  })

  it('connects with websocket only on initial connection', function () {
    new ConnectionManager()

    expect(fakeSocket.socket.transports).to.deep.equal(['websocket'])
    expect(fakeSocket.connectSpy).to.have.been.calledOnce
  })

  it('keeps websocket only after repeated connection errors', function () {
    const manager = new ConnectionManager()

    // Exceed the previous 3-failure WebSocket retry threshold and exhaust
    // MAX_RETRY_CONNECT, then let auto-reconnect and tryReconnectNow run.
    for (let i = 0; i <= 5; i++) {
      fakeSocket.trigger('error', new Event('error'))
    }

    expect(manager.state.error).to.equal('unable-to-connect')
    expect(fakeSocket.socket.transports).to.deep.equal(['websocket'])

    clock.tick(60_000)
    expect(fakeSocket.socket.transports).to.deep.equal(['websocket'])

    manager.tryReconnectNow()
    expect(fakeSocket.socket.transports).to.deep.equal(['websocket'])
  })

  it('cleans up an active attempt before reconnecting over websocket', function () {
    const manager = new ConnectionManager()
    fakeSocket.socket.connecting = true
    fakeSocket.connectSpy.resetHistory()
    fakeSocket.socket.transports = ['xhr-polling']

    clock.tick(10_000)
    manager.tryReconnectNow()

    expect(fakeSocket.socket.transports).to.deep.equal(['websocket'])
    expect(fakeSocket.forceDisconnectWithoutEventSpy).to.have.been.calledOnce
    expect(fakeSocket.connectSpy).to.have.been.calledOnce
    expect(
      fakeSocket.forceDisconnectWithoutEventSpy.calledBefore(
        fakeSocket.connectSpy
      )
    ).to.equal(true)
  })

  it('does not call transport disconnect on beforeunload', function () {
    new ConnectionManager()

    window.dispatchEvent(new Event('beforeunload'))

    expect(fakeSocket.disconnectTransportSpy).to.not.have.been.called
  })
})
