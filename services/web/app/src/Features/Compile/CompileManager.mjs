import Crypto from 'node:crypto'
import Settings from '@overleaf/settings'
import RedisWrapper from '../../infrastructure/RedisWrapper.mjs'
import ProjectGetter from '../Project/ProjectGetter.mjs'
import ProjectRootDocManager from '../Project/ProjectRootDocManager.mjs'
import UserGetter from '../User/UserGetter.mjs'
import ClsiManager from './ClsiManager.mjs'
import { CompileQueue, CompileQueueError } from './CompileQueue.mjs'
import logger from '@overleaf/logger'
import Metrics from '@overleaf/metrics'
import CompileTelemetry from './CompileTelemetry.mjs'
import { RateLimiter } from '../../infrastructure/RateLimiter.mjs'
import { callbackify, callbackifyMultiResult } from '@overleaf/promise-utils'
import Errors from '../Errors/Errors.js'
let CompileManager
const rclient = RedisWrapper.client('clsi_recently_compiled')
const compileQueue = new CompileQueue(Settings.compileQueue)
const compileRequests = new Map()

// When each compile that is waiting for a slot began to wait, oldest first.
const slotWaits = new Set()

// Read by the server's monitor (deploy/server/operations/monitor.py) from this
// process's /metrics, which listens on loopback only and which nginx refuses
// to pass on. A number only: no user or project.
// eslint-disable-next-line no-new
new Metrics.prom.Gauge({
  name: 'compile_queue_longest_wait_seconds',
  help: 'How long the first of the compiles waiting for a free slot has waited',
  collect() {
    this.set(_longestSlotWaitSeconds())
  },
})

function _longestSlotWaitSeconds() {
  const { running, slots } = compileQueue.getSummary()
  const [oldest] = slotWaits
  // With a free slot, requests may still wait for the same user or compiler.
  if (!oldest || running < slots) {
    return 0
  }
  return (Date.now() - oldest.since) / 1000
}

const STOP_ABANDONED_RETRY_MS = 1000
const STOP_ABANDONED_WAIT_MS = 5000

function instrumentWithTimer(fn, key) {
  return async (...args) => {
    const timer = new Metrics.Timer(key)
    try {
      return await fn(...args)
    } finally {
      timer.done()
    }
  }
}

function generateBuildId() {
  return `${Date.now().toString(16)}-${Crypto.randomBytes(8).toString('hex')}`
}

async function compile(projectId, userId, options = {}, { signal } = {}) {
  if (signal?.aborted) return { status: 'terminated', outputFiles: [] }
  const key = projectId.toString()
  const requests = compileRequests.get(key) ?? new Set()
  const controller = new AbortController()
  const request = {
    userId: userId?.toString(),
    compileId: options.compileId,
    controller,
  }
  requests.add(request)
  compileRequests.set(key, requests)
  const compileSignal = signal
    ? AbortSignal.any([signal, controller.signal])
    : controller.signal
  try {
    return await _compile(projectId, userId, options, compileSignal)
  } catch (error) {
    if (compileSignal.aborted) return { status: 'terminated', outputFiles: [] }
    throw error
  } finally {
    requests.delete(request)
    if (requests.size === 0) compileRequests.delete(key)
  }
}

