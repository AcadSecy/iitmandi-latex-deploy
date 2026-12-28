/* eslint-disable
    max-len,
    no-unused-vars,
*/
// TODO: This file was created by bulk-decaffeinate.
// Fix any style issues and re-enable lint.
/*
 * decaffeinate suggestions:
 * DS101: Remove unnecessary use of Array.from
 * DS102: Remove unnecessary code created because of implicit returns
 * Full docs: https://github.com/decaffeinate/decaffeinate/blob/master/docs/suggestions.md
 */
import Settings from '@overleaf/settings'
import Metrics from '@overleaf/metrics'
import logger from '@overleaf/logger'
import RedisWrapper from '../../infrastructure/RedisWrapper.mjs'
import os from 'node:os'
import crypto from 'node:crypto'
let EditorRealTimeController
const rclient = RedisWrapper.client('pubsub')

const HOST = os.hostname()
const RND = crypto.randomBytes(4).toString('hex') // generate a random key for this process
let COUNT = 0

/**
 * What stands for a session outside of the session store: its id is as good as
 * a password.
 *
 * @param {string} sessionId
 */
export function hashSessionId(sessionId) {
  return crypto.createHash('sha256').update(sessionId).digest('hex')
}

export default EditorRealTimeController = {
  emitToRoom(roomId, message, ...payload) {
    // create a unique message id using a counter
    const messageId = `web:${HOST}:${RND}-${COUNT++}`
    let channel
    if (roomId === 'all' || !Settings.publishOnIndividualChannels) {
      channel = 'editor-events'
    } else {
      channel = `editor-events:${roomId}`
    }
    const blob = JSON.stringify({
      room_id: roomId,
      message,
      payload,
      _id: messageId,
    })
    Metrics.summary('redis.publish.editor-events', blob.length, {
      status: message,
    })
    const result = rclient.publish(channel, blob)
    result.catch(err => {
      logger.warn({ err, channel, message }, 'failed to publish editor event')
    })
    return result
  },

  emitToAll(message, ...payload) {
    return this.emitToRoom('all', message, ...Array.from(payload))
  },

  /**
   * Closes the editors that were opened with sessions that have ended. An open
   * editor keeps its connection without a session.
   */
  closeEditorsOfSessions(sessionIds) {
    const sessionHashes = sessionIds.map(hashSessionId)
    rclient
      .publish(
        'editor-events',
        JSON.stringify({ message: 'sessionsEnded', sessionHashes })
      )
      .catch(err => {
        logger.warn({ err }, 'failed to close the editors of ended sessions')
      })
  },
}
