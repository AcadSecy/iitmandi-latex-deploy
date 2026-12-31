// Empty compile containers made in advance so new projects skip Docker create/start.
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import Path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import logger from '@overleaf/logger'
import Settings from '@overleaf/settings'
import * as WarmContainers from './WarmContainers.js'

export const LABEL = 'latex.ready-compile-container'
export const FINGERPRINT_LABEL = 'latex.ready-compile-fingerprint'

const READY_NAME = /^ready-[0-9a-f]{16}$/
const readyPool = new Map()
// All that were ever given to a project, by the name that they had until then:
// a list from Docker may be older than that
const taken = new Set()
const adopting = new Set()
const inFlight = new Set()
let sawAdopted = false
let knownWarmCount = 0

export const isReadyName = name =>
  typeof name === 'string' && READY_NAME.test(name)
export const shouldList = () =>
  targetCount() > 0 || readyPool.size > 0 || sawAdopted
// A ready container takes some 10 MB, most of it for Docker's process beside
// it. In absolute numbers, because in a container the share of free memory says
// little: the disk cache of the host may count as used. Between the two limits
// nothing is made and nothing is removed, or the ready containers themselves
// could tip the balance every minute.
const GB = 1024 ** 3
export const isMemoryLow = () => os.freemem() < 4 * GB
const hasRoomToFill = () => os.freemem() > 6 * GB
const MAX_REMOVED_AT_ONCE = 25
export const targetCount = () => {
  const n = Settings.clsi?.docker?.readyContainers ?? 0
  return Number.isInteger(n) && n > 0 && WarmContainers.maxContainers() > 0
    ? n
    : 0
}

function normalizeBind(bind) {
  const m = /^(.*):(\/(?:compile|outputs):(?:rw|ro))$/.exec(bind)
  if (!m) return bind
  const dir = Path.dirname(m[1])
  const p = Settings.path ?? {}
  const same = (root, prefix) =>
    root &&
    dir === Path.dirname(Path.join(root, 'x')) &&
    m[2].startsWith(prefix)
  return same(p.sandboxedCompilesHostDirCompiles, '/compile:') ||
    same(p.sandboxedCompilesHostDirOutput, '/outputs:')
    ? `${dir}/<dir>:${m[2]}`
    : bind
}

// What two containers must have in common. The environment is left out: what
// differs there is given with the command (`execEnv`).
export function fingerprint(options) {
  const { name: _name, Env: _env, ...rest } = options
  const Labels = options.Labels && { ...options.Labels }
  if (Labels) {
    delete Labels[WarmContainers.LABEL]
    delete Labels[LABEL]
    delete Labels[FINGERPRINT_LABEL]
  }
  const norm = {
    ...rest,
    ...(Labels && { Labels }),
    ...(options.HostConfig && {
      HostConfig: {
        ...options.HostConfig,
        ...(options.HostConfig.Binds && {
          Binds: options.HostConfig.Binds.map(normalizeBind),
        }),
      },
    }),
  }
  return crypto.createHash('md5').update(JSON.stringify(norm)).digest('hex')
}

// The project's number and the settings of chktex, for example
export function execEnv(readyEnv, targetEnv = []) {
  const known = new Set(readyEnv)
  return targetEnv.filter(entry => !known.has(entry))
}

export const foldersFor = name => [
  Path.join(Settings.path.compilesDir, name),
  ...(Settings.path?.sandboxedCompilesHostDirOutput
    ? [Path.join(Settings.path.outputDir, name)]
    : []),
]

function makeSpec(name, getOptions) {
  const base = getOptions(name)
  if (!base) return null
  const fp = fingerprint(base)
  // A variable that an update has removed can't be taken back with the command
  const env = crypto
    .createHash('md5')
    .update(JSON.stringify(base.Env ?? []))
    .digest('hex')
  const Labels = {
    ...base.Labels,
    [LABEL]: WarmContainers.labelValue(),
    [FINGERPRINT_LABEL]: `${fp}-${env}`,
  }
  delete Labels[WarmContainers.LABEL]
  return { fp, folders: foldersFor(name), options: { ...base, Labels, name } }
}

