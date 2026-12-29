import { expect } from 'chai'
import { fireEvent, render, screen } from '@testing-library/react'
import NavigationDropdown from '@/features/project-list/components/dropdown/navigation-dropdown'
import { ProjectListProvider } from '@/features/project-list/context/project-list-context'
import { ColorPickerProvider } from '@/features/project-list/context/color-picker-context'
import { SplitTestProvider } from '@/shared/context/split-test-context'
import {
  archivedProject,
  copyableProject,
  trashedProject,
} from '../fixtures/projects-data'

describe('<NavigationDropdown />', function () {
  afterEach(function () {
    window.metaAttributesCache.delete('ol-tags')
    window.metaAttributesCache.delete('ol-prefetchedProjectsBlob')
  })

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

  it('counts only active existing projects in the mobile tags menu', async function () {
    window.metaAttributesCache.set('ol-prefetchedProjectsBlob', {
      projects: [copyableProject, archivedProject, trashedProject],
      totalSize: 3,
    })
    window.metaAttributesCache.set('ol-tags', [
      {
        _id: 'tag-1',
        user_id: 'u1',
        name: 'Coursework',
        project_ids: [
          copyableProject.id,
          archivedProject.id,
          trashedProject.id,
          'deleted-project-id',
        ],
      },
      {
        _id: 'tag-2',
        user_id: 'u1',
        name: 'Empty tag',
      },
    ])
    window.metaAttributesCache.set('ol-navbar', { items: [] })

    render(
      <SplitTestProvider>
        <ColorPickerProvider>
          <ProjectListProvider>
            <NavigationDropdown activePage="projects" />
          </ProjectListProvider>
        </ColorPickerProvider>
      </SplitTestProvider>
    )

    fireEvent.click(
      screen.getByRole('button', { name: 'All projects, Navigation menu' })
    )
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Tags' }))

    await screen.findByRole('menuitem', { name: /Coursework\s*\(1\)/ })
    await screen.findByRole('menuitem', { name: /Empty tag\s*\(0\)/ })
  })
})
