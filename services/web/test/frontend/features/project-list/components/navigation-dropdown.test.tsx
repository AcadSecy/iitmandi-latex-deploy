import { expect } from 'chai'
import { fireEvent, render, screen } from '@testing-library/react'
import NavigationDropdown from '@/features/project-list/components/dropdown/navigation-dropdown'
import { ProjectListProvider } from '@/features/project-list/context/project-list-context'
import { ColorPickerProvider } from '@/features/project-list/context/color-picker-context'

describe('<NavigationDropdown />', function () {
  it('offers no library, which has no page here, and opens the trash at once', async function () {
    window.metaAttributesCache.set('ol-prefetchedProjectsBlob', {
      projects: [],
      totalSize: 0,
    })
    window.metaAttributesCache.set('ol-navbar', { items: [] })
    render(
      <ColorPickerProvider>
        <ProjectListProvider>
          <NavigationDropdown activePage="projects" />
        </ProjectListProvider>
      </ColorPickerProvider>
    )
    fireEvent.click(
      screen.getByRole('button', { name: 'All projects, Navigation menu' })
    )
    await screen.findByRole('menuitem', { name: /Your projects/ })
    expect(screen.queryByRole('menuitem', { name: /Library/ })).to.equal(null)

    fireEvent.click(screen.getByRole('menuitem', { name: /Trash/ }))
    await screen.findByRole('button', { name: 'Trash, Navigation menu' })
    expect(screen.queryByText('References')).to.equal(null)
  })
})