const removeDirs = dirs =>
  Promise.all(
    dirs.map(d => fs.rm(d, { recursive: true, force: true }).catch(() => {}))
  )
const isEmptyDir = dir =>
  fs.lstat(dir).then(
    async s => s.isDirectory() && (await fs.readdir(dir)).length === 0,
    () => false
  )

async function matchStats(target, src) {
  const mode = src.mode & 0o7777
  const dst = await fs.lstat(target)
  if ((dst.mode & 0o7777) !== mode) await fs.chmod(target, mode)
  if (process.geteuid?.() === 0 && (dst.uid !== src.uid || dst.gid !== src.gid))
    await fs.chown(target, src.uid, src.gid)
}

async function swapFolder(projectDir, readyDir) {
  const stat = await fs
    .lstat(projectDir)
    .catch(err => (err.code === 'ENOENT' ? null : Promise.reject(err)))
  if (!stat) return fs.rename(readyDir, projectDir)
  if (!stat.isDirectory()) throw new Error(`${projectDir} is not a directory`)
  const moved = []
  let removed = false
  try {
    for (const entry of await fs.readdir(projectDir)) {
      await fs.rename(Path.join(projectDir, entry), Path.join(readyDir, entry))
      moved.push(entry)
    }
    await matchStats(readyDir, stat)
    await fs.rmdir(projectDir).catch(err => {
      if (err.code !== 'ENOENT') throw err
    })
    removed = true
    await fs.rename(readyDir, projectDir)
  } catch (err) {
    try {
      if (removed)
        await fs.mkdir(projectDir, { mode: (stat.mode & 0o7777) | 0o700 })
      for (const entry of moved.reverse())
        await fs.rename(
          Path.join(readyDir, entry),
          Path.join(projectDir, entry)
        )
      if (removed) await matchStats(projectDir, stat)
    } catch (rollbackErr) {
      logger.error(
        { err: rollbackErr, projectDir, readyDir },
        'failed to restore folder'
      )
      err.rollbackFailed = true
    }
    throw err
  }
}

export function take(options) {
  if (readyPool.size === 0 || targetCount() === 0) return null
  const fp = fingerprint(options)
  for (const [name, entry] of readyPool) {
    if (entry.fp !== fp) continue
    readyPool.delete(name)
    taken.add(name)
    adopting.add(name)
    return entry
  }
  return null
}

export async function discard(
  dockerode,
  entry,
  dockerCall,
  { removeContainer = true, removeFolders = true } = {}
) {
  readyPool.delete(entry.name)
  if (removeContainer) {
    await dockerCall(dockerode.getContainer(entry.id || entry.name), 'remove', {
      force: true,
      v: true,
    }).catch(err => {
      if (err?.statusCode !== 404)
        logger.warn(
          { err, container: entry.name },
          'failed to remove ready container'
        )
    })
  }
  if (removeFolders) await removeDirs(entry.folders ?? foldersFor(entry.name))
}

const folderIds = async folders =>
  (await Promise.all(folders.map(WarmContainers.folderId))).join()

