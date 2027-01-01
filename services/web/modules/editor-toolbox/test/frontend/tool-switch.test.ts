import { expect } from 'chai'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import { isToolOn } from '../../frontend/js/tool-switch'

describe('switching tools off', function () {
  beforeEach(resetMeta)
  afterEach(resetMeta)

  it('leaves everything on by default', function () {
    expect(isToolOn('qr-code')).to.be.true
    window.metaAttributesCache.delete('ol-ExposedSettings')
    expect(isToolOn('qr-code')).to.be.true
  })

  it('leaves out what the server names, and only that', function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      editorToolsOff: ['circuit-maker', 'qr-code'],
    } as any)
    expect(isToolOn('qr-code')).to.be.false
    expect(isToolOn('circuit-maker')).to.be.false
    expect(isToolOn('gantt-chart')).to.be.true
  })
})
