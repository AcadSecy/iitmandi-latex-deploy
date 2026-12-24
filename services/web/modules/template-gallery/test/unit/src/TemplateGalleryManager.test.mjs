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
    ctx.template = { name: 'Thesis', version: 2, owner: 'owner', save: vi.fn() }
    ctx.Template = {
      findById: vi.fn().mockResolvedValue(ctx.template),
      findOne: vi.fn(() => ({ exec: async () => null })),
    }
    ctx.generateTemplateData = vi.fn().mockRejectedValue(new Error('stop'))

    vi.doMock('../../../app/src/models/Template.mjs', () => ({
      Template: ctx.Template,
    }))
    ctx.canUserOverrideTemplate = vi
      .fn()
      .mockResolvedValue({ canOverride: true, templateOwnerName: 'you' })
    vi.doMock('../../../app/src/TemplateGalleryHelper.mjs', () => ({
      canUserOverrideTemplate: ctx.canUserOverrideTemplate,
      deleteTemplateAssets: ctx.deleteTemplateAssets,
      generateTemplateData: ctx.generateTemplateData,
      renderTemplateHtmlFields: vi.fn(),
      validateTemplateInput: vi.fn(),
    }))
    vi.doMock('../../../app/src/CleanHtml.mjs', () => ({
      cleanHtml: value => value,
    }))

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

  describe('editTemplate', function () {
    it('saves only the fields the edit form has', async function (ctx) {
      const result = await ctx.Manager.editTemplate({
        templateId: TEMPLATE_ID,
        updates: {
          name: 'New name',
          owner: 'someone-else',
          version: 9,
          description: '<script>alert(1)</script>',
        },
      })
      expect(ctx.template).to.include({
        name: 'New name',
        owner: 'owner',
        version: 2,
      })
      expect(ctx.template).to.not.have.property('description')
      expect(result).to.have.all.keys('name', 'lastUpdated')
      expect(ctx.template.save).toHaveBeenCalled()
    })
  })

  describe('getTemplate', function () {
    for (const [key, val] of [
      ['$where', 'sleep(1000)'],
      ['owner', 'someone'],
      ['name', { $ne: '' }],
      [['name'], ['Thesis']],
    ]) {
      it(`does not query ${JSON.stringify({ key, val })}`, async function (ctx) {
        expect(await ctx.Manager.getTemplate(key, val)).to.equal(null)
        expect(ctx.Template.findOne).not.toHaveBeenCalled()
      })
    }

    it('queries by name', async function (ctx) {
      await ctx.Manager.getTemplate('name', 'Thesis')
      expect(ctx.Template.findOne).toHaveBeenCalledWith({ name: 'Thesis' })
    })
  })

  describe('getCategoryTemplates', function () {
    it('projects and returns each template category for gallery search', async function (ctx) {
      ctx.Template.find = vi.fn(() => ({
        exec: async () => [
          {
            _id: TEMPLATE_ID,
            version: 1,
            name: 'IIT Mandi Resume',
            author: 'IIT Mandi LaTeX',
            description: 'One-page resume for placements.',
            category: '/templates/cv',
            lastUpdated: new Date('2026-01-01T00:00:00.000Z'),
          },
        ],
      }))

      const result = await ctx.Manager.getCategoryTemplates({ category: 'all' })
      expect(ctx.Template.find).toHaveBeenCalledWith(
        {},
        expect.objectContaining({ category: 1 })
      )
      expect(result.templates[0].category).to.equal('/templates/cv')
    })
  })

  describe('createTemplateFromProject', function () {
    it('rejects a build ID that is a path', async function (ctx) {
      await expect(
        ctx.Manager.createTemplateFromProject({
          projectId: 'project',
          userId: 'user',
          templateSource: { name: 'Thesis', build: '../../../other' },
        })
      ).to.be.rejectedWith('Invalid build ID')
      expect(ctx.generateTemplateData).not.toHaveBeenCalled()
    })

    it('accepts a real build ID', async function (ctx) {
      await expect(
        ctx.Manager.createTemplateFromProject({
          projectId: 'project',
          userId: 'user',
          templateSource: { name: 'Thesis', build: '19c5a1b2c3d-0123456789abcdef' },
        })
      ).to.be.rejectedWith('stop')
    })

    describe('when the name is taken', function () {
      beforeEach(function (ctx) {
        ctx.Template.findOne.mockReturnValue({ exec: async () => ctx.template })
        ctx.publish = override =>
          ctx.Manager.createTemplateFromProject({
            projectId: 'project',
            userId: 'user',
            templateSource: { name: 'Thesis', override },
          })
      })

      it('refuses an override from a user who may not replace it', async function (ctx) {
        ctx.canUserOverrideTemplate.mockResolvedValue({
          canOverride: false,
          templateOwnerName: 'Owner',
        })
        expect(await ctx.publish(true)).to.deep.equal({
          conflict: true,
          canOverride: false,
          templateOwnerName: 'Owner',
        })
        expect(ctx.generateTemplateData).not.toHaveBeenCalled()
      })

      it('asks a user who may replace it to confirm first', async function (ctx) {
        expect(await ctx.publish(false)).to.include({
          conflict: true,
          canOverride: true,
        })
        expect(ctx.generateTemplateData).not.toHaveBeenCalled()
      })

      it('goes ahead once that user confirms', async function (ctx) {
        await expect(ctx.publish(true)).to.be.rejectedWith('stop')
      })
    })
  })

  describe('deleteTemplate', function () {
    it('deletes the files of the current version, whatever the page says', async function (ctx) {
      await ctx.Manager.deleteTemplate({ templateId: TEMPLATE_ID, version: 1 })
      expect(ctx.deleteTemplateAssets).toHaveBeenCalledWith(
        TEMPLATE_ID,
        2,
        true
      )
    })

    it('says that a template is not there any more', async function (ctx) {
      ctx.Template.findById.mockResolvedValue(null)
      const error = await ctx.Manager.deleteTemplate({
        templateId: TEMPLATE_ID,
      }).catch(err => err)
      expect(error.constructor.name).to.equal('NotFoundError')
      expect(ctx.deleteTemplateAssets).not.toHaveBeenCalled()
    })

    for (const { templateId } of INVALID_IDS.slice(0, 3)) {
      it(`rejects ${JSON.stringify(templateId)} without deleting`, async function (ctx) {
        await expect(
          ctx.Manager.deleteTemplate({ templateId })
        ).to.be.rejectedWith('Invalid template ID or version')
        expect(ctx.deleteTemplateAssets).not.toHaveBeenCalled()
      })
    }
  })

  describe('getCategoryTemplates', function () {
    it('answers an unknown order with a user error', async function (ctx) {
      ctx.Template.find = () => ({ exec: async () => [] })
      for (const query of [{ by: 'owner' }, { order: 'up' }]) {
        const error = await ctx.Manager.getCategoryTemplates({
          category: 'all',
          ...query,
        }).catch(err => err)
        expect(error.constructor.name).to.equal('InvalidError')
      }
    })
  })
})
