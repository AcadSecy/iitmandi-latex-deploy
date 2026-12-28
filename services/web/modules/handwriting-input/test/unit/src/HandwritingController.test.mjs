import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import http from 'node:http'
import * as path from 'node:path'
import express from 'express'
import MockRequest from '../../../../../test/unit/src/helpers/MockRequest.mjs'
import MockResponse from '../../../../../test/unit/src/helpers/MockResponse.mjs'

const modulePath = path.join(
  import.meta.dirname,
  '../../../app/src/HandwritingController.mjs'
)

const STROKES = [
  [
    { x: 1, y: 2 },
    { x: 3, y: 4 },
  ],
]

describe('HandwritingController', function () {
  beforeEach(async function (ctx) {
    ctx.Settings = {
      handwriting: { enabled: true, recognizerUrl: 'http://recognizer/api' },
    }
    vi.doMock('@overleaf/settings', () => ({ default: ctx.Settings }))
    ctx.fetch = vi.fn()
    vi.stubGlobal('fetch', ctx.fetch)
    ctx.Controller = (await import(modulePath)).default
    ctx.req = new MockRequest(vi)
    ctx.req.body = { strokes: STROKES }
    ctx.res = new MockResponse(vi)
  })

  afterEach(function () {
    vi.unstubAllGlobals()
  })

  it('returns 503 when no recognizer is configured', async function (ctx) {
    ctx.Settings.handwriting.recognizerUrl = ''
    await ctx.Controller.recognize(ctx.req, ctx.res)
    expect(ctx.res.statusCode).to.equal(503)
    expect(ctx.fetch).not.toHaveBeenCalled()
  })

  it('returns 503 when handwriting is turned off', async function (ctx) {
    ctx.Settings.handwriting.enabled = false
    await ctx.Controller.recognize(ctx.req, ctx.res)
    expect(ctx.res.statusCode).to.equal(503)
    expect(ctx.fetch).not.toHaveBeenCalled()
  })

  it('refuses too many strokes before calling the recognizer', async function (ctx) {
    ctx.req.body = { strokes: Array.from({ length: 201 }, () => STROKES[0]) }
    await ctx.Controller.recognize(ctx.req, ctx.res)
    expect(ctx.res.statusCode).to.equal(400)
    expect(ctx.fetch).not.toHaveBeenCalled()
  })

  it('refuses points that are not numbers', async function (ctx) {
    ctx.req.body = { strokes: [[{ x: 'a', y: 1 }]] }
    await ctx.Controller.recognize(ctx.req, ctx.res)
    expect(ctx.res.statusCode).to.equal(400)
  })

  it('refuses malformed bodies and out-of-range coordinates before calling the recognizer', async function (ctx) {
    for (const body of [
      null,
      [],
      { strokes: [[{ x: 1e6, y: 0 }]] },
      { strokes: [[{ x: 0, y: -1e7 }]] },
    ]) {
      ctx.req.body = body
      await ctx.Controller.recognize(ctx.req, ctx.res)
      expect(ctx.res.statusCode).to.equal(400)
    }
    expect(ctx.fetch).not.toHaveBeenCalled()
  })

  it('passes only coordinates and returns the LaTeX', async function (ctx) {
    ctx.req.body = { strokes: [[{ x: 1, y: 2, extra: 'drop me' }]] }
    ctx.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({ latex: '\\frac{a}{b}', confidence: 0.8 }),
    })
    await ctx.Controller.recognize(ctx.req, ctx.res)
    const [url, options] = ctx.fetch.mock.calls[0]
    expect(url).to.equal('http://recognizer/api')
    expect(JSON.parse(options.body)).to.deep.equal({
      strokes: [[{ x: 1, y: 2 }]],
    })
    expect(JSON.parse(ctx.res.body)).to.deep.equal({
      latex: '\\frac{a}{b}',
      confidence: 0.8,
      unsure: [],
      others: [],
    })
  })

  it('passes on what is doubtful and the other readings', async function (ctx) {
    ctx.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        latex: 'x^{2}',
        confidence: 0.4,
        unsure: [
          [0, 1],
          [3, 4],
        ],
        others: ['X^{2}', '', 7, 'a', 'b', 'c', 'd'],
      }),
    })
    await ctx.Controller.recognize(ctx.req, ctx.res)
    expect(JSON.parse(ctx.res.body)).to.deep.equal({
      latex: 'x^{2}',
      confidence: 0.4,
      unsure: [
        [0, 1],
        [3, 4],
      ],
      others: ['X^{2}', 'a', 'b', 'c'],
    })
  })

  it('drops doubtful parts that lie outside the LaTeX', async function (ctx) {
    ctx.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        latex: 'xy',
        unsure: [[1, 1], [0, 1], [0, 2], [1, 9], ['1', 2], [1, 2, 3], null],
      }),
    })
    await ctx.Controller.recognize(ctx.req, ctx.res)
    expect(JSON.parse(ctx.res.body).unsure).to.deep.equal([[0, 1]])
  })

  it('passes on the pixels of a photo', async function (ctx) {
    const picture = {
      width: 20,
      height: 10,
      pixels: Buffer.alloc(200, 255).toString('base64'),
    }
    ctx.req.body = { picture: { ...picture, name: 'drop me' } }
    ctx.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({ latex: 'x' }),
    })
    await ctx.Controller.recognize(ctx.req, ctx.res)
    expect(JSON.parse(ctx.fetch.mock.calls[0][1].body)).to.deep.equal({
      picture,
    })
    expect(JSON.parse(ctx.res.body).latex).to.equal('x')
  })

  it('refuses a picture whose size and pixels do not agree', async function (ctx) {
    const pixels = Buffer.alloc(200).toString('base64')
    for (const picture of [
      null,
      { width: 20, height: 10 },
      { width: 20, height: 11, pixels },
      { width: 20.5, height: 10, pixels },
      { width: 5, height: 40, pixels },
      { width: 4000, height: 4000, pixels },
      { width: 20, height: 10, pixels: '*'.repeat(268) },
      // 8 * 8 = 64 bytes requires '==' padding; single '=' is invalid base64 padding
      { width: 8, height: 8, pixels: 'A'.repeat(87) + '=' },
      // 8 * 9 = 72 bytes requires no padding; '==' is invalid
      { width: 8, height: 9, pixels: 'A'.repeat(94) + '==' },
    ]) {
      ctx.req.body = { picture }
      await ctx.Controller.recognize(ctx.req, ctx.res)
      expect(ctx.res.statusCode).to.equal(400)
    }
    ctx.req.body = {
      strokes: STROKES,
      picture: { width: 20, height: 10, pixels },
    }
    await ctx.Controller.recognize(ctx.req, ctx.res)
    expect(ctx.res.statusCode).to.equal(400)
    expect(ctx.fetch).not.toHaveBeenCalled()
  })

  it('returns 504 when the recognizer times out', async function (ctx) {
    const err = new Error('timed out')
    err.name = 'TimeoutError'
    ctx.fetch.mockRejectedValue(err)
    await ctx.Controller.recognize(ctx.req, ctx.res)
    expect(ctx.res.statusCode).to.equal(504)
  })

  it('returns 502 when the recognizer answers without LaTeX', async function (ctx) {
    ctx.fetch.mockResolvedValue({ ok: true, json: async () => ({}) })
    await ctx.Controller.recognize(ctx.req, ctx.res)
    expect(ctx.res.statusCode).to.equal(502)
  })

  describe('ink sent as a file', function () {
    beforeEach(async function (ctx) {
      ctx.fetch.mockResolvedValue({
        ok: true,
        json: async () => ({ latex: 'x', confidence: 0.9 }),
      })
      const app = express()
      app.use(express.json({ limit: '12mb' }))
      app.post('/', ctx.Controller.receiveInk, ctx.Controller.recognize)
      ctx.server = await new Promise(resolve => {
        const server = app.listen(0, '127.0.0.1', () => resolve(server))
      })
    })

    afterEach(async function (ctx) {
      await new Promise(resolve => ctx.server.close(resolve))
    })

    function post(ctx, body, headers = {}) {
      return new Promise((resolve, reject) => {
        const request = http.request(
          {
            host: '127.0.0.1',
            port: ctx.server.address().port,
            method: 'POST',
            headers: { ...headers, 'Content-Length': Buffer.byteLength(body) },
          },
          response => {
            let text = ''
            response.on('data', part => (text += part))
            response.on('end', () =>
              resolve({ status: response.statusCode, body: JSON.parse(text) })
            )
          }
        )
        request.on('error', reject)
        request.end(body)
      })
    }

    function postFile(ctx, content, name = 'ink') {
      const body = [
        '--edge',
        `Content-Disposition: form-data; name="${name}"; filename="ink"`,
        'Content-Type: application/octet-stream',
        '',
        content,
        '--edge--',
        '',
      ].join('\r\n')
      return post(ctx, body, {
        'Content-Type': 'multipart/form-data; boundary=edge',
      })
    }

    it('reads as many points as the recognizer takes', async function (ctx) {
      const strokes = Array.from({ length: 200 }, (_, i) =>
        Array.from({ length: 100 }, (_, j) => ({ x: j + 0.125, y: i }))
      )
      const { status, body } = await postFile(ctx, JSON.stringify({ strokes }))
      expect(status).to.equal(200)
      expect(body.latex).to.equal('x')
      expect(JSON.parse(ctx.fetch.mock.calls[0][1].body)).to.deep.equal({
        strokes,
      })
    })

    it('reads the largest photo that the panel sends', async function (ctx) {
      const picture = {
        width: 1000,
        height: 1000,
        pixels: Buffer.alloc(1_000_000, 200).toString('base64'),
      }
      const { status } = await postFile(ctx, JSON.stringify({ picture }))
      expect(status).to.equal(200)
      expect(JSON.parse(ctx.fetch.mock.calls[0][1].body)).to.deep.equal({
        picture,
      })
    })

    it('still reads the JSON body of a page that was loaded before', async function (ctx) {
      const { status } = await post(ctx, JSON.stringify({ strokes: STROKES }), {
        'Content-Type': 'application/json',
      })
      expect(status).to.equal(200)
      expect(ctx.fetch).toHaveBeenCalledOnce()
    })

    it('refuses a file that is not JSON, not ink, too large or not expected', async function (ctx) {
      expect((await postFile(ctx, 'no JSON')).status).to.equal(400)
      expect((await postFile(ctx, 'null')).status).to.equal(400)
      expect((await postFile(ctx, '{"strokes":[]}')).status).to.equal(400)
      expect((await postFile(ctx, ' '.repeat(2_000_001))).status).to.equal(413)
      const other = await postFile(
        ctx,
        JSON.stringify({ strokes: STROKES }),
        'other'
      )
      expect(other.status).to.equal(400)
      expect(ctx.fetch).not.toHaveBeenCalled()
    })
  })
})
