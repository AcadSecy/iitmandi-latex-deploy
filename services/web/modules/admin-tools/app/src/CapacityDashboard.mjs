import { performance } from 'node:perf_hooks'

const FIELDS = {
  editors: ['holding', 'waiting', 'limit', 'baseLimit', 'maxLimit'],
  compiles: ['slots', 'running', 'queued', 'paused'],
  storage: [
    'totalBytes',
    'usedBytes',
    'availableBytes',
    'reserveBytes',
    'headroomBytes',
    'quotaBaseMB',
    'quotaMaxMB',
  ],
}

export function createCapacitySources({
  editorPlaces,
  compileManager,
  storageSettings,
  statfs,
}) {
  return {
    editors: async () =>
      editorPlaces.enabled()
        ? { enabled: true, ...(await editorPlaces.stats()) }
        : {
            enabled: false,
            holding: null,
            waiting: null,
            limit: 0,
            baseLimit: 0,
            maxLimit: 0,
          },
    compiles: () => compileManager.getCapacitySummary(),
    storage: async () => {
      const reservePercent = storageSettings.diskReservePercent
      if (
        !Number.isFinite(reservePercent) ||
        reservePercent < 0 ||
        reservePercent > 100
      )
        throw new Error('Invalid reserve configuration')
      const stats = await statfs(storageSettings.diskPath)
      const totalBytes = stats.blocks * stats.bsize
      const availableBytes = stats.bavail * stats.bsize
      const reserveBytes = Math.ceil((totalBytes * reservePercent) / 100)
      return {
        totalBytes,
        usedBytes: (stats.blocks - stats.bfree) * stats.bsize,
        availableBytes,
        reserveBytes,
        headroomBytes: Math.max(0, availableBytes - reserveBytes),
        quotaBaseMB: Math.max(0, storageSettings.defaultMB),
        quotaMaxMB: Math.max(
          0,
          storageSettings.defaultMB,
          storageSettings.maxMB
        ),
      }
    },
  }
}

// Scalar allowlist is also a privacy boundary: source diagnostics, identifiers,
// credentials, filenames and request bodies cannot enter the response.
function safeData(name, value) {
  const data = {}
  for (const key of FIELDS[name]) {
    const number = value[key]
    if (number !== null && (!Number.isSafeInteger(number) || number < 0))
      throw new Error('Invalid measurement')
    data[key] = number
  }
  if (name !== 'storage') data.enabled = value.enabled !== false
  return data
}

export function createCapacityCollector({
  editors,
  compiles,
  storage,
  trends,
  clock = Date.now,
  cacheMs = 15000,
  timeoutMs = 1500,
  staleAfterMs = cacheMs * 2,
  onFailure = () => {},
}) {
  const sources = { editors, compiles, storage }
  const states = Object.fromEntries(
    Object.keys(sources).map(name => [
      name,
      {
        attemptedAt: -Infinity,
        sample: null,
        failure: null,
        pending: null,
        timedOut: null,
      },
    ])
  )
  async function read(name) {
    const state = states[name]
    if (!state.pending && clock() - state.attemptedAt >= cacheMs) {
      state.attemptedAt = clock()
      const started = performance.now()
      state.pending = Promise.resolve()
        .then(sources[name])
        .then(value => {
          state.sample = {
            data: safeData(name, value),
            measuredAt: clock(),
            durationMs: performance.now() - started,
          }
          state.failure = null
        })
        .catch(err => {
          state.failure = 'failed'
          onFailure(name, 'failed', err)
        })
        .finally(() => {
          state.pending = null
        })
    }
    const pending = state.pending
    if (pending) {
      let timer
      await Promise.race([
        pending,
        new Promise(resolve => {
          timer = setTimeout(() => {
            state.failure = 'timeout'
            // Report a hanging refresh once, not once per waiting request.
            if (state.timedOut !== pending) {
              state.timedOut = pending
              onFailure(name, 'timeout')
            }
            resolve()
          }, timeoutMs)
        }),
      ])
      clearTimeout(timer)
    }
    const sample = state.sample
    const ageMs = sample ? Math.max(0, clock() - sample.measuredAt) : null
    const status = !sample
      ? 'unavailable'
      : state.failure || ageMs > staleAfterMs
        ? 'stale'
        : 'fresh'
    // A fixed reason word (failed, timeout or expired) explains a reading that
    // is not fresh. The error itself goes only to onFailure (server logs).
    return {
      state: status,
      reason:
        status === 'fresh'
          ? null
          : (state.failure ?? (sample ? 'expired' : 'failed')),
      measuredAt: sample?.measuredAt ?? null,
      ageSeconds: ageMs === null ? null : Math.floor(ageMs / 1000),
      durationMs: sample?.durationMs ?? null,
      data: sample?.data ?? null,
    }
  }
  return {
    async snapshot(minutes = 15) {
      const started = performance.now()
      const [editors, compiles, storage] = await Promise.all(
        Object.keys(sources).map(read)
      )
      return {
        sampledAt: clock(),
        cacheSeconds: cacheMs / 1000,
        staleAfterSeconds: staleAfterMs / 1000,
        timeoutSeconds: timeoutMs / 1000,
        collectionMs: performance.now() - started,
        editors,
        compiles,
        storage,
        trends: trends(minutes),
      }
    },
  }
}

// Shared by the HTML and JSON endpoints; authorization is server-side even for
// a direct request that never visits the dashboard page.
export function createCapacityHandlers({
  getUserId,
  isAdmin,
  getSnapshot,
  viewPath,
  getInitialTheme = async () => 'system',
}) {
  async function read(req, res, page) {
    res.set('Cache-Control', 'private, no-store')
    const userId = getUserId(req)
    if (!userId) return res.status(401).json({ code: 'login_required' })
    if (!(await isAdmin(userId)))
      return res.status(403).json({ code: 'admin_required' })
    const requested = req.query?.window ?? '15'
    if (!['5', '15', '60'].includes(requested))
      return res.status(400).json({ code: 'invalid_window' })
    const snapshot = await getSnapshot(Number(requested))
    return page
      ? res.render(viewPath, {
          title: 'capacity_and_usage',
          snapshot,
          windowMinutes: Number(requested),
          initialTheme: await getInitialTheme(req, res),
        })
      : res.json(snapshot)
  }
  return {
    page: (req, res) => read(req, res, true),
    json: (req, res) => read(req, res, false),
  }
}
