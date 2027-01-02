import {
  ConnectionError,
  ConnectionState,
  ExternalHeartbeat,
  SocketDebuggingInfo,
} from './types/connection-state'
import SocketIoShim from '../../../ide/connection/SocketIoShim'
import getMeta from '../../../utils/meta'
import { Socket } from '@/features/ide-react/connection/types/socket'
import { debugConsole } from '@/utils/debugging'
import { isSplitTestEnabled } from '@/utils/splitTestUtils'

const ONE_HOUR_IN_MS = 1000 * 60 * 60
const TWO_MINUTES_IN_MS = 2 * 60 * 1000
const DISCONNECT_AFTER_MS = ONE_HOUR_IN_MS * 24

const CONNECTION_ERROR_RECONNECT_DELAY = 1000
const USER_ACTIVITY_RECONNECT_NOW_DELAY = 1000
const USER_ACTIVITY_RECONNECT_DELAY = 5000
const JOIN_PROJECT_RATE_LIMITED_DELAY = 15 * 1000
const BACK_OFF_RECONNECT_OFFLINE = 5000

const RECONNECT_GRACEFULLY_RETRY_INTERVAL_MS = 5000
const MAX_RECONNECT_GRACEFULLY_INTERVAL_MS = getMeta(
  'ol-maxReconnectGracefullyIntervalMs'
)

const MAX_RETRY_CONNECT = 5
// After so many failures of WebSocket in a row, polling takes its place
const MAX_WEBSOCKET_FAILURES = 2
// Some networks never answer a WebSocket. Nothing else can be done with the
// editor meanwhile, so change to polling soon.
const WEBSOCKET_CONNECT_TIMEOUT = 10 * 1000
const CONNECT_TIMEOUT = 30 * 1000

const externalSocketHeartbeat = isSplitTestEnabled('external-socket-heartbeat')

const initialState: ConnectionState = {
  readyState: WebSocket.CLOSED,
  forceDisconnected: false,
  inactiveDisconnect: false,
  lastConnectionAttempt: 0,
  reconnectAt: null,
  forcedDisconnectDelay: 0,
  error: '',
}

export class StateChangeEvent extends CustomEvent<{
  state: ConnectionState
  previousState: ConnectionState
}> {}

export class ConnectionManager extends EventTarget {
  state: ConnectionState = initialState
  private connectionAttempt: number | null = null
  private gracefullyReconnectUntil = 0
  private lastUserActivity: number
  private protocolVersion = -1
  private readonly idleDisconnectInterval: number
  private reconnectCountdownInterval = 0
  private retryJoinAt = 0
  private websocketFailureCount = 0
  private connectRetryTimeout: number | null = null
  private cleanupReconnectListeners: (() => void) | null = null
  private readonly handleOnline = () => this.onOnline()
  private readonly handleVisibilityChange = () => this.onVisibilityChange()
  private readonly handlePageShow = (event: PageTransitionEvent) =>
    this.onPageShow(event)
  private readonly handlePageHide = () => this.onPageHide()
  readonly socket: Socket
  private userIsLeavingPage = false
  private externalHeartbeatInterval?: number
  private externalHeartbeat: ExternalHeartbeat = {
    currentStart: 0,
    lastSuccess: 0,
    lastLatency: 0,
  }

