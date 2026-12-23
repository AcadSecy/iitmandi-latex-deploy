import { expect } from 'chai'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { useProjectListContext } from '../../../../../frontend/js/features/project-list/context/project-list-context'
import {
  renderWithProjectListContext,
  resetProjectListContextFetch,
} from '../helpers/render-with-context'
import { projectsData } from '../fixtures/projects-data'

function List() {
  const { visibleProjects, searchText, setSearchText } = useProjectListContext()
  return (
    <>
      <input
        aria-label="search"
        value={searchText}
        onChange={e => setSearchText(e.target.value)}
      />
      <ul>
        {visibleProjects.map(project => (
          <li key={project.id}>{project.name}</li>
        ))}
      </ul>
    </>
  )
}

describe('project list search', function () {
  afterEach(function () {
    resetProjectListContextFetch()
  })

  it('ignores a space before or after the words, as phone keyboards add', async function () {
    renderWithProjectListContext(<List />)
    const { name } = projectsData.find(p => !p.archived && !p.trashed)!
    await waitFor(() => screen.getByText(name))
    act(() => {
      fireEvent.change(screen.getByLabelText('search'), {
        target: { value: ` ${name} ` },
      })
    })
    expect(
      screen.getAllByRole('listitem').map(li => li.textContent)
    ).to.include(name)
  })
})
