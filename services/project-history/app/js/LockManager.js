// TODO: This file was created by bulk-decaffeinate.
// Fix any style issues and re-enable lint.
/*
 * decaffeinate suggestions:
 * DS101: Remove unnecessary use of Array.from
 * DS102: Remove unnecessary code created because of implicit returns
 * DS207: Consider shorter variations of null checks
 * Full docs: https://github.com/decaffeinate/decaffeinate/blob/master/docs/suggestions.md
 */
import { promisify } from 'node:util'
import async from 'async'
import metrics from '@overleaf/metrics'
import Settings from '@overleaf/settings'
import redis from '@overleaf/redis-wrapper'
import {
  randomLock as newLockValue,
  isHeldByDeadProcess,
} from '@overleaf/redis-wrapper/lockHolder.js'
import logger from '@overleaf/logger'
import OError from '@overleaf/o-error'

const LOCK_TEST_INTERVAL = 50 // 50ms between each test of the lock
const MAX_LOCK_WAIT_TIME = 10000 // 10s maximum time to spend trying to get the lock
// A lock is kept for this long. While its holder runs, it is renewed, so a lock
// that a stopped service left behind is gone after two minutes. Not less: a
// holder that stands still for longer than this could write beside the next one.
export const LOCK_TTL = 120 // seconds
export const LOCK_RENEWAL_INTERVAL = 15000 // ms
// Longest time without a sign of progress, which is a call to extend(). After it
// the lock is not renewed any more: the work hangs.
export const MAX_TIME_WITHOUT_PROGRESS = 300000 // ms
export const MIN_LOCK_EXTENSION_INTERVAL = 1000 // 1s minimum interval when extending a lock

export const UNLOCK_SCRIPT =
  'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end'
const EXTEND_SCRIPT =
  'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("expire", KEYS[1], ARGV[2]) else return 0 end'

const rclient = redis.createClient(Settings.redis.lock)

/**
 * Container for functions that need to be mocked in tests
 *
 * TODO: Rewrite tests in terms of exported functions only
 */
export const _mocks = {}

_mocks.randomLock = newLockValue

export function randomLock(...args) {
  return _mocks.randomLock(...args)
}

_mocks.tryLock = (key, callback) => {
  if (callback == null) {
    callback = function () {}
  }
  const lockValue = randomLock()
  return rclient.set(
    key,
    lockValue,
    'EX',
    LOCK_TTL,
    'NX',
    function (err, gotLock) {
      if (err != null) {
        return callback(
          OError.tag(err, 'redis error trying to get lock', { key })
        )
      }
      if (gotLock === 'OK') {
        metrics.inc('lock.project.try.success')
        return callback(err, true, lockValue)
      } else {
        metrics.inc('lock.project.try.failed')
        return callback(err, false)
      }
    }
  )
}

/**
 * Free a lock whose holder was killed: a process on this machine that is not
 * there any more. Without this the project has no history until the lock
 * expires.
 */
function freeLockOfDeadProcess(key, callback) {
  rclient.get(key, (err, lockValue) => {
    if (err != null || !isHeldByDeadProcess(lockValue)) return callback()
    logger.warn({ key, lockValue }, 'freeing the lock of a dead process')
    rclient.eval(UNLOCK_SCRIPT, 1, key, lockValue, () => callback())
  })
}

export function tryLock(...args) {
  _mocks.tryLock(...args)
}

_mocks.extendLock = (key, lockValue, callback) => {
  if (callback == null) {
    callback = function () {}
  }
  return rclient.eval(
    EXTEND_SCRIPT,
    1,
    key,
    lockValue,
    LOCK_TTL,
    function (err, result) {
      if (err != null) {
        return callback(
          OError.tag(err, 'redis error trying to extend lock', { key })
        )
      }

      if (result != null && result !== 1) {
        // successful extension should release exactly one key
        metrics.inc('lock.project.extend.failed')
        const error = new OError('failed to extend lock', {
          key,
          lockValue,
          result,
        })
        return callback(error)
      }

      metrics.inc('lock.project.extend.success')
      return callback()
    }
  )
}

export function extendLock(...args) {
  _mocks.extendLock(...args)
}

_mocks.getLock = (key, callback) => {
  let attempt
  if (callback == null) {
    callback = function () {}
  }
  const startTime = Date.now()
  let attempts = 0
  return (attempt = function () {
    if (Date.now() - startTime > MAX_LOCK_WAIT_TIME) {
      metrics.inc('lock.project.get.failed')
      return callback(new OError('Timeout', { key }))
    }

    attempts += 1
    return tryLock(key, function (error, gotLock, lockValue) {
      if (error != null) {
        return callback(OError.tag(error))
      }
      if (gotLock) {
        metrics.gauge('lock.project.get.success.tries', attempts)
        return callback(null, lockValue)
      } else if (attempts === 1) {
        return freeLockOfDeadProcess(key, () =>
          setTimeout(attempt, LOCK_TEST_INTERVAL)
        )
      } else {
        return setTimeout(attempt, LOCK_TEST_INTERVAL)
      }
    })
  })()
}

