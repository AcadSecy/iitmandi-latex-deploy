import metrics from '@overleaf/metrics'
import OError from '@overleaf/o-error'
import crypto from 'node:crypto'
import { EventEmitter } from 'node:events'
import Errors from './Errors.js'
import { disconnectAfterMessage } from './PollingTransport.js'

const { MissingSessionError } = Errors

/** Closes an open editor whose session has ended, like a new connection with it. */
export function turnAway(client) {
  if (client.sessionEnded) return
  // A polling client stays connected for a moment, to fetch the message
  client.sessionEnded = true
  client.emit('connectionRejected', { message: 'invalid session' })
  disconnectAfterMessage(client)
}

/**
 * Closes the open editors whose session is gone. The web service says so when
 * a session ends, but that message can get lost, for example while Redis
 * starts again.
 */
export function checkSessions(io, sessionStore) {
  const clientsBySession = new Map()
  for (const client of io.sockets.clients()) {
    const userId = client.ol_context?.user_id
    // Whoever came by a link without a login has nothing to log out of
    if (!userId || userId === 'anonymous-user' || client.sessionEnded) continue
    const clients = clientsBySession.get(client.sessionId) ?? []
    clientsBySession.set(client.sessionId, [...clients, client])
  }
  for (const [sessionId, clients] of clientsBySession) {
    sessionStore.get(sessionId, (error, session) => {
      // After an error nothing is known about the session
      if (!error && !session) clients.forEach(turnAway)
    })
  }
}

export default function (io, sessionStore, cookieParser, cookieName) {
  const missingSessionError = new MissingSessionError()

  const sessionSockets = new EventEmitter()
  function next(error, socket, session) {
    sessionSockets.emit('connection', error, socket, session)
  }

  io.on('connection', function (socket) {
    const req = socket.handshake
    cookieParser(req, {}, function () {
      const sessionId = req.signedCookies && req.signedCookies[cookieName]
      if (!sessionId) {
        metrics.inc('session.cookie', 1, {
          // the cookie-parser middleware sets the signed cookie to false if the
          // signature is invalid, so we can use this to detect bad signatures
          status: sessionId === false ? 'bad-signature' : 'none',
        })
        return next(missingSessionError, socket)
      }
      socket.sessionId = sessionId
      // For the web service to say that this session has ended. Set before the
      // lookup, so that a logout in the meantime is not missed.
      socket.sessionHash = crypto
        .createHash('sha256')
        .update(sessionId)
        .digest('hex')
      sessionStore.get(sessionId, function (error, session) {
        if (error) {
          metrics.inc('session.cookie', 1, { status: 'error' })
          OError.tag(error, 'error getting session from sessionStore', {
            sessionId,
          })
          return next(error, socket)
        }
        if (!session) {
          metrics.inc('session.cookie', 1, { status: 'missing' })
          return next(missingSessionError, socket)
        }
        metrics.inc('session.cookie', 1, { status: 'signed' })
        next(null, socket, session)
      })
    })
  })

  return sessionSockets
}
