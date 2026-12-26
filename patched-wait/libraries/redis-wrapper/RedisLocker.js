const { promisify } = require('node:util')
const metrics = require('@overleaf/metrics')
const logger = require('@overleaf/logger')
const os = require('node:os')
const crypto = require('node:crypto')

const HOST = os.hostname()
const PID = process.pid
const RND = crypto.randomBytes(4).toString('hex')
let COUNT = 0
const HOLDER = /^locked:host=(.*):pid=(\d+):random=([0-9a-f]+):/

const MAX_REDIS_REQUEST_LENGTH = 5000 // 5 seconds

const UNLOCK_SCRIPT =
  'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end'
// Extend (bump) the TTL of a lock we still own, so a long-running critical
// section does not let the lock expire from under us.
const EXTEND_SCRIPT =
  'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("expire", KEYS[1], ARGV[2]) else return 0 end'

function isRunning(pid) {
  try {
    process.kill(pid, 0) // sends nothing, only looks
    return true
  } catch (err) {
    return err.code !== 'ESRCH'
  }
}

module.exports = class RedisLocker {
  /**
   * @param {import('ioredis')} rclient initialized ioredis client
   * @param {function(string): string} getKey compose the redis key based on the passed id
   * @param {function(Error, string): Error} wrapTimeoutError assign the id to a designated field on the error
   * @param {string} metricsPrefix prefix all the metrics with the given prefix
   * @param {number} lockTTLSeconds
   *
   * @example ```
   * const lock = new RedisLocker({
   *   rclient,
   *   getKey(userId) { return `blocking:{userId}` },
   *   wrapTimeoutError(err, userId) { err.userId = userId; return err },
   *   metricsPrefix: 'user',
   * })
   *
   * lock.getLock(user._id, (err, value) => {
   *   if (err) return callback(err)
   *   // do work
   *   lock.releaseLock(user._id, callback)
   * }
   * ```
   */
  constructor({
    rclient,
    getKey,
    wrapTimeoutError,
    metricsPrefix,
    lockTTLSeconds = 30,
  }) {
    if (
      typeof lockTTLSeconds !== 'number' ||
      lockTTLSeconds < 30 ||
      lockTTLSeconds >= 1000
    ) {
      // set upper limit to 1000s to detect wrong units
      throw new Error('redis lock TTL must be at least 30s and below 1000s')
    }

    this.rclient = rclient
    this.getKey = getKey
    this.wrapTimeoutError = wrapTimeoutError
    this.metricsPrefix = metricsPrefix

    this.LOCK_TEST_INTERVAL = 50 // 50ms between each test of the lock
    this.MAX_TEST_INTERVAL = 1000 // back off to 1s between each test of the lock
    this.MAX_LOCK_WAIT_TIME = 10000 // 10s maximum time to spend trying to get the lock
    this.LOCK_TTL = lockTTLSeconds // seconds. Time until lock auto expires in redis.

    // Everyone in this process who waits for a lock, by redis key, in the order
    // they asked. Only the first in a queue asks redis for the lock.
    this.queues = new Map()

    // Locks that this process holds or has asked for. While there are any, it
    // must not exit: it would leave its work half done and keep others waiting
    // until the lock expires.
    this.held = new Set()

    // read-only copy for unit tests
    this.unlockScript = UNLOCK_SCRIPT

    this.promises = {
      checkLock: promisify(this.checkLock.bind(this)),
      getLock: promisify(this.getLock.bind(this)),
      extendLock: promisify(this.extendLock.bind(this)),
      releaseLock: promisify(this.releaseLock.bind(this)),

      // tryLock returns two values: gotLock and lockValue. We need to merge
      // these two values into one for the promises version.
      tryLock: id =>
        new Promise((resolve, reject) => {
          this.tryLock(id, (err, gotLock, lockValue) => {
            if (err) {
              reject(err)
            } else if (!gotLock) {
              resolve(null)
            } else {
              resolve(lockValue)
            }
          })
        }),
    }
  }

  // Use a signed lock value as described in
  // https://redis.io/docs/reference/patterns/distributed-locks/#correct-implementation-with-a-single-instance
  // to prevent accidental unlocking by multiple processes
  randomLock() {
    const time = Date.now()
    return `locked:host=${HOST}:pid=${PID}:random=${RND}:time=${time}:count=${COUNT++}`
  }

  /**
   * @param {string} id
   * @param {function(Error, boolean, string): void} callback
   */
  tryLock(id, callback) {
    if (callback == null) {
      callback = function () {}
    }
    const lockValue = this.randomLock()
    const key = this.getKey(id)
    const startTime = Date.now()
    this.held.add(lockValue)
    this.rclient.set(
      key,
      lockValue,
      'EX',
      this.LOCK_TTL,
      'NX',
      (err, gotLock) => {
        if (gotLock !== 'OK') this.held.delete(lockValue)
        if (err != null) {
          return callback(err)
        }
        if (gotLock === 'OK') {
          metrics.inc(this.metricsPrefix + '-not-blocking')
          const timeTaken = Date.now() - startTime
          if (timeTaken > MAX_REDIS_REQUEST_LENGTH) {
            // took too long, so try to free the lock
            this.releaseLock(id, lockValue, function (err, result) {
              if (err != null) {
                return callback(err)
              } // error freeing lock
              return callback(null, false)
            }) // tell caller they didn't get the lock
          } else {
            return callback(null, true, lockValue)
          }
        } else {
          metrics.inc(this.metricsPrefix + '-blocking')
          return callback(null, false)
        }
      }
    )
  }

  /**
   * Free a lock whose holder was killed: a process on this machine that is not
   * there any more. Without this everybody would wait until the lock expires.
   *
   * @param {string} id
   * @param {function(): void} callback
   */
  freeLockOfDeadProcess(id, callback) {
    const key = this.getKey(id)
    this.rclient.get(key, (err, lockValue) => {
      const [, host, pid, random] = HOLDER.exec(lockValue ?? '') ?? []
      if (err != null || host !== HOST || random === RND) return callback()
      if (Number(pid) !== PID && isRunning(Number(pid))) return callback()
      logger.warn({ id, lockValue }, 'freeing the lock of a dead process')
      this.rclient.eval(UNLOCK_SCRIPT, 1, key, lockValue, () => callback())
    })
  }

  /**
   * Wait for the lock, up to MAX_LOCK_WAIT_TIME.
   *
   * Requests from this process take turns: the next one is woken up as soon as
   * the lock is released here. If they all polled redis on their own, each would
   * back off to MAX_TEST_INTERVAL, the lock would lie unused between two polls,
   * and with many people opening a project at once some would run out of time.
   *
   * @param {string} id
   * @param {function(Error, string): void} callback
   */
  getLock(id, callback) {
    if (callback == null) {
      callback = function () {}
    }
    const key = this.getKey(id)
    let queue = this.queues.get(key)
    if (queue == null) {
      queue = []
      this.queues.set(key, queue)
    }

    const waiter = {
      testInterval: this.LOCK_TEST_INTERVAL,
      asking: false, // a request to redis is under way
      askAgain: false, // the lock was released during that request
      checkedHolder: false, // looked whether the holder is still running
      pollTimer: null,
      expired: false,
    }

    const finish = (error, lockValue) => {
      clearTimeout(waiter.pollTimer)
      clearTimeout(waiter.expiryTimer)
      const wasFirst = queue[0] === waiter
      queue.splice(queue.indexOf(waiter), 1)
      if (queue.length === 0) {
        this.queues.delete(key)
      } else if (wasFirst) {
        // With the lock given out, the next one starts to poll in case it
        // expires; releaseLock() wakes it up before that.
        if (error == null) {
          queue[0].poll()
        } else {
          queue[0].attempt()
        }
      }
      callback(error, lockValue)
    }

    const timeout = () =>
      finish(this.wrapTimeoutError(new Error('Timeout'), id))

    waiter.poll = () => {
      waiter.pollTimer = setTimeout(waiter.attempt, waiter.testInterval)
      // back off when the lock is taken to avoid overloading
      waiter.testInterval = Math.min(
        waiter.testInterval * 2,
        this.MAX_TEST_INTERVAL
      )
    }

    waiter.attempt = () => {
      clearTimeout(waiter.pollTimer)
      if (waiter.asking) {
        waiter.askAgain = true
        return
      }
      waiter.asking = true
      waiter.askAgain = false
      try {
        this.tryLock(id, (error, gotLock, lockValue) => {
          waiter.asking = false
          if (error != null) {
            finish(error)
          } else if (gotLock) {
            finish(null, lockValue)
          } else if (waiter.expired) {
            timeout()
          } else if (waiter.askAgain) {
            waiter.attempt()
          } else if (waiter.checkedHolder) {
            waiter.poll()
          } else {
            waiter.checkedHolder = true
            this.freeLockOfDeadProcess(id, () => {
              if (queue.includes(waiter)) waiter.poll()
            })
          }
        })
      } catch (error) {
        if (waiter.asking) {
          waiter.asking = false
          finish(error)
        } else {
          throw error
        }
      }
    }

    waiter.expiryTimer = setTimeout(() => {
      if (waiter.asking) {
        // redis may still give us the lock, wait for its answer
        waiter.expired = true
      } else {
        timeout()
      }
    }, this.MAX_LOCK_WAIT_TIME)

    queue.push(waiter)
    if (queue[0] === waiter) {
      waiter.attempt()
    }
  }

  /**
   * @param {string} id
   * @param {function(Error, boolean): void} callback
   */
  checkLock(id, callback) {
    if (callback == null) {
      callback = function () {}
    }
    const key = this.getKey(id)
    this.rclient.exists(key, (err, exists) => {
      if (err != null) {
        return callback(err)
      }
      exists = parseInt(exists)
      if (exists === 1) {
        metrics.inc(this.metricsPrefix + '-blocking')
        return callback(null, false)
      } else {
        metrics.inc(this.metricsPrefix + '-not-blocking')
        return callback(null, true)
      }
    })
  }

  /**
   * Extend (bump) the TTL of a lock we still hold back to the full lock TTL.
   * Useful for long critical sections (e.g. draining a whole project) that
   * would otherwise outlive the lock and let a second worker in.
   *
   * @param {string} id
   * @param {string} lockValue
   * @param {function(Error): void} callback
   */
  extendLock(id, lockValue, callback) {
    if (callback == null) {
      callback = function () {}
    }
    const key = this.getKey(id)
    this.rclient.eval(
      EXTEND_SCRIPT,
      1,
      key,
      lockValue,
      this.LOCK_TTL,
      (err, result) => {
        if (err != null) {
          return callback(err)
        } else if (result != null && result !== 1) {
          // A successful extension updates the expiration time on exactly one key.
          // Anything else means we no longer hold the lock (it expired or was taken).
          logger.error(
            { id, key, lockValue, redis_err: err, redis_result: result },
            'extending lock error'
          )
          metrics.inc(this.metricsPrefix + '-extend-error')
          return callback(new Error('tried to extend a lock we no longer hold'))
        } else {
          metrics.inc(this.metricsPrefix + '-extend-success')
          return callback(null)
        }
      }
    )
  }

  /**
   * @param {string} id
   * @param {string} lockValue
   * @param {function(Error, boolean): void} callback
   */
  releaseLock(id, lockValue, callback) {
    const key = this.getKey(id)
    this.rclient.eval(UNLOCK_SCRIPT, 1, key, lockValue, (err, result) => {
      this.held.delete(lockValue)
      if (err == null) {
        this.queues.get(key)?.[0].attempt()
      }
      if (err != null) {
        return callback(err)
      } else if (result != null && result !== 1) {
        // successful unlock should release exactly one key
        logger.error(
          { id, key, lockValue, redis_err: err, redis_result: result },
          'unlocking error'
        )
        metrics.inc(this.metricsPrefix + '-unlock-error')
        return callback(new Error('tried to release timed out lock'))
      } else {
        return callback(null, result)
      }
    })
  }
}