export async function adopt(
  dockerode,
  entry,
  options,
  folders,
  shouldStop,
  dockerCall
) {
  try {
    const info = await dockerCall(dockerode.getContainer(entry.id), 'inspect')
    if (!info?.State?.Running || info.State.Paused)
      throw new Error('ready container is not running')
    if (!(await Promise.all(entry.folders.map(isEmptyDir))).every(Boolean))
      throw new Error('ready folders are not empty')
    if (shouldStop()) {
      await discard(dockerode, entry, dockerCall)
      return { stopped: true }
    }
    const ids = await folderIds(entry.folders)
    await swapFolder(folders.directory, entry.folders[0])
    if (entry.folders[1]) {
      const outputDir = Path.join(Settings.path.outputDir, folders.compileName)
      const { default: OutputCacheManager } =
        await import('./OutputCacheManager.js')
      await OutputCacheManager.promises.queueDirOperation(outputDir, () =>
        swapFolder(outputDir, entry.folders[1])
      )
    }
    if (shouldStop()) {
      await discard(dockerode, entry, dockerCall)
      return { stopped: true }
    }
    await dockerCall(dockerode.getContainer(entry.id), 'rename', {
      name: options.name,
    })
    const markStarted = await WarmContainers.prepareStart(options.name, folders)
    // "Recompile from scratch" in another tab may have deleted the folder in
    // this moment; the container would go on with the deleted one
    if ((await folderIds(WarmContainers.folders(folders))) !== ids) {
      throw new Error('the project folder was replaced')
    }
    markStarted()
    WarmContainers.markUsed(options.name)
    sawAdopted = true
    knownWarmCount++
    return {
      adopted: true,
      execEnv: execEnv(info.Config?.Env ?? entry.env, options.Env),
    }
  } catch (err) {
    await discard(dockerode, entry, dockerCall, {
      removeFolders: !err.rollbackFailed,
    })
    throw err
  } finally {
    adopting.delete(entry.name)
  }
}

function mountsMatch(mounts, name) {
  if (!Array.isArray(mounts)) return true
  const {
    sandboxedCompilesHostDirCompiles: c,
    sandboxedCompilesHostDirOutput: o,
  } = Settings.path
  const exp = {
    '/compile': [Path.join(c, name), true],
    ...(o && { '/outputs': [Path.join(o, name), false] }),
  }
  return (
    mounts.length === Object.keys(exp).length &&
    mounts.every(
      m =>
        exp[m.Destination] &&
        m.Type === 'bind' &&
        m.Source === exp[m.Destination][0] &&
        m.RW === exp[m.Destination][1]
    )
  )
}

async function listTagged(dockerode, dockerCall, all = false) {
  const rows = await dockerCall(dockerode, 'listContainers', {
    ...(all && { all: true }),
    filters: {
      ...(!all && { status: ['running'] }),
      label: [`${LABEL}=${WarmContainers.labelValue()}`],
    },
  })
  const ready = []
  const adopted = []
  for (const c of rows || []) {
    const name = c.Names?.[0]?.slice(1)
    if (!name) continue
    if (isReadyName(name)) ready.push({ ...c, name })
    else adopted.push({ ...c, name })
  }
  return { ready, adopted }
}

export async function adoptedNames(dockerode, dockerCall) {
  const { adopted } = await listTagged(dockerode, dockerCall)
  return adopted.map(({ name }) => name)
}

// Once a minute: removes the ready containers that are too many, and forgets
// those that have ended. They go before anybody's own container does.
export async function reconcile(dockerode, warmCount, max, dockerCall) {
  const listedAt = Date.now()
  const { ready, adopted } = await listTagged(dockerode, dockerCall)
  if (adopted.length === 0 && adopting.size === 0) sawAdopted = false
  const inUse = warmCount + adopted.length
  const isUp = new Set(ready.map(({ name }) => name))
  const ended = [...readyPool.values()].filter(
    entry => !isUp.has(entry.name) && entry.createdAt < listedAt
  )
  const unused = ready
    .filter(({ name }) => !taken.has(name) && !inFlight.has(name))
    .sort(
      (a, b) =>
        (readyPool.get(a.name)?.createdAt ?? 0) -
        (readyPool.get(b.name)?.createdAt ?? 0)
    )
  let surplus = Math.max(
    0,
    inUse + unused.length - max,
    unused.length - targetCount()
  )
  if (isMemoryLow()) {
    surplus = Math.max(surplus, Math.min(unused.length, MAX_REMOVED_AT_ONCE))
  }
  const surplusEntries = unused
    .slice(0, surplus)
    .map(({ Id, name }) => ({ id: Id, name }))
  for (const entry of [...ended, ...surplusEntries]) {
    // a compile may have taken it meanwhile
    if (!taken.has(entry.name)) await discard(dockerode, entry, dockerCall)
  }
  knownWarmCount = inUse
}