async function _compile(projectId, userId, options, signal) {
  const recentlyCompiled = await CompileManager._checkIfRecentlyCompiled(
    projectId,
    userId
  )
  if (recentlyCompiled) {
    return { status: 'too-recently-compiled', outputFiles: [] }
  }

  try {
    const canCompile = await CompileManager._checkIfAutoCompileLimitHasBeenHit(
      options.isAutoCompile,
      'everyone'
    )
    if (!canCompile) {
      return { status: 'autocompile-backoff', outputFiles: [] }
    }
  } catch (error) {
    return { status: 'autocompile-backoff', outputFiles: [] }
  }

  if (!options.rootResourcePath) {
    const result =
      await ProjectRootDocManager.promises.ensureRootDocumentIsValid(projectId)
    if (result) {
      options.rootDoc_id = result.rootDocId
      options.rootResourcePath = result.rootResourcePath.replace(/^\//, '')
    } else {
      return {
        status: 'validation-problems',
        validationProblems: { mainFile: 'no main file specified' },
        outputFiles: [],
      }
    }
  }

  // Wait for a free compile slot before reading the project, so that a
  // compile which waited still sees the latest content.
  const slot = await _waitForCompileSlot(projectId, userId, options, signal)
  if (slot.status) {
    return { status: slot.status, outputFiles: [] }
  }
  try {
    const result = await _compileInSlot(projectId, userId, options, signal)
    Metrics.inc('capacity-compile-outcome', 1, {
      outcome: CompileTelemetry.record(result.status),
    })
    return result
  } catch (error) {
    Metrics.inc('capacity-compile-outcome', 1, {
      outcome: CompileTelemetry.record('error'),
    })
    throw error
  } finally {
    slot.release()
  }
}

function _compileQueueUserKey(projectId, userId) {
  return userId ? userId.toString() : `anonymous:${projectId}`
}

async function _waitForCompileSlot(projectId, userId, options, signal) {
  const wait = { since: Date.now() }
  slotWaits.add(wait)
  try {
    const release = await compileQueue.acquire({
      userKey: _compileQueueUserKey(projectId, userId),
      projectId: projectId.toString(),
      sharedProject: Settings.disablePerUserCompiles,
      isAutoCompile: options.isAutoCompile,
      signal,
    })
    return { release }
  } catch (error) {
    if (!(error instanceof CompileQueueError)) {
      throw error
    }
    Metrics.inc('compile-queue-rejected', 1, { reason: error.reason })
    if (error.reason === 'timeout') {
      // The editor explains both statuses as high server load.
      return {
        status: options.isAutoCompile ? 'autocompile-backoff' : 'unavailable',
      }
    }
    return { status: 'terminated' }
  } finally {
    slotWaits.delete(wait)
  }
}

async function _compileInSlot(projectId, userId, options, signal) {
  // Generate the buildId ahead of fetching the project content from redis/mongo so that the buildId's timestamp is before any lastUpdated date.
  options.buildId = generateBuildId()

  const project = await ProjectGetter.promises.getProject(projectId, {
    // _getProjectCompileLimits
    owner_ref: 1,
    fromV1TemplateId: 1,
    // _build_request
    compiler: 1,
    imageName: 1,
    'overleaf.history.id': 1,
    ...(options.compileFromHistory ? {} : { rootDoc_id: 1, rootFolder: 1 }),
  })
  if (project == null) {
    throw new Errors.NotFoundError(`project does not exist: ${projectId}`)
  }
  const limits = await _getProjectCompileLimits(project)
  for (const key in limits) {
    const value = limits[key]
    options[key] = value
  }

  try {
    const canCompile = await CompileManager._checkCompileGroupAutoCompileLimit(
      options.isAutoCompile,
      limits.compileGroup
    )
    if (!canCompile) {
      return { status: 'autocompile-backoff', outputFiles: [] }
    }
  } catch (error) {
    return { status: 'autocompile-backoff', outputFiles: [] }
  }

  // only pass userId down to clsi if this is a per-user compile
  const compileAsUser = Settings.disablePerUserCompiles ? undefined : userId
  const actionOptions = { ...limits, buildId: options.buildId }

  // While others wait, the queue may pause this compile between turns.
  compileQueue.allowPausing(
    projectId.toString(),
    _compileQueueUserKey(projectId, userId),
    {
      budgetMs: limits.timeout * 1000,
      suspend: () =>
        ClsiManager.promises.suspendCompile(
          projectId,
          compileAsUser,
          actionOptions
        ),
      resume: () =>
        ClsiManager.promises.resumeCompile(
          projectId,
          compileAsUser,
          actionOptions
        ),
    }
  )
  const {
    status,
    outputFiles,
    clsiServerId,
    validationProblems,
    stats,
    timings,
    outputUrlPrefix,
    buildId,
    clsiCacheShard,
    baseHistoryVersion,
    instanceType,
    engineSwitch,
  } = await _stopWhenAbandoned(
    signal,
    () =>
      ClsiManager.promises.stopCompile(projectId, compileAsUser, actionOptions),
    () =>
      ClsiManager.promises.sendRequest(
        project,
        projectId,
        compileAsUser,
        options,
        { signal }
      )
  )

  return {
    status,
    outputFiles,
    clsiServerId,
    limits,
    validationProblems,
    stats,
    timings,
    outputUrlPrefix,
    buildId,
    clsiCacheShard,
    baseHistoryVersion,
    instanceType,
    engineSwitch,
  }
}

// Nobody gets the result of a compile whose browser went away (the tab was
// closed or loaded again). Stop it: it would hold a slot, and keep the same
// user's next compile waiting, until its time limit.
async function _stopWhenAbandoned(signal, stop, run) {
  if (signal?.aborted) {
    return { status: 'terminated', outputFiles: [] }
  }
  let timer
  let finished = false
  let inFlightStop = null
  const stopNow = async () => {
    let pending
    try {
      pending = Promise.resolve(stop())
    } catch (error) {
      pending = Promise.reject(error)
    }
    inFlightStop = pending.catch(error => {
      logger.warn({ err: error }, 'could not stop an abandoned compile')
    })
    await inFlightStop
    // the CLSI ignores a stop that comes before the compile has started
    if (!finished) {
      timer = setTimeout(stopNow, STOP_ABANDONED_RETRY_MS)
    }
  }
  signal?.addEventListener('abort', stopNow, { once: true })
  try {
    return await run()
  } finally {
    finished = true
    clearTimeout(timer)
    signal?.removeEventListener('abort', stopNow)
    if (inFlightStop) {
      // Wait for an in-flight stop before releasing the slot so a stale stop
      // cannot kill the next compile.
      let waitTimer
      await Promise.race([
        inFlightStop,
        new Promise(resolve => {
          waitTimer = setTimeout(resolve, STOP_ABANDONED_WAIT_MS)
          waitTimer.unref?.()
        }),
      ])
      clearTimeout(waitTimer)
    }
  }
}

const instrumentedCompile = instrumentWithTimer(compile, 'editor.compile')

async function getProjectCompileLimits(projectId) {
  const project = await ProjectGetter.promises.getProject(projectId, {
    owner_ref: 1,
    fromV1TemplateId: 1,
  })
  return _getProjectCompileLimits(project)
}

async function _getProjectCompileLimits(project) {
  if (!project) {
    throw new Error('project not found')
  }
  const limits = await _getUserCompileLimits(project.owner_ref)
  if (project.fromV1TemplateId === Settings.overrideCompileTimeForTemplate) {
    limits.timeout = Math.max(limits.timeout, 20)
  }
  return limits
}

async function _getUserCompileLimits(userId) {
  const owner = await UserGetter.promises.getUser(userId, {
    _id: 1,
    alphaProgram: 1,
    analyticsId: 1,
    betaProgram: 1,
    features: 1,
  })

  const ownerFeatures = (owner && owner.features) || {}
  // put alpha users into their own compile group
  if (owner && owner.alphaProgram) {
    ownerFeatures.compileGroup = 'alpha'
  }

  const compileGroup =
    ownerFeatures.compileGroup || Settings.defaultFeatures.compileGroup
  const limits = {
    timeout:
      ownerFeatures.compileTimeout || Settings.defaultFeatures.compileTimeout,
    compileGroup,
    compileBackendClass:
      compileGroup === 'standard'
        ? Settings.apis.clsi.standardCompileBackendClass
        : Settings.apis.clsi.priorityCompileBackendClass,
    ownerAnalyticsId: owner.analyticsId,
  }

  return limits
}

async function wordCount(
  projectId,
  userId,
  file,
  clsiserverid,
  rootResourcePath
) {
  const limits =
    await CompileManager.promises.getProjectCompileLimits(projectId)
  return await ClsiManager.promises.wordCount(
    projectId,
    userId,
    file,
    limits,
    clsiserverid,
    { rootResourcePath }
  )
}

async function syncTeX(
  projectId,
  userId,
  { direction, compileFromClsiCache, validatedOptions, clsiServerId }
) {
  const project = await ProjectGetter.promises.getProject(projectId, {
    owner_ref: 1,
    imageName: 1,
    fromV1TemplateId: 1,
  })
  const limits = await _getProjectCompileLimits(project)
  const { imageName } = project
  return await ClsiManager.promises.syncTeX(projectId, userId, {
    direction,
    limits,
    imageName,
    compileFromClsiCache,
    validatedOptions,
    clsiServerId,
  })
}

function stopProjectCompiles(projectId) {
  for (const request of compileRequests.get(projectId.toString()) ?? []) {
    request.controller.abort()
  }
}

async function stopCompile(projectId, userId, compileId) {
  if (compileId) {
    const requestUserId = userId?.toString()
    for (const request of compileRequests.get(projectId.toString()) ?? []) {
      if (request.compileId === compileId && request.userId === requestUserId) {
        request.controller.abort()
        return true
      }
    }
    return false
  }

  const userKey = _compileQueueUserKey(projectId, userId)
  const cancelled = compileQueue.cancel(projectId.toString(), userKey)
  // The project may be open in two tabs: one compile waits while the other
  // one runs, or is paused, on the CLSI.
  if (
    cancelled &&
    compileQueue.getStatus(projectId.toString(), userKey).state === 'idle'
  ) {
    return
  }

  const limits =
    await CompileManager.promises.getProjectCompileLimits(projectId)

  const compileAsUser = Settings.disablePerUserCompiles ? undefined : userId
  return await ClsiManager.promises.stopCompile(
    projectId,
    compileAsUser,
    limits
  )
}

function getCompileQueueStatus(projectId, userId) {
  return compileQueue.getStatus(
    projectId.toString(),
    _compileQueueUserKey(projectId, userId)
  )
}

function promoteQueuedCompile(projectId, userId) {
  return compileQueue.promote(
    projectId.toString(),
    _compileQueueUserKey(projectId, userId)
  )
}

async function deleteAuxFiles(projectId, userId, clsiserverid) {
  const limits =
    await CompileManager.promises.getProjectCompileLimits(projectId)

  return await ClsiManager.promises.deleteAuxFiles(
    projectId,
    userId,
    limits,
    clsiserverid
  )
}

export default CompileManager = {
  getCapacitySummary: () => compileQueue.getSummary(),
  getCompileQueueStatus,
  promoteQueuedCompile,
  promises: {
    compile: instrumentedCompile,
    deleteAuxFiles,
    getProjectCompileLimits,
    stopCompile,
    wordCount,
    syncTeX,
    _getUserCompileLimits,
  },
  compile: callbackifyMultiResult(instrumentedCompile, [
    'status',
    'outputFiles',
    'clsiServerId',
    'limits',
    'validationProblems',
    'stats',
    'timings',
    'outputUrlPrefix',
    'buildId',
    'clsiCacheShard',
    'instanceType',
  ]),

  stopCompile: callbackify(stopCompile),
  stopProjectCompiles,

  deleteAuxFiles: callbackify(deleteAuxFiles),

  getProjectCompileLimits: callbackify(getProjectCompileLimits),

  COMPILE_DELAY: 1, // seconds
  async _checkIfRecentlyCompiled(projectId, userId) {
    const key = `compile:${projectId}:${userId}`
    const ok = await rclient.set(key, true, 'EX', this.COMPILE_DELAY, 'NX')
    return ok !== 'OK'
  },

  async _checkCompileGroupAutoCompileLimit(isAutoCompile, compileGroup) {
    if (!isAutoCompile) {
      return true
    }
    if (compileGroup === 'standard') {
      // apply extra limits to the standard compile group
      return await CompileManager._checkIfAutoCompileLimitHasBeenHit(
        isAutoCompile,
        compileGroup
      )
    } else {
      Metrics.inc(`auto-compile-${compileGroup}`)
      return true
    }
  }, // always allow priority group users to compile

  async _checkIfAutoCompileLimitHasBeenHit(isAutoCompile, compileGroup) {
    if (!isAutoCompile) {
      return true
    }
    Metrics.inc(`auto-compile-${compileGroup}`)
    const rateLimiter = getAutoCompileRateLimiter(compileGroup)
    try {
      await rateLimiter.consume('global', 1, { method: 'global' })
      return true
    } catch (e) {
      // Don't differentiate between errors and rate limits. Silently trigger
      // the rate limit if there's an error consuming the points.
      Metrics.inc(`auto-compile-${compileGroup}-limited`)
      return false
    }
  },

  wordCount: callbackify(wordCount),
  syncTeX: callbackify(syncTeX),
}

const autoCompileRateLimiters = new Map()
function getAutoCompileRateLimiter(compileGroup) {
  let rateLimiter = autoCompileRateLimiters.get(compileGroup)
  if (rateLimiter == null) {
    rateLimiter = new RateLimiter(`auto-compile:${compileGroup}`, {
      points: Settings.rateLimit.autoCompile[compileGroup] || 25,
      duration: 20,
    })
    autoCompileRateLimiters.set(compileGroup, rateLimiter)
  }
  return rateLimiter
}
