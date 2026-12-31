import { afterEach, describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import fs from 'node:fs/promises'
import os from 'node:os'
import Path from 'node:path'

const PROJECT_A = '0123456789abcdef01234567'
const PROJECT_B = 'fedcba9876543210fedcba98'

function makeFakeDocker() {
  const containers = new Map() // id -> record
  const byName = new Map() // name -> id
  const calls = []
  let seq = 0

  const notFound = msg =>
    Object.assign(new Error(msg || 'no such container'), { statusCode: 404 })

  const resolve = idOrName =>
    containers.get(idOrName) ?? containers.get(byName.get(idOrName))

  const handle = idOrName => {
    const api = {
      id: idOrName,
      inspect(cb) {
        const c = resolve(idOrName)
        calls.push({ op: 'inspect', target: idOrName, ok: Boolean(c) })
        if (!c) return cb(notFound())
        cb(null, {
          Id: c.id,
          Name: `/${c.name}`,
          State: {
            Running: c.running,
            Paused: c.paused,
            Status: c.running ? 'running' : 'exited',
            OOMKilled: c.oomKilled,
          },
          Config: {
            Image: c.options.Image,
            Env: c.options.Env,
            Labels: c.options.Labels,
          },
          Mounts: (c.options.HostConfig?.Binds ?? []).map(bind => {
            const [Source, Destination, mode] = bind.split(':')
            return { Type: 'bind', Source, Destination, RW: mode !== 'ro' }
          }),
        })
      },
      start(cb) {
        const c = resolve(idOrName)
        calls.push({ op: 'start', target: c?.name ?? idOrName })
        if (!c) return cb(notFound())
        if (c.running)
          return cb(Object.assign(new Error(), { statusCode: 304 }))
        c.running = true
        cb()
      },
      rename(opts, cb) {
        const c = resolve(idOrName)
        calls.push({
          op: 'rename',
          target: c?.name ?? idOrName,
          name: opts.name,
        })
        if (!c) return cb(notFound())
        if (api.onRename) {
          const err = api.onRename(c, opts)
          if (err) return cb(err)
        }
        if (byName.has(opts.name)) {
          return cb(Object.assign(new Error('conflict'), { statusCode: 409 }))
        }
        byName.delete(c.name)
        c.name = opts.name
        byName.set(c.name, c.id)
        cb()
      },
      exec(opts, cb) {
        const c = resolve(idOrName)
        calls.push({ op: 'exec', target: c?.name ?? idOrName, opts })
        if (!c) return cb(notFound())
        if (!c.running) {
          return cb(
            Object.assign(new Error(`container ${c.id} is not running`), {
              statusCode: 409,
            })
          )
        }
        const stream = new EventEmitter()
        const execObj = {
          start(_startOpts, startCb) {
            startCb(null, stream)
            setTimeout(() => {
              if (c.onExec) {
                const res = c.onExec(opts)
                c.lastExit = res?.exitCode ?? 0
              } else {
                c.lastExit = 0
              }
              stream.emit('end')
            }, 5)
          },
          inspect: inspectCb =>
            inspectCb(null, { Running: false, ExitCode: c.lastExit ?? 0 }),
        }
        cb(null, execObj)
      },
      kill(cb) {
        const c = resolve(idOrName)
        calls.push({ op: 'kill', target: c?.name ?? idOrName })
        if (!c) return cb(notFound())
        c.running = false
        cb()
      },
      unpause(cb) {
        const c = resolve(idOrName)
        if (!c) return cb(notFound())
        c.paused = false
        cb()
      },
      wait(cb) {
        cb(null, { StatusCode: 137 })
      },
      remove(_opts, cb) {
        const c = resolve(idOrName)
        calls.push({ op: 'remove', target: c?.name ?? idOrName })
        if (!c) return cb(notFound())
        byName.delete(c.name)
        containers.delete(c.id)
        cb()
      },
      modem: { demuxStream() {} },
    }
    return api
  }

  class FakeDocker {
    getContainer(idOrName) {
      return hooks.wrapHandle
        ? hooks.wrapHandle(handle(idOrName), idOrName)
        : handle(idOrName)
    }
    createContainer(options, cb) {
      calls.push({ op: 'createContainer', name: options.name, options })
      if (hooks.onCreate) {
        const err = hooks.onCreate(options)
        if (err) return cb(err)
      }
      const id = `cid-${++seq}`
      const rec = {
        id,
        name: options.name,
        options: structuredClone(options),
        running: false,
        paused: false,
        oomKilled: false,
        created: Math.floor(Date.now() / 1000),
      }
      containers.set(id, rec)
      byName.set(rec.name, id)
      cb(null, handle(id))
    }
    listContainers(opts, cb) {
      calls.push({ op: 'listContainers', opts })
      const filters = opts?.filters ?? {}
      const list = [...containers.values()]
        .filter(c => {
          if (!opts?.all && !filters.status && !c.running) return false
          if (filters.status) {
            const st = c.paused ? 'paused' : c.running ? 'running' : 'exited'
            if (!filters.status.includes(st)) return false
          }
          if (filters.label) {
            for (const pair of filters.label) {
              const eq = pair.indexOf('=')
              const k = eq === -1 ? pair : pair.slice(0, eq)
              const v = eq === -1 ? undefined : pair.slice(eq + 1)
              if (!(k in (c.options.Labels ?? {}))) return false
              if (v !== undefined && c.options.Labels[k] !== v) return false
            }
          }
          return true
        })
        .map(c => ({
          Id: c.id,
          Names: [`/${c.name}`],
          State: c.paused ? 'paused' : c.running ? 'running' : 'exited',
          Labels: c.options.Labels,
          Created: c.created,
        }))
      cb(null, list)
    }
  }

  const hooks = { onCreate: null, wrapHandle: null }
  return { FakeDocker, containers, byName, calls, hooks }
}

async function setupHarness({ readyContainers = 2, warmContainers = 10 } = {}) {
  vi.spyOn(os, 'freemem').mockReturnValue(20 * 1024 ** 3)
  vi.resetModules()
  const root = await fs.mkdtemp(Path.join(os.tmpdir(), 'ready-test-'))
  const compilesDir = Path.join(root, 'compiles')
  const outputDir = Path.join(root, 'output')
  await fs.mkdir(compilesDir, { recursive: true })
  await fs.mkdir(outputDir, { recursive: true })

  const Settings = {
    preciousFilePattern: '',
    apis: {
      clsiCache: {
        enabled: false,
        shards: [],
        reshardFrom: new Date(0),
        reshardUntil: new Date(0),
      },
    },
    clsi: {
      docker: {
        image: 'tex:2026.1',
        user: 'www-data',
        env: { HOME: '/tmp', CLSI: 1 },
        warmContainers,
        warmContainerIdleTime: 15 * 60 * 1000,
        readyContainers,
        compileGroupConfig: {
          standard: {
            Memory: 2048,
            'HostConfig.Memory': 2048,
            'HostConfig.PidsLimit': 256,
          },
          big: {
            Memory: 4096,
            'HostConfig.Memory': 4096,
          },
        },
      },
    },
    defaultFeatures: { compileTimeout: 120 },
    texliveMaxPrintLine: '10000',
    path: {
      compilesDir,
      outputDir,
      sandboxedCompilesHostDirCompiles: '/host/compiles',
      sandboxedCompilesHostDirOutput: '/host/output',
    },
  }
  const fake = makeFakeDocker()

  const metricsMock = {
    default: {
      Timer: class {
        done() {}
      },
      gauge() {},
      inc() {},
    },
    prom: {
      Counter: class {
        inc() {}
      },
      Histogram: class {
        observe() {}
      },
      Gauge: class {
        set() {}
      },
    },
  }
  vi.doMock('@overleaf/settings', () => ({ default: Settings }))
  vi.doMock('dockerode', () => ({ default: fake.FakeDocker }))
  vi.doMock('@overleaf/metrics', () => metricsMock)
  vi.doMock('../../../app/js/LastProjectAccess', () => ({
    LAST_ACCESS: new Map(),
    getLastProjectAccessTime: () => 0,
  }))
  vi.doMock('../../../app/js/LockManager', () => ({
    default: { runWithLock: (_k, fn, cb) => fn(cb) },
  }))

  const WarmContainers = await import('../../../app/js/WarmContainers.js')
  const ReadyContainers = await import('../../../app/js/ReadyContainers.js')
  const DockerRunner = (await import('../../../app/js/DockerRunner.mjs'))
    .default

  const makeProjectDir = async (
    name,
    files = { 'main.tex': '\\end' },
    mode
  ) => {
    const dir = Path.join(compilesDir, name)
    await fs.mkdir(dir, { recursive: true })
    for (const [k, v] of Object.entries(files)) {
      await fs.writeFile(Path.join(dir, k), v)
    }
    if (mode != null) await fs.chmod(dir, mode)
    return dir
  }

  const runCompile = (
    projectId,
    {
      compileName = `${projectId}-u1`,
      image = 'tex:2026.1',
      timeout = 120_000,
      env = { OVERLEAF_PROJECT_ID: projectId, max_print_line: '10000' },
      group = 'standard',
    } = {}
  ) => {
    let containerName
    const promise = new Promise(resolve => {
      containerName = DockerRunner.run(
        projectId,
        ['latexmk', 'main.tex'],
        Path.join(compilesDir, compileName),
        image,
        timeout,
        env,
        group,
        null,
        (error, output) => resolve({ error, ...output })
      )
    })
    return {
      get name() {
        return containerName
      },
      promise,
    }
  }

  const cleanup = async () => {
    DockerRunner.stopContainerMonitor()
    vi.restoreAllMocks()
    vi.doUnmock('@overleaf/settings')
    vi.doUnmock('dockerode')
    await fs.rm(root, { recursive: true, force: true })
  }

  return {
    root,
    compilesDir,
    outputDir,
    Settings,
    fake,
    WarmContainers,
    ReadyContainers,
    DockerRunner,
    makeProjectDir,
    runCompile,
    cleanup,
  }
}

describe('ReadyContainers', () => {
  let h

  afterEach(async () => {
    await h?.cleanup()
    h = null
  })

  it('keeps exact same Docker calls when COMPILE_READY_CONTAINERS is 0', async () => {
    h = await setupHarness({ readyContainers: 0 })
    await h.makeProjectDir(`${PROJECT_A}-u1`)
    expect(await h.DockerRunner.fillReadyContainer()).toBe(false)
    const run = h.runCompile(PROJECT_A)
    const res = await run.promise
    expect(res.error).toBeNull()
    expect(h.fake.calls.map(c => c.op)).toEqual([
      'inspect',
      'createContainer',
      'start',
      'exec',
      'inspect',
    ])
    const execOpts = h.fake.calls.find(c => c.op === 'exec').opts
    expect(execOpts).not.toHaveProperty('Env')
    await h.DockerRunner.stopIdleContainers()
    expect(
      h.fake.calls
        .filter(c => c.op === 'listContainers')
        .every(c =>
          c.opts.filters.label[0].startsWith(`${h.WarmContainers.LABEL}=`)
        )
    ).toBe(true)
  })

  it('builds ready containers with standard options and its own label', async () => {
    h = await setupHarness({ readyContainers: 2 })
    expect(await h.DockerRunner.fillReadyContainer()).toBe(true)
    const [rec] = h.fake.containers.values()
    expect(h.ReadyContainers.isReadyName(rec.name)).toBe(true)
    expect(rec.running).toBe(true)
    expect(rec.options.Cmd).toEqual(h.WarmContainers.KEEPER)
    expect(rec.options.Labels[h.ReadyContainers.LABEL]).toBe('/host/compiles')
    expect(rec.options.Labels[h.WarmContainers.LABEL]).toBeUndefined()
    expect(rec.options.Labels[h.ReadyContainers.FINGERPRINT_LABEL]).toMatch(
      /^[0-9a-f]{32}-[0-9a-f]{32}$/
    )
    expect(rec.options.Env).toContain('max_print_line=10000')
    expect(
      rec.options.Env.some(e => e.startsWith('OVERLEAF_PROJECT_ID='))
    ).toBe(false)
    expect(rec.options.HostConfig.Ulimits[0]).toMatchObject({
      Name: 'cpu',
      Soft: 135,
      Hard: 140,
    })
    expect(await fs.readdir(Path.join(h.compilesDir, rec.name))).toEqual([])
    expect(await fs.readdir(Path.join(h.outputDir, rec.name))).toEqual([])
    expect(await h.DockerRunner.fillReadyContainer()).toBe(true)
    expect(await h.DockerRunner.fillReadyContainer()).toBe(false)
  })

  it('adopts a ready container, swaps folders, preserves mode, passes project env, and reuses it', async () => {
    h = await setupHarness({ readyContainers: 1 })
    await h.DockerRunner.fillReadyContainer()
    const [readyRec] = h.fake.containers.values()
    const readyCompileIno = (
      await fs.stat(Path.join(h.compilesDir, readyRec.name))
    ).ino
    const readyOutputIno = (
      await fs.stat(Path.join(h.outputDir, readyRec.name))
    ).ino

    const pDir = await h.makeProjectDir(
      `${PROJECT_A}-u1`,
      { 'main.tex': 'hello', '.hidden': 'dot' },
      0o777
    )
    const oDir = Path.join(h.outputDir, `${PROJECT_A}-u1`)
    await fs.mkdir(Path.join(oDir, 'generated-files', 'b1'), {
      recursive: true,
    })
    await fs.writeFile(
      Path.join(oDir, 'generated-files', 'b1', 'output.pdf'),
      'pdf'
    )

    h.fake.calls.length = 0
    const first = h.runCompile(PROJECT_A)
    expect((await first.promise).error).toBeNull()

    expect(h.fake.calls.map(c => c.op)).toEqual([
      'inspect',
      'inspect',
      'rename',
      'exec',
      'inspect',
    ])
    expect(readyRec.name).toBe(first.name)
    expect(h.fake.calls.find(c => c.op === 'exec').opts.Env).toEqual([
      `OVERLEAF_PROJECT_ID=${PROJECT_A}`,
    ])
    // Folder inode is the ready folder's inode, with files and mode preserved.
    const stat = await fs.stat(pDir)
    expect(stat.ino).toBe(readyCompileIno)
    expect(stat.mode & 0o777).toBe(0o777)
    expect(await fs.readFile(Path.join(pDir, 'main.tex'), 'utf8')).toBe('hello')
    expect(await fs.readFile(Path.join(pDir, '.hidden'), 'utf8')).toBe('dot')
    expect((await fs.stat(oDir)).ino).toBe(readyOutputIno)
    expect(
      await fs.readFile(
        Path.join(oDir, 'generated-files', 'b1', 'output.pdf'),
        'utf8'
      )
    ).toBe('pdf')
    expect(await h.WarmContainers.hasCurrentFolders(first.name)).toBe(true)

    // Recompile from scratch changes folder inode -> hasCurrentFolders becomes false.
    await fs.rm(pDir, { recursive: true })
    await fs.mkdir(pDir)
    expect(await h.WarmContainers.hasCurrentFolders(first.name)).toBe(false)

    // Docker would start the container with the folders' old names, so there is
    // a new one.
    await h.makeProjectDir(`${PROJECT_A}-u1`, { 'main.tex': 'v2' })
    h.fake.calls.length = 0
    const second = h.runCompile(PROJECT_A)
    expect((await second.promise).error).toBeNull()
    expect(second.name).toBe(first.name)
    expect(h.fake.calls.map(c => c.op)).toEqual([
      'inspect',
      'remove',
      'createContainer',
      'start',
      'exec',
      'inspect',
    ])

    // Third compile reuses the running container without restarting it.
    h.fake.calls.length = 0
    const third = h.runCompile(PROJECT_A)
    expect((await third.promise).error).toBeNull()
    expect(h.fake.calls.map(c => c.op)).toEqual(['inspect', 'exec', 'inspect'])
  })

  it('uses a ready container for later compiles while it is up', async () => {
    h = await setupHarness({ readyContainers: 1 })
    await h.DockerRunner.fillReadyContainer()
    await h.makeProjectDir(`${PROJECT_A}-u1`, { 'main.tex': 'hello' })
    expect((await h.runCompile(PROJECT_A).promise).error).toBeNull()
    h.fake.calls.length = 0
    expect((await h.runCompile(PROJECT_A).promise).error).toBeNull()
    expect(h.fake.calls.map(c => c.op)).toEqual(['inspect', 'exec', 'inspect'])
    expect(h.fake.calls.find(c => c.op === 'exec').opts.Env).toEqual([
      `OVERLEAF_PROJECT_ID=${PROJECT_A}`,
    ])

    // it was ended because nobody used it
    ;[...h.fake.containers.values()][0].running = false
    h.fake.calls.length = 0
    expect((await h.runCompile(PROJECT_A).promise).error).toBeNull()
    expect(h.fake.calls.map(c => c.op).slice(0, 4)).toEqual([
      'inspect',
      'remove',
      'createContainer',
      'start',
    ])
  })

  it('gives two concurrent projects two different ready containers', async () => {
    h = await setupHarness({ readyContainers: 2 })
    await h.DockerRunner.fillReadyContainer()
    await h.DockerRunner.fillReadyContainer()
    const readyIds = [...h.fake.containers.keys()]
    await h.makeProjectDir(`${PROJECT_A}-u1`, { 'main.tex': 'A' })
    await h.makeProjectDir(`${PROJECT_B}-u2`, { 'main.tex': 'B' })

    const [a, b] = await Promise.all([
      h.runCompile(PROJECT_A, { compileName: `${PROJECT_A}-u1` }).promise,
      h.runCompile(PROJECT_B, { compileName: `${PROJECT_B}-u2` }).promise,
    ])
    expect(a.error).toBeNull()
    expect(b.error).toBeNull()
    expect(h.fake.containers.size).toBe(2)
    expect([...h.fake.containers.keys()].sort()).toEqual(readyIds.sort())
    expect(h.fake.calls.filter(c => c.op === 'createContainer')).toHaveLength(2)
    expect(h.fake.calls.filter(c => c.op === 'rename')).toHaveLength(2)
    expect(
      await fs.readFile(
        Path.join(h.compilesDir, `${PROJECT_A}-u1`, 'main.tex'),
        'utf8'
      )
    ).toBe('A')
    expect(
      await fs.readFile(
        Path.join(h.compilesDir, `${PROJECT_B}-u2`, 'main.tex'),
        'utf8'
      )
    ).toBe('B')
  })

  it.each([
    ['image', { image: 'tex:2025.1' }],
    ['timeout', { timeout: 300_000 }],
    ['group', { group: 'big' }],
  ])(
    'falls back to normal creation when %s differs',
    async (_label, overrides) => {
      h = await setupHarness({ readyContainers: 1 })
      await h.DockerRunner.fillReadyContainer()
      await h.makeProjectDir(`${PROJECT_A}-u1`)
      h.fake.calls.length = 0
      const res = await h.runCompile(PROJECT_A, overrides).promise
      expect(res.error).toBeNull()
      expect(h.fake.calls.map(c => c.op)).toEqual([
        'inspect',
        'createContainer',
        'start',
        'exec',
        'inspect',
      ])
      expect(h.fake.containers.size).toBe(2)
    }
  )

  it('gives the settings of one compile, as for chktex, with the command', async () => {
    h = await setupHarness({ readyContainers: 1 })
    await h.DockerRunner.fillReadyContainer()
    await h.makeProjectDir(`${PROJECT_A}-u1`)
    h.fake.calls.length = 0
    const res = await h.runCompile(PROJECT_A, {
      env: {
        OVERLEAF_PROJECT_ID: PROJECT_A,
        max_print_line: '10000',
        CHKTEX_OPTIONS: '-nall -e9',
      },
    }).promise
    expect(res.error).toBeNull()
    expect(h.fake.calls.map(c => c.op)).not.toContain('createContainer')
    expect(h.fake.calls.find(c => c.op === 'exec').opts.Env).toEqual([
      `OVERLEAF_PROJECT_ID=${PROJECT_A}`,
      'CHKTEX_OPTIONS=-nall -e9',
    ])
  })

  it('keeps project files and falls back when rename fails during adoption', async () => {
    h = await setupHarness({ readyContainers: 1 })
    await h.DockerRunner.fillReadyContainer()
    const [readyRec] = h.fake.containers.values()
    const pDir = await h.makeProjectDir(`${PROJECT_A}-u1`, {
      'main.tex': 'keep-me',
    })
    h.fake.hooks.wrapHandle = api => {
      api.onRename = () =>
        Object.assign(new Error('rename boom'), { statusCode: 500 })
      return api
    }
    const res = await h.runCompile(PROJECT_A).promise
    expect(res.error).toBeNull()
    expect(await fs.readFile(Path.join(pDir, 'main.tex'), 'utf8')).toBe(
      'keep-me'
    )
    expect(h.fake.containers.has(readyRec.id)).toBe(false)
    expect(
      h.fake.calls.some(
        c => c.op === 'createContainer' && c.name.startsWith('project-')
      )
    ).toBe(true)
  })

  it('cancels cleanly when Stop arrives while adopting a ready container', async () => {
    h = await setupHarness({ readyContainers: 1 })
    await h.DockerRunner.fillReadyContainer()
    const pDir = await h.makeProjectDir(`${PROJECT_A}-u1`, {
      'main.tex': 'keep',
    })
    let run
    h.fake.hooks.wrapHandle = api => {
      const origRename = api.rename.bind(api)
      api.rename = (opts, cb) => {
        h.DockerRunner.kill(run.name, () => {})
        origRename(opts, cb)
      }
      return api
    }
    run = h.runCompile(PROJECT_A)
    const res = await run.promise
    expect(res.error).toMatchObject({ terminated: true, stoppedCleanly: true })
    expect(h.fake.calls.some(c => c.op === 'exec')).toBe(false)
    expect(await fs.readFile(Path.join(pDir, 'main.tex'), 'utf8')).toBe('keep')
  })

  it('drops ready containers before peoples containers when at the limit or low memory', async () => {
    h = await setupHarness({ readyContainers: 2, warmContainers: 3 })
    await h.DockerRunner.fillReadyContainer()
    await h.DockerRunner.fillReadyContainer()
    await h.makeProjectDir(`${PROJECT_A}-u1`)
    await h.makeProjectDir(`${PROJECT_B}-u2`)
    await h.runCompile(PROJECT_A, { compileName: `${PROJECT_A}-u1` }).promise
    await h.runCompile(PROJECT_B, { compileName: `${PROJECT_B}-u2` }).promise
    // Refill isn't possible (2 warm + 0 ready < 3 -> 1 more ready allowed).
    expect(await h.DockerRunner.fillReadyContainer()).toBe(true)
    expect(await h.DockerRunner.fillReadyContainer()).toBe(false)
    // Add a 3rd project container with a non-matching image so 3 warm + 1 ready = 4 > 3.
    await h.makeProjectDir(`${PROJECT_A}-u3`)
    await h.runCompile(PROJECT_A, {
      compileName: `${PROJECT_A}-u3`,
      image: 'tex:2025.1',
    }).promise
    expect(h.fake.containers.size).toBe(4)

    await h.DockerRunner.stopIdleContainers()
    const remaining = [...h.fake.containers.values()]
    expect(
      remaining.filter(c => h.ReadyContainers.isReadyName(c.name))
    ).toHaveLength(0)
    expect(
      remaining.filter(c => c.running && c.name.startsWith('project-'))
    ).toHaveLength(3)

    // When memory is low, ready containers are removed while warm ones stay.
    h.Settings.clsi.docker.warmContainers = 10
    await h.DockerRunner.fillReadyContainer()
    expect(
      [...h.fake.containers.values()].filter(c =>
        h.ReadyContainers.isReadyName(c.name)
      )
    ).toHaveLength(1)
    vi.spyOn(os, 'freemem').mockReturnValue(1024 ** 3)
    await h.DockerRunner.stopIdleContainers()
    expect(
      [...h.fake.containers.values()].filter(c =>
        h.ReadyContainers.isReadyName(c.name)
      )
    ).toHaveLength(0)
    expect(
      [...h.fake.containers.values()].filter(
        c => c.running && c.name.startsWith('project-')
      )
    ).toHaveLength(3)
  })

  it('does not remove a container that a compile takes during the sweep', async () => {
    h = await setupHarness({ readyContainers: 3 })
    for (let i = 0; i < 3; i++) await h.DockerRunner.fillReadyContainer()
    const [first, second] = h.fake.containers.values()
    const rows = [...h.fake.containers.values()].map(c => ({
      Id: c.id,
      Names: [`/${c.name}`],
      State: 'running',
    }))
    const removed = []
    let took
    await h.ReadyContainers.reconcile(
      { getContainer: id => ({ id }) },
      0,
      1, // two are too many
      async (object, method) => {
        if (method === 'listContainers') return rows
        removed.push(object.id)
        took ??= h.ReadyContainers.take(first.options)
      }
    )
    expect(removed).toEqual([first.id])
    expect(took.id).toBe(second.id)
  })

  it('makes a new one for a ready container that has ended', async () => {
    h = await setupHarness({ readyContainers: 1 })
    await h.DockerRunner.fillReadyContainer()
    const [dead] = h.fake.containers.values()
    dead.running = false
    await new Promise(resolve => setTimeout(resolve, 5))
    await h.DockerRunner.stopIdleContainers()
    expect(h.fake.containers.has(dead.id)).toBe(false)
    expect(await h.DockerRunner.fillReadyContainer()).toBe(true)
  })

  it('does not go on with a project folder that was deleted meanwhile', async () => {
    h = await setupHarness({ readyContainers: 1 })
    await h.DockerRunner.fillReadyContainer()
    const [ready] = h.fake.containers.values()
    const pDir = await h.makeProjectDir(`${PROJECT_A}-u1`)
    h.fake.hooks.wrapHandle = api => {
      const rename = api.rename.bind(api)
      api.rename = (options, callback) =>
        fs
          .rm(pDir, { recursive: true })
          .then(() => fs.mkdir(pDir))
          .then(() => rename(options, callback))
      return api
    }
    expect((await h.runCompile(PROJECT_A).promise).error).toBeNull()
    expect(h.fake.containers.has(ready.id)).toBe(false)
    expect(h.fake.calls.filter(c => c.op === 'createContainer')).toHaveLength(2)
  })

  it('recovers valid ready containers after restart and removes stale ones and orphan dirs', async () => {
    h = await setupHarness({ readyContainers: 4 })
    await h.DockerRunner.fillReadyContainer() // valid
    await h.DockerRunner.fillReadyContainer() // dirty dir -> remove
    await h.DockerRunner.fillReadyContainer() // wrong fp -> remove
    await h.DockerRunner.fillReadyContainer() // another environment -> remove
    const [good, dirty, badFp, badEnv] = [...h.fake.containers.values()]
    const label = h.ReadyContainers.FINGERPRINT_LABEL
    badEnv.options.Labels[label] = good.options.Labels[label].replace(
      /-.*/,
      '-0'
    )
    await fs.writeFile(Path.join(h.compilesDir, dirty.name, 'leftover'), 'x')
    badFp.options.Labels[h.ReadyContainers.FINGERPRINT_LABEL] = 'deadbeef'
    const orphanC = Path.join(h.compilesDir, 'ready-0000000000000001')
    const orphanO = Path.join(h.outputDir, 'ready-0000000000000002')
    await fs.mkdir(orphanC)
    await fs.mkdir(orphanO)

    // Simulate a restart by resetting modules with the same fake Docker and dirs.
    vi.resetModules()
    vi.doMock('@overleaf/settings', () => ({ default: h.Settings }))
    vi.doMock('dockerode', () => ({ default: h.fake.FakeDocker }))
    vi.doMock('@overleaf/metrics', () => ({
      default: {
        Timer: class {
          done() {}
        },
      },
    }))
    vi.doMock('../../../app/js/LastProjectAccess', () => ({
      LAST_ACCESS: new Map(),
      getLastProjectAccessTime: () => 0,
    }))
    vi.doMock('../../../app/js/LockManager', () => ({
      default: { runWithLock: (_k, fn, cb) => fn(cb) },
    }))
    const DockerRunner2 = (await import('../../../app/js/DockerRunner.mjs'))
      .default
    await DockerRunner2.recoverReadyContainers()
    DockerRunner2.stopContainerMonitor()

    expect([...h.fake.containers.keys()]).toEqual([good.id])
    expect(await fs.stat(orphanC).catch(e => e.code)).toBe('ENOENT')
    expect(await fs.stat(orphanO).catch(e => e.code)).toBe('ENOENT')
    expect(
      await fs.stat(Path.join(h.compilesDir, dirty.name)).catch(e => e.code)
    ).toBe('ENOENT')
    expect(
      await fs.stat(Path.join(h.compilesDir, badFp.name)).catch(e => e.code)
    ).toBe('ENOENT')

    // Recovered container is adopted by the next compile.
    await h.makeProjectDir(`${PROJECT_A}-u1`)
    h.fake.calls.length = 0
    await new Promise(resolve =>
      DockerRunner2.run(
        PROJECT_A,
        ['latexmk', 'main.tex'],
        Path.join(h.compilesDir, `${PROJECT_A}-u1`),
        'tex:2026.1',
        120_000,
        { OVERLEAF_PROJECT_ID: PROJECT_A, max_print_line: '10000' },
        'standard',
        null,
        resolve
      )
    )
    expect(h.fake.calls.filter(c => c.op === 'createContainer')).toHaveLength(0)
    expect(h.fake.calls.filter(c => c.op === 'rename')).toHaveLength(1)

    // After another restart with COMPILE_READY_CONTAINERS=0, the adopted container
    // is still tracked by stopIdleContainers and gets OVERLEAF_PROJECT_ID on exec.
    h.Settings.clsi.docker.readyContainers = 0
    vi.resetModules()
    vi.doMock('@overleaf/settings', () => ({ default: h.Settings }))
    vi.doMock('dockerode', () => ({ default: h.fake.FakeDocker }))
    vi.doMock('@overleaf/metrics', () => ({
      default: {
        Timer: class {
          done() {}
        },
      },
    }))
    vi.doMock('../../../app/js/LastProjectAccess', () => ({
      LAST_ACCESS: new Map(),
      getLastProjectAccessTime: () => 0,
    }))
    vi.doMock('../../../app/js/LockManager', () => ({
      default: { runWithLock: (_k, fn, cb) => fn(cb) },
    }))
    const Warm3 = await import('../../../app/js/WarmContainers.js')
    const DockerRunner3 = (await import('../../../app/js/DockerRunner.mjs'))
      .default
    await DockerRunner3.recoverReadyContainers()
    h.fake.calls.length = 0
    await new Promise(resolve =>
      DockerRunner3.run(
        PROJECT_A,
        ['latexmk', 'main.tex'],
        Path.join(h.compilesDir, `${PROJECT_A}-u1`),
        'tex:2026.1',
        120_000,
        { OVERLEAF_PROJECT_ID: PROJECT_A, max_print_line: '10000' },
        'standard',
        null,
        resolve
      )
    )
    // switched off: the project gets a container of the usual kind
    expect(h.fake.calls.map(c => c.op)).toContain('createContainer')
    Warm3.markUsed(
      [...h.fake.containers.values()][0].name,
      Date.now() - 60 * 60 * 1000
    )
    await DockerRunner3.stopIdleContainers()
    expect([...h.fake.containers.values()][0].running).toBe(false)
    DockerRunner3.stopContainerMonitor()
  })

  it('does not build ready containers while a compile is starting', async () => {
    h = await setupHarness({ readyContainers: 2 })
    let finishInspect
    let held = false
    h.fake.hooks.wrapHandle = api => {
      const origInspect = api.inspect.bind(api)
      api.inspect = cb => {
        if (held) return origInspect(cb)
        held = true
        finishInspect = () =>
          cb(Object.assign(new Error('404'), { statusCode: 404 }))
      }
      return api
    }
    await h.makeProjectDir(`${PROJECT_A}-u1`)
    const run = h.runCompile(PROJECT_A)
    expect(await h.DockerRunner.fillReadyContainer()).toBe(false)
    expect(h.fake.calls.filter(c => c.op === 'createContainer')).toHaveLength(0)
    finishInspect()
    await run.promise
    expect(await h.DockerRunner.fillReadyContainer()).toBe(true)
  })

  it('restores project files when moving an entry fails during adoption', async () => {
    h = await setupHarness({ readyContainers: 1 })
    await h.DockerRunner.fillReadyContainer()
    const [readyRec] = h.fake.containers.values()
    const pDir = await h.makeProjectDir(`${PROJECT_A}-u1`, {
      'a.tex': 'alpha',
      'b.tex': 'beta',
    })
    // Fail on the second entry move to verify the first entry is restored.
    const realRename = fs.rename.bind(fs)
    let renameCount = 0
    vi.spyOn(fs, 'rename').mockImplementation(async (src, dst) => {
      renameCount++
      if (renameCount === 2)
        throw Object.assign(new Error('disk full'), { code: 'EIO' })
      return realRename(src, dst)
    })
    const res = await h.runCompile(PROJECT_A).promise
    expect(res.error).toBeNull()
    expect(renameCount).toBeGreaterThanOrEqual(3) // 1 moved, 2 failed, 1 rolled back
    expect(await fs.readFile(Path.join(pDir, 'a.tex'), 'utf8')).toBe('alpha')
    expect(await fs.readFile(Path.join(pDir, 'b.tex'), 'utf8')).toBe('beta')
    expect(h.fake.containers.has(readyRec.id)).toBe(false)
    expect(
      await fs.stat(Path.join(h.compilesDir, readyRec.name)).catch(() => null)
    ).toBeNull()
  })

  it('skips ready-* directories in CompileManager, ProjectPersistenceManager, and OutputCacheManager', async () => {
    h = await setupHarness({ readyContainers: 1 })
    await h.DockerRunner.fillReadyContainer()
    const [readyRec] = h.fake.containers.values()
    const oldTime = new Date(Date.now() - 48 * 60 * 60 * 1000)
    const readyCompile = Path.join(h.compilesDir, readyRec.name)
    const readyOutput = Path.join(h.outputDir, readyRec.name)
    const staleProject = await h.makeProjectDir(`${PROJECT_B}-u1`, {
      'main.tex': 'old',
    })
    await fs.utimes(readyCompile, oldTime, oldTime)
    await fs.utimes(readyOutput, oldTime, oldTime)
    await fs.utimes(staleProject, oldTime, oldTime)

    const CompileManager = (await import('../../../app/js/CompileManager.js'))
      .default
    await CompileManager.promises.clearExpiredProjects(60 * 60 * 1000)
    expect((await fs.stat(readyCompile)).isDirectory()).toBe(true)
    expect(await fs.stat(staleProject).catch(e => e.code)).toBe('ENOENT')

    const OutputCacheManager = (
      await import('../../../app/js/OutputCacheManager.js')
    ).default
    const staleOutput = Path.join(h.outputDir, `${PROJECT_B}-u1`)
    await fs.mkdir(staleOutput, { recursive: true })
    OutputCacheManager.CACHE_AGE = -1000
    OutputCacheManager.init()
    await new Promise(resolve => setTimeout(resolve, 50))
    expect((await fs.stat(readyOutput)).isDirectory()).toBe(true)
    expect(await fs.stat(staleOutput).catch(e => e.code)).toBe('ENOENT')

    const { LAST_ACCESS } = await import('../../../app/js/LastProjectAccess.js')
    const ProjectPersistenceManager = (
      await import('../../../app/js/ProjectPersistenceManager.js')
    ).default
    ProjectPersistenceManager.init()
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(LAST_ACCESS.has(readyRec.name)).toBe(false)
  })
})
