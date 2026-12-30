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
    ].map(own => ctx.Warm.containerOptions({ ...options, ...own }))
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

  it('knows a folder from one made anew under the same name', async ctx => {
    const parent = await fs.mkdtemp(Path.join(os.tmpdir(), 'warm-'))
    const directory = Path.join(parent, 'project')
    await fs.mkdir(directory)
    expect(await ctx.Warm.hasDirectory('one', directory)).toBe(false)
    ctx.Warm.markStarted('one', await ctx.Warm.directoryId(directory))
    await fs.writeFile(Path.join(directory, 'main.tex'), '')
    expect(await ctx.Warm.hasDirectory('one', directory)).toBe(true)
    await fs.rename(directory, `${directory}-old`)
    await fs.mkdir(directory)
    expect(await ctx.Warm.hasDirectory('one', directory)).toBe(false)
    await fs.rm(parent, { recursive: true })
    expect(await ctx.Warm.hasDirectory('one', directory)).toBe(false)
  })
})
