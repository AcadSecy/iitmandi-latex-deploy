import { beforeEach, describe, expect, it, vi } from 'vitest'

const MODULE_PATH = '../../../app/src/TemplateGalleryManager.mjs'
const TEMPLATE_ID = '6afd337ac183797af77f70f7'

const INVALID_IDS = [
  { templateId: undefined, version: '1' },
  { templateId: '../../bucket/x/key', version: '1' },
  { templateId: `${TEMPLATE_ID}/v/1/zip#`, version: '1' },
  { templateId: TEMPLATE_ID, version: undefined },
  { templateId: TEMPLATE_ID, version: '1/zip#' },
  { templateId: TEMPLATE_ID, version: '../../x' },
  { templateId: TEMPLATE_ID, version: ['1', '2'] },
]

describe('TemplateGalleryManager', function () {
  beforeEach(async function (ctx) {
    ctx.fetchStreamWithResponse = vi.fn().mockResolvedValue({
      response: { ok: true, body: [] },
    })
    ctx.deleteTemplateAssets = vi.fn().mockResolvedValue()

    vi.doMock('@overleaf/settings', () => ({
      default: { apis: { filestore: { url: 'http://filestore' } } },
    }))
    vi.doMock('@overleaf/fetch-utils', () => ({
      fetchStreamWithResponse: ctx.fetchStreamWithResponse,
    }))
    vi.doMock('../../../app/src/models/Template.mjs', () => ({ Template: {} }))
    vi.doMock('../../../app/src/TemplateGalleryHelper.mjs', () => ({
      deleteTemplateAssets: ctx.deleteTemplateAssets,
    }))
    vi.doMock('../../../app/src/CleanHtml.mjs', () => ({}))

    ctx.Manager = (await import(MODULE_PATH)).default
  })

  describe('fetchTemplatePreview', function () {
    for (const style of ['preview', 'thumbnail']) {
      it(`serves the ${style} image as a PNG`, async function (ctx) {
        const { contentType } = await ctx.Manager.fetchTemplatePreview({
          templateId: TEMPLATE_ID,
          version: '1',
          style,
        })
        expect(contentType).to.equal('image/png')
      })
    }

    it('serves the file without a style as a PDF', async function (ctx) {
      const { contentType } = await ctx.Manager.fetchTemplatePreview({
        templateId: TEMPLATE_ID,
        version: '1',
      })
      expect(contentType).to.equal('application/pdf')
    })

    it('rejects an unknown style without fetching', async function (ctx) {
      await expect(
        ctx.Manager.fetchTemplatePreview({
          templateId: TEMPLATE_ID,
          version: '1',
          style: 'svg',
        })
      ).to.be.rejectedWith('Wrong style')
      expect(ctx.fetchStreamWithResponse).not.toHaveBeenCalled()
    })

    for (const ids of INVALID_IDS) {
      it(`rejects ${JSON.stringify(ids)} without fetching`, async function (ctx) {
        await expect(
          ctx.Manager.fetchTemplatePreview(ids)
        ).to.be.rejectedWith('Invalid template ID or version')
        expect(ctx.fetchStreamWithResponse).not.toHaveBeenCalled()
      })
    }
  })

  describe('deleteTemplate', function () {
    it('deletes the files of a numeric version', async function (ctx) {
      await ctx.Manager.deleteTemplate({ templateId: TEMPLATE_ID, version: 2 })
      expect(ctx.deleteTemplateAssets).toHaveBeenCalledWith(
        TEMPLATE_ID,
        2,
        true
      )
    })

    for (const ids of INVALID_IDS) {
      it(`rejects ${JSON.stringify(ids)} without deleting`, async function (ctx) {
        await expect(ctx.Manager.deleteTemplate(ids)).to.be.rejectedWith(
          'Invalid template ID or version'
        )
        expect(ctx.deleteTemplateAssets).not.toHaveBeenCalled()
      })
    }
  })
})
