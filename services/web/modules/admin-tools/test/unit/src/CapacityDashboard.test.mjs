import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createCapacityCollector,
  createCapacityHandlers,
  createCapacitySources,
} from '../../../app/src/CapacityDashboard.mjs'

describe('existing source reuse', () => {
  it('uses filesystem headroom rather than claiming logical account-quota usage', async () => {
    const statfs = vi
      .fn()
      .mockResolvedValue({ blocks: 1000, bsize: 1, bfree: 200, bavail: 150 })
    const sources = createCapacitySources({
      editorPlaces: { enabled: () => false },
      compileManager: { getCapacitySummary: () => ({}) },
      storageSettings: {
        diskPath: '/private/path',
        diskReservePercent: 10,
        defaultMB: 500,
        maxMB: 5000,
      },
      statfs,
    })
    expect(await sources.storage()).toEqual({
      totalBytes: 1000,
      usedBytes: 800,
      availableBytes: 150,
      reserveBytes: 100,
      headroomBytes: 50,
      quotaBaseMB: 500,
      quotaMaxMB: 5000,
    })
    expect(await sources.editors()).toMatchObject({
      enabled: false,
      holding: null,
      waiting: null,
    })
    expect(statfs).toHaveBeenCalledWith('/private/path')
  })
})

describe('capacity reading collector', () => {
  let now, sources, collector
  beforeEach(() => {
    now = 1000000
    sources = {
      editors: vi
        .fn()
        .mockResolvedValue({
          holding: 3,
          waiting: 2,
          limit: 50,
          baseLimit: 50,
          maxLimit: 200,
          user: 'private-user',
          filename: 'private.tex',
        }),
      compiles: vi
        .fn()
        .mockResolvedValue({
          enabled: true,
          slots: 8,
          running: 2,
          queued: 1,
          paused: 1,
          projectId: 'private-project',
        }),
      storage: vi
        .fn()
        .mockResolvedValue({
          totalBytes: 1000,
          usedBytes: 600,
          availableBytes: 350,
          reserveBytes: 100,
          headroomBytes: 250,
          quotaBaseMB: 500,
          quotaMaxMB: 5000,
          path: '/private/path',
        }),
      trends: vi
        .fn()
        .mockReturnValue({
          totals: { success: 1, failure: 1, timeout: 1, stopped: 0, other: 0 },
        }),
    }
    collector = createCapacityCollector({
      ...sources,
      clock: () => now,
      timeoutMs: 10,
    })
  })
  it('returns only aggregate scalars, timestamps and collection overhead', async () => {
    const snapshot = await collector.snapshot(15)
    expect(snapshot.editors).toMatchObject({
      state: 'fresh',
      measuredAt: now,
      data: { holding: 3, waiting: 2 },
    })
    expect(snapshot.compiles.data).toMatchObject({
      running: 2,
      queued: 1,
      paused: 1,
    })
    expect(snapshot.storage.data.headroomBytes).toEqual(250)
    expect(snapshot.collectionMs).toBeGreaterThanOrEqual(0)
    expect(JSON.stringify(snapshot)).not.toContain('private')
    expect(sources.trends).toHaveBeenCalledWith(15)
  })
  it('coalesces concurrent requests and caches source reads across window choices', async () => {
    await Promise.all([
      collector.snapshot(5),
      collector.snapshot(15),
      collector.snapshot(60),
    ])
    await collector.snapshot(5)
    expect(sources.editors).toHaveBeenCalledTimes(1)
    expect(sources.storage).toHaveBeenCalledTimes(1)
  })
  it('keeps a failed reading explicitly stale, with its original timestamp', async () => {
    await collector.snapshot()
    now += 16000
    sources.editors.mockRejectedValue(new Error('sensitive source diagnostics'))
    const snapshot = await collector.snapshot()
    expect(snapshot.editors.state).toEqual('stale')
    expect(snapshot.editors.measuredAt).toEqual(now - 16000)
    expect(snapshot.editors.data.holding).toEqual(3)
    expect(snapshot.compiles.state).toEqual('fresh')
    expect(JSON.stringify(snapshot)).not.toContain('sensitive')
  })
  it('marks a missing or malformed measurement unavailable, never a healthy zero', async () => {
    sources.editors.mockRejectedValue(new Error('offline'))
    sources.storage.mockResolvedValue({ totalBytes: NaN })
    const snapshot = await collector.snapshot()
    expect(snapshot.editors).toMatchObject({
      state: 'unavailable',
      measuredAt: null,
      data: null,
    })
    expect(snapshot.storage.state).toEqual('unavailable')
  })
  it('times out a hanging source without starting duplicate background reads', async () => {
    let resolve
    sources.editors.mockReturnValue(
      new Promise(done => {
        resolve = done
      })
    )
    const first = await collector.snapshot()
    expect(first.editors.state).toEqual('unavailable')
    now += 16000
    await collector.snapshot()
    expect(sources.editors).toHaveBeenCalledTimes(1)
    resolve({
      enabled: true,
      holding: 1,
      waiting: 0,
      limit: 50,
      baseLimit: 50,
      maxLimit: 200,
    })
    await new Promise(done => setImmediate(done))
    expect((await collector.snapshot()).editors.state).toEqual('fresh')
  })
})

