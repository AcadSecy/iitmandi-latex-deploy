import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs/promises'
import os from 'node:os'
import Path from 'node:path'
import BblManager from '../../../app/js/BblManager.js'

const toResources = paths => paths.map(path => ({ path }))

describe('BblManager', () => {
  describe('findReadyMadeBbl', () => {
    const find = (root, paths) =>
      BblManager.findReadyMadeBbl(root, toResources(paths))

    it('finds the .bbl file beside the main file', () => {
      expect(find('ms.tex', ['ms.tex', 'ms.bbl'])).to.equal('ms.bbl')
      expect(find('a/ms.tex', ['a/ms.tex', 'a/ms.bbl'])).to.equal('a/ms.bbl')
    })

    it('leaves the work to BibTeX when there is a .bib file', () => {
      expect(find('ms.tex', ['ms.tex', 'ms.bbl', 'refs.BIB'])).to.equal(null)
    })

    it('does not replace an output.bbl of the project', () => {
      expect(find('ms.tex', ['ms.tex', 'ms.bbl', 'output.bbl'])).to.equal(null)
    })

    it('does not take the .bbl file of another document', () => {
      expect(find('ms.tex', ['ms.tex', 'other.bbl', 'a/ms.bbl'])).to.equal(null)
    })
  })

  describe('copyReadyMadeBbl', () => {
    beforeEach(async ctx => {
      ctx.dir = await fs.mkdtemp(Path.join(os.tmpdir(), 'bbl-manager-'))
    })

    afterEach(async ctx => {
      await fs.rm(ctx.dir, { recursive: true, force: true })
    })

    it('copies the file to output.bbl', async ctx => {
      await fs.writeFile(Path.join(ctx.dir, 'ms.bbl'), 'references')
      await BblManager.promises.copyReadyMadeBbl(
        ctx.dir,
        'ms.tex',
        toResources(['ms.tex', 'ms.bbl'])
      )
      expect(
        await fs.readFile(Path.join(ctx.dir, 'output.bbl'), 'utf8')
      ).to.equal('references')
    })

    it('does nothing for other projects', async ctx => {
      await BblManager.promises.copyReadyMadeBbl(
        ctx.dir,
        'ms.tex',
        toResources(['ms.tex', 'refs.bib'])
      )
      expect(await fs.readdir(ctx.dir)).to.deep.equal([])
    })

    it('removes a previously copied output.bbl after a .bib file is added', async ctx => {
      await fs.writeFile(Path.join(ctx.dir, 'ms.bbl'), 'old references')
      await BblManager.promises.copyReadyMadeBbl(
        ctx.dir,
        'ms.tex',
        toResources(['ms.tex', 'ms.bbl'])
      )
      expect(
        await fs.readFile(Path.join(ctx.dir, 'output.bbl'), 'utf8')
      ).to.equal('old references')

      await BblManager.promises.copyReadyMadeBbl(
        ctx.dir,
        'ms.tex',
        toResources(['ms.tex', 'ms.bbl', 'refs.bib'])
      )
      expect(await fs.readdir(ctx.dir)).to.deep.equal(['ms.bbl'])
    })

    it('keeps a BibTeX-generated output.bbl when output.blg exists', async ctx => {
      await fs.writeFile(Path.join(ctx.dir, 'ms.bbl'), 'same refs')
      await fs.writeFile(Path.join(ctx.dir, 'output.bbl'), 'same refs')
      await fs.writeFile(Path.join(ctx.dir, 'output.blg'), 'bibtex log')

      await BblManager.promises.copyReadyMadeBbl(
        ctx.dir,
        'ms.tex',
        toResources(['ms.tex', 'ms.bbl', 'refs.bib'])
      )
      expect(
        await fs.readFile(Path.join(ctx.dir, 'output.bbl'), 'utf8')
      ).to.equal('same refs')
    })

    it('does not fail the compile if the ready-made .bbl file is missing on disk', async ctx => {
      await expect(
        BblManager.promises.copyReadyMadeBbl(
          ctx.dir,
          'ms.tex',
          toResources(['ms.tex', 'ms.bbl'])
        )
      ).to.be.fulfilled
      expect(await fs.readdir(ctx.dir)).to.deep.equal([])
    })

    it('removes a previously copied subfolder output.bbl after a .bib file is added', async ctx => {
      await fs.mkdir(Path.join(ctx.dir, 'paper'), { recursive: true })
      await fs.writeFile(Path.join(ctx.dir, 'paper/ms.bbl'), 'old references')
      await BblManager.promises.copyReadyMadeBbl(
        ctx.dir,
        'paper/ms.tex',
        toResources(['paper/ms.tex', 'paper/ms.bbl'])
      )
      await BblManager.promises.copyReadyMadeBbl(
        ctx.dir,
        'paper/ms.tex',
        toResources(['paper/ms.tex', 'paper/ms.bbl', 'paper/refs.bib'])
      )
      await expect(
        fs.access(Path.join(ctx.dir, 'output.bbl'))
      ).to.be.rejectedWith()
    })

    it('handles an empty rootResourcePath safely', () => {
      expect(BblManager.findReadyMadeBbl('', toResources(['.bbl']))).to.equal(
        null
      )
    })

    it('removes a previously copied output.bbl when the ready-made .bbl file is deleted', async ctx => {
      await fs.writeFile(Path.join(ctx.dir, 'ms.bbl'), 'old references')
      await BblManager.promises.copyReadyMadeBbl(
        ctx.dir,
        'ms.tex',
        toResources(['ms.tex', 'ms.bbl'])
      )
      await fs.unlink(Path.join(ctx.dir, 'ms.bbl'))

      await BblManager.promises.copyReadyMadeBbl(
        ctx.dir,
        'ms.tex',
        toResources(['ms.tex'])
      )
      await expect(
        fs.access(Path.join(ctx.dir, 'output.bbl'))
      ).to.be.rejectedWith()
    })

    it('removes a previously copied output.bbl when switching to a main file without a sibling .bbl', async ctx => {
      await fs.writeFile(Path.join(ctx.dir, 'ms.bbl'), 'old references')
      await BblManager.promises.copyReadyMadeBbl(
        ctx.dir,
        'ms.tex',
        toResources(['ms.tex', 'ms.bbl', 'other.tex'])
      )

      await BblManager.promises.copyReadyMadeBbl(
        ctx.dir,
        'other.tex',
        toResources(['ms.tex', 'ms.bbl', 'other.tex'])
      )
      await expect(
        fs.access(Path.join(ctx.dir, 'output.bbl'))
      ).to.be.rejectedWith()
    })

    it('removes a previously copied output.bbl even if the .bbl was edited before a .bib file was added', async ctx => {
      await fs.writeFile(Path.join(ctx.dir, 'ms.bbl'), 'old references')
      await BblManager.promises.copyReadyMadeBbl(
        ctx.dir,
        'ms.tex',
        toResources(['ms.tex', 'ms.bbl'])
      )
      await fs.writeFile(Path.join(ctx.dir, 'ms.bbl'), 'edited references')

      await BblManager.promises.copyReadyMadeBbl(
        ctx.dir,
        'ms.tex',
        toResources(['ms.tex', 'ms.bbl', 'refs.bib'])
      )
      await expect(
        fs.access(Path.join(ctx.dir, 'output.bbl'))
      ).to.be.rejectedWith()
    })
  })
})
