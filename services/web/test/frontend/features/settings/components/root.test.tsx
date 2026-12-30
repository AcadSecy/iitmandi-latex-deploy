import { expect } from 'chai'
import sinon from 'sinon'
import { screen, render, waitFor } from '@testing-library/react'
import * as eventTracking from '@/infrastructure/event-tracking'
import * as useWaitForI18nModule from '@/shared/hooks/use-wait-for-i18n'
import { location } from '@/shared/components/location'
import SettingsPageRoot from '../../../../../frontend/js/features/settings/components/root'
import getMeta from '@/utils/meta'

describe('<SettingsPageRoot />', function () {
  let sendMBSpy: sinon.SinonSpy
  beforeEach(function () {
    window.metaAttributesCache.set('ol-usersEmail', 'foo@bar.com')
    Object.assign(getMeta('ol-ExposedSettings'), { isOverleaf: true })
    window.metaAttributesCache.set('ol-hasPassword', true)
    Object.assign(getMeta('ol-ExposedSettings'), {
      hasAffiliationsFeature: true,
      isOverleaf: true,
    })
    window.metaAttributesCache.set('ol-user', {
      features: { github: true, dropbox: true, mendeley: true, zotero: true },
      refProviders: {
        mendeley: true,
        zotero: true,
      },
    })
    window.metaAttributesCache.set('ol-github', { enabled: true })
    window.metaAttributesCache.set('ol-dropbox', { registered: true })
    window.metaAttributesCache.set('ol-oauthProviders', {})
    sendMBSpy = sinon.spy(eventTracking, 'sendMB')
  })

  afterEach(function () {
    sendMBSpy.restore()
  })

  it('displays page for Overleaf', async function () {
    render(<SettingsPageRoot />)

    await waitFor(() => {
      screen.getByText('Account settings')
    })
    screen.getByText('Emails and affiliations')
    screen.getByRole('heading', { name: 'Profile' })
    screen.getByText('Change password')
    screen.getByText('Overleaf beta program')
    screen.getByText('Sessions')
    screen.getByText('Newsletter')
    screen.getByRole('button', {
      name: 'Delete your account',
    })
  })

  it('displays page for non-Overleaf', async function () {
    Object.assign(getMeta('ol-ExposedSettings'), {
      hasAffiliationsFeature: false,
      isOverleaf: false,
    })
    render(<SettingsPageRoot />)

    await waitFor(() => {
      screen.getByText('Account settings')
    })
    expect(screen.queryByText('Emails and affiliations')).to.not.exist
    screen.getByRole('heading', { name: 'Profile' })
    screen.getByText('Change password')
    expect(screen.queryByText('Overleaf beta program')).to.not.exist
    screen.getByText('Sessions')
    expect(screen.queryByText('Newsletter')).to.not.exist
    expect(
      screen.queryByRole('button', {
        name: 'Delete your account',
      })
    ).to.not.exist
  })

  it('sends tracking event on load', async function () {
    render(<SettingsPageRoot />)

    sinon.assert.calledOnce(sendMBSpy)
    sinon.assert.calledWith(sendMBSpy, 'settings-view')
  })

  it('shows an error message and reload button when translations fail to load', function () {
    const i18nStub = sinon.stub(useWaitForI18nModule, 'default').returns({
      isReady: false,
      error: new Error('ChunkLoadError'),
    })
    const reloadStub = sinon.stub(location, 'reload')
    try {
      render(<SettingsPageRoot />)
      expect(screen.getByRole('alert').textContent).to.match(/could not load/i)
      screen.getByRole('button', { name: /reload/i }).click()
      expect(reloadStub.calledOnce).to.equal(true)
    } finally {
      i18nStub.restore()
      reloadStub.restore()
    }
  })
})
