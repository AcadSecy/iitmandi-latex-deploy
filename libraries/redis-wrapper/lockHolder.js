const os = require('node:os')
const crypto = require('node:crypto')

const HOST = os.hostname()
const PID = process.pid
const RND = crypto.randomBytes(4).toString('hex')
let COUNT = 0

const HOLDER = /^locked:host=(.*):pid=(\d+):random=([0-9a-f]+):/

// Use a signed lock value as described in
// https://redis.io/docs/reference/patterns/distributed-locks/#correct-implementation-with-a-single-instance
// to prevent accidental unlocking by multiple processes
function randomLock() {
  const time = Date.now()
  return `locked:host=${HOST}:pid=${PID}:random=${RND}:time=${time}:count=${COUNT++}`
}

function isRunning(pid) {
  try {
    process.kill(pid, 0) // sends nothing, only looks
    return true
  } catch (err) {
    return err.code !== 'ESRCH'
  }
}

/**
 * Whether the process that took a lock was killed: it ran on this machine and
 * is not there any more. Nobody else will free its lock.
 *
 * @param {string | null} lockValue the value of the lock in redis
 * @returns {boolean}
 */
function isHeldByDeadProcess(lockValue) {
  const [, host, pid, random] = HOLDER.exec(lockValue ?? '') ?? []
  if (host !== HOST || random === RND) return false
  return Number(pid) === PID || !isRunning(Number(pid))
}

module.exports = { randomLock, isHeldByDeadProcess }
