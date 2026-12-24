import { beforeEach, describe, expect, it, vi } from 'vitest'

const APP = '../../../../../app/src/Features'

describe('validateTemplateInput', function () {
  beforeEach(async function (ctx) {
    for (const name of [
      'Project/ProjectGetter',
      'Project/ProjectLocator',
      'Downloads/ProjectZipStreamManager',
      'DocumentUpdater/DocumentUpdaterHandler',
      'Compile/ClsiManager',
      'User/UserGetter',
    ]) {
      vi.doMock(`${APP}/${name}.mjs`, () => ({ default: {} }))
    }
    vi.doMock('../../../app/src/models/Template.mjs', () => ({ Template: {} }))
    ctx.validate = (
      await import('../../../app/src/TemplateGalleryHelper.mjs')
    ).validateTemplateInput
  })

  for (const name of ['', '   ']) {
    it(`says that ${JSON.stringify(name)} is no title`, function (ctx) {
      expect(() => ctx.validate({ name })).to.throw('Template title is empty.')
    })
  }

  it('accepts an edit that leaves the title alone', function (ctx) {
    expect(() => ctx.validate({ license: 'CC0' })).to.not.throw()
  })
})
