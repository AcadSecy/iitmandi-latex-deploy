import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import Path from 'node:path'
import logger from '@overleaf/logger'

const ONE_HOUR_MS = 60 * 60 * 1000

/**
 * Converted Word files that wait for their user to say yes. Nothing is in the
 * user's account yet: an import is one archive and its report, in a folder of
 * that user, and is gone once it is made a project, discarded or an hour old.
 */
export class WordImportStore {
  constructor(root, { maxAgeMs = ONE_HOUR_MS, maxPerUser = 3 } = {}) {
    this.root = root
    this.maxAgeMs = maxAgeMs
    this.maxPerUser = maxPerUser
  }

  _folder(userId) {
    return Path.join(this.root, userId)
  }

  _paths(userId, id) {
    const base = Path.join(this._folder(userId), id)
    return {
      archive: `${base}.zip`,
      report: `${base}.json`,
      claimed: `${base}.claimed.zip`,
    }
  }

  /** @return {Promise<{ id: string, archive: string }>} where to write it */
  async reserve(userId) {
    await fs.mkdir(this._folder(userId), { recursive: true, mode: 0o700 })
    const id = crypto.randomUUID()
    return { id, archive: this._paths(userId, id).archive }
  }

  async save(userId, id, details) {
    await fs.writeFile(
      this._paths(userId, id).report,
      JSON.stringify(details),
      { mode: 0o600 }
    )
    await this._keepNewest(userId)
  }

  /**
   * Takes an import, so that a second click can't make a second project.
   *
   * @return {Promise<{ archive: string, details: any }|null>}
   */
  async claim(userId, id) {
    const { archive, report, claimed } = this._paths(userId, id)
    try {
      const { mtimeMs } = await fs.stat(archive)
      if (Date.now() - mtimeMs > this.maxAgeMs) return null
      const details = JSON.parse(await fs.readFile(report, 'utf8'))
      await fs.rename(archive, claimed)
      return { archive: claimed, details }
    } catch (err) {
      if (err.code === 'ENOENT') return null
      throw err
    }
  }

  /** Puts a taken import back, so that the user can try again */
  async release(userId, id) {
    const { archive, claimed } = this._paths(userId, id)
    await fs.rename(claimed, archive).catch(err => {
      if (err.code !== 'ENOENT') throw err
    })
  }

  async remove(userId, id, { keepClaimed = false } = {}) {
    const paths = this._paths(userId, id)
    const targets = keepClaimed
      ? [paths.archive, paths.report]
      : Object.values(paths)
    for (const path of targets) {
      await fs.rm(path, { force: true })
    }
  }

  async _keepNewest(userId) {
    const waiting = []
    for (const name of await fs.readdir(this._folder(userId))) {
      if (!name.endsWith('.json')) continue
      const path = Path.join(this._folder(userId), name)
      const stat = await fs.stat(path).catch(err => {
        if (err.code === 'ENOENT') return null // removed concurrently
        throw err
      })
      if (stat) {
        waiting.push({
          id: Path.basename(name, '.json'),
          time: stat.mtimeMs,
        })
      }
    }
    waiting.sort((a, b) => b.time - a.time)
    for (const { id } of waiting.slice(this.maxPerUser)) {
      await this.remove(userId, id, { keepClaimed: true })
    }
  }

  async _isOld(path) {
    const stat = await fs.stat(path).catch(err => {
      if (err.code === 'ENOENT') return null // taken in the meantime
      throw err
    })
    return stat !== null && Date.now() - stat.mtimeMs > this.maxAgeMs
  }

  /** Deletes what nobody came back for, also after a restart */
  async expire() {
    const names = async folder =>
      await fs.readdir(folder).catch(err => {
        if (err.code === 'ENOENT') return []
        throw err
      })
    for (const userId of await names(this.root)) {
      const folder = this._folder(userId)
      const unused = await this._isOld(folder)
      for (const name of await names(folder)) {
        const path = Path.join(folder, name)
        if (await this._isOld(path)) {
          await fs.rm(path, { force: true, recursive: true })
        }
      }
      // Only when it is empty and no import has just begun
      if (unused) await fs.rmdir(folder).catch(() => {})
    }
  }

  startExpiry(intervalMs = 10 * 60 * 1000) {
    const expire = () =>
      this.expire().catch(err =>
        logger.warn({ err }, 'could not delete old Word imports')
      )
    expire()
    setInterval(expire, intervalMs).unref()
  }
}
