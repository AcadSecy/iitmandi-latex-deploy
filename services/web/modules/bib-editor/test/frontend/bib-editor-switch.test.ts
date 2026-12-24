import { expect } from 'chai'
import {
  getVisualEditorComponent,
  isVisualEditorAvailable,
} from '../../frontend/js/bib-editor-visual-provider'
import { extension } from '../../frontend/js/extensions/bib-editor-extension'

const setSwitch = (enableBibEditor: boolean) =>
  window.metaAttributesCache.set('ol-ExposedSettings', {
    ...window.metaAttributesCache.get('ol-ExposedSettings'),
    enableBibEditor,
  })

describe('the switch of the bibliography editor', function () {
  it('leaves .bib files as they are while it is off', function () {
    setSwitch(false)
    expect(isVisualEditorAvailable('refs.bib')).to.equal(false)
    expect(getVisualEditorComponent('refs.bib')).to.equal(null)
    expect(extension()).to.deep.equal([])
  })

  it('offers the visual editor for .bib files only when it is on', function () {
    setSwitch(true)
    expect(isVisualEditorAvailable('refs.bib')).to.equal(true)
    expect(isVisualEditorAvailable('main.tex')).to.equal(false)
    expect(extension()).to.have.length(2)
  })
})