describe('reading age and stale states', () => {
  const editorsReading = {
    enabled: true,
    holding: 3,
    waiting: 2,
    limit: 50,
    baseLimit: 50,
    maxLimit: 200,
  }
  let now, editors, onFailure, collector
  function create(options = {}) {
    return createCapacityCollector({
      editors,
      compiles: () => ({
        enabled: true,
        slots: 8,
        running: 0,
        queued: 0,
        paused: 0,
      }),
      storage: () => ({
        totalBytes: 1000,
        usedBytes: 600,
        availableBytes: 350,
        reserveBytes: 100,
        headroomBytes: 250,
        quotaBaseMB: 500,
        quotaMaxMB: 5000,
      }),
      trends: () => ({ totals: {} }),
      clock: () => now,
      timeoutMs: 10,
      onFailure,
      ...options,
    })
  }
  beforeEach(() => {
    now = 1000000
    editors = vi.fn().mockResolvedValue(editorsReading)
    onFailure = vi.fn()
    collector = create()
  })

  it('reports each reading age and the stale limit', async () => {
    const first = await collector.snapshot()
    expect(first).toMatchObject({
      cacheSeconds: 15,
      staleAfterSeconds: 30,
      timeoutSeconds: 0.01,
    })
    expect(first.editors).toMatchObject({
      state: 'fresh',
      reason: null,
      ageSeconds: 0,
    })
    now += 14999
    const cached = await collector.snapshot()
    expect(cached.editors).toMatchObject({
      state: 'fresh',
      reason: null,
      ageSeconds: 14,
      measuredAt: 1000000,
    })
    expect(editors).toHaveBeenCalledTimes(1)
  })

  it('shows a failed refresh as stale, with its growing age, and logs why', async () => {
    await collector.snapshot()
    const error = new Error('connection refused')
    editors.mockRejectedValue(error)
    now += 16000
    const stale = await collector.snapshot()
    expect(stale.editors).toMatchObject({
      state: 'stale',
      reason: 'failed',
      ageSeconds: 16,
      measuredAt: 1000000,
      data: { holding: 3 },
    })
    expect(stale.compiles).toMatchObject({ state: 'fresh', reason: null })
    expect(onFailure).toHaveBeenCalledWith('editors', 'failed', error)
    expect(JSON.stringify(stale)).not.toContain('connection refused')
    now += 120000
    const older = await collector.snapshot()
    expect(older.editors).toMatchObject({
      state: 'stale',
      reason: 'failed',
      ageSeconds: 136,
    })
  })

  it('shows a hanging refresh as stale and reports it once', async () => {
    await collector.snapshot()
    editors.mockReturnValue(new Promise(() => {}))
    now += 16000
    const [first, second] = await Promise.all([
      collector.snapshot(),
      collector.snapshot(),
    ])
    for (const snapshot of [first, second])
      expect(snapshot.editors).toMatchObject({
        state: 'stale',
        reason: 'timeout',
        ageSeconds: 16,
      })
    now += 1000
    expect((await collector.snapshot()).editors.reason).toEqual('timeout')
    expect(onFailure).toHaveBeenCalledTimes(1)
    expect(onFailure).toHaveBeenCalledWith('editors', 'timeout')
  })

  it('returns to fresh when the source answers again', async () => {
    await collector.snapshot()
    editors.mockRejectedValueOnce(new Error('offline'))
    now += 16000
    expect((await collector.snapshot()).editors.state).toEqual('stale')
    now += 16000
    expect((await collector.snapshot()).editors).toMatchObject({
      state: 'fresh',
      reason: null,
      ageSeconds: 0,
      measuredAt: now,
    })
  })

  it('gives the reason for an unavailable source without inventing an age', async () => {
    editors.mockRejectedValue(new Error('offline'))
    expect((await collector.snapshot()).editors).toMatchObject({
      state: 'unavailable',
      reason: 'failed',
      ageSeconds: null,
      data: null,
    })
    editors.mockReturnValue(new Promise(() => {}))
    const hanging = create()
    expect((await hanging.snapshot()).editors).toMatchObject({
      state: 'unavailable',
      reason: 'timeout',
      ageSeconds: null,
    })
  })

  it('marks a cached reading older than the stale limit as expired', async () => {
    collector = create({ staleAfterMs: 10000 })
    await collector.snapshot()
    now += 12000
    expect((await collector.snapshot()).editors).toMatchObject({
      state: 'stale',
      reason: 'expired',
      ageSeconds: 12,
    })
    expect(editors).toHaveBeenCalledTimes(1)
  })
})

