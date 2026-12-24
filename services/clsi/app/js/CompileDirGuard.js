import { constants as fsConstants } from 'node:fs'
import fsPromises from 'node:fs/promises'
import Path from 'node:path'
import logger from '@overleaf/logger'

// A document can run programs in its sandbox, and what they leave in the
// compile directory stays there for the next compile. This service works in
// that directory from outside of the sandbox, so the directory is checked
// whenever a compile has ended and again before anything is written to it.

const CHECK_INTERVAL_MS = 2000
const BLOCK_SIZE = 512 // the unit of stat.blocks, whatever the file system
const MAX_LOG_BYTES = 1024 * 1024

async function ensureDirAccessible(dir) {
  let stats
  try {
    stats = await fsPromises.lstat(dir)
  } catch (err) {
    if (err.code === 'ENOENT') return false
    throw err
  }
  if (!stats.isDirectory()) return false
  const mode = stats.mode & 0o777
  const nextMode = mode | 0o700
  if (mode === nextMode) return false
  await fsPromises.chmod(dir, nextMode)
  return true
}

async function readEntries(dir) {
  try {
    return await fsPromises.readdir(dir, { withFileTypes: true })
  } catch (err) {
    // removed since its parent was read
    if (err.code === 'ENOENT') return []
    if (err.code === 'EACCES' && (await ensureDirAccessible(dir))) {
      return await readEntries(dir)
    }
    throw err
  }
}

async function removeEntries(dir) {
  await ensureDirAccessible(dir)
  for (const entry of await readEntries(dir)) {
    const path = Path.join(dir, entry.name)
    if (entry.isDirectory()) {
      await removeEntries(path)
    }
    await fsPromises.rm(path, { recursive: true, force: true })
  }
}

/**
 * Removes everything but files and directories. A link would send a later
 * write to another place, and opening a pipe can wait for ever.
 *
 * Call it only while no compile is running in the directory.
 *
 * @param {string} dir
 * @return {Promise<number>} how many entries were removed
 */
async function removeSpecialFiles(dir) {
  let removed = 0
  await ensureDirAccessible(dir)
  for (const entry of await readEntries(dir)) {
    const path = Path.join(dir, entry.name)
    if (entry.isDirectory()) {
      removed += await removeSpecialFiles(path)
    } else if (!entry.isFile()) {
      await fsPromises.rm(path, { force: true })
      removed++
    }
  }
  return removed
}

/**
 * The disk space a directory takes. Links are not followed.
 *
 * @param {string} dir
 * @return {Promise<number>} bytes
 */
async function getDirSize(dir) {
  let size = 0
  await ensureDirAccessible(dir)
  for (const entry of await readEntries(dir)) {
    const path = Path.join(dir, entry.name)
    if (entry.isDirectory()) {
      size += await getDirSize(path)
    } else if (entry.isFile()) {
      try {
        size += (await fsPromises.lstat(path)).blocks * BLOCK_SIZE
      } catch (err) {
        if (err.code !== 'ENOENT') throw err
      }
    }
  }
  return size
}

/**
 * Checks the size of the directory every two seconds and calls `stopCompile`
 * once it takes more than `maxBytes`, again at each check until `stop()`.
 *
 * @param {string} dir
 * @param {number} maxBytes no limit when 0
 * @param {() => Promise<void>} stopCompile
 */
function watchSize(dir, maxBytes, stopCompile) {
  const watch = {
    exceeded: false,
    stop() {
      stopped = true
      clearTimeout(timer)
    },
  }
  let stopped = false
  let timer

  async function check() {
    try {
      if (!watch.exceeded) {
        const size = await getDirSize(dir)
        // the compile ended by itself in the meantime
        if (stopped) return
        watch.exceeded = size > maxBytes
        if (watch.exceeded) {
          logger.warn(
            { dir, size, maxBytes },
            'compile uses too much disk space'
          )
        }
      }
      if (watch.exceeded) await stopCompile()
    } catch (err) {
      logger.warn({ err, dir }, 'could not check the size of a compile')
    }
    schedule()
  }

  function schedule() {
    if (!stopped) timer = setTimeout(check, CHECK_INTERVAL_MS)
  }

  if (maxBytes > 0) schedule()
  return watch
}

/**
 * Empties the directory of a compile that was stopped for its size. Only the
 * start of its log stays, with an error that says why.
 *
 * @param {string} dir
 * @param {number} maxBytes
 */
async function resetOversized(dir, maxBytes) {
  const logPath = Path.join(dir, 'output.log')
  let log = ''
  await ensureDirAccessible(dir)
  try {
    const handle = await fsPromises.open(
      logPath,
      fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW | fsConstants.O_NONBLOCK
    )
    try {
      if ((await handle.stat()).isFile()) {
        const { buffer, bytesRead } = await handle.read({
          buffer: Buffer.alloc(MAX_LOG_BYTES),
          position: 0,
        })
        log = buffer.toString('utf8', 0, bytesRead)
      }
    } finally {
      await handle.close()
    }
  } catch (err) {
    if (!['ENOENT', 'ELOOP', 'EISDIR', 'EACCES'].includes(err.code)) throw err
  }
  await removeEntries(dir)
  await fsPromises.mkdir(dir, { recursive: true })
  const maxMB = Math.round(maxBytes / 1024 / 1024)
  await fsPromises.writeFile(
    logPath,
    `${log}\n\n! LaTeX Error: Compile stopped, its files took more than ${maxMB} MB.\n\n`
  )
}

/**
 * Adds an error to the end of a compile's log, for a compile that ended
 * without saying why. There may be no log yet.
 *
 * Call it only while no compile is running in the directory.
 *
 * @param {string} dir
 * @param {string} reason
 */
async function explainInLog(dir, reason) {
  const logPath = Path.join(dir, 'output.log')
  const text = `\n\n! LaTeX Error: ${reason}\n\n`
  try {
    try {
      await fsPromises.writeFile(logPath, text, {
        flag:
          fsConstants.O_WRONLY |
          fsConstants.O_APPEND |
          fsConstants.O_CREAT |
          fsConstants.O_NOFOLLOW |
          fsConstants.O_NONBLOCK,
      })
    } catch {
      // the document left something else under this name
      await fsPromises.rm(logPath, { recursive: true, force: true })
      await fsPromises.writeFile(logPath, text)
    }
  } catch (err) {
    logger.warn({ err, dir, reason }, 'could not add the reason to a log')
  }
}

export default {
  promises: { explainInLog, getDirSize, removeSpecialFiles, resetOversized },
  watchSize,
}
