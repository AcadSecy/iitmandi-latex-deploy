import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'
import Path from 'node:path'
import { PassThrough } from 'node:stream'
import sinon from 'sinon'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const MODULE_PATH = Path.join(
  import.meta.dirname,
  '../../../app/js/PdfToLatexSandbox'
)
const LIMITS = {
  timeoutSeconds: 60,
  memoryMb: 1024,
  cpus: 2,
  maxPages: 50,
  maxPixels: 1_000_000,
  maxOutputMb: 1,
}

function dockerFrame(type, text) {
  const data = Buffer.from(text)
  const header = Buffer.alloc(8)
  header[0] = type
  header.writeUInt32BE(data.length, 4)
  return Buffer.concat([header, data])
}

/** A container whose life the test directs */
function fakeContainer() {
  const stream = new PassThrough()
  const written = []
  const attached = new EventEmitter()
  const container = {
    id: 'container-id',
    removed: false,
    written,
    // What the container prints
    print: (type, text) => attached.emit('data', dockerFrame(type, text)),
    exit(code) {
      container.exited(code)
      attached.emit('end')
    },
    start: sinon.stub().resolves(),
    remove: sinon.stub().callsFake(async () => {
      container.removed = true
      container.exit(137)
    }),
    wait: () =>
      new Promise(resolve => {
        container.exited = code => resolve({ StatusCode: code })
      }),
  }
  stream.on('data', chunk => written.push(chunk))
  // One duplex, as with a hijacked connection: writes go in, 'data' comes out
  Object.assign(attached, {
    write: (...args) => stream.write(...args),
    end: (...args) => stream.end(...args),
    destroy: sinon.stub(),
  })
  container.attach = sinon.stub().resolves(attached)
  return container
}

