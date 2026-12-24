import { beforeEach, describe, expect, it, vi } from 'vitest'
import MockRequest from '../../../../../test/unit/src/helpers/MockRequest.mjs'
import MockResponse from '../../../../../test/unit/src/helpers/MockResponse.mjs'

const APP = '../../../../../app/src/Features'

describe('TemplateGalleryController', function () {
  beforeEach(async function (ctx) {
    ctx.Manager = {
      getTemplatesPageData: vi.fn(async category => ({
        categoryName: category === 'thesis' ? 'Thesis' : undefined,
      })),
      fetchTemplatePreview: vi.fn(async () => ({
        stream: { pipe: res => res.end() },
        contentType: 'image/png',
      })),
    }
    ctx.ErrorController = { notFound: vi.fn() }
    vi.doMock('../../../app/src/TemplateGalleryManager.mjs', () => ({
      default: ctx.Manager,
    }))
    vi.doMock('../../../app/src/TemplateGalleryHelper.mjs', () => ({}))
    vi.doMock(`${APP}/Errors/ErrorController.mjs`, () => ({
      default: ctx.ErrorController,
    }))
    vi.doMock(`${APP}/Authentication/SessionManager.mjs`, () => ({
      default: {},
    }))
    ctx.Controller = (
      await import('../../../app/src/TemplateGalleryController.mjs')
    ).default
    ctx.req = new MockRequest(vi)
    ctx.req.i18n = { translate: key => key }
    ctx.res = new MockResponse(vi)
    ctx.open = async category => {
      ctx.req.params = { category }
      await ctx.Controller.templatesCategoryPage(ctx.req, ctx.res, vi.fn())
    }
  })

  for (const category of [undefined, 'all', 'thesis']) {
    it(`opens the gallery at ${category}`, async function (ctx) {
      await ctx.open(category)
      expect(ctx.res.renderedTemplate).to.match(/template-gallery$/)
      expect(ctx.ErrorController.notFound).not.toHaveBeenCalled()
    })
  }

  it('answers an unknown category with the not-found page', async function (ctx) {
    await ctx.open('no-such-category')
    expect(ctx.ErrorController.notFound).toHaveBeenCalledOnce()
    expect(ctx.res.renderedTemplate).to.equal(undefined)
  })

  it('lets the browser keep the picture of a template', async function (ctx) {
    ctx.req.params = { template_id: '6afd337ac183797af77f70f7' }
    ctx.req.query = { version: '1', style: 'thumbnail' }
    ctx.res.setHeader = vi.fn()
    await ctx.Controller.getTemplatePreview(ctx.req, ctx.res, vi.fn())
    expect(ctx.res.setHeader).toHaveBeenCalledWith(
      'Cache-Control',
      'private, max-age=604800'
    )
  })
})