export async function recover(
  dockerode,
  getOptions,
  dockerCall,
  baseWarmCount = 0
) {
  if (!Settings.path?.sandboxedCompilesHostDirCompiles) return
  const expected =
    targetCount() > 0 ? makeSpec('ready-check', getOptions) : null
  const { ready, adopted } = await listTagged(dockerode, dockerCall, true)
  if (adopted.length > 0) sawAdopted = true
  let warmCount =
    baseWarmCount + adopted.filter(c => c.State === 'running').length
  const seen = new Set()
  for (const c of ready) {
    seen.add(c.name)
    if (readyPool.has(c.name) || adopting.has(c.name) || inFlight.has(c.name))
      continue
    const folders = foldersFor(c.name)
    const entry = { id: c.Id, name: c.name, folders }
    const usable =
      expected &&
      readyPool.size < targetCount() &&
      warmCount + readyPool.size < WarmContainers.maxContainers() &&
      !isMemoryLow() &&
      c.State === 'running' &&
      c.Labels?.[FINGERPRINT_LABEL] ===
        expected.options.Labels[FINGERPRINT_LABEL]
    if (usable) {
      try {
        const info = await dockerCall(dockerode.getContainer(c.Id), 'inspect')
        if (
          info?.State?.Running &&
          !info.State.Paused &&
          (await Promise.all(folders.map(isEmptyDir))).every(Boolean) &&
          mountsMatch(info.Mounts, c.name)
        ) {
          readyPool.set(c.name, {
            ...entry,
            fp: expected.fp,
            env: info.Config?.Env ?? expected.options.Env,
            createdAt: (c.Created ?? 0) * 1000,
          })
          continue
        }
      } catch (err) {
        logger.warn(
          { err, container: c.name },
          'could not inspect ready container'
        )
      }
    }
    await discard(dockerode, entry, dockerCall)
  }
  knownWarmCount = Math.max(0, warmCount)
  for (const root of [
    Settings.path.compilesDir,
    Settings.path.outputDir,
  ].filter(Boolean)) {
    const entries = await fs
      .readdir(root)
      .catch(err => (err.code === 'ENOENT' ? [] : Promise.reject(err)))
    await removeDirs(
      entries
        .filter(e => isReadyName(e) && !seen.has(e) && !inFlight.has(e))
        .map(e => Path.join(root, e))
    )
  }
}

export async function fillOne(
  dockerode,
  getOptions,
  isBusy,
  isStopped,
  dockerCall
) {
  const limit = Math.min(
    targetCount(),
    Math.max(0, WarmContainers.maxContainers() - knownWarmCount)
  )
  if (
    limit === 0 ||
    readyPool.size >= limit ||
    isBusy() ||
    !hasRoomToFill() ||
    isStopped()
  )
    return false
  const name = `ready-${crypto.randomBytes(8).toString('hex')}`
  const spec = makeSpec(name, getOptions)
  if (!spec) return false
  const entry = {
    name,
    fp: spec.fp,
    folders: spec.folders,
    env: spec.options.Env,
  }
  inFlight.add(name)
  try {
    await Promise.all(
      spec.folders.map(dir => fs.mkdir(dir, { recursive: true }))
    )
    if (isBusy() || isStopped()) {
      await removeDirs(spec.folders)
      return false
    }
    const created = await dockerCall(dockerode, 'createContainer', spec.options)
    entry.id = created.id
    while (isBusy() && !isStopped()) await delay(100, undefined, { ref: false })
    if (isStopped() || isMemoryLow()) {
      await discard(dockerode, entry, dockerCall)
      return false
    }
    await dockerCall(created, 'start')
    if (isStopped()) {
      await discard(dockerode, entry, dockerCall)
      return false
    }
    readyPool.set(name, { ...entry, createdAt: Date.now() })
    return true
  } catch (err) {
    logger.warn({ err, container: name }, 'failed to prepare ready container')
    await discard(dockerode, entry, dockerCall, {
      removeContainer: Boolean(entry.id),
    })
    throw err
  } finally {
    inFlight.delete(name)
  }
}
