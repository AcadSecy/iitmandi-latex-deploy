import fs from 'node:fs/promises'
import os from 'node:os'
import Path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { WordImportStore } from '../../../app/src/WordImportStore.mjs'

const ASHA = '0123456789abcdef01234567'
const RAVI = '0123456789abcdef89abcdef'

describe('WordImportStore', function () {
  beforeEach(async function (ctx) {
    ctx.root = await fs.mkdtemp(Path.join(os.tmpdir(), 'word-import-'))
    ctx.store = new WordImportStore(ctx.root)
    ctx.add = async (userId = ASHA) => {
      const { id, archive } = await ctx.store.reserve(userId)
      await fs.writeFile(archive, 'zip')
      await ctx.store.save(userId, id, { engine: 'lualatex' })
      return id
    }
    ctx.age = async (userId, id, ms) => {
      const time = new Date(Date.now() - ms)
      for (const end of ['zip', 'json']) {
        await fs.utimes(Path.join(ctx.root, userId, `${id}.${end}`), time, time)
      }
    }
    ctx.files = async () =>
      (await fs.readdir(ctx.root, { recursive: true })).sort()
  })

  afterEach(async function (ctx) {
    await fs.rm(ctx.root, { recursive: true, force: true })
  })

  it('gives an import once', async function (ctx) {
    const id = await ctx.add()
    const taken = await ctx.store.claim(ASHA, id)
    expect(taken.details).to.deep.equal({ engine: 'lualatex' })
    expect(await fs.readFile(taken.archive, 'utf8')).to.equal('zip')
    expect(await ctx.store.claim(ASHA, id)).to.equal(null)
    await ctx.store.release(ASHA, id)
    expect(await ctx.store.claim(ASHA, id)).to.not.equal(null)
    await ctx.store.remove(ASHA, id)
    expect(await ctx.files()).to.deep.equal([ASHA])
  })

  it("does not give another user's import", async function (ctx) {
    const id = await ctx.add()
    expect(await ctx.store.claim(RAVI, id)).to.equal(null)
    await ctx.store.remove(RAVI, id)
    expect(await ctx.store.claim(ASHA, id)).to.not.equal(null)
  })

  it('keeps the three newest of a user', async function (ctx) {
    const oldest = await ctx.add()
    await ctx.age(ASHA, oldest, 60_000)
    const other = await ctx.add(RAVI)
    await ctx.age(RAVI, other, 90_000)
    for (let i = 0; i < 3; i++) await ctx.add()
    expect(await ctx.store.claim(ASHA, oldest)).to.equal(null)
    expect(await ctx.store.claim(RAVI, other)).to.not.equal(null)
  })

  it('does not delete an in-flight claimed archive when trimming old imports', async function (ctx) {
    const oldest = await ctx.add()
    await ctx.age(ASHA, oldest, 60_000)
    const taken = await ctx.store.claim(ASHA, oldest)
    for (let i = 0; i < 3; i++) await ctx.add()
    expect(await fs.readFile(taken.archive, 'utf8')).to.equal('zip')
    await expect(
      fs.access(Path.join(ctx.root, ASHA, `${oldest}.json`))
    ).to.be.rejectedWith('ENOENT')
  })

  it('forgets an import after an hour', async function (ctx) {
    const id = await ctx.add()
    const fresh = await ctx.add(RAVI)
    await ctx.age(ASHA, id, 61 * 60 * 1000)
    expect(await ctx.store.claim(ASHA, id)).to.equal(null)
    const old = new Date(Date.now() - 61 * 60 * 1000)
    await fs.utimes(Path.join(ctx.root, ASHA), old, old)
    await ctx.store.expire()
    expect(await ctx.files()).to.deep.equal([
      RAVI,
      `${RAVI}/${fresh}.json`,
      `${RAVI}/${fresh}.zip`,
    ])
  })

  it('has nothing to delete before the first import', async function (ctx) {
    const store = new WordImportStore(Path.join(ctx.root, 'missing'))
    await store.expire()
    expect(await ctx.files()).to.deep.equal([])
  })

  it('can remove an import without deleting an in-flight claimed archive', async function (ctx) {
    const id = await ctx.add()
    const taken = await ctx.store.claim(ASHA, id)
    await ctx.store.remove(ASHA, id, { keepClaimed: true })
    expect(await fs.readFile(taken.archive, 'utf8')).to.equal('zip')
    await expect(
      fs.access(Path.join(ctx.root, ASHA, `${id}.json`))
    ).to.be.rejectedWith('ENOENT')
    await ctx.store.remove(ASHA, id)
    expect(await ctx.files()).to.deep.equal([ASHA])
  })

  it('ignores an entry removed while trimming old imports', async function (ctx) {
    const first = await ctx.add()
    await fs.unlink(Path.join(ctx.root, ASHA, `${first}.json`))
    const { id, archive } = await ctx.store.reserve(ASHA)
    await fs.writeFile(archive, 'zip')
    // Inject a dangling symlink so readdir lists a .json whose stat fails with ENOENT
    await fs.symlink(
      Path.join(ctx.root, ASHA, 'gone.json'),
      Path.join(ctx.root, ASHA, 'dangling.json')
    )
    await ctx.store.save(ASHA, id, { engine: 'pdflatex' })
    expect(await ctx.store.claim(ASHA, id)).to.not.equal(null)
  })
})
