import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs/promises'
import os from 'node:os'
import Path from 'node:path'

const MINUTE = 60 * 1000

describe('WarmContainers', () => {
  beforeEach(async ctx => {
    vi.resetModules()
    ctx.Settings = {
      clsi: {
        docker: { warmContainers: 3, warmContainerIdleTime: 15 * MINUTE },
      },
      path: { sandboxedCompilesHostDirCompiles: '/host/compiles' },
    }
    vi.doMock('@overleaf/settings', () => ({ default: ctx.Settings }))
    ctx.Warm = await import('../../../app/js/WarmContainers.js')
    ctx.idle = (names, now, busy = []) =>
      ctx.Warm.selectIdle(names, name => busy.includes(name), now)
  })

  afterEach(() => {
    vi.doUnmock('@overleaf/settings')
  })

  describe('canStayWarm', () => {
    const volumes = { '/host/compiles/p': '/compile:rw' }

    it('is true for a compile', ctx => {
      expect(ctx.Warm.canStayWarm({ HostConfig: {} }, volumes)).toBe(true)
    })

    it('is false when it is switched off', ctx => {
      ctx.Settings.clsi.docker.warmContainers = 0
      expect(ctx.Warm.canStayWarm({ HostConfig: {} }, volumes)).toBe(false)
    })

    it('is false for a container that removes itself', ctx => {
      expect(
        ctx.Warm.canStayWarm({ HostConfig: { AutoRemove: true } }, volumes)
      ).toBe(false)
    })

    it('is false for a helper that only reads the project', ctx => {
      expect(
        ctx.Warm.canStayWarm(
          { HostConfig: {} },
          { '/host/compiles/p': '/compile:ro' }
        )
      ).toBe(false)
    })
  })

  it('gives every command of a project the same container options', ctx => {
    const options = { Image: 'tex', Env: ['A=1'], HostConfig: { Memory: 5 } }
    const [one, two] = [
      { Cmd: ['latexmk', 'one.tex'], WorkingDir: '/compile' },
      { Cmd: ['latexmk', 'two.tex'], WorkingDir: '/compile/sub' },
    ].map(own => ctx.Warm.containerOptions({ ...options, ...own }, 'p-u'))
    expect(one).toEqual(two)
    expect(one).toMatchObject(options)
    expect(one.Labels).toEqual({ [ctx.Warm.LABEL]: '/host/compiles' })
  })

  it('takes the note about memory off the end of the output only', ctx => {
    const script = ctx.Warm.compileCommand(['true'])[2]
    const note = script.match(/echo '([^']+)' >&2/)[1]
    const output = { stderr: `${note}\nother\n${note}\n` }
    expect(ctx.Warm.takeOutOfMemoryNote(output)).toBe(true)
    expect(output.stderr).toBe(`${note}\nother\n`)
    expect(ctx.Warm.takeOutOfMemoryNote(output)).toBe(false)
    expect(ctx.Warm.takeOutOfMemoryNote({})).toBe(false)
  })

  describe('selectIdle', () => {
    it('chooses containers that nobody has used for a while', ctx => {
      ctx.Warm.markUsed('old', 0)
      ctx.Warm.markUsed('new', 10 * MINUTE)
      expect(ctx.idle(['old', 'new'], 15 * MINUTE)).toEqual(['old'])
    })

    it('leaves one in which a compile runs', ctx => {
      ctx.Warm.markUsed('old', 0)
      expect(ctx.idle(['old'], 60 * MINUTE, ['old'])).toEqual([])
    })

    it('chooses the ones used longest ago when too many are up', ctx => {
      for (const [i, name] of ['c', 'a', 'd', 'b', 'e'].entries()) {
        ctx.Warm.markUsed(name, i)
      }
      expect(ctx.idle(['a', 'b', 'c', 'd', 'e'], MINUTE)).toEqual(['c', 'a'])
    })

    it('gives a container from before a restart its full time', ctx => {
      expect(ctx.idle(['left'], 100 * MINUTE)).toEqual([])
      expect(ctx.idle(['left'], 114 * MINUTE)).toEqual([])
      expect(ctx.idle(['left'], 115 * MINUTE)).toEqual(['left'])
    })
  })

  describe('folders', () => {
    beforeEach(async ctx => {
      const parent = (ctx.parent = await fs.mkdtemp(
        Path.join(os.tmpdir(), 'warm-')
      ))
      ctx.Settings.path.sandboxedCompilesHostDirOutput = '/host/output'
      ctx.Settings.path.outputDir = Path.join(parent, 'output')
      ctx.directory = Path.join(parent, 'compiles', 'p-u')
      ctx.output = Path.join(parent, 'output', 'p-u')
      const markStarted = await ctx.Warm.prepareStart('one', {
        compileName: 'p-u',
        directory: ctx.directory,
        image: 'tex',
      })
      ctx.beforeStart = await ctx.Warm.hasCurrentFolders('one')
      markStarted()
      return () => fs.rm(parent, { recursive: true })
    })

    it('are made before the container starts, and are current afterwards', async ctx => {
      expect((await fs.stat(ctx.output)).isDirectory()).toBe(true)
      expect(ctx.beforeStart).toBe(false)
      await fs.writeFile(Path.join(ctx.directory, 'main.tex'), '')
      expect(await ctx.Warm.hasCurrentFolders('one')).toBe(true)
    })

    it.for(['directory', 'output'])(
      'are not current when the %s was made anew',
      async (which, ctx) => {
        const folder = ctx[which]
        await fs.rename(folder, `${folder}-old`)
        await fs.mkdir(folder)
        expect(await ctx.Warm.hasCurrentFolders('one')).toBe(false)
        await fs.rm(folder, { recursive: true })
        expect(await ctx.Warm.hasCurrentFolders('one')).toBe(false)
      }
    )

    it('lead to the container that was started last', async ctx => {
      const other = await ctx.Warm.prepareStart('two', {
        compileName: 'p-u',
        directory: ctx.directory,
        image: 'tex',
      })
      other()
      expect(ctx.Warm.forOutputs('p-u', 'tex', ctx.output).name).toBe('two')
      const again = await ctx.Warm.prepareStart('one', {
        compileName: 'p-u',
        directory: ctx.directory,
        image: 'tex',
      })
      again()
      expect(ctx.Warm.forOutputs('p-u', 'tex', ctx.output).name).toBe('one')
    })

    it('lead to the container that can read an output', ctx => {
      const build = Path.join(ctx.output, 'generated-files', 'b1')
      expect(ctx.Warm.forOutputs('p-u', 'tex', build)).toEqual({
        name: 'one',
        directory: '/outputs/generated-files/b1',
      })
      expect(ctx.Warm.forOutputs('p-u', 'other', build)).toBe(null)
      expect(ctx.Warm.forOutputs('p-v', 'tex', build)).toBe(null)
      ctx.Settings.clsi.docker.warmContainers = 0
      expect(ctx.Warm.forOutputs('p-u', 'tex', build)).toBe(null)
    })
  })
})
