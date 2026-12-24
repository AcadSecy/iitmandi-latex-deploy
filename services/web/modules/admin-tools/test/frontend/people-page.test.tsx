import { expect } from 'chai'
import { render, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import { UserListProvider } from '../../frontend/js/user-list/context/user-list-context'
import { UserCheckbox } from '../../frontend/js/user-list/components/table/user-checkbox'
import UsersSortByDropdown from '../../frontend/js/user-list/components/dropdown/sort-by-dropdown'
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
})
