import { expect } from 'chai'
import { screen } from '@testing-library/react'
import TransferOwnershipModal from '../../../../../frontend/js/features/share-project-modal/components/transfer-ownership-modal'
import { renderWithEditorContext } from '../../../helpers/render-with-context'
import { ProjectMember } from '@/shared/context/types/project-metadata'
import { UserId } from '@ol-types/user'

const member: ProjectMember = {
  _id: 'member-id' as UserId,
  email: 'guide@example.com',
  first_name: 'Guide',
  last_name: 'Name',
  privileges: 'readAndWrite',
}

describe('<TransferOwnershipModal />', function () {
  let exposedSettings: Record<string, unknown>

  beforeEach(function () {
    exposedSettings = {
      ...window.metaAttributesCache.get('ol-ExposedSettings'),
    }
    window.metaAttributesCache.set('ol-preventCompileOnLoad', true)
  })

  afterEach(function () {
    window.metaAttributesCache.set('ol-ExposedSettings', exposedSettings)
  })

  it('does not promise a notification when email is off', function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...exposedSettings,
      emailEnabled: false,
    })

    renderWithEditorContext(
      <TransferOwnershipModal member={member} cancel={() => {}} />
    )

    screen.getByText(
      'This action cannot be undone. This server does not send email, so let the new owner know. They will be able to change project access settings (including removing your own access).'
    )
    expect(screen.queryByText(/The new owner will be notified/)).to.equal(null)
  })

  it('keeps the original warning when email is on', function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...exposedSettings,
      emailEnabled: true,
    })

    renderWithEditorContext(
      <TransferOwnershipModal member={member} cancel={() => {}} />
    )

    screen.getByText(
      'This action cannot be undone. The new owner will be notified and will be able to change project access settings (including removing your own access).'
    )
  })
})
