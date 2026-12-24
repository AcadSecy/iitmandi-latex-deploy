import { expect } from 'chai'
import { render, screen } from '@testing-library/react'
import RailHelpDropdown from '@/features/ide-react/components/rail/rail-help-dropdown'
import { RailProvider } from '@/features/ide-react/context/rail-context'
import { ProjectContext } from '@/shared/context/project-context'
import { OLDropdown } from '@/shared/components/ol/ol-dropdown-menu'

describe('<RailHelpDropdown />', function () {
  it('shows Help guide in a new tab even when wikiEnabled is false', function () {
    const previous = window.metaAttributesCache.get('ol-wikiEnabled')
    window.metaAttributesCache.set('ol-wikiEnabled', false)
    try {
      render(
        <ProjectContext.Provider value={{ projectId: 'project-1' } as any}>
          <RailProvider>
            <OLDropdown show>
              <RailHelpDropdown />
            </OLDropdown>
          </RailProvider>
        </ProjectContext.Provider>
      )

      const link = screen.getByRole('menuitem', { name: 'Help guide' })
      expect(link.getAttribute('href')).to.equal('/learn')
      expect(link.getAttribute('target')).to.equal('_blank')
      expect(link.getAttribute('rel')).to.equal('noopener noreferrer')
    } finally {
      if (previous === undefined) {
        window.metaAttributesCache.delete('ol-wikiEnabled')
      } else {
        window.metaAttributesCache.set('ol-wikiEnabled', previous)
      }
    }
  })
})
