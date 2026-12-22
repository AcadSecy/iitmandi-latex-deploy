import { beforeEach, describe, expect, it, vi } from 'vitest'

const MODULE_PATH = '../../../app/src/TemplateGalleryManager.mjs'

describe('TemplateGalleryManager.fetchTemplatePreview', function () {
  beforeEach(async function (ctx) {
    ctx.fetchStreamWithResponse = vi.fn().mockResolvedValue({
      response: { ok: true, body: [] },
    })

    vi.doMock('@overleaf/settings', () => ({
      default: { apis: { filestore: { url: 'http://filestore' } } },
    }))
    vi.doMock('@overleaf/fetch-utils', () => ({
      fetchStreamWithResponse: ctx.fetchStreamWithResponse,
    }))
    vi.doMock('../../../app/src/models/Template.mjs', () => ({ Template: {} }))
    vi.doMock('../../../app/src/TemplateGalleryHelper.mjs', () => ({}))
    vi.doMock('../../../app/src/CleanHtml.mjs', () => ({}))

    ctx.Manager = (await import(MODULE_PATH)).default
  })

  for (const style of ['preview', 'thumbnail']) {
    it(`serves the ${style} image as a PNG`, async function (ctx) {
      const { contentType } = await ctx.Manager.fetchTemplatePreview({
        templateId: 'abc',
        version: '1',
        style,
      })
      expect(contentType).to.equal('image/png')
    })
  }

  it('serves the file without a style as a PDF', async function (ctx) {
    const { contentType } = await ctx.Manager.fetchTemplatePreview({
      templateId: 'abc',
      version: '1',
    })
    expect(contentType).to.equal('application/pdf')
  })

  it('rejects an unknown style without fetching', async function (ctx) {
    await expect(
      ctx.Manager.fetchTemplatePreview({
        templateId: 'abc',
        version: '1',
        style: 'svg',
      })
    ).to.be.rejectedWith('Wrong style')
    expect(ctx.fetchStreamWithResponse).not.toHaveBeenCalled()
  })
})
