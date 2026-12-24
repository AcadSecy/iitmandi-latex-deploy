import { expect } from 'chai'
import { getRailPanelSizing } from '@/features/ide-react/components/rail/rail-panel'

describe('getRailPanelSizing', function () {
  it('gives the chat rail panel a wider default and a usable minimum width', function () {
    expect(getRailPanelSizing('chat', false)).to.deep.equal({
      id: 'ide-redesign-sidebar-panel-chat',
      defaultSize: 25,
      minSize: 15,
    })
  })

  it('uses file-tree sizing in history view even when chat tab is selected', function () {
    expect(getRailPanelSizing('chat', true)).to.deep.equal({
      id: 'ide-redesign-sidebar-panel-file-tree',
      defaultSize: 15,
      minSize: 5,
    })
  })

  it('keeps workbench and file-tree sizing unchanged', function () {
    expect(getRailPanelSizing('workbench', false)).to.deep.equal({
      id: 'ide-redesign-sidebar-panel-workbench',
      defaultSize: 20,
      minSize: 5,
    })
    expect(getRailPanelSizing('file-tree', false)).to.deep.equal({
      id: 'ide-redesign-sidebar-panel-file-tree',
      defaultSize: 15,
      minSize: 5,
    })
  })
})
