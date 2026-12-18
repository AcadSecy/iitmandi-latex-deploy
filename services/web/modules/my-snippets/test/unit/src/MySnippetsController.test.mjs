import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as path from 'node:path'
import mongodb from 'mongodb-legacy'
import MockRequest from '../../../../../test/unit/src/helpers/MockRequest.mjs'
import MockResponse from '../../../../../test/unit/src/helpers/MockResponse.mjs'
import FakeSnippetCollection from './helpers/FakeSnippetCollection.mjs'

const controllerPath = path.join(
  import.meta.dirname,
  '../../../app/src/MySnippetsController.mjs'
)
const modelPath = path.join(
  import.meta.dirname,
  '../../../app/src/MySnippets.mjs'
)

const { ObjectId } = mongodb

const ALICE = new ObjectId().toString()
const BOB = new ObjectId().toString()

describe('MySnippetsController', function () {
  beforeEach(async function (ctx) {
    ctx.collection = new FakeSnippetCollection()
    ctx.loggedIn = ALICE
    vi.doMock('../../../../../app/src/infrastructure/mongodb.mjs', () => ({
      ObjectId,
      getCollectionInternal: async name => {
        expect(name).to.equal('userSnippets')
        return ctx.collection
      },
    }))
    vi.doMock(
      '../../../../../app/src/Features/Authentication/SessionManager.mjs',
      () => ({ default: { getLoggedInUserId: () => ctx.loggedIn } })
    )
    ctx.Controller = (await import(controllerPath)).default
    ctx.limits = await import(modelPath)

    // calls a route as the logged-in user; resolves to the response
    ctx.call = async (handler, { params = {}, body = {} } = {}) => {
      const req = new MockRequest(vi)
      req.params = params
      req.body = body
      const res = new MockResponse(vi)
      let error = null
      // the routes are async: this waits for them to answer or fail
      await ctx.Controller[handler](req, res, err => {
        error = err
      })
      return {
        status: res.statusCode,
        body: res.body ? JSON.parse(res.body) : null,
        headers: res.headers,
        error,
      }
    }
    ctx.list = async () => (await ctx.call('listSnippets')).body.snippets
    ctx.create = body => ctx.call('createSnippet', { body })
  })

  describe('listSnippets', function () {
    it('lists none for a new user, with the limits', async function (ctx) {
      const res = await ctx.call('listSnippets')
      expect(res.status).to.equal(200)
      expect(res.body).to.deep.equal({
        snippets: [],
        limits: { maxSnippets: 100, maxNameLength: 60, maxBodyLength: 10000 },
      })
      expect(res.headers['Cache-Control']).to.equal('no-store')
    })
  })

  describe('createSnippet', function () {
    it('saves a snippet and lists it', async function (ctx) {
      const res = await ctx.create({
        name: ' \\myfig ',
        body: '\\begin{figure}\n\\caption{${1:caption}}\n\\end{figure}',
      })
      expect(res.status).to.equal(200)
      expect(res.body.snippet).to.include({ name: '\\myfig' })
      expect(res.body.snippet.id).to.match(/^[0-9a-f]{24}$/)
      expect(await ctx.list()).to.deep.equal([res.body.snippet])
    })

    it('accepts the fields base64-encoded in payload', async function (ctx) {
      const fields = { name: '\\myfig', body: '\\caption{${1:caption}}' }
      const res = await ctx.create({
        payload: Buffer.from(JSON.stringify(fields)).toString('base64'),
      })
      expect(res.status).to.equal(200)
      expect(res.body.snippet).to.include(fields)
    })

    it('refuses an encoded body that is not a snippet', async function (ctx) {
      const res = await ctx.create({
        payload: Buffer.from('{"name":1}').toString('base64'),
      })
      expect(res.error?.name).to.equal('InvalidRequestError')
    })

    it('refuses a name the user already has', async function (ctx) {
      await ctx.create({ name: 'Closing', body: 'Yours sincerely,' })
      const res = await ctx.create({ name: 'Closing', body: 'Regards,' })
      expect(res).to.deep.include({
        status: 422,
        body: { error: 'name_taken' },
      })
      expect(await ctx.list()).to.have.length(1)
    })

    it(`refuses more than ${100} snippets`, async function (ctx) {
      for (let i = 0; i < ctx.limits.MAX_SNIPPETS; i++) {
        expect(
          (await ctx.create({ name: `s${i}`, body: 'x' })).status
        ).to.equal(200)
      }
      const res = await ctx.create({ name: 'one more', body: 'x' })
      expect(res).to.deep.include({
        status: 422,
        body: { error: 'too_many_snippets' },
      })
      expect(await ctx.list()).to.have.length(ctx.limits.MAX_SNIPPETS)
    })

    const invalid = [
      ['an empty name', { name: '  ', body: 'x' }, 'name_required'],
      ['a long name', { name: 'n'.repeat(61), body: 'x' }, 'name_too_long'],
      ['a name with a newline', { name: 'a\nb', body: 'x' }, 'name_invalid'],
      [
        'a command name with other characters',
        { name: '\\my fig', body: 'x' },
        'command_name_invalid',
      ],
      [
        'a command name with digits',
        { name: '\\fig2', body: 'x' },
        'command_name_invalid',
      ],
      ['an empty body', { name: 'a', body: ' \n ' }, 'body_required'],
      [
        'a body over the size limit',
        { name: 'a', body: 'x'.repeat(10001) },
        'body_too_long',
      ],
    ]
    for (const [what, body, error] of invalid) {
      it(`refuses ${what}`, async function (ctx) {
        expect(await ctx.create(body)).to.deep.include({
          status: 422,
          body: { error },
        })
        expect(await ctx.list()).to.deep.equal([])
      })
    }

    it('accepts a body of exactly the size limit', async function (ctx) {
      const res = await ctx.create({ name: 'a', body: 'x'.repeat(10000) })
      expect(res.status).to.equal(200)
    })

    it('refuses a request without a name or body', async function (ctx) {
      for (const body of [{ name: 'a' }, { name: 1, body: 'x' }]) {
        const res = await ctx.call('createSnippet', { body })
        expect(res.error?.name).to.equal('InvalidRequestError')
      }
      expect(await ctx.list()).to.deep.equal([])
    })
  })

  describe('updateSnippet', function () {
    it('changes the name and body', async function (ctx) {
      const { snippet } = (await ctx.create({ name: 'a', body: 'x' })).body
      const res = await ctx.call('updateSnippet', {
        params: { snippetId: snippet.id },
        body: { name: '\\b', body: 'y' },
      })
      expect(res.body.snippet).to.deep.equal({
        id: snippet.id,
        name: '\\b',
        body: 'y',
      })
      expect(await ctx.list()).to.deep.equal([res.body.snippet])
    })

    it('keeps the name when only the body changes', async function (ctx) {
      const { snippet } = (await ctx.create({ name: 'a', body: 'x' })).body
      const res = await ctx.call('updateSnippet', {
        params: { snippetId: snippet.id },
        body: { name: 'a', body: 'y' },
      })
      expect(res.status).to.equal(200)
    })

    it("refuses another snippet's name", async function (ctx) {
      await ctx.create({ name: 'a', body: 'x' })
      const { snippet } = (await ctx.create({ name: 'b', body: 'x' })).body
      const res = await ctx.call('updateSnippet', {
        params: { snippetId: snippet.id },
        body: { name: 'a', body: 'x' },
      })
      expect(res).to.deep.include({
        status: 422,
        body: { error: 'name_taken' },
      })
    })

    it('checks the limits', async function (ctx) {
      const { snippet } = (await ctx.create({ name: 'a', body: 'x' })).body
      const res = await ctx.call('updateSnippet', {
        params: { snippetId: snippet.id },
        body: { name: 'a', body: 'x'.repeat(10001) },
      })
      expect(res).to.deep.include({
        status: 422,
        body: { error: 'body_too_long' },
      })
    })

    it('answers 404 for a snippet that does not exist', async function (ctx) {
      const res = await ctx.call('updateSnippet', {
        params: { snippetId: new ObjectId().toString() },
        body: { name: 'a', body: 'x' },
      })
      expect(res).to.deep.include({ status: 404, body: { error: 'not_found' } })
    })
  })

  describe('deleteSnippet', function () {
    it('deletes a snippet', async function (ctx) {
      const { snippet } = (await ctx.create({ name: 'a', body: 'x' })).body
      const res = await ctx.call('deleteSnippet', {
        params: { snippetId: snippet.id },
      })
      expect(res.status).to.equal(204)
      expect(await ctx.list()).to.deep.equal([])
    })

    it('answers 404 for a snippet that does not exist', async function (ctx) {
      const res = await ctx.call('deleteSnippet', {
        params: { snippetId: new ObjectId().toString() },
      })
      expect(res.status).to.equal(404)
    })
  })

  describe('another user', function () {
    beforeEach(async function (ctx) {
      ctx.alices = (
        await ctx.create({ name: '\\myfig', body: 'x' })
      ).body.snippet
      ctx.loggedIn = BOB
    })

    it('lists none of the first user’s snippets', async function (ctx) {
      expect(await ctx.list()).to.deep.equal([])
    })

    it('cannot change them', async function (ctx) {
      const res = await ctx.call('updateSnippet', {
        params: { snippetId: ctx.alices.id },
        body: { name: '\\myfig', body: 'changed' },
      })
      expect(res.status).to.equal(404)
      ctx.loggedIn = ALICE
      expect((await ctx.list())[0].body).to.equal('x')
    })

    it('cannot delete them', async function (ctx) {
      const res = await ctx.call('deleteSnippet', {
        params: { snippetId: ctx.alices.id },
      })
      expect(res.status).to.equal(404)
      ctx.loggedIn = ALICE
      expect(await ctx.list()).to.have.length(1)
    })

    it('may use the same names', async function (ctx) {
      const res = await ctx.create({ name: '\\myfig', body: 'mine' })
      expect(res.status).to.equal(200)
      expect(await ctx.list()).to.have.length(1)
    })

    it('has limits of their own', async function (ctx) {
      for (let i = 0; i < ctx.limits.MAX_SNIPPETS; i++) {
        await ctx.create({ name: `s${i}`, body: 'x' })
      }
      ctx.loggedIn = ALICE
      expect((await ctx.create({ name: 'b', body: 'x' })).status).to.equal(200)
    })
  })
})
