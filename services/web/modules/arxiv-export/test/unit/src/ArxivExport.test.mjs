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

  describe('listCompiledFiles', function () {
    const list = (ctx, rootDocPath, workDir, ...inputs) =>
      Object.fromEntries(
        ctx.ArxivExport.listCompiledFiles(
          [`PWD ${workDir}`, ...inputs.map(input => `INPUT ${input}`)].join(
            '\n'
          ),
          rootDocPath
        ).map(({ path, name }) => [path, name])
      )

    it('names the main .bbl after the main file, next to it', function (ctx) {
      expect(
        list(ctx, '/main.tex', '/compile', 'main.tex', '/compile/output.bbl')
      ).toEqual({ 'output.bbl': 'main.bbl' })
      expect(
        list(
          ctx,
          '/v1.2/my paper.final.tex',
          '/compile/v1.2',
          '/compile/output.bbl'
        )
      ).toEqual({ 'output.bbl': 'v1.2/my paper.final.bbl' })
      expect(list(ctx, '/main', '/compile', 'output.bbl')).toEqual({
        'output.bbl': 'main.bbl',
      })
    })

    it('finds more bibliographies, indexes, glossaries and lists of symbols', function (ctx) {
      expect(
        list(
          ctx,
          '/src/main.tex',
          '/compile/src',
          '/usr/share/texmf/article.cls',
          '/compile/ch/one.bbl',
          '/compile/src/ch/two.bbl',
          'ch/three.bbl',
          '/compile/S.bbl',
          '/compile/output.ind',
          '/compile/output.ind',
          '/compile/people.ind',
          '/compile/output.gls',
          '/compile/output.nls',
          // \\newglossary[nlg]{notation}{not}{ntn}{Notation}
          '/compile/output.not'
        )
      ).toEqual({
        'ch/one.bbl': 'src/ch/one.bbl',
        'src/ch/two.bbl': 'src/ch/two.bbl',
        'src/ch/three.bbl': 'src/ch/three.bbl',
        'S.bbl': 'src/S.bbl',
        'output.ind': 'src/main.ind',
        'people.ind': 'src/people.ind',
        'output.gls': 'src/main.gls',
        'output.nls': 'src/main.nls',
        'output.not': 'src/main.not',
      })
    })

    it('keeps a $ in the main file name', function (ctx) {
      expect(
        list(ctx, '/paper$&1.tex', '/compile', '/compile/output.bbl')
      ).toEqual({ 'output.bbl': 'paper$&1.bbl' })
    })

    it('ignores output.fls without a PWD header and extra build files', function (ctx) {
      expect(
        ctx.ArxivExport.listCompiledFiles(
          'INPUT /compile/output.bbl\n',
          '/main.tex'
        )
      ).toEqual([])
      expect(
        list(
          ctx,
          '/main.tex',
          '/compile',
          '/compile/output.brf',
          '/compile/output.dvi',
          '/compile/output.xdv',
          '/compile/output.idx',
          '/compile/output.glo',
          '/compile/output.acn',
          '/compile/output.nlo',
          '/compile/output.stdout'
        )
      ).toEqual({})
    })

    it('leaves out what arXiv makes itself, and files from elsewhere', function (ctx) {
      expect(
        list(
          ctx,
          '/main.tex',
          '/compile',
          '/compile/output.aux',
          '/compile/output.toc',
          '/compile/output.out',
          '/compile/figure.pdf',
          '/compile/../etc/x.bbl',
          '/usr/share/x.bbl',
          '../x.bbl'
        )
      ).toEqual({})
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
      const entries = ctx.ArxivExport.listEntries(docs, files)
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
        ctx.ArxivExport.listEntries(docs, files).map(entry => entry.name)
      ).toEqual(['main.ind', 'main.tex', 'refs.bib', 'results.out'])
    })

    it('drops an uploaded .bbl that the compiled one replaces, and keeps others', function (ctx) {
      const docs = { '/main.tex': doc('a') }
      const files = {
        '/main.bbl': { hash: 'old' },
        '/chapter1.bbl': { hash: 'unit' },
      }
      expect(
        ctx.ArxivExport.listEntries(docs, files, ['main.bbl']).map(
          entry => entry.name
        )
      ).toEqual(['chapter1.bbl', 'main.tex'])
      expect(
        ctx.ArxivExport.listEntries(docs, files).map(entry => entry.name)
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
        ctx.ArxivExport.listEntries(docs, {}).map(entry => entry.name)
      ).toEqual(['ok.tex'])
    })
  })

  describe('getCompiledFiles', function () {
    const get = (ctx, projectPaths = []) =>
      ctx.ArxivExport.getCompiledFiles(
        'project-1',
        'user-1',
        'clsi-1',
        '18f-1a2',
        '/main.tex',
        projectPaths
      )
    const build = (ctx, files) =>
      ctx.ClsiManager.promises.getOutputFileStream.callsFake(
        async (projectId, userId, clsiServerId, buildId, path) => {
          if (!(path in files)) {
            throw new Errors.OutputFileFetchFailedError('failed', {
              status: 404,
            })
          }
          return streamOf(files[path])
        }
      )

    it('reads the files that LaTeX read in the build', async function (ctx) {
      build(ctx, {
        'output.fls':
          'PWD /compile\nINPUT main.tex\nINPUT /compile/output.bbl\nINPUT /compile/output.gls\n',
        'output.bbl': '\\begin{thebibliography}{1}',
        'output.gls': '\\glossarysection',
      })
      const files = await get(ctx)
      expect(files.map(({ name, content }) => [name, `${content}`])).toEqual([
        ['main.bbl', '\\begin{thebibliography}{1}'],
        ['main.gls', '\\glossarysection'],
      ])
      expect(
        ctx.ClsiManager.promises.getOutputFileStream.firstCall.args
      ).toEqual(['project-1', 'user-1', 'clsi-1', '18f-1a2', 'output.fls'])
    })

    it("leaves the project's own files to the sources", async function (ctx) {
      build(ctx, { 'output.fls': 'PWD /compile\nINPUT old/part.bbl\n' })
      expect(await get(ctx, ['/main.tex', '/old/part.bbl'])).toEqual([])
    })

    it('gives null when the build is gone, wholly or in part', async function (ctx) {
      build(ctx, {})
      expect(await get(ctx)).toBe(null)
      build(ctx, { 'output.fls': 'PWD /compile\nINPUT /compile/output.bbl\n' })
      expect(await get(ctx)).toBe(null)
    })

    it('passes on other failures of the compile server', async function (ctx) {
      ctx.ClsiManager.promises.getOutputFileStream.rejects(
        new Errors.OutputFileFetchFailedError('failed', { status: 500 })
      )
      await expect(get(ctx)).to.be.rejectedWith('failed')
    })

    it('refuses a file far too big to be one of these', async function (ctx) {
      const megabyte = Buffer.alloc(1024 * 1024, 'x')
      ctx.ClsiManager.promises.getOutputFileStream.resolves(
        Readable.from(Array.from({ length: 17 }, () => megabyte))
      )
      await expect(get(ctx)).to.be.rejectedWith('too large')
    })
  })

  describe('createArchive', function () {
    it('zips the documents, the files and the compiled .bbl', async function (ctx) {
      const docs = { '/main.tex': doc('a', '\\documentclass{article}', 'x') }
      const files = { '/fig/plot.png': { hash: 'h1' } }
      const entries = ctx.ArxivExport.listEntries(docs, files, ['main.bbl'])
      const archive = ctx.ArxivExport.createArchive('project-1', entries, [
        { name: 'main.bbl', content: Buffer.from('bibliography') },
      ])
      expect(await readZip(await collect(archive))).toEqual({
        'fig/plot.png': 'blob h1',
        'main.tex': '\\documentclass{article}\nx',
        'main.bbl': 'bibliography',
      })
    })

    it('zips the sources alone without a .bbl', async function (ctx) {
      const entries = ctx.ArxivExport.listEntries(
        { '/main.tex': doc('a', 'x') },
        {}
      )
      const archive = ctx.ArxivExport.createArchive('project-1', entries, [])
      expect(await readZip(await collect(archive))).toEqual({ 'main.tex': 'x' })
    })

    it('stops fetching a file when the download stops', async function (ctx) {
      const pending = new PassThrough()
      ctx.ProjectZipStreamManager.getFileStream.callsFake(
        (projectId, file, callback) => callback(null, pending)
      )
      const entries = ctx.ArxivExport.listEntries(
        {},
        { '/big.pdf': { hash: 'h1' } }
      )
      const archive = ctx.ArxivExport.createArchive('project-1', entries, [])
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
        { '/fig.png': { hash: 'h1' } }
      )
      const archive = ctx.ArxivExport.createArchive('project-1', entries, [])
      await expect(collect(archive)).to.be.rejectedWith('blob missing')
    })
  })
})
