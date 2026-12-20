import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect } from 'chai'
import fetchMock from 'fetch-mock'
import sinon from 'sinon'
import ProjectListTable from '../../../../../../frontend/js/features/project-list/components/table/project-list-table'
import { location } from '@/shared/components/location'
import { currentProjects } from '../../fixtures/projects-data'
import { renderWithProjectListContext } from '../../helpers/render-with-context'

const userId = '624333f147cfd8002622a1d3'

describe('<ProjectListTableRow /> opens the project from anywhere in the row', function () {
  let locationStub: sinon.SinonStubbedInstance<typeof location>
  let openStub: sinon.SinonStub
  const sandbox = sinon.createSandbox()

  beforeEach(function () {
    window.metaAttributesCache.set('ol-tags', [])
    window.metaAttributesCache.set('ol-user_id', userId)
    fetchMock.removeRoutes().clearHistory()
    locationStub = sandbox.stub(location)
    openStub = sandbox.stub(window, 'open')
  })

  afterEach(function () {
    sandbox.restore()
    fetchMock.removeRoutes().clearHistory()
  })

  async function firstRow() {
    renderWithProjectListContext(<ProjectListTable />)
    await fetchMock.callHistory.flush(true)
    await waitFor(() =>
      screen.getByRole('cell', { name: currentProjects[0].name })
    )
    return screen
      .getByRole('cell', { name: currentProjects[0].name })
      .closest('tr')!
  }

  it('opens the project on a click in the owner cell', async function () {
    const row = await firstRow()
    fireEvent.click(within(row).getByText('You'))
    expect(locationStub.assign).to.have.been.calledOnceWith(
      `/project/${currentProjects[0].id}`
    )
  })

  it('opens the project on a click in empty space of the row', async function () {
    const row = await firstRow()
    fireEvent.click(row.querySelector('td.dash-cell-date')!)
    expect(locationStub.assign).to.have.been.calledOnceWith(
      `/project/${currentProjects[0].id}`
    )
  })

  it('opens the project in a new tab on Ctrl-click and middle-click', async function () {
    const row = await firstRow()
    fireEvent.click(within(row).getByText('You'), { ctrlKey: true })
    fireEvent(
      within(row).getByText('You'),
      new MouseEvent('auxclick', { bubbles: true, button: 1 })
    )
    expect(openStub).to.have.been.calledTwice
    expect(openStub.firstCall.args[0]).to.equal(
      `/project/${currentProjects[0].id}`
    )
    expect(locationStub.assign).not.to.have.been.called
  })

  it('leaves the checkbox and the action buttons alone', async function () {
    const row = await firstRow()
    fireEvent.click(within(row).getByRole('checkbox'))
    within(row)
      .getAllByRole('button')
      .forEach(button => fireEvent.click(button))
    // The download buttons navigate to their own URLs; the row must not
    // open the project on top of that
    const projectUrl = `/project/${currentProjects[0].id}`
    expect(locationStub.assign.calledWith(projectUrl)).to.be.false
    expect(openStub.calledWith(projectUrl)).to.be.false
  })

  it('does not open the project while text in the row is selected', async function () {
    const row = await firstRow()
    sandbox
      .stub(window, 'getSelection')
      .returns({ toString: () => 'You' } as Selection)
    fireEvent.click(within(row).getByText('You'))
    expect(locationStub.assign).not.to.have.been.called
  })
})