  constructor() {
    super()

    this.lastUserActivity = performance.now()
    this.idleDisconnectInterval = window.setInterval(() => {
      this.disconnectIfIdleSince(DISCONNECT_AFTER_MS)
    }, ONE_HOUR_IN_MS)

    window.addEventListener('online', this.handleOnline)
    window.addEventListener('pageshow', this.handlePageShow)
    document.addEventListener('visibilitychange', this.handleVisibilityChange)
    window.addEventListener('beforeunload', () => {
      // Websockets close automatically on page unload.
      this.userIsLeavingPage = true
    })
    window.addEventListener('pagehide', this.handlePageHide)

    const parsedURL = new URL(
      getMeta('ol-wsUrl') || '/socket.io',
      window.origin
    )
    const query = new URLSearchParams({
      projectId: getMeta('ol-project_id'),
      // The account this page was opened as. The real-time service turns the
      // socket away if the browser's session now belongs to someone else, so
      // unsynced edits are never saved under another account.
      userId: getMeta('ol-user_id') || 'anonymous-user',
    })
    if (externalSocketHeartbeat) {
      query.set('esh', '1')
      query.set('ssp', '1') // with server-side ping
    }
    const socket = SocketIoShim.connect(parsedURL.origin, {
      resource: parsedURL.pathname.slice(1),
      'auto connect': false,
      'connect timeout': CONNECT_TIMEOUT,
      'force new connection': true,
      query: query.toString(),
      reconnect: false,
    }) as unknown as Socket
    this.socket = socket
    socket.reconnectAfter = delay => {
      this.retryJoinAt = performance.now() + delay
      socket.disconnect()
    }

    // bail out if socket.io failed to load (e.g. the real-time server is down)
    if (typeof window.io !== 'object') {
      this.switchToWsFallbackIfPossible()
      debugConsole.error(
        'Socket.io javascript not loaded. Please check that the real-time service is running and accessible.'
      )
      this.changeState({
        ...this.state,
        error: 'io-not-loaded',
      })
      return
    }

    socket.on('connect', () => this.onConnect())
    socket.on('disconnect', () => this.onDisconnect())
    socket.on('error', err => this.onConnectError(err))
    socket.on('connect_failed', () => {
      // WebSocket did not answer in time: do not wait for it again
      if (this.connectsWithWebsocket()) {
        this.websocketFailureCount = Infinity
      }
      this.onConnectError()
    })
    socket.on('joinProjectResponse', body => this.onJoinProjectResponse(body))
    socket.on('connectionRejected', err => this.onConnectionRejected(err))
    socket.on('reconnectGracefully', () => this.onReconnectGracefully())
    socket.on('forceDisconnect', (_, delay) => this.onForceDisconnect(delay))
    socket.on(
      'serverPing',
      (counter, timestamp, serverTransport, serverSessionId) =>
        this.sendPingResponse(
          counter,
          timestamp,
          serverTransport,
          serverSessionId
        )
    )

    this.tryReconnect()
  }

  close(error: ConnectionError) {
    this.onForceDisconnect(0, error)
  }

  tryReconnectNow() {
    if (
      this.state.readyState === WebSocket.CLOSED &&
      this.state.error === 'unable-to-connect'
    ) {
      this.tryReconnect()
      return
    }
    this.tryReconnectWithBackoff(USER_ACTIVITY_RECONNECT_NOW_DELAY)
  }

  // Called when document is clicked or the editor cursor changes
  registerUserActivity() {
    this.lastUserActivity = performance.now()
    this.userIsLeavingPage = false
    this.ensureIsConnected()
  }

  getSocketDebuggingInfo(): SocketDebuggingInfo {
    return {
      client_id: this.socket.socket?.sessionid,
      transport: this.socket.socket?.transport?.name,
      publicId: this.socket.publicId,
      lastUserActivity: this.lastUserActivity,
      connectionState: this.state,
      externalHeartbeat: this.externalHeartbeat,
    }
  }

  private changeState(state: ConnectionState) {
    const previousState = this.state
    this.state = state
    debugConsole.log('[ConnectionManager] changed state', {
      previousState,
      state,
    })
    this.dispatchEvent(
      new StateChangeEvent('statechange', { detail: { state, previousState } })
    )
  }

  private switchToWsFallbackIfPossible() {
    const search = new URLSearchParams(window.location.search)
    if (getMeta('ol-wsUrl') && search.get('ws') !== 'fallback') {
      // if we tried to boot from a custom real-time backend and failed,
      // try reloading and falling back to the siteUrl
      search.set('ws', 'fallback')
      window.location.search = search.toString()
      return true
    }
    return false
  }

  private onOnline() {
    if (!this.state.inactiveDisconnect) this.ensureIsConnected()
  }

  private reconnectOnReturn() {
    this.userIsLeavingPage = false
    if (this.state.inactiveDisconnect || this.state.forceDisconnected) return
    // visibilitychange and pageshow can both fire on return; avoid scheduling
    // a second reconnect countdown when an attempt just started.
    if (
      this.state.readyState === WebSocket.CONNECTING &&
      this.hasReconnectedRecently(USER_ACTIVITY_RECONNECT_DELAY)
    ) {
      return
    }
    this.ensureIsConnected()
  }

  private onVisibilityChange() {
    if (document.visibilityState === 'visible') {
      this.reconnectOnReturn()
    }
  }

  private onPageShow(event: PageTransitionEvent) {
    // Only reconnect when restored from bfcache; initial loads emit pageshow
    // with persisted=false while the constructor's connection is still opening.
    if (!event.persisted) return
    this.reconnectOnReturn()
  }

