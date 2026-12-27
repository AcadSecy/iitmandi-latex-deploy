import React from 'react'
import { expect } from 'chai'
import sinon from 'sinon'
import { render } from '@testing-library/react'
import { Panel, PanelGroup } from 'react-resizable-panels'
import * as railPanel from '@/features/ide-react/components/rail/rail-panel'
import * as railOverflow from '@/features/ide-react/hooks/use-rail-overflow'
import { RailLayout } from '@/features/ide-react/components/rail/rail'
import { EditorProviders } from '../../../../helpers/editor-providers'

describe('<RailLayout /> accessibility', function () {
  it('places only role="tab" elements directly inside role="tablist"', function () {
    const previousExposed = window.metaAttributesCache.get('ol-ExposedSettings')
    const previousCapabilities =
      window.metaAttributesCache.get('ol-capabilities')
    const previousPreventCompile = window.metaAttributesCache.get(
      'ol-preventCompileOnLoad'
    )
    window.metaAttributesCache.set('ol-ExposedSettings', {
      isOverleaf: false,
      githubSyncEnabled: false,
      zoteroEnabled: false,
    })
    window.metaAttributesCache.set('ol-capabilities', [])
    window.metaAttributesCache.set('ol-preventCompileOnLoad', true)
    // Stub RailPanel so child panel layout effects do not run in jsdom.
    const railPanelStub = sinon
      .stub(railPanel, 'default')
      .callsFake(() => null as unknown as React.ReactElement)
    // Return deterministic split between visible tabs and overflow so both the
    // rail tabs and the "more options" dropdown button are rendered.
    const overflowStub = sinon
      .stub(railOverflow, 'default')
      .callsFake(tabs => ({
        tabsInRail: tabs.slice(0, 1),
        tabsInOverflow: tabs.slice(1),
        tabWrapperRef: () => {},
      }))
    try {
      const { container } = render(
        <EditorProviders>
          <PanelGroup direction="horizontal">
            <RailLayout />
            <Panel id="main" order={2} defaultSize={100}>
              <div>Main</div>
            </Panel>
          </PanelGroup>
        </EditorProviders>
      )

      const tablist = container.querySelector('.ide-rail [role="tablist"]')
      expect(tablist).to.not.equal(null)

      const children = Array.from(tablist!.children)
      expect(children.length).to.equal(1)
      for (const child of children) {
        expect(child.getAttribute('role')).to.equal('tab')
      }

      const moreOptions = container.querySelector(
        '#rail-dropdown-btn-more-options'
      )
      expect(moreOptions).to.not.equal(null)
      expect(tablist!.contains(moreOptions)).to.equal(false)

      const actionsNav = container.querySelector(
        'nav[aria-label="Help and editor settings"]'
      )
      expect(actionsNav).to.not.equal(null)
      expect(tablist!.contains(actionsNav)).to.equal(false)

      // The sidebar resize handle also stays clear of nested interactive controls.
      const separator = container.querySelector('[role="separator"]')
      expect(separator).to.not.equal(null)
      expect(separator!.querySelector('button')).to.equal(null)
    } finally {
      overflowStub.restore()
      railPanelStub.restore()
      if (previousExposed === undefined) {
        window.metaAttributesCache.delete('ol-ExposedSettings')
      } else {
        window.metaAttributesCache.set('ol-ExposedSettings', previousExposed)
      }
      if (previousCapabilities === undefined) {
        window.metaAttributesCache.delete('ol-capabilities')
      } else {
        window.metaAttributesCache.set('ol-capabilities', previousCapabilities)
      }
      if (previousPreventCompile === undefined) {
        window.metaAttributesCache.delete('ol-preventCompileOnLoad')
      } else {
        window.metaAttributesCache.set(
          'ol-preventCompileOnLoad',
          previousPreventCompile
        )
      }
    }
  })

  it('keeps overflow button outside role="tablist" even when zero tabs fit', function () {
    const previousExposed = window.metaAttributesCache.get('ol-ExposedSettings')
    const previousCapabilities =
      window.metaAttributesCache.get('ol-capabilities')
    const previousPreventCompile = window.metaAttributesCache.get(
      'ol-preventCompileOnLoad'
    )
    window.metaAttributesCache.set('ol-ExposedSettings', {
      isOverleaf: false,
      githubSyncEnabled: false,
      zoteroEnabled: false,
    })
    window.metaAttributesCache.set('ol-capabilities', [])
    window.metaAttributesCache.set('ol-preventCompileOnLoad', true)
    const railPanelStub = sinon
      .stub(railPanel, 'default')
      .callsFake(() => null as unknown as React.ReactElement)
    const overflowStub = sinon
      .stub(railOverflow, 'default')
      .callsFake(tabs => ({
        tabsInRail: [],
        tabsInOverflow: tabs,
        tabWrapperRef: () => {},
      }))
    try {
      const { container } = render(
        <EditorProviders>
          <PanelGroup direction="horizontal">
            <RailLayout />
            <Panel id="main" order={2} defaultSize={100}>
              <div>Main</div>
            </Panel>
          </PanelGroup>
        </EditorProviders>
      )

      const tablist = container.querySelector('.ide-rail [role="tablist"]')
      expect(tablist).to.not.equal(null)
      expect(tablist!.children.length).to.equal(0)

      const moreOptions = container.querySelector(
        '#rail-dropdown-btn-more-options'
      )
      expect(moreOptions).to.not.equal(null)
      expect(tablist!.contains(moreOptions)).to.equal(false)
    } finally {
      overflowStub.restore()
      railPanelStub.restore()
      if (previousExposed === undefined) {
        window.metaAttributesCache.delete('ol-ExposedSettings')
      } else {
        window.metaAttributesCache.set('ol-ExposedSettings', previousExposed)
      }
      if (previousCapabilities === undefined) {
        window.metaAttributesCache.delete('ol-capabilities')
      } else {
        window.metaAttributesCache.set('ol-capabilities', previousCapabilities)
      }
      if (previousPreventCompile === undefined) {
        window.metaAttributesCache.delete('ol-preventCompileOnLoad')
      } else {
        window.metaAttributesCache.set(
          'ol-preventCompileOnLoad',
          previousPreventCompile
        )
      }
    }
  })
})
