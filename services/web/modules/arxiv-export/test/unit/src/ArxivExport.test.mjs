import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as path from 'node:path'
import { PassThrough, Readable } from 'node:stream'
import sinon from 'sinon'
import Errors from '../../../../../app/src/Features/Errors/Errors.js'
import { doc, readZip, streamOf } from './helpers.mjs'

// the test and the module must share the error classes for instanceof
vi.mock('../../../../../app/src/Features/Errors/Errors.js', () =>
  vi.importActual('../../../../../app/src/Features/Errors/Errors.js')
)

const modulePath = path.join(
  import.meta.dirname,
  '../../../app/src/ArxivExport.mjs'
)

async function collect(stream) {
  const chunks = []
  for await (const chunk of stream) chunks.push(chunk)
  return Buffer.concat(chunks)
}

describe('ArxivExport', function () {
  beforeEach(async function (ctx) {
    ctx.ClsiManager = {
      promises: { getOutputFileStream: sinon.stub() },
    }
    ctx.ProjectZipStreamManager = {
      getFileStream: sinon.stub().callsFake((projectId, file, callback) => {
        callback(null, streamOf(`blob ${file.hash}`))
      }),
    }
    vi.doMock(
      '../../../../../app/src/Features/Compile/ClsiManager.mjs',
      () => ({ default: ctx.ClsiManager })
    )
    vi.doMock(
      '../../../../../app/src/Features/Downloads/ProjectZipStreamManager.mjs',
      () => ({ default: ctx.ProjectZipStreamManager })
    )
    ctx.ArxivExport = (await import(modulePath)).default
  })

  describe('bblPathFor', function () {
    it('names the .bbl after the main file, next to it', function (ctx) {
      expect(ctx.ArxivExport.bblPathFor('/main.tex')).toBe('main.bbl')
      expect(ctx.ArxivExport.bblPathFor('/paper/my paper.tex')).toBe(
        'paper/my paper.bbl'
      )
    })

    it('replaces only the last extension', function (ctx) {
      expect(ctx.ArxivExport.bblPathFor('/v1.2/paper.final.tex')).toBe(
        'v1.2/paper.final.bbl'
      )
      expect(ctx.ArxivExport.bblPathFor('/main.ltx')).toBe('main.bbl')
      expect(ctx.ArxivExport.bblPathFor('/main')).toBe('main.bbl')
    })
  })

  describe('findDocPath', function () {
    it('finds a document by id', function (ctx) {
      const docs = { '/main.tex': doc('a'), '/paper/supp.tex': doc('b') }
      expect(ctx.ArxivExport.findDocPath(docs, 'b')).toBe('/paper/supp.tex')
      expect(ctx.ArxivExport.findDocPath(docs, { toString: () => 'a' })).toBe(
        '/main.tex'
      )
    })

    it('gives null for a missing or unset document', function (ctx) {
      const docs = { '/main.tex': doc('a') }
      expect(ctx.ArxivExport.findDocPath(docs, 'gone')).toBe(null)
      expect(ctx.ArxivExport.findDocPath(docs, undefined)).toBe(null)
    })
  })

  describe('listEntries', function () {
    it('lists documents and files by name, without the leading slash', function (ctx) {
      const docs = { '/main.tex': doc('a'), '/sections/intro.tex': doc('b') }
      const files = { '/figures/plot.pdf': { hash: 'h1' } }
      const entries = ctx.ArxivExport.listEntries(docs, files, null)
      expect(entries.map(entry => entry.name)).toEqual([
        'figures/plot.pdf',
        'main.tex',
        'sections/intro.tex',
      ])
      expect(entries[0].file).toBe(files['/figures/plot.pdf'])
      expect(entries[1].doc).toBe(docs['/main.tex'])
    })

    it('leaves out build output that was uploaded with the sources', function (ctx) {
      const docs = { '/main.tex': doc('a'), '/main.log': doc('b') }
      const files = {
        '/main.aux': { hash: 'h1' },
        '/main.synctex.gz': { hash: 'h2' },
        '/main.run.xml': { hash: 'h3' },
        '/refs.bib': { hash: 'h4' },
        '/main.ind': { hash: 'h5' },
        '/results.out': { hash: 'h6' },
      }
      expect(
        ctx.ArxivExport.listEntries(docs, files, null).map(entry => entry.name)
      ).toEqual(['main.ind', 'main.tex', 'refs.bib', 'results.out'])
    })

    it('drops an uploaded .bbl that the compiled one replaces, and keeps others', function (ctx) {
      const docs = { '/main.tex': doc('a') }
      const files = {
        '/main.bbl': { hash: 'old' },
        '/chapter1.bbl': { hash: 'unit' },
      }
      expect(
        ctx.ArxivExport.listEntries(docs, files, 'main.bbl').map(
          entry => entry.name
        )
      ).toEqual(['chapter1.bbl', 'main.tex'])
      expect(
        ctx.ArxivExport.listEntries(docs, files, null).map(entry => entry.name)
      ).toEqual(['chapter1.bbl', 'main.bbl', 'main.tex'])
    })

    it('refuses paths that could unpack outside the ZIP folder', function (ctx) {
      const docs = {
        '/../evil.tex': doc('a'),
        '/a/./b.tex': doc('b'),
        '/a//b.tex': doc('c'),
        '/a\\..\\..\\c.tex': doc('d'),
        '/ok.tex': doc('e'),
      }
      expect(
        ctx.ArxivExport.listEntries(docs, {}, null).map(entry => entry.name)
      ).toEqual(['ok.tex'])
    })
  })

  describe('getCompiledBbl', function () {
    it('reads output.bbl of the build', async function (ctx) {
      ctx.ClsiManager.promises.getOutputFileStream.resolves(
        streamOf('\\begin{thebibliography}{1}')
      )
      const bbl = await ctx.ArxivExport.getCompiledBbl(
        'project-1',
        'user-1',
        'clsi-1',
        '18f-1a2'
      )
      expect(bbl.toString()).toBe('\\begin{thebibliography}{1}')
      expect(
        ctx.ClsiManager.promises.getOutputFileStream.firstCall.args
      ).toEqual(['project-1', 'user-1', 'clsi-1', '18f-1a2', 'output.bbl'])
    })

    it('gives null when the build has no .bbl or is gone', async function (ctx) {
      ctx.ClsiManager.promises.getOutputFileStream.rejects(
        new Errors.OutputFileFetchFailedError('failed', { status: 404 })
      )
      expect(
        await ctx.ArxivExport.getCompiledBbl('project-1', null, undefined, 'b')
      ).toBe(null)
    })

    it('passes on other failures of the compile server', async function (ctx) {
      ctx.ClsiManager.promises.getOutputFileStream.rejects(
        new Errors.OutputFileFetchFailedError('failed', { status: 500 })
      )
      await expect(
        ctx.ArxivExport.getCompiledBbl('project-1', null, undefined, 'b')
      ).to.be.rejectedWith('failed')
    })

    it('refuses a file far too big to be a .bbl', async function (ctx) {
      const megabyte = Buffer.alloc(1024 * 1024, 'x')
      ctx.ClsiManager.promises.getOutputFileStream.resolves(
        Readable.from(Array.from({ length: 17 }, () => megabyte))
      )
      await expect(
        ctx.ArxivExport.getCompiledBbl('project-1', null, undefined, 'b')
      ).to.be.rejectedWith('too large')
    })
  })

  describe('createArchive', function () {
    it('zips the documents, the files and the compiled .bbl', async function (ctx) {
      const docs = { '/main.tex': doc('a', '\\documentclass{article}', 'x') }
      const files = { '/fig/plot.png': { hash: 'h1' } }
      const entries = ctx.ArxivExport.listEntries(docs, files, 'main.bbl')
      const archive = ctx.ArxivExport.createArchive('project-1', entries, {
        name: 'main.bbl',
        content: Buffer.from('bibliography'),
      })
      expect(await readZip(await collect(archive))).toEqual({
        'fig/plot.png': 'blob h1',
        'main.tex': '\\documentclass{article}\nx',
        'main.bbl': 'bibliography',
      })
    })

    it('zips the sources alone without a .bbl', async function (ctx) {
      const entries = ctx.ArxivExport.listEntries(
        { '/main.tex': doc('a', 'x') },
        {},
        null
      )
      const archive = ctx.ArxivExport.createArchive('project-1', entries, null)
      expect(await readZip(await collect(archive))).toEqual({ 'main.tex': 'x' })
    })

    it('stops fetching a file when the download stops', async function (ctx) {
      const pending = new PassThrough()
      ctx.ProjectZipStreamManager.getFileStream.callsFake(
        (projectId, file, callback) => callback(null, pending)
      )
      const entries = ctx.ArxivExport.listEntries(
        {},
        { '/big.pdf': { hash: 'h1' } },
        null
      )
      const archive = ctx.ArxivExport.createArchive('project-1', entries, null)
      archive.resume()
      await new Promise(resolve => setImmediate(resolve))
      archive.destroy()
      await new Promise(resolve => setImmediate(resolve))
      expect(pending.destroyed).toBe(true)
    })

    it('fails the stream when a file cannot be read', async function (ctx) {
      ctx.ProjectZipStreamManager.getFileStream.callsFake(
        (projectId, file, callback) => callback(new Error('blob missing'))
      )
      const entries = ctx.ArxivExport.listEntries(
        { '/main.tex': doc('a', 'x') },
        { '/fig.png': { hash: 'h1' } },
        null
      )
      const archive = ctx.ArxivExport.createArchive('project-1', entries, null)
      await expect(collect(archive)).to.be.rejectedWith('blob missing')
    })
  })
})