export function getLock(...args) {
  _mocks.getLock(...args)
}

export function checkLock(key, callback) {
  if (callback == null) {
    callback = function () {}
  }
  return rclient.exists(key, function (err, exists) {
    if (err != null) {
      return callback(OError.tag(err))
    }
    exists = parseInt(exists)
    if (exists === 1) {
      return callback(err, false)
    } else {
      return callback(err, true)
    }
  })
}

_mocks.releaseLock = (key, lockValue, callback) => {
  return rclient.eval(UNLOCK_SCRIPT, 1, key, lockValue, function (err, result) {
    if (err != null) {
      return callback(OError.tag(err))
    }
    if (result != null && result !== 1) {
      // successful unlock should release exactly one key
      const error = new OError('tried to release timed out lock', {
        key,
        lockValue,
        redis_result: result,
      })
      return callback(error)
    }
    return callback(err, result)
  })
}

export function releaseLock(...args) {
  _mocks.releaseLock(...args)
}

export function runWithLock(key, runner, callback) {
  if (callback == null) {
    callback = function () {}
  }
  return getLock(key, function (error, lockValue) {
    if (error != null) {
      return callback(OError.tag(error))
    }

    const lock = new Lock(key, lockValue)
    return runner(lock.extend.bind(lock), (error1, ...args) =>
      lock.release(function (error2) {
        error = error1 || error2
        if (error != null) {
          return callback(OError.tag(error), ...Array.from(args))
        }
        return callback(null, ...Array.from(args))
      })
    )
  })
}

export function healthCheck(callback) {
  const action = (extendLock, releaseLock) => releaseLock()
  return runWithLock(
    `HistoryLock:HealthCheck:${newLockValue()}`,
    action,
    callback
  )
}

export function close(callback) {
  rclient.quit()
  return rclient.once('end', callback)
}

// Locks that this process holds. It should not exit before they are released:
// the history of their projects would have to wait until they expire.
const heldLocks = new Set()

export function isHoldingLocks() {
  return heldLocks.size > 0
}

class Lock {
  constructor(key, value) {
    this.key = key
    this.value = value
    this.slowExecutionError = new OError('slow execution during lock')
    this.lockTakenAt = Date.now()
    this.timer = new metrics.Timer('lock.project')
    this.renewalTimer = setInterval(() => this.renew(), LOCK_RENEWAL_INTERVAL)
    heldLocks.add(this)
  }

  renew() {
    if (Date.now() - this.lockTakenAt > MAX_TIME_WITHOUT_PROGRESS) {
      clearInterval(this.renewalTimer)
      return
    }
    extendLock(this.key, this.value, error => {
      if (error != null) {
        // The lock is gone, or redis is. extend() and release() report it.
        logger.warn({ err: error, key: this.key }, 'could not renew a lock')
      }
    })
  }

  extend(callback) {
    const lockLength = Date.now() - this.lockTakenAt
    if (lockLength < MIN_LOCK_EXTENSION_INTERVAL) {
      return async.setImmediate(callback)
    }
    return extendLock(this.key, this.value, error => {
      if (error != null) {
        return callback(OError.tag(error))
      }
      this.lockTakenAt = Date.now()
      return callback()
    })
  }

  release(callback) {
    clearInterval(this.renewalTimer)
    // The lock can expire in redis but the process carry on. This setTimout call
    // is designed to log if this happens.
    const lockLength = Date.now() - this.lockTakenAt
    if (lockLength > MAX_TIME_WITHOUT_PROGRESS + LOCK_TTL * 1000) {
      metrics.inc('lock.project.exceeded_lock_timeout')
      logger.debug('exceeded lock timeout', {
        key: this.key,
        slowExecutionError: this.slowExecutionError,
      })
    }

    return releaseLock(this.key, this.value, error => {
      heldLocks.delete(this)
      this.timer.done()
      if (error != null) {
        return callback(OError.tag(error))
      }
      return callback()
    })
  }
}

/**
 * Promisified version of runWithLock.
 *
 * @param {string} key
 * @param {(extendLock: Function) => Promise<any>} runner
 */
async function runWithLockPromises(key, runner) {
  const runnerCb = (extendLock, callback) => {
    const extendLockPromises = promisify(extendLock)
    runner(extendLockPromises)
      .then(result => {
        callback(null, result)
      })
      .catch(err => {
        callback(err)
      })
  }

  return await new Promise((resolve, reject) => {
    runWithLock(key, runnerCb, (err, result) => {
      if (err) {
        reject(err)
      } else {
        resolve(result)
      }
    })
  })
}

export const promises = {
  tryLock: promisify(tryLock),
  extendLock: promisify(extendLock),
  getLock: promisify(getLock),
  checkLock: promisify(checkLock),
  releaseLock: promisify(releaseLock),
  runWithLock: runWithLockPromises,
}