  private onConnectionRejected(err: any) {
    switch (err?.message) {
      case 'retry': // pending real-time shutdown
        this.startAutoReconnectCountdown(0)
        break
      case 'rate-limit hit when joining project': // rate-limited
        this.changeState({
          ...this.state,
          error: 'rate-limited',
        })
        break
      case 'invalid session': // logged out in another window, or expired
        this.changeState({
          ...this.state,
          error: 'not-logged-in',
          forceDisconnected: true,
          sessionEnded: true,
        })
        break
      case 'not authorized': // not logged in
        this.changeState({
          ...this.state,
          error: 'not-logged-in',
          forceDisconnected: true,
        })
        break
      case 'user changed': // another account signed in on this browser
        this.changeState({
          ...this.state,
          error: 'not-logged-in',
          forceDisconnected: true,
          userChanged: true,
        })
        break
      case 'project not found': // project has been deleted
        this.changeState({
          ...this.state,
          error: 'project-deleted',
          forceDisconnected: true,
        })
        break
      default:
        this.changeState({
          ...this.state,
          error: 'unable-to-join',
        })
        break
    }
  }

  private onPageHide() {
    if (
      this.state.readyState !== WebSocket.OPEN ||
      this.connectsWithWebsocket()
    ) {
      return
    }
    // Nothing tells the server that a polling page is gone, and others would
    // see this person in the project for another minute.
    this.userIsLeavingPage = true
    this.socket.forceDisconnectWithoutEvent()
    this.socket.socket.disconnect()
  }

  private clearConnectRetryTimeout() {
    if (this.connectRetryTimeout !== null) {
      window.clearTimeout(this.connectRetryTimeout)
      this.connectRetryTimeout = null
    }
  }

  private connectsWithWebsocket() {
    return this.socket.socket.transport?.name === 'websocket'
  }

  // Before every attempt, since socket.io empties the list as it goes
  private setTransport() {
    const polls = this.websocketFailureCount >= MAX_WEBSOCKET_FAILURES
    const { socket } = this.socket
    socket.transports = [polls ? 'xhr-polling' : 'websocket']
    socket.options['connect timeout'] = polls
      ? CONNECT_TIMEOUT
      : WEBSOCKET_CONNECT_TIMEOUT
  }

  private onConnectError(err?: unknown) {
    if (this.connectionAttempt === null || this.state.forceDisconnected) return // ignore errors once connected or force-disconnected.
    // An event comes from the WebSocket itself. A text is about the request
    // before it, which says that the server is away, not that WebSocket is.
    if (this.connectsWithWebsocket() && err instanceof Event) {
      this.websocketFailureCount++
    }
    // The server is there, so the change to polling need not wait
    const startsPolling =
      this.connectsWithWebsocket() &&
      this.websocketFailureCount >= MAX_WEBSOCKET_FAILURES
    if (this.connectionAttempt++ < MAX_RETRY_CONNECT) {
      this.clearConnectRetryTimeout()
      this.connectRetryTimeout = window.setTimeout(
        () => {
          this.connectRetryTimeout = null
          if (!this.canReconnect()) return
          this.setTransport()
          this.socket.socket.connect()
        },
        // slow down when potentially offline
        (navigator.onLine ? 0 : BACK_OFF_RECONNECT_OFFLINE) +
          // add jitter to spread reconnects
          (startsPolling
            ? 0
            : this.connectionAttempt *
              (1 + Math.random()) *
              CONNECTION_ERROR_RECONNECT_DELAY)
      )
    } else {
      if (!this.switchToWsFallbackIfPossible()) {
        this.clearConnectRetryTimeout()
        window.clearTimeout(this.reconnectCountdownInterval)
        this.cleanupReconnectListeners?.()
        this.connectionAttempt = null
        // Set error state before disconnecting so a synchronous disconnect
        // event does not start an auto-reconnect countdown before initial join.
        this.changeState({
          ...this.state,
          readyState: WebSocket.CLOSED,
          reconnectAt: null,
          error: 'unable-to-connect',
        })
        this.socket.disconnect()
        if (
          this.protocolVersion !== -1 &&
          !this.disconnectIfIdleSince(DISCONNECT_AFTER_MS)
        ) {
          this.startAutoReconnectCountdown(
            navigator.onLine ? 0 : BACK_OFF_RECONNECT_OFFLINE
          )
        }
      }
    }
  }

  private onConnect() {
    this.clearConnectRetryTimeout()
    // Where only polling works, the next connection tries WebSocket once more
    this.websocketFailureCount = this.connectsWithWebsocket()
      ? 0
      : this.websocketFailureCount - 1
    if (externalSocketHeartbeat) {
      if (this.externalHeartbeatInterval) {
        window.clearInterval(this.externalHeartbeatInterval)
      }
      if (this.socket.socket.transport?.name === 'websocket') {
        // Do not enable external heartbeat on polling transports.
        this.externalHeartbeatInterval = window.setInterval(
          () => this.sendExternalHeartbeat(),
          15_000
        )
      }
    }
  }