describe('capacity HTML and JSON authorization', () => {
  let handlers, req, res, isAdmin, getSnapshot, getInitialTheme
  beforeEach(() => {
    isAdmin = vi.fn().mockResolvedValue(false)
    getSnapshot = vi.fn().mockResolvedValue({ aggregate: 'fixture' })
    getInitialTheme = vi.fn().mockResolvedValue('dark')
    handlers = createCapacityHandlers({
      getUserId: req => req.userId,
      isAdmin,
      getSnapshot,
      viewPath: 'capacity',
      getInitialTheme,
    })
    req = { userId: 'normal-user', query: {} }
    res = {
      set: vi.fn(),
      status: vi.fn().mockReturnThis(),
      json: vi.fn(),
      render: vi.fn(),
    }
  })
  it.each(['page', 'json'])(
    'denies a normal account directly at %s',
    async method => {
      await handlers[method](req, res)
      expect(res.status).toHaveBeenCalledWith(403)
      expect(getSnapshot).not.toHaveBeenCalled()
      expect(res.render).not.toHaveBeenCalled()
    }
  )
  it('denies logged-out requests before collecting any data', async () => {
    req.userId = null
    await handlers.json(req, res)
    expect(res.status).toHaveBeenCalledWith(401)
    expect(isAdmin).not.toHaveBeenCalled()
    expect(getSnapshot).not.toHaveBeenCalled()
  })
  it('checks the current server-side role and applies a valid window', async () => {
    isAdmin.mockResolvedValue(true)
    req.query.window = '60'
    await handlers.json(req, res)
    expect(isAdmin).toHaveBeenCalledWith('normal-user')
    expect(getSnapshot).toHaveBeenCalledWith(60)
    expect(res.set).toHaveBeenCalledWith('Cache-Control', 'private, no-store')
    expect(res.json).toHaveBeenCalledWith({ aggregate: 'fixture' })
  })
  it('passes the account theme into the rendered dashboard view', async () => {
    isAdmin.mockResolvedValue(true)
    await handlers.page(req, res)
    expect(getInitialTheme).toHaveBeenCalledWith(req, res)
    expect(res.render).toHaveBeenCalledWith('capacity', {
      title: 'capacity_and_usage',
      snapshot: { aggregate: 'fixture' },
      windowMinutes: 15,
      initialTheme: 'dark',
    })
  })
  it.each(['0', '10000', ['5', '60'], 'bad'])(
    'rejects invalid aggregation input %s',
    async window => {
      isAdmin.mockResolvedValue(true)
      req.query.window = window
      await handlers.page(req, res)
      expect(res.status).toHaveBeenCalledWith(400)
      expect(getSnapshot).not.toHaveBeenCalled()
    }
  )
})
