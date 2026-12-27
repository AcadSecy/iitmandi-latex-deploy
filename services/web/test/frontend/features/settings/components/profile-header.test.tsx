import { expect } from 'chai'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import fetchMock from 'fetch-mock'
import sinon from 'sinon'
import ProfileHeader from '../../../../../frontend/js/features/settings/components/profile-header'
import getMeta from '@/utils/meta'
import { UserProvider } from '../../../../../frontend/js/shared/context/user-context'
import * as photoScaling from '../../../../../frontend/js/features/settings/util/scale-photo'

describe('<ProfileHeader />', function () {
  beforeEach(function () {
    window.metaAttributesCache.set('ol-user', {
      email: 'niva@example.com',
      first_name: 'निवा',
      last_name: 'प्रिवान',
      signUpDate: '2026-10-05T10:00:00.000Z',
    })
    getMeta('ol-ExposedSettings').profilePhotoEnabled = true
  })

  afterEach(function () {
    fetchMock.removeRoutes().clearHistory()
    sinon.restore()
  })

  const photo = () => document.querySelector('img')!

  it('shows whole Hindi initials and hides the controls when turned off', function () {
    sinon.stub(Intl, 'Segmenter').value(undefined)
    const { unmount } = render(<ProfileHeader />, { wrapper: UserProvider })
    screen.getByText('निप्रि')
    screen.getByText('निवा प्रिवान')
    screen.getByText('niva@example.com')
    screen.getByText('Member since October 2026')
    screen.getByRole('button', { name: 'Add photo' })
    expect(screen.queryByRole('button', { name: 'Remove photo' })).to.equal(
      null
    )
    unmount()
    getMeta('ol-ExposedSettings').profilePhotoEnabled = false
    render(<ProfileHeader />, { wrapper: UserProvider })
    screen.getByText('निप्रि')
    expect(photo()).to.equal(null)
    expect(screen.queryByRole('button', { name: 'Add photo' })).to.equal(null)
  })

  it('removes the photo', async function () {
    render(<ProfileHeader />, { wrapper: UserProvider })
    fetchMock.delete('/user/photo', 204)
    fireEvent.load(photo())
    screen.getByRole('button', { name: 'Change photo' })
    expect(screen.queryByText('निप्रि')).to.equal(null)

    fireEvent.click(screen.getByRole('button', { name: 'Remove photo' }))
    await screen.findByText('निप्रि')
    expect(fetchMock.callHistory.called('/user/photo')).to.equal(true)
  })

  it('sends base64 JSON with the CSRF token', async function () {
    sinon.stub(photoScaling, 'scalePhoto').resolves(new Blob(['$(']))
    window.metaAttributesCache.set('ol-csrfToken', 'test-token')
    const upload = fetchMock.post('/user/photo', 204)
    render(<ProfileHeader />, { wrapper: UserProvider })
    fireEvent.change(screen.getByLabelText('Your photo'), {
      target: { files: [new File([], 'photo.jpg', { type: 'image/jpeg' })] },
    })
    await waitFor(() => expect(photo().src).to.include('/user/photo?v=1'))
    const { headers, body } = upload.callHistory.lastCall()!.options
    expect(headers).to.include({
      'content-type': 'application/json',
      'x-csrf-token': 'test-token',
    })
    expect(JSON.parse(body as string)).to.deep.equal({ photo: 'JCg=' })
  })
})
