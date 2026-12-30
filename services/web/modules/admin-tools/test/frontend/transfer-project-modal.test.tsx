import { expect } from 'chai'
import { fireEvent, render, screen } from '@testing-library/react'
import sinon from 'sinon'
import { UserListProvider } from '../../frontend/js/user-list/context/user-list-context'
import { ProjectListProvider } from '../../frontend/js/project-list/context/project-list-context'
import TransferProjectModal from '../../frontend/js/project-list/components/modals/transfer-project-modal'

const alice: any = {
  id: 'user-1',
  email: 'alice@example.com',
  firstName: 'Alice',
  lastName: 'One',
  isAdmin: false,
  authMethods: ['local'],
  deleted: false,
  inactive: false,
  signUpDate: '2026-01-01T00:00:00.000Z',
}
const bob: any = {
  ...alice,
  id: 'user-2',
  email: 'bob@example.com',
  firstName: 'Bob',
  lastName: 'Two',
}
const project: any = {
  id: 'project-1',
  name: 'Thesis',
  owner: 'user-1',
  lastUpdated: '2026-01-01T00:00:00.000Z',
  deleted: false,
  trashed: false,
  inactive: false,
}

describe('TransferProjectModal', function () {
  beforeEach(function () {
    window.metaAttributesCache.set('ol-prefetchedUsersBlob' as any, {
      users: [alice, bob],
      totalSize: 2,
    })
    window.metaAttributesCache.set('ol-prefetchedProjectsBlob' as any, {
      projects: [project],
      totalSize: 1,
    })
  })

  afterEach(function () {
    window.metaAttributesCache.delete('ol-prefetchedUsersBlob' as any)
    window.metaAttributesCache.delete('ol-prefetchedProjectsBlob' as any)
  })

  function renderModal() {
    const actionHandler = sinon.stub().resolves()
    render(
      <UserListProvider>
        <ProjectListProvider projectsOwnerId={null}>
          <TransferProjectModal
            projects={[project]}
            actionHandler={actionHandler}
            showModal
            handleCloseModal={() => {}}
          />
        </ProjectListProvider>
      </UserListProvider>
    )
    return { actionHandler }
  }

  it('disables Change owner until a new owner is selected', function () {
    renderModal()
    const button = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Change owner',
    })
    expect(button.disabled).to.equal(true)
  })

  it('does not offer the current owner when transferring from the global project list', function () {
    renderModal()
    const input = screen.getByRole('combobox')
    fireEvent.focus(input)
    fireEvent.click(input)
    expect(screen.queryByText(/alice@example\.com/)).to.equal(null)
    fireEvent.click(screen.getByText(/bob@example\.com/))
    const button = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Change owner',
    })
    expect(button.disabled).to.equal(false)
  })

  it('tells the admin when more than 100 matching owners are not shown', async function () {
    const manyUsers = Array.from({ length: 150 }, (_, i) => ({
      ...alice,
      id: `user-${i + 1}`,
      email: `student${String(i + 1).padStart(3, '0')}@students.example.edu`,
      firstName: 'Student',
      lastName: String(i + 1).padStart(3, '0'),
    }))
    window.metaAttributesCache.set('ol-prefetchedUsersBlob' as any, {
      users: manyUsers,
      totalSize: manyUsers.length,
    })
    renderModal()
    const input = screen.getByRole('combobox')
    fireEvent.focus(input)
    fireEvent.click(input)
    await screen.findByText(
      'Showing first 100 matches. Type more to narrow the list.'
    )
    fireEvent.change(input, { target: { value: 'student007' } })
    await new Promise(resolve => setTimeout(resolve, 250))
    expect(
      screen.queryByText(
        'Showing first 100 matches. Type more to narrow the list.'
      )
    ).to.equal(null)
  })

  it('finds a new owner by secondary email and trims surrounding spaces in any case', async function () {
    window.metaAttributesCache.set('ol-prefetchedUsersBlob' as any, {
      users: [
        alice,
        {
          ...bob,
          emails: ['b25001@students.example.edu'],
        },
      ],
      totalSize: 2,
    })
    renderModal()
    const input = screen.getByRole('combobox')
    fireEvent.focus(input)
    fireEvent.click(input)
    fireEvent.change(input, { target: { value: ' B25001 ' } })
    await new Promise(resolve => setTimeout(resolve, 250))
    screen.getByText(/bob@example\.com/)
  })
})
