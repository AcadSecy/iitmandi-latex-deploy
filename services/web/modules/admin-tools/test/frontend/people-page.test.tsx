import { expect } from 'chai'
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import type { ReactElement } from 'react'
import fetchMock from 'fetch-mock'
import sinon from 'sinon'
import getMeta, { type PartialMeta } from '@/utils/meta'
import {
  UsersPageProvider,
  useUsersPageContext,
} from '../../frontend/js/users-page-context'
import {
  UserListProvider,
  useUserListContext,
} from '../../frontend/js/user-list/context/user-list-context'
import { UserCheckbox } from '../../frontend/js/user-list/components/table/user-checkbox'
import UsersSortByDropdown from '../../frontend/js/user-list/components/dropdown/sort-by-dropdown'
import UserListTable from '../../frontend/js/user-list/components/table/user-list-table'
import UserListNotices from '../../frontend/js/user-list/components/user-list-notices'
import { ProjectListProvider } from '../../frontend/js/project-list/context/project-list-context'
import { UserIdentityProvider } from '../../frontend/js/user-list/context/user-identity-context'
import ProjectListTable from '../../frontend/js/project-list/components/table/project-list-table'
import SendRegEmailModal from '../../frontend/js/user-list/components/modals/send-reg-email-modal'
import ShowUserInfoModal from '../../frontend/js/user-list/components/modals/show-user-info-modal'
import UpdateUserModal from '../../frontend/js/user-list/components/modals/update-user-modal'

const person = (email: string, more = {}): any => ({
  id: email,
  email,
  firstName: 'Asha',
  lastName: 'Rao',
  isAdmin: false,
  authMethods: ['local'],
  deleted: false,
  inactive: false,
  signUpDate: '2026-01-01T00:00:00.000Z',
  ...more,
})

