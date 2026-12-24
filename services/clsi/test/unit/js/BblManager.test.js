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
  })
})