  private onDisconnect() {
    this.clearConnectRetryTimeout()
    this.connectionAttempt = null
    if (this.externalHeartbeatInterval) {
      window.clearInterval(this.externalHeartbeatInterval)
    }
    this.externalHeartbeat.currentStart = 0
    this.changeState({
      ...this.state,
      readyState: WebSocket.CLOSED,
    })
    if (this.state.error === 'unable-to-connect') {
      return
    }
    if (this.disconnectIfIdleSince(DISCONNECT_AFTER_MS)) return
    if (this.state.error === 'rate-limited') {
      this.tryReconnectWithBackoff(JOIN_PROJECT_RATE_LIMITED_DELAY)
    } else {
      this.startAutoReconnectCountdown(0)
    }
  }

  private onForceDisconnect(
    delay: number,
    error: ConnectionError = 'maintenance'
  ) {
    this.connectionAttempt = null
    window.clearInterval(this.idleDisconnectInterval)
    window.clearTimeout(this.reconnectCountdownInterval)
    this.clearConnectRetryTimeout()
    this.cleanupReconnectListeners?.()
    window.removeEventListener('online', this.handleOnline)
    window.removeEventListener('pageshow', this.handlePageShow)
    document.removeEventListener(
      'visibilitychange',
      this.handleVisibilityChange
    )

    window.setTimeout(() => this.disconnect(), 1000 * delay)

    this.changeState({
      ...this.state,
      forceDisconnected: true,
      forcedDisconnectDelay: delay,
      error,
    })
  }

  private onJoinProjectResponse({
    protocolVersion,
    publicId,
  }: {
    protocolVersion: number
    publicId: string
  }) {
    if (
      this.protocolVersion !== -1 &&
      this.protocolVersion !== protocolVersion
    ) {
      this.onForceDisconnect(0, 'protocol-changed')
      return
    }
    this.protocolVersion = protocolVersion
    this.socket.publicId = publicId
    this.clearConnectRetryTimeout()
    window.clearTimeout(this.reconnectCountdownInterval)
    this.connectionAttempt = null
    this.changeState({
      ...this.state,
      readyState: WebSocket.OPEN,
      error: '',
      reconnectAt: null,
    })
  }

  private onReconnectGracefully() {
    // Disconnect idle users a little earlier than the 24h limit.
    if (this.disconnectIfIdleSince(DISCONNECT_AFTER_MS * 0.75)) return
    if (this.gracefullyReconnectUntil) return
    this.gracefullyReconnectUntil =
      performance.now() + MAX_RECONNECT_GRACEFULLY_INTERVAL_MS
    this.tryReconnectGracefully()
  }

  private canReconnect(): boolean {
    if (this.state.readyState === WebSocket.OPEN) return false // no need to reconnect
    if (this.state.forceDisconnected) return false // reconnecting blocked
    return true
  }

  private isReconnectingSoon(ms: number): boolean {
    if (!this.state.reconnectAt) return false
    return this.state.reconnectAt - performance.now() <= ms
  }

  private hasReconnectedRecently(ms: number): boolean {
    return performance.now() - this.state.lastConnectionAttempt < ms
  }

  private isUserInactiveSince(since: number): boolean {
    return performance.now() - this.lastUserActivity > since
  }

  private disconnectIfIdleSince(threshold: number): boolean {
    if (!this.isUserInactiveSince(threshold)) return false
    const previouslyClosed = this.state.readyState === WebSocket.CLOSED
    this.changeState({
      ...this.state,
      readyState: WebSocket.CLOSED,
      inactiveDisconnect: true,
    })
    if (!previouslyClosed) {
      this.socket.disconnect()
    }
    return true
  }

  private disconnect() {
    this.changeState({
      ...this.state,
      readyState: WebSocket.CLOSED,
    })
    this.socket.disconnect()
  }

  private ensureIsConnected() {
    if (
      this.state.readyState === WebSocket.OPEN ||
      performance.now() < this.retryJoinAt
    ) {
      return
    }
    this.tryReconnectWithBackoff(
      this.state.error === 'rate-limited'
        ? JOIN_PROJECT_RATE_LIMITED_DELAY
        : USER_ACTIVITY_RECONNECT_DELAY
    )
  }

