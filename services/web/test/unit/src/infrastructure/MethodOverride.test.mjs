import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import express from 'express'
import MockRequest from '../helpers/MockRequest.mjs'

const MODULE_PATH = '../../../../app/src/infrastructure/MethodOverride.mjs'

describe('MethodOverride', function () {
  let methodOverride, withoutMethodParameter

  beforeAll(async function () {
    ;({ default: methodOverride, withoutMethodParameter } = await import(
      MODULE_PATH
    ))
  })

  function run(method, url, query) {
    const req = new MockRequest(vi)
    req.method = method
    req.url = url
    req.query = query
    const next = vi.fn()
    methodOverride(req, {}, next)
    expect(next).toHaveBeenCalledOnce()
    return req
  }

  it('turns POST with _method=DELETE into DELETE and removes the parameter', function () {
    const req = run('POST', '/project/1/users/2?_method=DELETE', {
      _method: 'DELETE',
    })
    expect(req.method).to.equal('DELETE')
    expect(req.originalMethod).to.equal('POST')
    expect(req.query).to.deep.equal({})
    expect(req.url).to.equal('/project/1/users/2')
  })

  it('turns POST with _method=put into PUT', function () {
    const req = run('POST', '/project/1/users/2?_method=put', {
      _method: 'put',
    })
    expect(req.method).to.equal('PUT')
  })

  it('keeps the other query parameters as they were sent', function () {
    const req = run(
      'POST',
      '/project/1/output?clsiserverid=a%20b&_method=DELETE&compileGroup=standard',
      { clsiserverid: 'a b', _method: 'DELETE', compileGroup: 'standard' }
    )
    expect(req.method).to.equal('DELETE')
    expect(req.query).to.deep.equal({
      clsiserverid: 'a b',
      compileGroup: 'standard',
    })
    expect(req.url).to.equal(
      '/project/1/output?clsiserverid=a%20b&compileGroup=standard'
    )
  })

  for (const target of ['GET', 'HEAD', 'OPTIONS', 'PATCH', 'POST', 'junk']) {
    it(`does not turn POST into ${target}`, function () {
      const req = run('POST', `/x?_method=${target}`, { _method: target })
      expect(req.method).to.equal('POST')
      expect(req.originalMethod).to.equal(undefined)
    })
  }

  for (const method of ['GET', 'PUT', 'DELETE']) {
    it(`leaves a ${method} request alone`, function () {
      const req = run(method, '/x?_method=DELETE', { _method: 'DELETE' })
      expect(req.method).to.equal(method)
      expect(req.query).to.deep.equal({ _method: 'DELETE' })
    })
  }

  it('ignores a repeated _method parameter', function () {
    const req = run('POST', '/x?_method=DELETE&_method=PUT', {
      _method: ['DELETE', 'PUT'],
    })
    expect(req.method).to.equal('POST')
  })

  it('leaves a POST without _method alone', function () {
    const req = run('POST', '/x?a=1', { a: '1' })
    expect(req.method).to.equal('POST')
    expect(req.url).to.equal('/x?a=1')
  })

  describe('withoutMethodParameter', function () {
    it('removes _method wherever it is in the query', function () {
      expect(withoutMethodParameter('/x?_method=PUT')).to.equal('/x')
      expect(withoutMethodParameter('/x?a=1&_method=PUT')).to.equal('/x?a=1')
      expect(withoutMethodParameter('/x?_method=PUT&a=1')).to.equal('/x?a=1')
      expect(withoutMethodParameter('/x?_method')).to.equal('/x')
      expect(withoutMethodParameter('/x?_methods=1')).to.equal('/x?_methods=1')
      expect(withoutMethodParameter('/x')).to.equal('/x')
    })
  })

  describe('in an Express app', function () {
    let server, origin

    beforeAll(async function () {
      const app = express()
      app.use(express.json())
      app.use(methodOverride)
      const reply = (req, res) =>
        res.json({
          method: req.method,
          originalMethod: req.originalMethod,
          url: req.url,
          query: req.query,
          body: req.body,
        })
      app.put('/project/:id/users/:userId', reply)
      app.delete('/project/:id/users/:userId', reply)
      app.post('/project/:id/users/:userId', (req, res) =>
        res.status(418).json({ method: 'POST' })
      )
      await new Promise(resolve => {
        server = app.listen(0, '127.0.0.1', resolve)
      })
      origin = `http://127.0.0.1:${server.address().port}`
    })

    afterAll(async function () {
      await new Promise(resolve => server.close(resolve))
    })

    it('routes POST ?_method=PUT to the PUT route with its JSON body', async function () {
      const response = await fetch(`${origin}/project/1/users/2?_method=PUT`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ privilegeLevel: 'readOnly' }),
      })
      expect(response.status).to.equal(200)
      expect(await response.json()).to.deep.equal({
        method: 'PUT',
        originalMethod: 'POST',
        url: '/project/1/users/2',
        query: {},
        body: { privilegeLevel: 'readOnly' },
      })
    })

    it('routes POST ?_method=DELETE to the DELETE route', async function () {
      const response = await fetch(
        `${origin}/project/1/users/2?keep=1&_method=DELETE`,
        { method: 'POST' }
      )
      expect(response.status).to.equal(200)
      const body = await response.json()
      expect(body.method).to.equal('DELETE')
      expect(body.query).to.deep.equal({ keep: '1' })
    })

    it('still sends a plain POST to the POST route', async function () {
      const response = await fetch(`${origin}/project/1/users/2`, {
        method: 'POST',
      })
      expect(response.status).to.equal(418)
    })

    it('still answers real PUT and DELETE requests', async function () {
      for (const method of ['PUT', 'DELETE']) {
        const response = await fetch(`${origin}/project/1/users/2`, {
          method,
        })
        expect((await response.json()).method).to.equal(method)
      }
    })
  })
})
