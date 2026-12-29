import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as path from 'node:path'
import sinon from 'sinon'

const modulePath = path.join(
  import.meta.dirname,
  '../../../app/src/ChapterCompileRouter.mjs'
)

describe('ChapterCompileRouter', function () {
  beforeEach(async function (ctx) {
    ctx.ChapterCompile = {
      getChapters: sinon.stub().resolves(['chapters/intro']),
    }
    vi.doMock('../../../app/src/ChapterCompile.mjs', () => ({
      default: ctx.ChapterCompile,
    }))
    vi.doMock(
      '../../../../../app/src/Features/Authorization/AuthorizationMiddleware.mjs',
      () => ({ default: {} })
    )
    ctx.Router = (await import(modulePath)).default
    ctx.res = { json: sinon.stub() }
  })

  it('lists the chapters of the root it is given', async function (ctx) {
    await ctx.Router.sendChapters(
      { params: { Project_id: 'project-1' }, query: { rootDocId: 'open-doc' } },
      ctx.res
    )
    sinon.assert.calledWith(
      ctx.ChapterCompile.getChapters,
      'project-1',
      'open-doc'
    )
    sinon.assert.calledWith(ctx.res.json, { chapters: ['chapters/intro'] })
  })

  it("falls back to the project's main document", async function (ctx) {
    await ctx.Router.sendChapters(
      { params: { Project_id: 'project-1' }, query: {} },
      ctx.res
    )
    sinon.assert.calledWith(
      ctx.ChapterCompile.getChapters,
      'project-1',
      undefined
    )
  })

  it('ignores a rootDocId that is not a single string', async function (ctx) {
    await ctx.Router.sendChapters(
      { params: { Project_id: 'project-1' }, query: { rootDocId: ['a', 'b'] } },
      ctx.res
    )
    sinon.assert.calledWith(
      ctx.ChapterCompile.getChapters,
      'project-1',
      undefined
    )
  })

  it('passes rejections from getChapters to Express next()', async function (ctx) {
    const failure = new Error('database unavailable')
    ctx.ChapterCompile.getChapters.rejects(failure)
    let routeHandler
    const webRouter = {
      get: sinon.stub().callsFake((_path, _auth, handler) => {
        routeHandler = handler
      }),
    }
    ctx.Router.apply(webRouter)
    expect(routeHandler).toBeTypeOf('function')

    const next = sinon.stub()
    await routeHandler(
      { params: { Project_id: 'project-1' }, query: {} },
      ctx.res,
      next
    )
    sinon.assert.calledOnceWithExactly(next, failure)
  })
})
