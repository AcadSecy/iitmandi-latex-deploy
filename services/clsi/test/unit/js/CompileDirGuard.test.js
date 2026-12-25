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
    async function restoreModes(dir) {
      let entries
      try {
        await fs.chmod(dir, 0o700)
        entries = await fs.readdir(dir, { withFileTypes: true })
      } catch {
        return
      }
      for (const entry of entries) {
        if (entry.isDirectory()) {
          await restoreModes(Path.join(dir, entry.name))
        }
      }
    }
    await restoreModes(ctx.root)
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

    it('unlocks unreadable directories without deleting files inside them', async ctx => {
      const secret = Path.join(ctx.outside, 'secret')
      const locked = Path.join(ctx.dir, 'chapters')
      const nested = Path.join(ctx.dir, 'locked', 'sub')
      await fs.mkdir(nested, { recursive: true })
      await fs.symlink(secret, Path.join(locked, 'badlink'))
      await fs.symlink(secret, Path.join(nested, 'deep-link'))
      await fs.writeFile(Path.join(nested, 'keep.txt'), 'keep')
      await fs.chmod(locked, 0o000)
      await fs.chmod(nested, 0o000)
      await fs.chmod(Path.join(ctx.dir, 'locked'), 0o000)

      expect(await ctx.guard.promises.removeSpecialFiles(ctx.dir)).to.equal(2)
      expect(await fs.readdir(locked)).to.deep.equal(['one.tex'])
      expect(await fs.readFile(Path.join(locked, 'one.tex'), 'utf8')).to.equal(
        'one'
      )
      expect(await fs.readdir(nested)).to.deep.equal(['keep.txt'])
      expect(await fs.readFile(secret, 'utf8')).to.equal('untouched')
    })

    it('unlocks read-only and non-searchable directories', async ctx => {
      const secret = Path.join(ctx.outside, 'secret')
      const nonSearchable = Path.join(ctx.dir, 'nosearch')
      const readOnly = Path.join(ctx.dir, 'readonly')
      await fs.mkdir(Path.join(nonSearchable, 'child'), { recursive: true })
      await fs.writeFile(Path.join(nonSearchable, 'child', 'a.tex'), 'a')
      await fs.mkdir(readOnly)
      await fs.symlink(secret, Path.join(readOnly, 'link'))
      await fs.chmod(nonSearchable, 0o444)
      await fs.chmod(readOnly, 0o555)

      expect(await ctx.guard.promises.removeSpecialFiles(ctx.dir)).to.equal(1)
      expect(await fs.readdir(readOnly)).to.deep.equal([])
      expect(
        await fs.readFile(Path.join(nonSearchable, 'child', 'a.tex'), 'utf8')
      ).to.equal('a')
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

    it('counts files inside unreadable directories', async ctx => {
      const locked = Path.join(ctx.dir, 'locked')
      await fs.mkdir(locked)
      await fs.writeFile(Path.join(locked, 'big'), Buffer.alloc(2 * MB, 1))
      await fs.chmod(locked, 0o000)

      const size = await ctx.guard.promises.getDirSize(ctx.dir)
      expect(size).to.be.within(2 * MB, 3 * MB)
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
      // on a busy machine the check can take longer than that
      ctx.until = async condition => {
        for (let i = 0; i < 5000 && !condition(); i++) await fs.stat(ctx.dir)
      }
    })

    it('stops a compile that takes too much space', async ctx => {
      const watch = ctx.guard.watchSize(ctx.dir, MB, ctx.stopCompile)
      await ctx.tick()
      expect(watch.exceeded).to.equal(false)
      expect(ctx.stopCompile).not.toHaveBeenCalled()

      await fs.writeFile(Path.join(ctx.dir, 'big'), Buffer.alloc(2 * MB, 1))
      await ctx.tick()
      await ctx.until(() => ctx.stopCompile.mock.calls.length === 1)
      expect(watch.exceeded).to.equal(true)
      expect(ctx.stopCompile).toHaveBeenCalledTimes(1)

      // tried again while the compile has not ended, for example when paused
      await ctx.tick()
      await ctx.until(() => ctx.stopCompile.mock.calls.length === 2)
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

  describe('explainInLog', () => {
    const readLog = ctx => fs.readFile(Path.join(ctx.dir, 'output.log'), 'utf8')

    it('adds the reason to the end of the log and leaves the files', async ctx => {
      await fs.writeFile(Path.join(ctx.dir, 'output.log'), '(./main.tex [1')
      await ctx.guard.promises.explainInLog(ctx.dir, 'It ended.')
      expect(await readLog(ctx)).to.equal(
        '(./main.tex [1\n\n! LaTeX Error: It ended.\n\n'
      )
      expect((await fs.readdir(ctx.dir)).sort()).to.deep.equal([
        'chapters',
        'main.tex',
        'output.log',
      ])
    })

    it('makes the log when there is none', async ctx => {
      await ctx.guard.promises.explainInLog(ctx.dir, 'It ended.')
      expect(await readLog(ctx)).to.contain('\n! LaTeX Error: It ended.\n')
    })

    it('does not write through a link or into a directory', async ctx => {
      const secret = Path.join(ctx.outside, 'secret')
      await fs.symlink(secret, Path.join(ctx.dir, 'output.log'))
      await ctx.guard.promises.explainInLog(ctx.dir, 'It ended.')
      expect(await readLog(ctx)).to.contain('It ended.')
      expect(await fs.readFile(secret, 'utf8')).to.equal('untouched')

      await fs.rm(Path.join(ctx.dir, 'output.log'))
      await fs.mkdir(Path.join(ctx.dir, 'output.log'))
      await ctx.guard.promises.explainInLog(ctx.dir, 'It ended.')
      expect(await readLog(ctx)).to.contain('It ended.')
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

    it('recovers when output.log is a directory and keeps the compile directory inode', async ctx => {
      const before = await fs.stat(ctx.dir)
      const logDir = Path.join(ctx.dir, 'output.log')
      await fs.mkdir(logDir)
      await fs.writeFile(Path.join(logDir, 'junk'), 'x')
      await ctx.guard.promises.resetOversized(ctx.dir, 1024 * MB)
      const after = await fs.stat(ctx.dir)
      expect(after.ino).to.equal(before.ino)
      expect(await fs.readdir(ctx.dir)).to.deep.equal(['output.log'])
      const log = await fs.readFile(Path.join(ctx.dir, 'output.log'), 'utf8')
      expect(log).to.match(
        /! LaTeX Error: Compile stopped, its files took more than 1024 MB\./
      )
    })

    it('recovers when output.log and subdirectories are unreadable', async ctx => {
      const logDir = Path.join(ctx.dir, 'output.log')
      const locked = Path.join(ctx.dir, 'locked', 'sub')
      await fs.mkdir(logDir)
      await fs.writeFile(Path.join(logDir, 'junk'), 'x')
      await fs.chmod(logDir, 0o000)
      await fs.mkdir(locked, { recursive: true })
      await fs.writeFile(Path.join(locked, 'big'), 'x')
      await fs.chmod(locked, 0o000)
      await fs.chmod(Path.join(ctx.dir, 'locked'), 0o555)
      await fs.chmod(ctx.dir, 0o555)

      await ctx.guard.promises.resetOversized(ctx.dir, MB)
      expect(await fs.readdir(ctx.dir)).to.deep.equal(['output.log'])
      const log = await fs.readFile(Path.join(ctx.dir, 'output.log'), 'utf8')
      expect(log).to.match(
        /! LaTeX Error: Compile stopped, its files took more than 1 MB\./
      )
    })

    it('does not follow a symlink or block on a pipe named output.log', async ctx => {
      const secret = Path.join(ctx.outside, 'secret')
      await fs.symlink(secret, Path.join(ctx.dir, 'output.log'))
      await ctx.guard.promises.resetOversized(ctx.dir, MB)
      const log = await fs.readFile(Path.join(ctx.dir, 'output.log'), 'utf8')
      expect(log).not.to.include('untouched')
      expect(await fs.readFile(secret, 'utf8')).to.equal('untouched')

      await fs.rm(Path.join(ctx.dir, 'output.log'))
      execFileSync('mkfifo', [Path.join(ctx.dir, 'output.log')])
      await ctx.guard.promises.resetOversized(ctx.dir, MB)
      expect(await fs.readdir(ctx.dir)).to.deep.equal(['output.log'])
    })

    it('works when the directory does not exist yet', async ctx => {
      const missing = Path.join(ctx.root, 'missing-dir')
      await ctx.guard.promises.resetOversized(missing, MB)
      expect(await fs.readdir(missing)).to.deep.equal(['output.log'])
    })
  })
})