describe('admin storage limit field', function () {
  const user = person('second@example.org', { id: 'user-1' })
  const path = '/admin/user/user-1/storage'
  let originalSettings: PartialMeta['ol-ExposedSettings']

  beforeEach(function () {
    originalSettings = getMeta('ol-ExposedSettings')
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...originalSettings,
      storageQuotaEnabled: true,
    })
  })

  afterEach(function () {
    window.metaAttributesCache.set('ol-ExposedSettings', originalSettings)
    fetchMock.removeRoutes().clearHistory()
  })

  function openModal() {
    const actionHandler = sinon.stub().resolves()
    const handleCloseModal = sinon.stub()
    render(
      <UpdateUserModal
        user={user}
        actionHandler={actionHandler}
        showModal
        handleCloseModal={handleCloseModal}
      />
    )
    return { actionHandler, handleCloseModal }
  }

  function respondWithQuota(
    quotaMB: number | null,
    maxMB: number | null = null
  ) {
    fetchMock.get(path, {
      enabled: true,
      quotaMB,
      defaultMB: 500,
      maxMB,
      usedBytes: 6 * 1024 * 1024,
    })
  }

  for (const [quotaMB, value] of [
    [null, ''],
    [0, '0'],
    [75, '75'],
  ] as const) {
    it(`shows quota ${quotaMB} and current use`, async function () {
      respondWithQuota(quotaMB)
      openModal()
      const field = await screen.findByRole<HTMLInputElement>('textbox', {
        name: 'Storage limit (MB)',
      })
      expect(field.value).to.equal(value)
      expect(field.placeholder).to.equal('500')
      screen.getByText(/6\.0 MB used/)
      expect(screen.queryByText(/while the server has room/)).to.equal(null)
    })
  }

  it('says how far everybody may go while the server has room', async function () {
    respondWithQuota(null, 800)
    openModal()
    await screen.findByText(/Everybody can use up to 800 MB/)
  })

  it('keeps an invalid limit in the modal and shows the server message', async function () {
    respondWithQuota(75)
    fetchMock.post(path, {
      status: 422,
      body: { message: 'Enter a whole number of MB.' },
    })
    const { actionHandler } = openModal()
    const field = await screen.findByRole<HTMLInputElement>('textbox', {
      name: 'Storage limit (MB)',
    })
    fireEvent.change(field, { target: { value: '1.5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    await screen.findByText('Enter a whole number of MB.')
    expect(field.value).to.equal('1.5')
    expect(actionHandler.called).to.equal(false)
  })

  it('clears the storage limit without updating the profile', async function () {
    respondWithQuota(75)
    fetchMock.post(path, { quotaMB: null }, { body: { quotaMB: '' } })
    const { actionHandler, handleCloseModal } = openModal()
    const field = await screen.findByRole('textbox', {
      name: 'Storage limit (MB)',
    })
    fireEvent.change(field, { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(handleCloseModal.calledOnce).to.equal(true))
    expect(actionHandler.called).to.equal(false)
    expect(fetchMock.callHistory.calls(path)).to.have.lengthOf(2)
  })

  it('still saves profile edits when quotas are off', async function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...originalSettings,
      storageQuotaEnabled: false,
    })
    const { actionHandler } = openModal()
    expect(screen.queryByLabelText('Storage limit (MB)')).to.equal(null)
    fireEvent.change(screen.getByRole('textbox', { name: 'Email address' }), {
      target: { value: 'changed@example.org' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(actionHandler.calledOnce).to.equal(true))
    expect(actionHandler.firstCall.args[1].userData.email).to.equal(
      'changed@example.org'
    )
    expect(fetchMock.callHistory.calls()).to.have.lengthOf(0)
  })
})

describe('admin people page', function () {
  beforeEach(function () {
    window.metaAttributesCache.set('ol-prefetchedUsersBlob' as any, {
      users: [person('asha@example.com')],
      totalSize: 1,
    })
  })

  afterEach(function () {
    window.metaAttributesCache.delete('ol-prefetchedUsersBlob' as any)
  })

  const renderInList = (ui: ReactElement) =>
    render(<UserListProvider>{ui}</UserListProvider>)

  it('names the person in the label of the tick box', function () {
    renderInList(<UserCheckbox userId="1" userName="asha@example.com" />)
    screen.getByRole('checkbox', { name: 'Select asha@example.com' })
  })

  it('speaks of users in the button that sorts them', function () {
    renderInList(<UsersSortByDropdown />)
    screen.getByRole('button', { name: 'Sort users' })
  })

  const renderResend = (users: any[]) =>
    renderInList(
      <SendRegEmailModal
        users={users}
        actionHandler={async () => {}}
        showModal
        handleCloseModal={() => {}}
      />
    )

  it('says so when nobody can get an activation email', function () {
    renderResend([
      person('google@example.com', { authMethods: ['google'] }),
      person('suspended@example.com', { suspended: true }),
    ])
    screen.getByText(/None of these people can get an activation email/)
    const resend = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Resend',
    })
    expect(resend.disabled).to.equal(true)
  })

  it('lists the people who get one', function () {
    renderResend([
      person('asha@example.com'),
      person('google@example.com', { authMethods: ['google'] }),
    ])
    screen.getByText(/asha@example.com/)
    expect(screen.queryByText(/google@example.com/)).to.equal(null)
    const resend = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Resend',
    })
    expect(resend.disabled).to.equal(false)
  })

  it('marks the Name column with aria-sort when sorted by name', function () {
    render(
      <UsersPageProvider>
        <UserListProvider>
          <UserListTable />
        </UserListProvider>
      </UsersPageProvider>
    )
    const header = screen.getByRole('columnheader', { name: 'Name' })
    const emailHeader = screen.getByRole('columnheader', { name: 'Email' })
    expect(header.getAttribute('aria-sort')).to.equal('ascending')
    expect(emailHeader.getAttribute('aria-sort')).to.equal(null)
    fireEvent.click(
      screen.getByRole('button', { name: 'Reverse Name sort order' })
    )
    expect(header.getAttribute('aria-sort')).to.equal('descending')
    fireEvent.click(screen.getByRole('button', { name: 'Sort by Email' }))
    expect(header.getAttribute('aria-sort')).to.equal(null)
    // use-sort.ts keeps the previous direction when switching columns.
    expect(emailHeader.getAttribute('aria-sort')).to.equal('descending')
  })

  it('opens a user projects view when Enter is pressed on their name', function () {
    const longName = 'अ'.repeat(300)
    window.metaAttributesCache.set('ol-prefetchedUsersBlob' as any, {
      users: [
        person('hindi@example.com', { firstName: 'आशा', lastName: 'राव' }),
        person('empty@example.com', { firstName: '', lastName: '' }),
        person('long@example.com', { firstName: longName, lastName: '' }),
      ],
      totalSize: 3,
    })
    function CurrentPage() {
      const { page } = useUsersPageContext()
      return <div data-testid="page">{JSON.stringify(page)}</div>
    }
    render(
      <UsersPageProvider>
        <UserListProvider>
          <UserListTable />
          <CurrentPage />
        </UserListProvider>
      </UsersPageProvider>
    )
    const hindiLink = screen.getByRole('link', { name: 'आशा राव' })
    fireEvent.keyDown(hindiLink, { key: 'a' })
    fireEvent.keyDown(hindiLink, { key: ' ' })
    expect(screen.getByTestId('page').textContent).to.equal(
      JSON.stringify({ type: 'users' })
    )
    const enterAllowed = fireEvent.keyDown(hindiLink, { key: 'Enter' })
    expect(enterAllowed).to.equal(false)
    expect(screen.getByTestId('page').textContent).to.equal(
      JSON.stringify({ type: 'projects', userId: 'hindi@example.com' })
    )

    const nameLinks = screen.getAllByRole('link', { name: 'empty@example.com' })
    const emptyNameLink = nameLinks.find(el => el.tagName === 'SPAN')!
    fireEvent.keyDown(emptyNameLink, { key: 'Enter' })
    expect(screen.getByTestId('page').textContent).to.equal(
      JSON.stringify({ type: 'projects', userId: 'empty@example.com' })
    )

    fireEvent.keyDown(screen.getByRole('link', { name: longName }), {
      key: 'Enter',
    })
    expect(screen.getByTestId('page').textContent).to.equal(
      JSON.stringify({ type: 'projects', userId: 'long@example.com' })
    )
  })

  it('finds a person by a secondary email address in client-side search', async function () {
    window.metaAttributesCache.set('ol-prefetchedUsersBlob' as any, {
      users: [
        person('asha@example.com', {
          emails: ['b25001@students.example.edu'],
        }),
        person('bala@example.com', { firstName: 'Bala', lastName: 'Rao' }),
      ],
      totalSize: 2,
    })
    function SearchBox() {
      const { setSearchText } = useUserListContext()
      return (
        <button type="button" onClick={() => setSearchText('B25001')}>
          search
        </button>
      )
    }
    render(
      <UsersPageProvider>
        <UserListProvider>
          <SearchBox />
          <UserListTable />
        </UserListProvider>
      </UsersPageProvider>
    )
    fireEvent.click(screen.getByRole('button', { name: 'search' }))
    await waitFor(() => {
      expect(screen.getAllByText('asha@example.com').length).to.be.greaterThan(
        0
      )
      expect(screen.queryByText('bala@example.com')).to.equal(null)
    })
  })

  it('clears the previous activation link when switching users and shows sign-in diagnostics', async function () {
    const first = person('asha@example.com', {
      id: 'user-1',
      suspended: true,
      authMethods: ['ldap'],
      emails: ['b25001@students.example.edu'],
    })
    const second = person('bala@example.com', {
      id: 'user-2',
      suspended: false,
      authMethods: ['local'],
    })
    fetchMock.get('/admin/user/user-1/info', {
      activationLink: 'https://example.test/user/activate?token=secret-1',
    })
    let resolveSecond!: (value: { activationLink: string | null }) => void
    fetchMock.get(
      '/admin/user/user-2/info',
      () =>
        new Promise(resolve => {
          resolveSecond = resolve
        })
    )
    try {
      const { rerender } = render(
        <ShowUserInfoModal
          users={[first]}
          showModal
          handleCloseModal={() => {}}
        />
      )
      await screen.findByText(
        'https://example.test/user/activate?token=secret-1'
      )
      screen.getByText('Suspended')
      screen.getByText('ldap')
      screen.getByText('b25001@students.example.edu')

      rerender(
        <ShowUserInfoModal
          users={[second]}
          showModal
          handleCloseModal={() => {}}
        />
      )
      expect(
        screen.queryByText('https://example.test/user/activate?token=secret-1')
      ).to.equal(null)
      resolveSecond({ activationLink: null })

      rerender(
        <ShowUserInfoModal users={[]} showModal handleCloseModal={() => {}} />
      )
      rerender(
        <ShowUserInfoModal
          users={[second]}
          showModal
          handleCloseModal={() => {}}
        />
      )
    } finally {
      fetchMock.removeRoutes().clearHistory()
    }
  })

  it('re-enables Create after editing the form following a 422 error', async function () {
    window.metaAttributesCache.set('ol-availableAuthMethods' as any, ['local'])
    const { default: ModalContentNewUserForm } =
      await import('../../frontend/js/user-list/components/create-account-button/modal-content-new-user-form')
    fetchMock.post('/admin/user/create', {
      status: 422,
      body: { message: 'email_address_is_invalid' },
    })
    try {
      renderInList(<ModalContentNewUserForm handleCloseModal={() => {}} />)
      const email = screen.getByRole('textbox', { name: 'Email address' })
      fireEvent.change(email, { target: { value: 'bad-email' } })
      fireEvent.change(screen.getByRole('textbox', { name: 'First name' }), {
        target: { value: 'Asha' },
      })
      fireEvent.change(screen.getByRole('textbox', { name: 'Last name' }), {
        target: { value: 'Rao' },
      })
      const create = screen.getByRole<HTMLButtonElement>('button', {
        name: 'Create',
      })
      fireEvent.click(create)
      await screen.findByText('Email address is invalid')
      expect(create.disabled).to.equal(true)
      fireEvent.change(email, { target: { value: 'asha@example.com' } })
      expect(create.disabled).to.equal(false)
      expect(screen.queryByText('Email address is invalid')).to.equal(null)
    } finally {
      window.metaAttributesCache.delete('ol-availableAuthMethods' as any)
      fetchMock.removeRoutes().clearHistory()
    }
  })

  it('ignores a late activation link from the first user after switching', async function () {
    const first = person('asha@example.com', { id: 'user-1' })
    const second = person('bala@example.com', { id: 'user-2' })
    let resolveFirst!: (value: { activationLink: string | null }) => void
    fetchMock.get(
      '/admin/user/user-1/info',
      () =>
        new Promise(resolve => {
          resolveFirst = resolve
        })
    )
    fetchMock.get('/admin/user/user-2/info', {
      activationLink: 'https://example.test/user/activate?token=secret-2',
    })
    try {
      const { rerender } = render(
        <ShowUserInfoModal
          users={[first]}
          showModal
          handleCloseModal={() => {}}
        />
      )
      await waitFor(() => expect(resolveFirst).to.be.a('function'))
      rerender(
        <ShowUserInfoModal
          users={[second]}
          showModal
          handleCloseModal={() => {}}
        />
      )
      await screen.findByText(
        'https://example.test/user/activate?token=secret-2'
      )
      resolveFirst({
        activationLink: 'https://example.test/user/activate?token=secret-1',
      })
      await new Promise(resolve => setTimeout(resolve, 20))
      expect(
        screen.queryByText('https://example.test/user/activate?token=secret-1')
      ).to.equal(null)
      screen.getByText('https://example.test/user/activate?token=secret-2')
    } finally {
      fetchMock.removeRoutes().clearHistory()
    }
  })

  it('keeps Create enabled to retry after a 500 error in ModalContentNewUserForm', async function () {
    window.metaAttributesCache.set('ol-availableAuthMethods' as any, ['local'])
    const { default: ModalContentNewUserForm } =
      await import('../../frontend/js/user-list/components/create-account-button/modal-content-new-user-form')
    fetchMock.post('/admin/user/create', {
      status: 500,
    })
    try {
      renderInList(<ModalContentNewUserForm handleCloseModal={() => {}} />)
      fireEvent.change(screen.getByRole('textbox', { name: 'Email address' }), {
        target: { value: 'asha@example.com' },
      })
      fireEvent.change(screen.getByRole('textbox', { name: 'First name' }), {
        target: { value: 'Asha' },
      })
      fireEvent.change(screen.getByRole('textbox', { name: 'Last name' }), {
        target: { value: 'Rao' },
      })
      const create = screen.getByRole<HTMLButtonElement>('button', {
        name: 'Create',
      })
      fireEvent.click(create)
      await screen.findByText('Something went wrong. Please try again.')
      expect(create.disabled).to.equal(false)
    } finally {
      window.metaAttributesCache.delete('ol-availableAuthMethods' as any)
      fetchMock.removeRoutes().clearHistory()
    }
  })

  it('shows a Suspended badge for suspended accounts in the users table', function () {
    window.metaAttributesCache.set('ol-prefetchedUsersBlob' as any, {
      users: [person('paused@example.com', { suspended: true })],
      totalSize: 1,
    })
    render(
      <UsersPageProvider>
        <UserListProvider>
          <UserListTable />
        </UserListProvider>
      </UsersPageProvider>
    )
    screen.getByText('Suspended')
  })

  it('says which projects did not come back, also when the restored account leaves the list', async function () {
    window.metaAttributesCache.set('ol-prefetchedUsersBlob' as any, {
      users: [person('back@example.com', { deleted: true })],
      totalSize: 1,
    })
    localStorage.setItem('user-list-filter', JSON.stringify('deleted'))
    fetchMock.post('/admin/user/back@example.com/restore', {
      restoredId: 'back@example.com',
      email: 'back@example.com',
      failedProjectIds: ['p1', 'p2'],
    })
    try {
      render(
        <UsersPageProvider>
          <UserListProvider>
            <UserListNotices />
            <UserListTable />
          </UserListProvider>
        </UsersPageProvider>
      )
      fireEvent.click(screen.getAllByRole('button', { name: 'Restore' })[0])
      const dialog = await screen.findByRole('dialog')
      fireEvent.click(within(dialog).getByRole('button', { name: 'Restore' }))
      await screen.findByText(
        /back@example\.com: the account is back, but 2 projects could not be restored/
      )
      screen.getByText('No users')
      fireEvent.click(screen.getByRole('button', { name: 'Close' }))
      expect(screen.queryByText(/the account is back/)).to.equal(null)
    } finally {
      localStorage.removeItem('user-list-filter')
      fetchMock.removeRoutes().clearHistory()
    }
  })

  it('spans every desktop column in empty user and project table rows', function () {
    window.metaAttributesCache.set('ol-prefetchedUsersBlob' as any, {
      users: [],
      totalSize: 0,
    })
    render(
      <UsersPageProvider>
        <UserListProvider>
          <UserListTable />
        </UserListProvider>
      </UsersPageProvider>
    )
    const emptyUsersCell = screen.getByText('No users').closest('td')!
    expect(emptyUsersCell.colSpan).to.equal(6)

    window.metaAttributesCache.set('ol-prefetchedProjectsBlob' as any, {
      projects: [],
      totalSize: 0,
    })
    try {
      render(
        <UserIdentityProvider users={[]}>
          <ProjectListProvider projectsOwnerId={null}>
            <ProjectListTable />
          </ProjectListProvider>
        </UserIdentityProvider>
      )
      const emptyProjectsCell = screen.getByText('No projects').closest('td')!
      expect(emptyProjectsCell.colSpan).to.equal(5)
    } finally {
      window.metaAttributesCache.delete('ol-prefetchedProjectsBlob' as any)
    }
  })

  it('does not submit ModalContentNewUserForm on Enter while Create is disabled', async function () {
    window.metaAttributesCache.set('ol-availableAuthMethods' as any, ['local'])
    const { default: ModalContentNewUserForm } =
      await import('../../frontend/js/user-list/components/create-account-button/modal-content-new-user-form')
    fetchMock.post('/admin/user/create', {
      status: 422,
      body: { message: 'email_address_is_invalid' },
    })
    try {
      const { container } = renderInList(
        <ModalContentNewUserForm handleCloseModal={() => {}} />
      )
      const form = container.querySelector('form')!
      fireEvent.submit(form)
      expect(
        fetchMock.callHistory.calls('/admin/user/create')
      ).to.have.lengthOf(0)

      fireEvent.change(screen.getByRole('textbox', { name: 'Email address' }), {
        target: { value: 'bad-email' },
      })
      fireEvent.change(screen.getByRole('textbox', { name: 'First name' }), {
        target: { value: 'Asha' },
      })
      fireEvent.change(screen.getByRole('textbox', { name: 'Last name' }), {
        target: { value: 'Rao' },
      })
      fireEvent.submit(form)
      await screen.findByText('Email address is invalid')
      fireEvent.submit(form)
      expect(
        fetchMock.callHistory.calls('/admin/user/create')
      ).to.have.lengthOf(1)
    } finally {
      window.metaAttributesCache.delete('ol-availableAuthMethods' as any)
      fetchMock.removeRoutes().clearHistory()
    }
  })
})
