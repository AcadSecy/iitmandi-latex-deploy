import { screen, within, fireEvent, waitFor } from '@testing-library/react'
import { expect } from 'chai'
import { useEffect } from 'react'
import ProjectListTable from '../../../../../../frontend/js/features/project-list/components/table/project-list-table'
import { useProjectListContext } from '@/features/project-list/context/project-list-context'
import { currentProjects } from '../../fixtures/projects-data'
import fetchMock from 'fetch-mock'
import { renderWithProjectListContext } from '../../helpers/render-with-context'

const userId = '624333f147cfd8002622a1d3'

describe('<ProjectListTable />', function () {
  beforeEach(function () {
    global.localStorage.clear()
    window.metaAttributesCache.set('ol-tags', [])
    window.metaAttributesCache.set('ol-user_id', userId)
    fetchMock.removeRoutes().clearHistory()
  })

  afterEach(function () {
    global.localStorage.clear()
    fetchMock.removeRoutes().clearHistory()
  })

  it('renders the table', function () {
    renderWithProjectListContext(<ProjectListTable />)
    screen.getByRole('table')
  })

  it('sets aria-sort on column header currently sorted', function () {
    renderWithProjectListContext(<ProjectListTable />)
    let foundSortedColumn = false
    const columns = screen.getAllByRole('columnheader')
    columns.forEach(col => {
      if (col.getAttribute('aria-label') === 'Last modified') {
        expect(col.getAttribute('aria-sort')).to.equal('descending')
        foundSortedColumn = true
      } else {
        expect(col.getAttribute('aria-sort')).to.be.null
      }
    })
    expect(foundSortedColumn).to.be.true
  })

  it('keeps the order type when selecting different column for sorting', function () {
    renderWithProjectListContext(<ProjectListTable />)
    const lastModifiedBtn = screen.getByRole('button', {
      name: /last modified/i,
    })
    const lastModifiedCol = lastModifiedBtn.closest('th')
    expect(lastModifiedCol?.getAttribute('aria-sort')).to.equal('descending')
    const ownerBtn = screen.getByRole('button', { name: /owner/i })
    const ownerCol = ownerBtn.closest('th')
    expect(ownerCol?.getAttribute('aria-sort')).to.be.null
    fireEvent.click(ownerBtn)
    expect(ownerCol?.getAttribute('aria-sort')).to.equal('descending')
    fireEvent.click(ownerBtn)
    expect(ownerCol?.getAttribute('aria-sort')).to.equal('ascending')
  })

  it('renders buttons for sorting all sortable columns', function () {
    renderWithProjectListContext(<ProjectListTable />)
    screen.getByRole('button', { name: 'Sort by Title' })
    screen.getByRole('button', { name: 'Sort by Owner' })
    screen.getByRole('button', { name: 'Reverse Last modified sort order' }) // currently sorted
  })

  it('renders project title, owner, last modified, and action buttons', async function () {
    this.timeout(10000)

    renderWithProjectListContext(<ProjectListTable />)
    await fetchMock.callHistory.flush(true)

    await waitFor(() =>
      expect(screen.getAllByRole('row').length).to.equal(
        currentProjects.length + 1
      )
    )
    const rows = screen.getAllByRole('row')
    rows.shift() // remove first row since it's the header

    // Project name cell
    currentProjects.forEach(project => {
      screen.getByText(project.name)
    })

    // Owner Column and Last Modified Column
    const row1 = screen
      .getByRole('cell', { name: currentProjects[0].name })
      .closest('tr')!
    within(row1).getByText('You')
    within(row1).getAllByText('a day ago by Jean-Luc Picard', { exact: false })
    const row2 = screen
      .getByRole('cell', { name: currentProjects[1].name })
      .closest('tr')!
    within(row2).getByText('Jean-Luc Picard')
    within(row2).getAllByText('7 days ago by Jean-Luc Picard')
    const row3 = screen
      .getByRole('cell', { name: currentProjects[2].name })
      .closest('tr')!
    within(row3).getByText('worf@overleaf.com')
    within(row3).getAllByText('a month ago by worf@overleaf.com')
    // link sharing project
    const row4 = screen
      .getByRole('cell', { name: currentProjects[3].name })
      .closest('tr')!
    within(row4).getByText('La Forge')
    within(row4).getByText('Link sharing')
    within(row4).getAllByText('2 months ago by La Forge')
    // link sharing read only, so it will not show an owner
    const row5 = screen
      .getByRole('cell', { name: currentProjects[4].name })
      .closest('tr')!
    within(row5).getByText('Link sharing')
    within(row5).getAllByText('2 years ago')

    // Action Column — each button includes its project's name in its accessible name
    currentProjects.forEach(project => {
      screen.getByRole('button', { name: `Copy: ${project.name}` })
      screen.getByRole('button', {
        name: `Download .zip file: ${project.name}`,
      })
      screen.getByRole('button', { name: `Download PDF: ${project.name}` })
      screen.getByRole('button', { name: `Archive: ${project.name}` })
      screen.getByRole('button', { name: `Trash: ${project.name}` })
    })

    // TODO to be implemented when the component renders trashed & archived projects
    // const restoreButtons = screen.getAllByLabelText('Restore')
    // expect(restoreButtons.length).to.equal(2)
    // const deleteButtons = screen.getAllByLabelText('Delete')
    // expect(deleteButtons.length).to.equal(1)
  })

  it('selects all projects when header checkbox checked', async function () {
    renderWithProjectListContext(<ProjectListTable />)
    await fetchMock.callHistory.flush(true)
    const checkbox = await screen.findByLabelText('Select all projects')

    // Wait for project checkboxes to be visible before clicking the select-all
    // checkbox
    await waitFor(() => {
      const allCheckboxes = screen.queryAllByRole<HTMLInputElement>('checkbox')
      expect(allCheckboxes.length).to.equal(currentProjects.length + 1)
    })

    fireEvent.click(checkbox)

    await waitFor(() => {
      const allCheckboxes = screen.queryAllByRole<HTMLInputElement>('checkbox')
      const allCheckboxesChecked = allCheckboxes.filter(c => c.checked)
      // + 1 because of select all checkbox
      expect(allCheckboxesChecked.length).to.equal(currentProjects.length + 1)
    })
  })

  it('unselects all projects when select all checkbox unchecked', async function () {
    renderWithProjectListContext(<ProjectListTable />)
    await fetchMock.callHistory.flush(true)
    const checkbox = await screen.findByLabelText('Select all projects')

    // Wait for project checkboxes to be visible before clicking the select-all
    // checkbox
    await waitFor(() => {
      const allCheckboxes = screen.queryAllByRole<HTMLInputElement>('checkbox')
      expect(allCheckboxes.length).to.equal(currentProjects.length + 1)
    })

    fireEvent.click(checkbox)

    await waitFor(() => {
      const allCheckboxes = screen.queryAllByRole<HTMLInputElement>('checkbox')
      const allCheckboxesChecked = allCheckboxes.filter(c => c.checked)
      expect(allCheckboxesChecked).to.have.length(currentProjects.length + 1)
    })

    fireEvent.click(checkbox)

    await waitFor(() => {
      const allCheckboxes = screen.queryAllByRole<HTMLInputElement>('checkbox')
      expect(allCheckboxes.every(c => !c.checked)).to.be.true
    })
  })

  it('unselects select all projects checkbox when one project is unchecked', async function () {
    renderWithProjectListContext(<ProjectListTable />)
    await fetchMock.callHistory.flush(true)
    const checkbox = await screen.findByLabelText('Select all projects')

    // Wait for project checkboxes to be visible before clicking the select-all
    // checkbox
    await waitFor(() => {
      const allCheckboxes = screen.queryAllByRole<HTMLInputElement>('checkbox')
      expect(allCheckboxes.length).to.equal(currentProjects.length + 1)
    })

    fireEvent.click(checkbox)

    // make sure we are unchecking a project checkbox and that it is already
    // checked
    await waitFor(() => {
      expect(
        screen
          .queryAllByRole<HTMLInputElement>('checkbox', { checked: true })?.[1]
          ?.getAttribute('data-project-id')
      ).to.exist
    })

    fireEvent.click(screen.getAllByRole<HTMLInputElement>('checkbox')[1])

    await waitFor(() => {
      const allCheckboxes = screen.queryAllByRole<HTMLInputElement>('checkbox')
      expect(allCheckboxes.length).to.equal(currentProjects.length + 1)
      const allCheckboxesChecked = allCheckboxes.filter(c => c.checked)
      expect(allCheckboxesChecked.length).to.equal(currentProjects.length - 1)
    })
  })

  it('only checks the checked project', async function () {
    renderWithProjectListContext(<ProjectListTable />)
    await fetchMock.callHistory.flush(true)
    const checkbox = await screen.findByLabelText(
      `Select ${currentProjects[0].name}`
    )
    fireEvent.click(checkbox)
    const allCheckboxes = screen.getAllByRole<HTMLInputElement>('checkbox')
    expect(allCheckboxes.length).to.equal(currentProjects.length + 1)
    const allCheckboxesChecked = allCheckboxes.filter(c => c.checked)
    expect(allCheckboxesChecked.length).to.equal(1)
  })

  describe('Shift-click on a project checkbox', function () {
    const projectCheckboxes = () =>
      screen.getAllByRole<HTMLInputElement>('checkbox').slice(1)

    const ticked = () => projectCheckboxes().map(checkbox => checkbox.checked)

    const renderTable = async () => {
      renderWithProjectListContext(<ProjectListTable />)
      await fetchMock.callHistory.flush(true)
      await waitFor(() => {
        expect(projectCheckboxes().length).to.equal(currentProjects.length)
      })
      // the ranges below need at least four rows
      expect(currentProjects.length).to.be.at.least(4)
    }

    it('ticks every project between the last click and this one', async function () {
      await renderTable()
      fireEvent.click(projectCheckboxes()[0])
      fireEvent.click(projectCheckboxes()[3], { shiftKey: true })

      await waitFor(() => {
        expect(ticked()).to.deep.equal(
          projectCheckboxes().map((_, index) => index <= 3)
        )
      })
    })

    it('works upwards too', async function () {
      await renderTable()
      fireEvent.click(projectCheckboxes()[3])
      fireEvent.click(projectCheckboxes()[1], { shiftKey: true })

      await waitFor(() => {
        expect(ticked()).to.deep.equal(
          projectCheckboxes().map((_, index) => index >= 1 && index <= 3)
        )
      })
    })

    it('unticks the range when the Shift-clicked project was ticked', async function () {
      await renderTable()
      fireEvent.click(projectCheckboxes()[0])
      fireEvent.click(projectCheckboxes()[3], { shiftKey: true })
      await waitFor(() => {
        expect(ticked().filter(Boolean).length).to.equal(4)
      })

      fireEvent.click(projectCheckboxes()[2], { shiftKey: true })

      await waitFor(() => {
        expect(ticked()).to.deep.equal(
          projectCheckboxes().map((_, index) => index <= 1)
        )
      })
    })

    it('ticks only that project when nothing was clicked before', async function () {
      await renderTable()
      fireEvent.click(projectCheckboxes()[2], { shiftKey: true })

      await waitFor(() => {
        expect(ticked()).to.deep.equal(
          projectCheckboxes().map((_, index) => index === 2)
        )
      })
    })

    it('ticks only the clicked projects without Shift', async function () {
      await renderTable()
      fireEvent.click(projectCheckboxes()[0])
      fireEvent.click(projectCheckboxes()[3])

      await waitFor(() => {
        expect(ticked()).to.deep.equal(
          projectCheckboxes().map((_, index) => index === 0 || index === 3)
        )
      })
    })
  })

  describe('when no projects are visible', function () {
    function SetSearchText({ value }: { value: string }) {
      const { setSearchText } = useProjectListContext()
      useEffect(() => {
        setSearchText(value)
      }, [setSearchText, value])
      return null
    }

    const renderWithSearchText = (
      value: string,
      options?: { projects?: typeof currentProjects }
    ) =>
      renderWithProjectListContext(
        <>
          <SetSearchText value={value} />
          <ProjectListTable />
        </>,
        options
      )

    it('names the search query when the shared-workspace split test is enabled', async function () {
      window.metaAttributesCache.set('ol-splitTestVariants', {
        'shared-workspace': 'enabled',
      })
      renderWithSearchText('Literature review')
      await fetchMock.callHistory.flush(true)

      await screen.findByText('No projects match “Literature review”')
    })

    it('does not name the search query when the split test is disabled', async function () {
      window.metaAttributesCache.set('ol-splitTestVariants', {})
      renderWithSearchText('Literature review')
      await fetchMock.callHistory.flush(true)

      await screen.findByText('No projects')
      expect(screen.queryByText('No projects match “Literature review”')).to.be
        .null
    })

    it('shows the generic message when there is no search query', async function () {
      window.metaAttributesCache.set('ol-splitTestVariants', {
        'shared-workspace': 'enabled',
      })
      renderWithSearchText('', { projects: [] })
      await fetchMock.callHistory.flush(true)

      await screen.findByText('No projects')
    })

    it('trims leading and trailing spaces when searching without changing searchText', async function () {
      const target = currentProjects[0]
      let latestSearchText = ''
      function Probe() {
        const { searchText } = useProjectListContext()
        latestSearchText = searchText
        return null
      }
      renderWithProjectListContext(
        <>
          <SetSearchText value={`  ${target.name}  `} />
          <Probe />
          <ProjectListTable />
        </>
      )
      await fetchMock.callHistory.flush(true)

      await screen.findByRole('cell', { name: target.name })
      expect(latestSearchText).to.equal(`  ${target.name}  `)
    })

    it('shows all projects when search contains only spaces', async function () {
      window.metaAttributesCache.set('ol-splitTestVariants', {
        'shared-workspace': 'enabled',
      })
      renderWithSearchText('   ')
      await fetchMock.callHistory.flush(true)

      await waitFor(() =>
        expect(screen.getAllByRole('row').length).to.equal(
          currentProjects.length + 1
        )
      )
    })
  })

  describe('persisted sort', function () {
    it('loads a valid stored sort and orders rows accordingly on mount', async function () {
      global.localStorage.setItem(
        'project-list-sort',
        JSON.stringify({ by: 'title', order: 'asc' })
      )
      renderWithProjectListContext(<ProjectListTable />)
      await fetchMock.callHistory.flush(true)

      await waitFor(() =>
        expect(screen.getAllByRole('row').length).to.equal(
          currentProjects.length + 1
        )
      )
      const titleCol = screen
        .getByRole('button', { name: /reverse title sort order/i })
        .closest('th')
      expect(titleCol?.getAttribute('aria-sort')).to.equal('ascending')

      const expectedFirst = [...currentProjects].sort((a, b) =>
        a.name.toLowerCase().localeCompare(b.name.toLowerCase())
      )[0]
      const firstBodyRow = screen.getAllByRole('row')[1]
      expect(firstBodyRow.textContent).to.include(expectedFirst.name)
    })

    it('ignores an invalid stored sort and falls back to lastUpdated desc', async function () {
      global.localStorage.setItem(
        'project-list-sort',
        JSON.stringify({ by: 'invalid', order: 'sideways' })
      )
      renderWithProjectListContext(<ProjectListTable />)
      await fetchMock.callHistory.flush(true)

      const lastModifiedCol = screen
        .getByRole('button', { name: /reverse last modified sort order/i })
        .closest('th')
      expect(lastModifiedCol?.getAttribute('aria-sort')).to.equal('descending')
    })

    it('saves sort changes to localStorage', function () {
      renderWithProjectListContext(<ProjectListTable />)
      fireEvent.click(screen.getByRole('button', { name: 'Sort by Title' }))
      expect(
        JSON.parse(global.localStorage.getItem('project-list-sort') || 'null')
      ).to.deep.equal({ by: 'title', order: 'desc' })
    })
  })

  describe('focus after removing rows', function () {
    it('moves focus to the next row checkbox after archiving a row', async function () {
      fetchMock.post('express:/project/:projectId/archive', { status: 200 })
      renderWithProjectListContext(
        <>
          <h1 id="main-content" tabIndex={-1}>
            All projects
          </h1>
          <ProjectListTable />
        </>
      )
      await fetchMock.callHistory.flush(true)

      const first = currentProjects[0]
      const second = currentProjects[1]
      const archiveBtn = await screen.findByRole('button', {
        name: `Archive: ${first.name}`,
      })
      fireEvent.click(archiveBtn)
      fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))

      await waitFor(() => {
        const secondCheckbox = screen.getByRole('checkbox', {
          name: `Select ${second.name}`,
        })
        expect(document.activeElement).to.equal(secondCheckbox)
      })
    })

    it('moves focus to the list heading after trashing the last remaining row', async function () {
      fetchMock.post('express:/project/:projectId/trash', { status: 200 })
      const onlyProject = currentProjects[0]
      renderWithProjectListContext(
        <>
          <h1 id="main-content" tabIndex={-1}>
            All projects
          </h1>
          <ProjectListTable />
        </>,
        { projects: [onlyProject] }
      )
      await fetchMock.callHistory.flush(true)

      const trashBtn = await screen.findByRole('button', {
        name: `Trash: ${onlyProject.name}`,
      })
      fireEvent.click(trashBtn)
      fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))

      await waitFor(() => {
        expect(document.activeElement).to.equal(
          document.getElementById('main-content')
        )
      })
    })
  })
})
