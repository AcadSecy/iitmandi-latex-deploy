import http from 'node:http'
import express from 'express'
import Layer from 'express/lib/router/layer.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import catchRouteErrors from '../../../../app/src/infrastructure/CatchRouteErrors.mjs'

describe('CatchRouteErrors', function () {
  beforeEach(async function (ctx) {
    ctx.original = {
      handle_request: Layer.prototype.handle_request,
      handle_error: Layer.prototype.handle_error,
    }
    catchRouteErrors()

    ctx.onError = vi.fn()
    ctx.app = express()
    const router = express.Router()
    ctx.app.use(router)
    ctx.nonPromiseCatch = vi.fn()
    router.get('/works', async (req, res) => {
      res.send('fine')
    })
    router.get('/non-promise-catch', (req, res) => {
      res.send('not a promise')
      return { catch: ctx.nonPromiseCatch }
    })
    router.get('/sync', () => {
      throw new Error('sync')
    })
    router.get('/async', async () => {
      throw new Error('async')
    })
    router.get('/empty', () => Promise.reject())
    router.get('/reject-route', () => Promise.reject('route'))
    router.get('/reject-router', () => Promise.reject('router'))
    router.get(
      '/middleware',
      async () => {
        throw new Error('middleware')
      },
      (req, res) => res.send('must not be reached')
    )
    router.get('/half-sent', async (req, res) => {
      res.write('half')
      throw new Error('half-sent')
    })
    router.get('/error-handler', () => {
      throw new Error('first')
    })
    // eslint-disable-next-line no-unused-vars
    ctx.app.use(async (err, req, res, next) => {
      if (err.message === 'first') throw new Error('second')
      next(err)
    })
    ctx.app.use((err, req, res, next) => {
      ctx.onError(err.message)
      if (res.headersSent) return next(err)
      res.status(500).send('failed')
    })
    ctx.app.set('env', 'test')
    ctx.server = http.createServer(ctx.app)
    await new Promise(resolve => ctx.server.listen(0, '127.0.0.1', resolve))
    ctx.get = path =>
      new Promise((resolve, reject) => {
        const { port } = ctx.server.address()
        http
          .get({ host: '127.0.0.1', port, path, agent: false }, res => {
            let body = ''
            res.on('data', data => (body += data))
            res.on('end', () => resolve({ status: res.statusCode, body }))
            res.on('error', reject)
          })
          .on('error', reject)
      })
  })

  afterEach(async function (ctx) {
    Object.assign(Layer.prototype, ctx.original)
    await new Promise(resolve => ctx.server.close(resolve))
  })

  it('leaves a handler that works alone', async function (ctx) {
    expect(await ctx.get('/works')).to.deep.equal({ status: 200, body: 'fine' })
    expect(ctx.onError).not.toHaveBeenCalled()
  })

  it('does not call catch on a non-Promise return value', async function (ctx) {
    expect(await ctx.get('/non-promise-catch')).to.deep.equal({
      status: 200,
      body: 'not a promise',
    })
    expect(ctx.nonPromiseCatch).not.toHaveBeenCalled()
    expect(ctx.onError).not.toHaveBeenCalled()
  })

  for (const [path, message] of [
    ['/sync', 'sync'],
    ['/async', 'async'],
    ['/empty', 'request failed'],
    ['/reject-route', 'request failed'],
    ['/reject-router', 'request failed'],
    ['/middleware', 'middleware'],
    ['/error-handler', 'second'],
  ]) {
    it(`passes the error of ${path} to the error handler`, async function (ctx) {
      expect(await ctx.get(path)).to.deep.equal({ status: 500, body: 'failed' })
      expect(ctx.onError).toHaveBeenCalledExactlyOnceWith(message)
    })
  }

  it('ends a half sent answer and goes on answering others', async function (ctx) {
    const result = await ctx.get('/half-sent').catch(err => err)
    expect(result).to.be.an.instanceOf(Error)
    expect(ctx.onError).toHaveBeenCalledExactlyOnceWith('half-sent')
    expect((await ctx.get('/works')).status).to.equal(200)
  })
})
