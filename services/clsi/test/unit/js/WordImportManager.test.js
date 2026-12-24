import fs from 'node:fs/promises'
import os from 'node:os'
import Path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const MODULE_PATH = Path.join(
  import.meta.dirname,
  '../../../app/js/WordImportManager'
)

const REPORT = {
  ok: true,
  engine: 'pdflatex',
  files: ['main.tex'],
  counts: { headings: 2 },
  items: [
    { kind: 'changed', text: 'One table was made narrower.', details: [] },
  ],
}

describe('WordImportManager', function () {
  beforeEach(async function (ctx) {
    ctx.root = await fs.mkdtemp(Path.join(os.tmpdir(), 'word-import-'))
    ctx.upload = Path.join(ctx.root, 'upload')
    await fs.writeFile(ctx.upload, 'a Word file')
    ctx.Settings = {
      clsi: { dockerRunner: true },
      path: { compilesDir: Path.join(ctx.root, 'compiles') },
      wordImport: {
        enabled: true,
        timeoutSeconds: 90,
        maxConcurrent: 2,
        maxWaitSeconds: 0.05,
      },
    }
    // What the container does: ctx.work gets the directory
    ctx.work = async directory => {
      await fs.writeFile(
        Path.join(directory, 'report.json'),
        JSON.stringify(REPORT)
      )
      await fs.writeFile(Path.join(directory, 'output.zip'), 'zip')
    }
    ctx.run = vi.fn((...args) => {
      const callback = args.at(-1)
      Promise.resolve(ctx.work(args[2])).then(
        () => callback(null, { stdout: '', stderr: '', exitCode: 0 }),
        callback
      )
      return 'container-name'
    })
    ctx.kill = vi.fn().mockResolvedValue()
    vi.doMock('@overleaf/settings', () => ({ default: ctx.Settings }))
    vi.doMock('@overleaf/metrics', () => ({ default: { inc: vi.fn() } }))
    vi.doMock('../../../app/js/CommandRunner', () => ({
      default: { run: ctx.run, promises: { kill: ctx.kill } },
    }))
    ctx.Manager = (await import(MODULE_PATH)).default
    ctx.convert = (name = 'My file.docx') =>
      ctx.Manager.promises.convert(ctx.upload, name)
    ctx.leftovers = () =>
      fs.readdir(ctx.Settings.path.compilesDir).catch(() => [])
  })

  afterEach(async function (ctx) {
    await fs.rm(ctx.root, { recursive: true, force: true })
  })

  it('is off without its switch, and without containers', function (ctx) {
    expect(ctx.Manager.isEnabled()).to.equal(true)
    ctx.Settings.clsi.dockerRunner = false
    expect(ctx.Manager.isEnabled()).to.equal(false)
    ctx.Settings.clsi.dockerRunner = true
    ctx.Settings.wordImport.enabled = false
    expect(ctx.Manager.isEnabled()).to.equal(false)
  })

  it('runs the converter in a container of its own group', async function (ctx) {
    let files
    const work = ctx.work
    ctx.work = async directory => {
      files = await fs.readdir(directory, { recursive: true })
      await work(directory)
    }
    const { result, directory, projectPath } =
      await ctx.convert('$(id) "x".docx')
    expect(result).to.deep.equal(REPORT)
    expect(await fs.readFile(projectPath, 'utf8')).to.equal('zip')
    const [id, command, dir, image, timeout, , group] = ctx.run.mock.calls[0]
    expect(Path.basename(directory)).to.equal(id)
    expect(dir).to.equal(directory)
    // the name is one argument, never part of a shell command
    expect(command.slice(0, 4)).to.deep.equal([
      'python3',
      '-I',
      '-B',
      'worker/convert.py',
    ])
    expect(command.at(-1)).to.equal('$(id) "x".docx')
    expect(image).to.equal(null)
    expect(timeout).to.equal(90000)
    expect(group).to.equal('word-import')
    expect(files).to.include('input.docx')
    expect(files).to.include('worker/convert.py')
    expect(files).to.include('worker/wordimport/convert.py')
    await ctx.Manager.promises.cleanup(directory)
    expect(await ctx.leftovers()).to.deep.equal([])
  })

  it('passes on why a file was refused', async function (ctx) {
    const refused = {
      ok: false,
      code: 'protected',
      message: 'It has a password.',
    }
    ctx.work = directory =>
      fs.writeFile(Path.join(directory, 'report.json'), JSON.stringify(refused))
    const { result } = await ctx.convert()
    expect(result).to.deep.equal(refused)
  })

  for (const [what, error, code] of [
    ['takes too long', { timedout: true }, 'too-complex'],
    ['needs too much memory', { terminated: true }, 'too-complex'],
    ['crashes', { message: 'exited', code: 1 }, 'failed'],
  ]) {
    it(`says so when the file ${what}`, async function (ctx) {
      ctx.work = async () => {
        throw Object.assign(new Error(error.message ?? 'stopped'), error)
      }
      const { result } = await ctx.convert()
      expect(result.ok).to.equal(false)
      expect(result.code).to.equal(code)
      expect(result.message).to.be.a('string')
    })
  }

  it('removes the files when the container could not be started', async function (ctx) {
    ctx.work = async () => {
      throw new Error('no such image')
    }
    await expect(ctx.convert()).to.be.rejectedWith('no such image')
    expect(await ctx.leftovers()).to.deep.equal([])
  })

  for (const [what, leave] of [
    ['no report', async () => {}],
    [
      'a report that is not JSON',
      directory => fs.writeFile(Path.join(directory, 'report.json'), '{'),
    ],
    [
      'a report with other fields',
      directory =>
        fs.writeFile(
          Path.join(directory, 'report.json'),
          JSON.stringify({ ...REPORT, engine: 'sh' })
        ),
    ],
    [
      'a report that is too long',
      directory =>
        fs.writeFile(Path.join(directory, 'report.json'), ' '.repeat(300_000)),
    ],
    [
      'a link in place of the report',
      directory =>
        fs.symlink('/etc/hostname', Path.join(directory, 'report.json')),
    ],
    [
      'a link in place of the project',
      async directory => {
        await fs.writeFile(
          Path.join(directory, 'report.json'),
          JSON.stringify(REPORT)
        )
        await fs.symlink('/etc/hostname', Path.join(directory, 'output.zip'))
      },
    ],
    [
      'an empty project',
      async directory => {
        await fs.writeFile(
          Path.join(directory, 'report.json'),
          JSON.stringify(REPORT)
        )
        await fs.writeFile(Path.join(directory, 'output.zip'), '')
      },
    ],
  ]) {
    it(`does not trust ${what}`, async function (ctx) {
      ctx.work = leave
      const { result } = await ctx.convert()
      expect(result.ok).to.equal(false)
      expect(result.code).to.equal('failed')
    })
  }

  it('asks to wait when enough files are being imported', async function (ctx) {
    let finish
    const gate = new Promise(resolve => {
      finish = resolve
    })
    const work = ctx.work
    ctx.work = async directory => {
      await gate
      await work(directory)
    }
    const first = ctx.convert()
    const second = ctx.convert()
    const third = await ctx.convert()
    expect(third.result.code).to.equal('busy')
    expect(third.directory).to.equal(null)
    finish()
    expect((await first).result.ok).to.equal(true)
    expect((await second).result.ok).to.equal(true)
    // and there is room again, also after a failure
    expect((await ctx.convert()).result.ok).to.equal(true)
  })

  it('lets a file wait for its turn', async function (ctx) {
    ctx.Settings.wordImport.maxConcurrent = 1
    ctx.Settings.wordImport.maxWaitSeconds = 30
    let atOnce = 0
    let most = 0
    const work = ctx.work
    ctx.work = async directory => {
      most = Math.max(most, ++atOnce)
      await new Promise(resolve => setTimeout(resolve, 5))
      await work(directory)
      atOnce--
    }
    const all = await Promise.all([1, 2, 3, 4].map(() => ctx.convert()))
    expect(all.map(({ result }) => result.ok)).to.deep.equal(
      Array(4).fill(true)
    )
    expect(most).to.equal(1)
    expect((await ctx.convert()).result.ok).to.equal(true)
  })

  it('does not call kill before a container name exists', async function (ctx) {
    const CompileDirGuard = (await import('../../../app/js/CompileDirGuard.js'))
      .default
    const spy = vi
      .spyOn(CompileDirGuard, 'watchSize')
      .mockImplementation((dir, maxBytes, stop) => {
        stop()
        return { exceeded: false, stop() {} }
      })
    try {
      const { result } = await ctx.convert()
      expect(result.ok).to.equal(true)
      expect(ctx.kill).not.toHaveBeenCalled()
    } finally {
      spy.mockRestore()
    }
  })
})
