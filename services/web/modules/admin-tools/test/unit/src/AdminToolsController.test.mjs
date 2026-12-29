import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as path from 'node:path'
import sinon from 'sinon'
import MockRequest from '../../../../../test/unit/src/helpers/MockRequest.mjs'
import MockResponse from '../../../../../test/unit/src/helpers/MockResponse.mjs'

const APP = '../../../../../app/src'
const modulePath = path.join(
  import.meta.dirname,
  '../../../app/src/AdminToolsController.mjs'
)

describe('AdminToolsController.activeProjects', function () {
  beforeEach(async function (ctx) {
    ctx.fetchJson = sinon.stub().resolves([
      {
        project_id: '507f1f77bcf86cd799439011',
        first_name: 'Asha',
        last_name: 'Devi',
        email: 'asha@example.com',
      },
      {
        project_id: '507f1f77bcf86cd799439012',
        first_name: 'Bala',
        last_name: 'Rao',
        email: 'bala@example.com',
      },
    ])
    ctx.getProject = sinon.stub()
    ctx.getProject.withArgs('507f1f77bcf86cd799439011').resolves(null)
    ctx.getProject.withArgs('507f1f77bcf86cd799439012').resolves({
      _id: '507f1f77bcf86cd799439012',
      name: 'Live Thesis',
    })

    vi.doMock('@overleaf/fetch-utils', () => ({ fetchJson: ctx.fetchJson }))
    vi.doMock('@overleaf/settings', () => ({
      default: { apis: { realTime: { url: 'http://realtime.invalid' } } },
    }))
    vi.doMock(
      path.join(import.meta.dirname, APP, 'Features/Project/ProjectGetter.mjs'),
      () => ({
        default: { promises: { getProject: ctx.getProject } },
      })
    )
    vi.doMock(
      path.join(import.meta.dirname, '../../../app/src/AdminThemeHelper.mjs'),
      () => ({
        getInitialTheme: sinon.stub().resolves('light'),
      })
    )

    ctx.Controller = (await import(modulePath)).default
    ctx.req = new MockRequest(vi)
    ctx.req.accepts = () => 'json'
    ctx.res = new MockResponse(vi)
    ctx.res.vary = sinon.stub()
    ctx.next = sinon.stub()
  })

  it('skips projects missing from the database instead of failing the whole list', async function (ctx) {
    await ctx.Controller.activeProjects(ctx.req, ctx.res, ctx.next)
    expect(ctx.next.called).to.equal(false)
    expect(JSON.parse(ctx.res.body)).to.deep.equal([
      {
        id: '507f1f77bcf86cd799439012',
        name: 'Live Thesis',
        activeUsers: [{ name: 'Bala Rao', email: 'bala@example.com' }],
        connectionCount: 1,
      },
    ])
  })
})
