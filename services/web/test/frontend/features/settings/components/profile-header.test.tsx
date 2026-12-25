import { expect } from 'chai'
import { fireEvent, render, screen } from '@testing-library/react'
import fetchMock from 'fetch-mock'
import ProfileHeader from '../../../../../frontend/js/features/settings/components/profile-header'
import { UserProvider } from '../../../../../frontend/js/shared/context/user-context'

describe('<ProfileHeader />', function () {
  beforeEach(function () {
    window.metaAttributesCache.set('ol-user', {
      email: 'asha@example.com',
      first_name: 'Asha',
      last_name: 'Rao',
      signUpDate: '2026-10-05T10:00:00.000Z',
    })
    render(<ProfileHeader />, { wrapper: UserProvider })
  })

  afterEach(function () {
    fetchMock.removeRoutes().clearHistory()
  })

  const photo = () => document.querySelector('img')!

  it('shows the initials, name, email and join date without a photo', function () {
    fireEvent.error(photo())
    screen.getByText('AR')
    screen.getByText('Asha Rao')
    screen.getByText('asha@example.com')
    screen.getByText('Member since October 2026')
    screen.getByRole('button', { name: 'Add photo' })
    expect(screen.queryByRole('button', { name: 'Remove photo' })).to.equal(
      null
    )
  })

  it('removes the photo', async function () {
    fetchMock.delete('/user/photo', 204)
    fireEvent.load(photo())
    screen.getByRole('button', { name: 'Change photo' })
    expect(screen.queryByText('AR')).to.equal(null)

    fireEvent.click(screen.getByRole('button', { name: 'Remove photo' }))
    await screen.findByText('AR')
    expect(fetchMock.callHistory.called('/user/photo')).to.equal(true)
  })

  it('says so when the file is not a photo', async function () {
    // The tests have no createImageBitmap, so every file is unreadable
    fireEvent.change(document.querySelector('input[type="file"]')!, {
      target: { files: [new File(['text'], 'notes.txt')] },
    })
    await screen.findByText(/The photo could not be saved/)
  })
})
