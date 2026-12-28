// Metrics must be initialized before importing anything else
import '@overleaf/metrics/initialize.js'

import Settings from '@overleaf/settings'
import logger from '@overleaf/logger'
import OError from '@overleaf/o-error'
import { mongoClient } from './app/js/mongodb.js'
import { app } from './app/js/server.js'
import { isHoldingLocks } from './app/js/LockManager.js'

const host = Settings.internal.history.host
const port = Settings.internal.history.port

const MAX_WAIT_FOR_LOCKS_MS = 20000

let server
let shuttingDown = false

// Finish the projects whose history is being written. Cut off in the middle,
// their locks would stay behind.
function shutdownCleanly(signal) {
  if (shuttingDown) return
  shuttingDown = true
  logger.info({ signal }, 'received interrupt, cleaning up')
  server?.close()
  const latest = Date.now() + MAX_WAIT_FOR_LOCKS_MS
  const exitWhenIdle = () => {
    if (isHoldingLocks() && Date.now() < latest) {
      setTimeout(exitWhenIdle, 10)
      return
    }
    process.exit()
  }
  exitWhenIdle()
}

process.on('SIGTERM', shutdownCleanly)
process.on('SIGINT', shutdownCleanly)

mongoClient
  .connect()
  .then(() => {
    server = app.listen(port, host, error => {
      if (error) {
        error = OError.tag(error, 'could not start history server')
        logger.error({ error }, error.message)
      } else {
        logger.debug({}, `history starting up, listening on ${host}:${port}`)
      }
    })
  })
  .catch(err => {
    logger.fatal({ err }, 'Cannot connect to mongo. Exiting.')
    process.exit(1)
  })
