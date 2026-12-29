import fs from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import Path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const REPORT = { ok: true, engine: 'pdflatex', counts: {}, items: [] }

describe('WordImportClient', function () {
  beforeEach(async function (ctx) {
    ctx.root = await fs.mkdtemp(Path.join(os.tmpdir(), 'word-import-'))
    ctx.upload = Path.join(ctx.root, 'upload')
    ctx.archive = Path.join(ctx.root, 'project.zip')
    await fs.writeFile(ctx.upload, 'the Word file')
    ctx.server = http.createServer(async (req, res) => {
      ctx.request = { url: req.url, body: '' }
      for await (const chunk of req) ctx.request.body += chunk
      ctx.answer(res)
    })
    await new Promise(resolve => ctx.server.listen(0, '127.0.0.1', resolve))
    const url = `http://127.0.0.1:${ctx.server.address().port}`
    vi.doMock('@overleaf/settings', () => ({
      default: { apis: { clsi: { url } } },
    }))
    ctx.client = await import('../../../app/src/WordImportClient.mjs')
    ctx.convert = () =>
      ctx.client.convertWordFile(ctx.upload, 'a & b.docx', ctx.archive)
  })

  afterEach(async function (ctx) {
    await new Promise(resolve => ctx.server.close(resolve))
    await fs.rm(ctx.root, { recursive: true, force: true })
  })

  it('takes the report and the project apart', async function (ctx) {
    const project = Buffer.alloc(200_000, 7)
    const report = Buffer.from(JSON.stringify(REPORT) + '\n')
    ctx.answer = res => {
      res.setHeader('X-Report-Length', report.length)
      res.setHeader('Content-Length', report.length + project.length)
      // in pieces that don't end where the report does
      res.write(report.subarray(0, 5))
      res.write(Buffer.concat([report.subarray(5), project.subarray(0, 9)]))
      res.end(project.subarray(9))
    }
    expect(await ctx.convert()).to.deep.equal(REPORT)
    expect(project.equals(await fs.readFile(ctx.archive))).to.equal(true)
    expect(ctx.request.url).to.equal(
      '/convert/word-to-project?name=a+%26+b.docx'
    )
    expect(ctx.request.body).to.include('the Word file')
  })

  it('does not take half a project', async function (ctx) {
    const report = Buffer.from(JSON.stringify(REPORT) + '\n')
    ctx.answer = res => {
      res.setHeader('X-Report-Length', report.length)
      res.setHeader('Content-Length', report.length + 2000)
      res.write(report)
      res.write(Buffer.alloc(1000), () => res.destroy())
    }
    const error = await ctx.convert().then(
      () => null,
      err => err
    )
    expect(error).to.be.instanceOf(Error)
  })

  for (const [status, code] of [
    [422, 'protected'],
    [503, 'busy'],
  ]) {
    it(`gives the reason of a ${status}`, async function (ctx) {
      ctx.answer = res => {
        res.statusCode = status
        res.end(JSON.stringify({ ok: false, code, message: 'Why.' }))
      }
      const error = await ctx.convert().catch(err => err)
      expect(error).to.be.instanceOf(ctx.client.WordImportRefusedError)
      expect(error.code).to.equal(code)
      expect(error.message).to.equal('Why.')
    })
  }

  it('does not show what else goes wrong', async function (ctx) {
    ctx.answer = res => {
      res.statusCode = 500
      res.end('secret path')
    }
    const error = await ctx.convert().catch(err => err)
    expect(error).to.not.be.instanceOf(ctx.client.WordImportRefusedError)
    ctx.answer = res => res.end('no report')
    const other = await ctx.convert().catch(err => err)
    expect(other.message).to.equal('Word import without a report')
  })

  it('gives up when CLSI accepts the Word file but never answers', async function (ctx) {
    const deadline = new AbortController()
    const timeout = vi
      .spyOn(AbortSignal, 'timeout')
      .mockReturnValue(deadline.signal)
    const received = Promise.withResolvers()
    ctx.answer = () => {
      received.resolve()
    }
    try {
      const result = ctx.convert().catch(err => err)
      await received.promise
      deadline.abort(new Error('request timed out'))
      const stopped = await Promise.race([
        result,
        new Promise(resolve => setTimeout(resolve, 200, 'still waiting')),
      ])
      expect(stopped).to.be.instanceOf(Error)
      expect(stopped.name).to.equal('AbortError')
      expect(stopped.message).to.equal('The user aborted a request.')
      expect(timeout).toHaveBeenCalledExactlyOnceWith(12 * 60_000)
    } finally {
      timeout.mockRestore()
      ctx.server.closeAllConnections?.()
    }
  })
})