  private startAutoReconnectCountdown(backoff: number) {
    if (this.userIsLeavingPage) return
    if (!this.canReconnect()) return
    let countdown
    if (this.isUserInactiveSince(TWO_MINUTES_IN_MS)) {
      countdown = 60 + Math.floor(Math.random() * 2 * 60)
    } else {
      countdown = 3 + Math.floor(Math.random() * 7)
    }
    const joinDelay = this.retryJoinAt - performance.now()
    const ms = joinDelay > 0 ? joinDelay : backoff + countdown * 1000
    if (this.isReconnectingSoon(ms)) return

    this.changeState({
      ...this.state,
      reconnectAt: performance.now() + ms,
    })
    window.clearTimeout(this.reconnectCountdownInterval)
    this.reconnectCountdownInterval = window.setTimeout(() => {
      // Not a comparison with the clock: a timer can end a little early, and
      // then nothing would ever connect again.
      if (this.state.reconnectAt !== null) {
        this.tryReconnect()
      }
    }, ms)
  }

  private tryReconnect() {
    this.retryJoinAt = 0
    this.gracefullyReconnectUntil = 0
    this.clearConnectRetryTimeout()
    window.clearTimeout(this.reconnectCountdownInterval)
    this.changeState({
      ...this.state,
      reconnectAt: null,
    })
    if (!this.canReconnect()) return

    this.connectionAttempt = 0
    this.changeState({
      ...this.state,
      readyState: WebSocket.CONNECTING,
      error: '',
      inactiveDisconnect: false,
      lastConnectionAttempt: performance.now(),
    })

    this.addReconnectListeners()
    this.setTransport()
    if (this.socket.socket.connecting || this.socket.socket.connected) {
      // Ensure the old transport has been cleaned up.
      // Socket.disconnect() does not accept a parameter. Go one level deeper.
      this.socket.forceDisconnectWithoutEvent()
    }
    this.socket.socket.connect()
  }

  private addReconnectListeners() {
    this.cleanupReconnectListeners?.()
    const handleFailure = () => {
      removeSocketListeners()
      if (
        this.connectionAttempt !== null ||
        (this.protocolVersion === -1 &&
          this.state.error === 'unable-to-connect')
      ) {
        return
      }
      this.startAutoReconnectCountdown(
        // slow down when potentially offline
        navigator.onLine ? 0 : BACK_OFF_RECONNECT_OFFLINE
      )
    }
    const handleSuccess = () => {
      removeSocketListeners()
    }
    const removeSocketListeners = () => {
      this.socket.removeListener('error', handleFailure)
      this.socket.removeListener('connect', handleSuccess)
      if (this.cleanupReconnectListeners === removeSocketListeners) {
        this.cleanupReconnectListeners = null
      }
    }
    this.cleanupReconnectListeners = removeSocketListeners
    this.socket.on('error', handleFailure)
    this.socket.on('connect', handleSuccess)
  }

  private tryReconnectGracefully() {
    if (
      this.state.readyState === WebSocket.CLOSED ||
      !this.gracefullyReconnectUntil
    )
      return
    if (
      this.gracefullyReconnectUntil < performance.now() ||
      this.isUserInactiveSince(RECONNECT_GRACEFULLY_RETRY_INTERVAL_MS)
    ) {
      this.disconnect()
      this.tryReconnect()
    } else {
      setTimeout(() => {
        this.tryReconnectGracefully()
      }, RECONNECT_GRACEFULLY_RETRY_INTERVAL_MS)
    }
  }

  private tryReconnectWithBackoff(backoff: number) {
    if (this.hasReconnectedRecently(backoff)) {
      this.startAutoReconnectCountdown(backoff)
    } else {
      this.tryReconnect()
    }
  }

  private sendExternalHeartbeat() {
    const t0 = performance.now()
    this.socket.emit('debug.getHostname', () => {
      if (this.externalHeartbeat.currentStart !== t0) {
        return
      }
      const t1 = performance.now()
      this.externalHeartbeat = {
        currentStart: 0,
        lastSuccess: t1,
        lastLatency: t1 - t0,
      }
    })
    this.externalHeartbeat.currentStart = t0
  }

  private sendPingResponse(
    counter?: number,
    timestamp?: number,
    serverTransport?: string,
    serverSessionId?: string
  ) {
    const clientTransport = this.socket.socket.transport?.name
    const clientSessionId = this.socket.socket.sessionid
    this.socket.emit(
      'clientPong',
      counter,
      timestamp,
      serverTransport,
      serverSessionId,
      clientTransport,
      clientSessionId
    )
  }
}