describe('PdfToLatexSandbox', function () {
  let Settings, docker, containers, logger, sandbox

  beforeEach(async function () {
    Settings = {
      clsi: {
        dockerRunner: true,
        docker: { seccomp_profile: '{"defaultAction":"SCMP_ACT_ERRNO"}' },
      },
      pdfToLatex: {
        enabled: true,
        image: 'example.org/app:1',
        worker: '/worker/convert.py',
        maxContainers: 2,
      },
    }
    containers = []
    docker = {
      createContainer: sinon.stub().callsFake(async () => {
        const container = fakeContainer()
        containers.push(container)
        return container
      }),
      listContainers: sinon.stub().resolves([]),
      getContainer: sinon.stub(),
    }
    logger = { info: sinon.stub(), warn: sinon.stub(), error: sinon.stub() }
    vi.resetModules()
    vi.doMock('@overleaf/settings', () => ({ default: Settings }))
    vi.doMock('@overleaf/logger', () => ({ default: logger }))
    vi.doMock('dockerode', () => ({
      default: function Docker() {
        return docker
      },
    }))
    sandbox = await import(MODULE_PATH)
  })

  afterEach(function () {
    vi.useRealTimers()
  })

  function input(text = 'a file') {
    const stream = new PassThrough()
    stream.end(text)
    return stream
  }

  async function start(limits = {}, onOutput = () => {}) {
    return await sandbox.start({
      input: input(),
      inputBytes: 6,
      limits: { ...LIMITS, ...limits },
      onOutput,
    })
  }

  describe('containerOptions', function () {
    it('leaves the container nothing to reach', function () {
      const options = sandbox.containerOptions('name', 10, LIMITS)
      expect(options.NetworkDisabled).to.equal(true)
      expect(options.User).to.equal('65534:65534')
      expect(options.HostConfig).to.deep.include({
        NetworkMode: 'none',
        IpcMode: 'none',
        Binds: [],
        ReadonlyRootfs: true,
        CapDrop: ['ALL'],
        Privileged: false,
        AutoRemove: true,
        RestartPolicy: { Name: 'no' },
        LogConfig: { Type: 'none', Config: {} },
      })
      expect(options.HostConfig).not.to.have.any.keys(
        'Mounts',
        'Devices',
        'CapAdd',
        'PidMode',
        'VolumesFrom'
      )
      expect(options.HostConfig.SecurityOpt).to.deep.equal([
        'no-new-privileges',
        'seccomp={"defaultAction":"SCMP_ACT_ERRNO"}',
      ])
    })

    it('sets every limit', function () {
      const { HostConfig } = sandbox.containerOptions('name', 10, LIMITS)
      expect(HostConfig.Memory).to.equal(1024 * 1024 * 1024)
      expect(HostConfig.MemorySwap).to.equal(HostConfig.Memory)
      expect(HostConfig.NanoCpus).to.equal(2e9)
      expect(HostConfig.PidsLimit).to.equal(64)
      expect(HostConfig.Tmpfs['/work']).to.contain('noexec')
      expect(HostConfig.Tmpfs['/work']).to.contain(`size=${512 * 1024 * 1024}`)
    })

    it('runs the worker from the app image, without its entrypoint or settings', function () {
      const options = sandbox.containerOptions('name', 10, LIMITS)
      expect(options.Image).to.equal('example.org/app:1')
      expect(options.Entrypoint).to.deep.equal([
        '/usr/bin/python3',
        '-I',
        '-B',
        '/worker/convert.py',
      ])
      expect(options.Cmd.join(' ')).to.equal(
        '--input-bytes 10 --max-pages 50 --max-pixels 1000000 --seconds 55 --threads 2'
      )
      expect(options.Env.map(entry => entry.split('=')[0])).to.deep.equal([
        'PATH',
        'LANG',
        'HOME',
        'TMPDIR',
        'NODE_OPTIONS',
        'TEXMFVAR',
        'OMP_THREAD_LIMIT',
      ])
    })

    it('uses the AppArmor profile and the runtime of the compiles', function () {
      Settings.clsi.docker.apparmor_profile = 'profile'
      Settings.clsi.docker.runtime = 'runsc'
      const { HostConfig } = sandbox.containerOptions('name', 10, LIMITS)
      expect(HostConfig.SecurityOpt).to.include('apparmor=profile')
      expect(HostConfig.Runtime).to.equal('runsc')
    })
  })

  describe('createDemuxer', function () {
    it('separates the two streams however they are cut', function () {
      const all = Buffer.concat([
        dockerFrame(1, 'out'),
        dockerFrame(2, 'err'),
        dockerFrame(1, 'more'),
      ])
      for (const size of [1, 3, 9, all.length]) {
        let out = ''
        let err = ''
        const write = sandbox.createDemuxer(
          chunk => (out += chunk),
          chunk => (err += chunk)
        )
        for (let at = 0; at < all.length; at += size) {
          write(all.subarray(at, at + size))
        }
        expect([out, err]).to.deep.equal(['outmore', 'err'])
      }
    })
  })

  describe('start', function () {
    it('sends the file in, passes the output on and removes the container', async function () {
      const output = []
      const job = await start({}, chunk => output.push(chunk.toString()))
      const [container] = containers
      container.print(1, 'result')
      container.print(2, 'a warning')
      await vi.waitFor(() =>
        expect(Buffer.concat(container.written).toString()).to.equal('a file')
      )
      container.exit(0)
      expect(await job.finished).to.deep.equal({
        outcome: 'exited',
        exitCode: 0,
        stderr: 'a warning',
      })
      expect(output).to.deep.equal(['result'])
      expect(container.removed).to.equal(true)
    })

    it('tells a memory kill from its own', async function () {
      const job = await start()
      containers[0].exit(137)
      expect((await job.finished).outcome).to.equal('memory')
    })

    it('stops at the time limit', async function () {
      vi.useFakeTimers()
      const job = await start({ timeoutSeconds: 10 })
      await vi.advanceTimersByTimeAsync(9_900)
      expect(containers[0].removed).to.equal(false)
      await vi.advanceTimersByTimeAsync(200)
      expect((await job.finished).outcome).to.equal('timeout')
      expect(containers[0].remove).to.have.been.calledWith({
        force: true,
        v: true,
      })
    })

    it('stops when there is too much output, and passes no more of it on', async function () {
      let bytes = 0
      const job = await start({}, chunk => (bytes += chunk.length))
      for (let i = 0; i < 20; i++) containers[0].print(1, 'x'.repeat(100_000))
      expect((await job.finished).outcome).to.equal('output-too-large')
      expect(bytes).to.be.at.most(1024 * 1024)
    })

    it('stops when it is cancelled', async function () {
      const job = await start()
      job.stop('cancelled')
      expect((await job.finished).outcome).to.equal('cancelled')
      expect(containers[0].removed).to.equal(true)
    })

    it('stops when the upload breaks off', async function () {
      const broken = new PassThrough()
      const job = await sandbox.start({
        input: broken,
        inputBytes: 100,
        limits: LIMITS,
        onOutput() {},
      })
      broken.destroy(new Error('aborted'))
      expect((await job.finished).outcome).to.equal('cancelled')
    })

    it('runs no more containers than allowed, and frees the place afterwards', async function () {
      const first = await start()
      await start()
      const busy = await start().catch(error => error)
      expect(busy).to.be.instanceOf(sandbox.SandboxUnavailableError)
      expect(busy.reason).to.equal('busy')
      containers[0].exit(0)
      await first.finished
      await start()
      expect(containers).to.have.length(3)
    })

    it.each([
      [
        'PDF to LaTeX is switched off',
        () => (Settings.pdfToLatex.enabled = false),
      ],
      ['Docker is not used', () => (Settings.clsi.dockerRunner = false)],
      ['no image is set', () => (Settings.pdfToLatex.image = undefined)],
    ])('refuses when %s', async function (_name, change) {
      change()
      const error = await start().catch(err => err)
      expect(error.reason).to.equal('not-configured')
      expect(docker.createContainer).not.to.have.been.called
    })

    it('refuses when the container cannot be made or started, and leaves nothing behind', async function () {
      docker.createContainer.onFirstCall().rejects(new Error('no such image'))
      expect((await start().catch(err => err)).reason).to.equal('docker')

      const container = fakeContainer()
      container.start.rejects(new Error('cannot start'))
      docker.createContainer.onSecondCall().resolves(container)
      expect((await start().catch(err => err)).reason).to.equal('docker')
      expect(container.removed).to.equal(true)

      // Both places are free again
      await start()
      await start()
    })
  })

  describe('removeStaleContainers', function () {
    it('removes its own old containers only', async function () {
      const now = Date.now() / 1000
      docker.listContainers.resolves([
        { Id: 'old', Created: now - 3600 },
        { Id: 'new', Created: now - 60 },
      ])
      const old = { remove: sinon.stub().resolves() }
      docker.getContainer.withArgs('old').returns(old)
      await sandbox.removeStaleContainers()
      expect(docker.listContainers.firstCall.args[0].filters).to.deep.equal({
        label: ['org.iitmandi.pdf-to-latex=job'],
      })
      expect(old.remove).to.have.been.calledOnce
      expect(docker.getContainer).to.have.been.calledOnce
    })

    it('does not touch Docker when PDF to LaTeX is switched off', async function () {
      Settings.pdfToLatex.enabled = false
      await sandbox.removeStaleContainers()
      expect(docker.listContainers).not.to.have.been.called
    })

    it('does not fail CLSI when Docker is not there', async function () {
      docker.listContainers.rejects(new Error('no Docker'))
      await sandbox.removeStaleContainers()
      expect(logger.warn).to.have.been.calledOnce
    })
  })

  describe('settings defaults', function () {
    const require = createRequire(import.meta.url)
    const settingsPath = Path.join(
      import.meta.dirname,
      '../../../config/settings.defaults.cjs'
    )

    function loadDefaults(env) {
      const saved = {
        CONVERSION_PILOT_ENABLED: process.env.CONVERSION_PILOT_ENABLED,
        CONVERSION_PILOT_IMAGE: process.env.CONVERSION_PILOT_IMAGE,
        CONVERSION_PILOT_MAX_JOBS: process.env.CONVERSION_PILOT_MAX_JOBS,
      }
      for (const [key, value] of Object.entries(saved)) {
        if (env[key] === undefined) delete process.env[key]
        else process.env[key] = env[key]
      }
      try {
        delete require.cache[settingsPath]
        return require(settingsPath)
      } finally {
        for (const [key, value] of Object.entries(saved)) {
          if (value === undefined) delete process.env[key]
          else process.env[key] = value
        }
        delete require.cache[settingsPath]
      }
    }

    it('keeps PDF to LaTeX off unless CONVERSION_PILOT_ENABLED is true, and keeps wordImport and enablePandocConversions', function () {
      expect(loadDefaults({}).pdfToLatex.enabled).to.equal(false)
      expect(
        loadDefaults({
          CONVERSION_PILOT_ENABLED: 'false',
          CONVERSION_PILOT_IMAGE: 'example.org/app:1',
        }).pdfToLatex.enabled
      ).to.equal(false)
      expect(
        loadDefaults({ CONVERSION_PILOT_ENABLED: ' TRUE ' }).pdfToLatex.enabled
      ).to.equal(true)
      const defaults = loadDefaults({})
      expect(defaults).to.have.property('wordImport')
      expect(defaults).to.have.property('enablePandocConversions')
    })

    it.each([
      [undefined, 2],
      ['', 2],
      ['4', 4],
      ['16', 16],
      ['0', 2],
      ['-1', 2],
      ['17', 2],
      ['2.5', 2],
      ['abc', 2],
    ])('reads CONVERSION_PILOT_MAX_JOBS=%j as %d', function (raw, expected) {
      expect(
        loadDefaults({ CONVERSION_PILOT_MAX_JOBS: raw }).pdfToLatex
          .maxContainers
      ).to.equal(expected)
    })
  })
})
