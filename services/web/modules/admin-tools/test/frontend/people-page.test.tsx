import { expect } from 'chai'
import { fireEvent, render, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import {
  UsersPageProvider,
  useUsersPageContext,
} from '../../frontend/js/users-page-context'
import { UserListProvider } from '../../frontend/js/user-list/context/user-list-context'
import { UserCheckbox } from '../../frontend/js/user-list/components/table/user-checkbox'
import UsersSortByDropdown from '../../frontend/js/user-list/components/dropdown/sort-by-dropdown'
import UserListTable from '../../frontend/js/user-list/components/table/user-list-table'
import SendRegEmailModal from '../../frontend/js/user-list/components/modals/send-reg-email-modal'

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
})
