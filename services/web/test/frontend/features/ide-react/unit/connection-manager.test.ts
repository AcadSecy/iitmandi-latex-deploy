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
      options: {},
    },
    disconnect: disconnectSpy,
    reconnectAfter() {},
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
    expect(fakeSocket.socket.options['connect timeout']).to.equal(10_000)
    expect(fakeSocket.connectSpy).to.have.been.calledOnce
  })

  it('shows the normal closed state and waits before retrying a refused document join', function () {
    const manager = new ConnectionManager()
    fakeSocket.trigger('joinProjectResponse', {
      protocolVersion: 1,
      publicId: 'client-1',
    })
    fakeSocket.connectSpy.resetHistory()
    manager.socket.reconnectAfter(8000)
    fakeSocket.trigger('disconnect')

    expect(fakeSocket.disconnectSpy).to.have.been.calledOnce
    expect(manager.state.readyState).to.equal(WebSocket.CLOSED)
    expect(manager.state.error).to.equal('')
    expect(manager.state.forceDisconnected).to.equal(false)
    clock.tick(6000)
    manager.registerUserActivity()
    clock.tick(1999)
    expect(fakeSocket.connectSpy).to.not.have.been.called
    clock.tick(1)
    expect(fakeSocket.connectSpy).to.have.been.calledOnce
  })

  describe('when WebSocket does not work on this network', function () {
    const failWebsocket = () =>
      fakeSocket.trigger('error', new window.Event('error'))

    // socket.io notes the transport of the attempt that it is making
    const connected = (name: string) => {
      fakeSocket.socket.transport = { name }
      fakeSocket.trigger('connect')
      fakeSocket.trigger('joinProjectResponse', {
        protocolVersion: 1,
        publicId: 'client-1',
      })
    }

    it('changes to polling after the second failure, without a wait', function () {
      new ConnectionManager()
      failWebsocket()
      clock.tick(2_000)
      expect(fakeSocket.socket.transports).to.deep.equal(['websocket'])
      expect(fakeSocket.connectSpy).to.have.been.calledTwice

      failWebsocket()
      clock.tick(0)
      expect(fakeSocket.socket.transports).to.deep.equal(['xhr-polling'])
      expect(fakeSocket.connectSpy).to.have.been.calledThrice
    })

    it('tries WebSocket once more at the next connection', function () {
      const manager = new ConnectionManager()
      failWebsocket()
      failWebsocket()
      clock.tick(0)
      connected('xhr-polling')
      expect(manager.state.readyState).to.equal(WebSocket.OPEN)

      fakeSocket.trigger('disconnect')
      clock.tick(10_000)
      expect(fakeSocket.socket.transports).to.deep.equal(['websocket'])

      fakeSocket.socket.transport = { name: 'websocket' }
      failWebsocket()
      clock.tick(0)
      expect(fakeSocket.socket.transports).to.deep.equal(['xhr-polling'])
    })

    it('starts over with WebSocket once that has worked', function () {
      new ConnectionManager()
      failWebsocket()
      connected('websocket')
      fakeSocket.trigger('disconnect')
      clock.tick(10_000)
      failWebsocket()
      clock.tick(2_000)
      expect(fakeSocket.socket.transports).to.deep.equal(['websocket'])
    })

    it('does not wait for WebSocket again after it gave no answer', function () {
      new ConnectionManager()
      fakeSocket.trigger('connect_failed')
      clock.tick(0)
      expect(fakeSocket.socket.transports).to.deep.equal(['xhr-polling'])
      expect(fakeSocket.socket.options['connect timeout']).to.equal(30_000)

      connected('xhr-polling')
      fakeSocket.trigger('disconnect')
      clock.tick(10_000)
      expect(fakeSocket.socket.transports).to.deep.equal(['xhr-polling'])
    })

    it('stays with WebSocket while the server is away', function () {
      const manager = new ConnectionManager()
      for (let i = 0; i <= 5; i++) {
        // the answer to the request before the WebSocket is opened
        fakeSocket.trigger('error', '<html>502 Bad Gateway</html>')
      }
      expect(manager.state.error).to.equal('unable-to-connect')
      manager.tryReconnectNow()
      expect(fakeSocket.socket.transports).to.deep.equal(['websocket'])
    })

    it('says goodbye when a page that polls is left, and connects again when it comes back', function () {
      const manager = new ConnectionManager()
      failWebsocket()
      failWebsocket()
      clock.tick(0)
      connected('xhr-polling')
      fakeSocket.connectSpy.resetHistory()

      window.dispatchEvent(new Event('pagehide'))
      expect(fakeSocket.forceDisconnectWithoutEventSpy).to.have.been.calledOnce
      expect(fakeSocket.disconnectTransportSpy).to.have.been.calledOnce
      fakeSocket.trigger('disconnect')
      clock.tick(60_000)
      expect(fakeSocket.connectSpy).to.not.have.been.called

      window.dispatchEvent(
        Object.assign(new Event('pageshow'), { persisted: true })
      )
      expect(manager.state.readyState).to.equal(WebSocket.CONNECTING)
      expect(fakeSocket.connectSpy).to.have.been.calledOnce
    })

    it('leaves a WebSocket to the browser when the page is left', function () {
      new ConnectionManager()
      connected('websocket')
      window.dispatchEvent(new Event('pagehide'))
      expect(fakeSocket.forceDisconnectWithoutEventSpy).to.not.have.been.called
      expect(fakeSocket.disconnectTransportSpy).to.not.have.been.called
    })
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

  it('reaches unable-to-connect without resetting retries via the auto-reconnect countdown', function () {
    const manager = new ConnectionManager()

    // Space failures far enough apart that the old 3-9s auto-reconnect
    // countdown would fire and reset connectionAttempt back to 0.
    for (let i = 0; i < 6; i++) {
      fakeSocket.trigger('error', new Event('error'))
      clock.tick(10_000)
    }

    expect(manager.state.error).to.equal('unable-to-connect')
    expect(manager.state.readyState).to.equal(WebSocket.CLOSED)
    expect(manager.state.reconnectAt).to.equal(null)
  })

  it('keeps unable-to-connect visible before joining even if disconnect fires synchronously', function () {
    fakeSocket.disconnect = () => {
      fakeSocket.disconnectSpy()
      fakeSocket.trigger('disconnect')
    }

    const manager = new ConnectionManager()

    for (let i = 0; i <= 5; i++) {
      fakeSocket.trigger('error', new Event('error'))
    }

    expect(manager.state.error).to.equal('unable-to-connect')
    expect(manager.state.readyState).to.equal(WebSocket.CLOSED)
    expect(manager.state.reconnectAt).to.equal(null)

    const connectCallsAfterFailure = fakeSocket.connectSpy.callCount
    clock.tick(60_000)

    expect(manager.state.error).to.equal('unable-to-connect')
    expect(fakeSocket.connectSpy.callCount).to.equal(connectCallsAfterFailure)
  })

  it('cancels a pending retry timeout when joining or retrying manually', function () {
    const manager = new ConnectionManager()
    fakeSocket.connectSpy.resetHistory()

    // Move past USER_ACTIVITY_RECONNECT_NOW_DELAY (1s) so tryReconnectNow()
    // calls tryReconnect() immediately rather than scheduling a countdown.
    clock.tick(1_500)
    // Schedules an onConnectError retry timeout in 1-2s.
    fakeSocket.trigger('error', new Event('error'))
    manager.tryReconnectNow()
    const callsAfterManualRetry = fakeSocket.connectSpy.callCount
    expect(callsAfterManualRetry).to.equal(1)

    clock.tick(20_000)
    expect(fakeSocket.connectSpy.callCount).to.equal(callsAfterManualRetry)

    fakeSocket.trigger('error', new Event('error'))
    fakeSocket.trigger('joinProjectResponse', {
      protocolVersion: 2,
      publicId: 'P.1',
    })
    clock.tick(20_000)
    expect(fakeSocket.connectSpy.callCount).to.equal(callsAfterManualRetry)
  })

  it('retries immediately from unable-to-connect when tryReconnectNow is called', function () {
    const manager = new ConnectionManager()

    for (let i = 0; i <= 5; i++) {
      fakeSocket.trigger('error', new Event('error'))
    }

    expect(manager.state.error).to.equal('unable-to-connect')
    const callsBeforeRetry = fakeSocket.connectSpy.callCount

    // Called within USER_ACTIVITY_RECONNECT_NOW_DELAY (1s) of the initial attempt.
    manager.tryReconnectNow()

    expect(manager.state.error).to.equal('')
    expect(manager.state.readyState).to.equal(WebSocket.CONNECTING)
    expect(fakeSocket.connectSpy.callCount).to.equal(callsBeforeRetry + 1)
  })

  it('still auto-reconnects after unable-to-connect once a project was already joined', function () {
    const manager = new ConnectionManager()
    fakeSocket.trigger('joinProjectResponse', {
      protocolVersion: 2,
      publicId: 'P.1',
    })
    fakeSocket.trigger('disconnect')
    clock.tick(15_000)

    for (let i = 0; i <= 5; i++) {
      fakeSocket.trigger('error', new Event('error'))
    }

    expect(manager.state.error).to.equal('unable-to-connect')
    expect(manager.state.reconnectAt).to.be.a('number')

    const callsBeforeCountdown = fakeSocket.connectSpy.callCount
    clock.tick(15_000)

    expect(fakeSocket.connectSpy.callCount).to.be.greaterThan(
      callsBeforeCountdown
    )
    expect(fakeSocket.socket.transports).to.deep.equal(['xhr-polling'])
  })

  it('reconnects when the countdown ends a little before its time', function () {
    const manager = new ConnectionManager()
    fakeSocket.trigger('joinProjectResponse', {
      protocolVersion: 1,
      publicId: 'public-1',
    })
    fakeSocket.trigger('disconnect')
    expect(manager.state.reconnectAt).to.be.greaterThan(0)
    fakeSocket.connectSpy.resetHistory()

    // browsers round the clock and the end of a timer differently
    const now = performance.now.bind(performance)
    sinon.stub(performance, 'now').callsFake(() => now() - 0.5)
    clock.tick(10_000)

    expect(fakeSocket.connectSpy).to.have.been.calledOnce
    expect(manager.state.readyState).to.equal(WebSocket.CONNECTING)
  })

  it('removes the online listener when forcefully disconnected', function () {
    const manager = new ConnectionManager()
    manager.close('out-of-sync')
    clock.tick(10_000)

    const stateChanges = sinon.spy()
    manager.addEventListener('statechange', stateChanges)

    window.dispatchEvent(new Event('online'))

    expect(stateChanges).to.not.have.been.called
  })

  it('keeps offline backoff when disconnect fires synchronously after unable-to-connect post-join', function () {
    sinon.stub(navigator, 'onLine').value(false)
    sinon.stub(Math, 'random').returns(0)
    fakeSocket.disconnect = () => {
      fakeSocket.disconnectSpy()
      fakeSocket.trigger('disconnect')
    }

    const manager = new ConnectionManager()
    fakeSocket.trigger('joinProjectResponse', {
      protocolVersion: 2,
      publicId: 'P.1',
    })
    fakeSocket.trigger('disconnect')
    clock.tick(15_000)

    for (let i = 0; i <= 5; i++) {
      fakeSocket.trigger('error', new Event('error'))
    }

    expect(manager.state.error).to.equal('unable-to-connect')
    expect(manager.state.reconnectAt).to.equal(performance.now() + 5000 + 3000)
  })

  it('disconnects as inactive instead of scheduling reconnect when idle past 24h on unable-to-connect', function () {
    const manager = new ConnectionManager()
    fakeSocket.trigger('joinProjectResponse', {
      protocolVersion: 2,
      publicId: 'P.1',
    })
    fakeSocket.trigger('disconnect')
    clock.tick(15_000)

    // Advance just past 24h from lastUserActivity without crossing the 25h interval tick
    clock.tick(24 * 60 * 60 * 1000 - 15_000)
    clock.tick(1)

    for (let i = 0; i <= 5; i++) {
      fakeSocket.trigger('error', new Event('error'))
    }

    expect(manager.state.inactiveDisconnect).to.equal(true)
    expect(manager.state.reconnectAt).to.equal(null)
  })

  it('replaces and cleans up reconnect listeners across repeated retries and connect_failed exhaustion', function () {
    const counts = { error: 0, connect: 0 }
    const origOn = fakeSocket.on.bind(fakeSocket)
    const origRemoveListener = fakeSocket.removeListener.bind(fakeSocket)
    fakeSocket.on = (event, callback) => {
      if (event === 'error' || event === 'connect') counts[event]++
      origOn(event, callback)
    }
    fakeSocket.removeListener = (event, callback) => {
      if (event === 'error' || event === 'connect') counts[event]--
      origRemoveListener(event, callback)
    }

    const manager = new ConnectionManager()
    // Constructor registers 1 permanent error + 1 permanent connect listener,
    // and tryReconnect() registers 1 temporary pair.
    expect(counts).to.deep.equal({ error: 2, connect: 2 })

    clock.tick(10_000)
    manager.tryReconnectNow()
    expect(counts).to.deep.equal({ error: 2, connect: 2 })

    for (let i = 0; i <= 5; i++) {
      fakeSocket.trigger('connect_failed')
    }

    expect(manager.state.error).to.equal('unable-to-connect')
    expect(counts).to.deep.equal({ error: 1, connect: 1 })
  })

  it('does not overwrite force-disconnected or rejected errors with unable-to-connect', function () {
    const manager = new ConnectionManager()
    fakeSocket.trigger('connectionRejected', { message: 'project not found' })
    for (let i = 0; i <= 5; i++) {
      fakeSocket.trigger('error', new Event('error'))
    }
    expect(manager.state.error).to.equal('project-deleted')

    const manager2 = new ConnectionManager()
    manager2.close('maintenance')
    for (let i = 0; i <= 5; i++) {
      fakeSocket.trigger('error', new Event('error'))
    }
    expect(manager2.state.error).to.equal('maintenance')
  })

  it('reconnects when returning to visibility or pageshow and clears beforeunload state', function () {
    const originalVisibility = Object.getOwnPropertyDescriptor(
      document,
      'visibilityState'
    )
    const setVisibility = (state: DocumentVisibilityState) => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        value: state,
      })
    }

    try {
      // Initial non-persisted pageshow must not start a reconnect countdown.
      const manager = new ConnectionManager()
      window.dispatchEvent(
        new Event('pageshow') // persisted defaults to false / undefined
      )
      expect(manager.state.reconnectAt).to.equal(null)

      fakeSocket.trigger('joinProjectResponse', {
        protocolVersion: 2,
        publicId: 'P.1',
      })
      window.dispatchEvent(new Event('beforeunload'))
      fakeSocket.trigger('disconnect')
      fakeSocket.connectSpy.resetHistory()

      // Hidden tab should not trigger reconnect.
      setVisibility('hidden')
      clock.tick(10_000)
      document.dispatchEvent(new Event('visibilitychange'))
      expect(fakeSocket.connectSpy).to.not.have.been.called

      // Returning to foreground clears leaving flag and reconnects immediately.
      setVisibility('visible')
      document.dispatchEvent(new Event('visibilitychange'))
      expect(fakeSocket.connectSpy).to.have.been.calledOnce

      // A paired bfcache pageshow firing right after visibilitychange does not
      // schedule a second reconnect countdown while the first attempt is in flight.
      const pairedPersisted = new Event('pageshow')
      Object.defineProperty(pairedPersisted, 'persisted', { value: true })
      window.dispatchEvent(pairedPersisted)
      expect(manager.state.reconnectAt).to.equal(null)
      clock.tick(20_000)
      expect(fakeSocket.connectSpy).to.have.been.calledOnce

      // A stale CONNECTING attempt (>5s old) still retries on visibilitychange.
      document.dispatchEvent(new Event('visibilitychange'))
      expect(fakeSocket.connectSpy).to.have.been.calledTwice

      // Reverse order: persisted pageshow followed immediately by visibilitychange.
      window.dispatchEvent(new Event('beforeunload'))
      fakeSocket.trigger('disconnect')
      fakeSocket.connectSpy.resetHistory()
      clock.tick(10_000)
      const firstPersisted = new Event('pageshow')
      Object.defineProperty(firstPersisted, 'persisted', { value: true })
      window.dispatchEvent(firstPersisted)
      expect(fakeSocket.connectSpy).to.have.been.calledOnce
      document.dispatchEvent(new Event('visibilitychange'))
      expect(manager.state.reconnectAt).to.equal(null)
      clock.tick(20_000)
      expect(fakeSocket.connectSpy).to.have.been.calledOnce

      // Non-persisted pageshow while disconnected does not reconnect; persisted bfcache restore does.
      window.dispatchEvent(new Event('beforeunload'))
      fakeSocket.trigger('disconnect')
      fakeSocket.connectSpy.resetHistory()
      clock.tick(10_000)
      const nonPersisted = new Event('pageshow')
      Object.defineProperty(nonPersisted, 'persisted', { value: false })
      window.dispatchEvent(nonPersisted)
      expect(fakeSocket.connectSpy).to.not.have.been.called

      const persisted = new Event('pageshow')
      Object.defineProperty(persisted, 'persisted', { value: true })
      window.dispatchEvent(persisted)
      expect(fakeSocket.connectSpy).to.have.been.calledOnce

      // Inactive (>24h) disconnect blocks visibilitychange and pageshow reconnects.
      clock.tick(24 * 60 * 60 * 1000 + 1000)
      fakeSocket.trigger('disconnect')
      expect(manager.state.inactiveDisconnect).to.equal(true)
      fakeSocket.connectSpy.resetHistory()
      document.dispatchEvent(new Event('visibilitychange'))
      const persistedAfterIdle = new Event('pageshow')
      Object.defineProperty(persistedAfterIdle, 'persisted', { value: true })
      window.dispatchEvent(persistedAfterIdle)
      expect(fakeSocket.connectSpy).to.not.have.been.called

      // Force disconnect removes both listeners.
      manager.close('out-of-sync')
      clock.tick(10_000)
      fakeSocket.connectSpy.resetHistory()
      document.dispatchEvent(new Event('visibilitychange'))
      window.dispatchEvent(persistedAfterIdle)
      expect(fakeSocket.connectSpy).to.not.have.been.called
    } finally {
      if (originalVisibility) {
        Object.defineProperty(document, 'visibilityState', originalVisibility)
      } else {
        delete (document as { visibilityState?: unknown }).visibilityState
      }
    }
  })
})
