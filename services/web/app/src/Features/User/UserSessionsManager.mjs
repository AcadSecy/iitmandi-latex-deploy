import Settings from '@overleaf/settings'
import logger from '@overleaf/logger'
import _ from 'lodash'
import { callbackifyAll } from '@overleaf/promise-utils'
import EditorRealTimeController, {
  hashSessionId,
} from '../Editor/EditorRealTimeController.mjs'
import UserSessionsRedis from './UserSessionsRedis.mjs'
const rclient = UserSessionsRedis.client()

const UserSessionsManager = {
  // mimic the key used by the express sessions
  _sessionKey(sessionId) {
    return `sess:${sessionId}`
  },

  async trackSession(user, sessionId) {
    if (!user) {
      return
    }
    if (!sessionId) {
      return
    }
    const sessionSetKey = UserSessionsRedis.sessionSetKey(user)
    const value = UserSessionsManager._sessionKey(sessionId)

    const multi = rclient.multi()
    multi.sadd(sessionSetKey, value)
    multi.pexpire(sessionSetKey, `${Settings.cookieSessionLength}`) // in milliseconds

    await multi.exec()

    UserSessionsManager._checkSessions(user).catch(err => {
      logger.error({ err }, 'Failed to check sessions in background')
    })
  },

  // For a session that has ended
  async untrackSession(user, sessionId) {
    if (!user) {
      return
    }
    if (!sessionId) {
      return
    }
    EditorRealTimeController.closeEditorsOfSessions([sessionId])
    const sessionSetKey = UserSessionsRedis.sessionSetKey(user)
    const value = UserSessionsManager._sessionKey(sessionId)

    const multi = rclient.multi()
    multi.srem(sessionSetKey, value)
    multi.pexpire(sessionSetKey, `${Settings.cookieSessionLength}`) // in milliseconds

    await multi.exec()

    UserSessionsManager._checkSessions(user).catch(err => {
      logger.error({ err }, 'Failed to check sessions in background')
    })
  },

  async getAllUserSessions(user, exclude) {
    exclude = _.map(exclude, UserSessionsManager._sessionKey)
    const sessionSetKey = UserSessionsRedis.sessionSetKey(user)

    const sessionKeys = await rclient.smembers(sessionSetKey)

    const filteredSessionKeys = _.filter(
      sessionKeys,
      k => !_.includes(exclude, k)
    )
    if (filteredSessionKeys.length === 0) {
      logger.debug({ userId: user._id }, 'no other sessions found, returning')
      return []
    }

    // Use sequential processing to avoid overwhelming Redis
    const sessions = []
    for (const key of filteredSessionKeys) {
      const session = await rclient.get(key)
      sessions.push([key, session])
    }

    const result = []
    for (let [key, session] of sessions) {
      if (!session) {
        continue
      }
      session = JSON.parse(session)
      let sessionUser = session.passport && session.passport.user
      if (!sessionUser) {
        sessionUser = session.user
      }
      if (!sessionUser) {
        continue
      }

      result.push({
        id: hashSessionId(key.replace(/^sess:/, '')),
        ip_address: sessionUser.ip_address,
        browser: sessionUser.browser,
        session_created: sessionUser.session_created,
      })
    }

    return result
  },

  /**
   * Ends one session of this person.
   *
   * @param {{_id: string}} user
   * @param {string} id - as in getAllUserSessions
   * @returns {Promise<boolean>} whether this person has such a session
   */
  async endSession(user, id) {
    const sessionSetKey = UserSessionsRedis.sessionSetKey(user)
    const sessionIds = (await rclient.smembers(sessionSetKey)).map(key =>
      key.replace(/^sess:/, '')
    )
    const sessionId = sessionIds.find(
      sessionId => hashSessionId(sessionId) === id
    )
    if (!sessionId) return false
    await rclient.del(UserSessionsManager._sessionKey(sessionId))
    await UserSessionsManager.untrackSession(user, sessionId)
    return true
  },

  /**
   * @param {{_id: string}} user
   * @param {string | null | undefined} retainSessionID - the session ID to exclude from deletion
   */
  async removeSessionsFromRedis(user, retainSessionID) {
    if (!user) {
      throw new Error('bug: user not passed to removeSessionsFromRedis')
    }
    const sessionSetKey = UserSessionsRedis.sessionSetKey(user)

    const sessionKeys = await rclient.smembers(sessionSetKey)

    const keysToDelete = retainSessionID
      ? _.without(sessionKeys, UserSessionsManager._sessionKey(retainSessionID))
      : sessionKeys

    if (keysToDelete.length === 0) {
      logger.debug(
        { userId: user._id },
        'no sessions in UserSessions set to delete, returning'
      )
      return 0
    }

    logger.debug(
      { userId: user._id, count: keysToDelete.length },
      'deleting sessions for user'
    )

    // Use sequential processing to avoid overwhelming Redis
    const deletedKeys = []
    let firstError
    for (const key of keysToDelete) {
      try {
        await rclient.del(key)
        deletedKeys.push(key)
      } catch (err) {
        firstError ??= err
      }
    }
    if (deletedKeys.length > 0) {
      EditorRealTimeController.closeEditorsOfSessions(
        deletedKeys.map(key => key.replace(/^sess:/, ''))
      )
      try {
        await rclient.srem(sessionSetKey, deletedKeys)
      } catch (err) {
        firstError ??= err
      }
    }
    if (firstError) {
      throw firstError
    }

    return deletedKeys.length
  },

  async touch(user) {
    if (!user) {
      return
    }
    const sessionSetKey = UserSessionsRedis.sessionSetKey(user)

    await rclient.pexpire(sessionSetKey, `${Settings.cookieSessionLength}`)
  },

  async _checkSessions(user) {
    if (!user) {
      return
    }
    const sessionSetKey = UserSessionsRedis.sessionSetKey(user)

    const sessionKeys = await rclient.smembers(sessionSetKey)

    // Use sequential processing to avoid overwhelming Redis
    for (const key of sessionKeys) {
      const val = await rclient.get(key)
      if (!val) {
        await rclient.srem(sessionSetKey, key)
      }
    }
  },
}

export default {
  ...callbackifyAll(UserSessionsManager),
  promises: UserSessionsManager,
}
