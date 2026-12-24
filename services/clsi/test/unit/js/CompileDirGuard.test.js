import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import Path from 'node:path'

const MODULE_PATH = Path.join(
  import.meta.dirname,
  '../../../app/js/CompileDirGuard'
)
const MB = 1024 * 1024

// On a real directory: what the file system does with links is the point
describe('CompileDirGuard', () => {
  beforeEach(async ctx => {
    ctx.root = await fs.mkdtemp(Path.join(os.tmpdir(), 'compile-dir-guard-'))
    ctx.dir = Path.join(ctx.root, 'project')
    ctx.outside = Path.join(ctx.root, 'outside')
    await fs.mkdir(Path.join(ctx.dir, 'chapters'), { recursive: true })
    await fs.mkdir(ctx.outside)
    await fs.writeFile(Path.join(ctx.outside, 'secret'), 'untouched')
    await fs.writeFile(Path.join(ctx.dir, 'main.tex'), 'text')
    await fs.writeFile(Path.join(ctx.dir, 'chapters/one.tex'), 'one')
    ctx.guard = (await import(MODULE_PATH)).default
  })

  afterEach(async ctx => {
    vi.useRealTimers()
    await fs.rm(ctx.root, { recursive: true, force: true })
  })

  describe('removeSpecialFiles', () => {
    it('removes links and pipes at every depth, and nothing else', async ctx => {
      const secret = Path.join(ctx.outside, 'secret')
      await fs.symlink(secret, Path.join(ctx.dir, 'output.chapter'))
      await fs.symlink(secret, Path.join(ctx.dir, 'chapters/two.tex'))
      await fs.symlink(ctx.outside, Path.join(ctx.dir, 'figures'))
      await fs.symlink('/no/such/file', Path.join(ctx.dir, 'broken'))
      execFileSync('mkfifo', [Path.join(ctx.dir, 'chapters/pipe')])

      expect(await ctx.guard.promises.removeSpecialFiles(ctx.dir)).to.equal(5)
      expect((await fs.readdir(ctx.dir)).sort()).to.deep.equal([
        'chapters',
        'main.tex',
      ])
      expect(await fs.readdir(Path.join(ctx.dir, 'chapters'))).to.deep.equal([
        'one.tex',
      ])
      expect(await fs.readFile(secret, 'utf8')).to.equal('untouched')
    })

    it('accepts a directory that does not exist yet', async ctx => {
      const missing = Path.join(ctx.root, 'missing')
      expect(await ctx.guard.promises.removeSpecialFiles(missing)).to.equal(0)
    })
  })

  describe('getDirSize', () => {
    it('counts the files in it, but not what a link points to', async ctx => {
      const big = Buffer.alloc(3 * MB, 1)
      await fs.writeFile(Path.join(ctx.outside, 'big'), big)
      await fs.symlink(ctx.outside, Path.join(ctx.dir, 'link'))
      await fs.writeFile(Path.join(ctx.dir, 'chapters/big'), big)
      const size = await ctx.guard.promises.getDirSize(ctx.dir)
      expect(size).to.be.within(3 * MB, 4 * MB)
    })
  })

  describe('watchSize', () => {
    beforeEach(ctx => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      ctx.stopCompile = vi.fn().mockResolvedValue()
      ctx.tick = async () => {
        await vi.advanceTimersByTimeAsync(2000)
        // the check itself waits for the file system, not for a timer
        await new Promise(resolve => setImmediate(resolve))
        for (let i = 0; i < 20; i++) await fs.stat(ctx.dir)
      }
    })

    it('stops a compile that takes too much space', async ctx => {
      const watch = ctx.guard.watchSize(ctx.dir, MB, ctx.stopCompile)
      await ctx.tick()
      expect(watch.exceeded).to.equal(false)
      expect(ctx.stopCompile).not.toHaveBeenCalled()

      await fs.writeFile(Path.join(ctx.dir, 'big'), Buffer.alloc(2 * MB, 1))
      await ctx.tick()
      expect(watch.exceeded).to.equal(true)
      expect(ctx.stopCompile).toHaveBeenCalledTimes(1)

      // tried again while the compile has not ended, for example when paused
      await ctx.tick()
      expect(ctx.stopCompile).toHaveBeenCalledTimes(2)
      watch.stop()
      await ctx.tick()
      expect(ctx.stopCompile).toHaveBeenCalledTimes(2)
    })

    it('does nothing without a limit', async ctx => {
      const watch = ctx.guard.watchSize(ctx.dir, 0, ctx.stopCompile)
      await ctx.tick()
      expect(vi.getTimerCount()).to.equal(0)
      expect(watch.exceeded).to.equal(false)
    })
  })

  describe('resetOversized', () => {
    it('leaves only the log, with the reason at its end', async ctx => {
      await fs.writeFile(Path.join(ctx.dir, 'output.log'), 'This is pdfTeX')
      await ctx.guard.promises.resetOversized(ctx.dir, 1024 * MB)
      expect(await fs.readdir(ctx.dir)).to.deep.equal(['output.log'])
      const log = await fs.readFile(Path.join(ctx.dir, 'output.log'), 'utf8')
      expect(log).to.match(/^This is pdfTeX\n/)
      expect(log).to.match(
        /\n! LaTeX Error: Compile stopped, its files took more than 1024 MB\.\n/
      )
    })

    it('works without a log', async ctx => {
      await ctx.guard.promises.resetOversized(ctx.dir, MB)
      expect(await fs.readdir(ctx.dir)).to.deep.equal(['output.log'])
    })
  })
})
