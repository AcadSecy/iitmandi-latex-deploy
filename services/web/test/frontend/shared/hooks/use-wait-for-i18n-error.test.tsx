import { expect } from 'chai'
import sinon from 'sinon'
import { fireEvent, render, screen } from '@testing-library/react'
import * as useWaitForI18nModule from '@/shared/hooks/use-wait-for-i18n'
import { location } from '@/shared/components/location'
import WaitingRoomRoot from '../../../../modules/editor-waiting-room/frontend/js/components/waiting-room-root'
import PdfPreviewDetachedRoot from '@/features/pdf-preview/components/pdf-preview-detached-root'
import { CompromisedPasswordCard } from '@/features/compromised-password/components/compromised-password-root'
import EmailPreferencesRoot from '@/features/settings/components/email-preferences/root'
import { AddSecondaryEmailPrompt } from '@/features/settings/components/emails/add-secondary-email-prompt'
import InviteNotValidRoot from '@/features/share-project/invite-not-valid-root'
import SharingUpdatesRoot from '@/features/token-access/components/sharing-updates-root'
import TemplateGalleryRoot from '../../../../modules/template-gallery/frontend/js/features/template-gallery/components/template-gallery-root'
import TemplateRoot from '../../../../modules/template-gallery/frontend/js/features/template/components/template-root'

describe('useWaitForI18n error fallback across pages', function () {
  let ManageProjectsRoot: React.ComponentType
  let ManageUsersRoot: React.ComponentType

  before(async function () {
    window.metaAttributesCache.set('ol-availableAuthMethods' as any, ['local'])
    ManageProjectsRoot = (
      await import('../../../../modules/admin-tools/frontend/js/manage-projects-root')
    ).default
    ManageUsersRoot = (
      await import('../../../../modules/admin-tools/frontend/js/manage-users-root')
    ).default
  })

  after(function () {
    window.metaAttributesCache.delete('ol-availableAuthMethods' as any)
  })

  const getCases = (): Array<[string, () => React.ReactElement]> => [
    [
      'WaitingRoomRoot',
      () => <WaitingRoomRoot initialPosition={1} limit={10} />,
    ],
    ['ManageProjectsRoot', () => <ManageProjectsRoot />],
    ['ManageUsersRoot', () => <ManageUsersRoot />],
    ['PdfPreviewDetachedRoot', () => <PdfPreviewDetachedRoot />],
    ['CompromisedPasswordCard', () => <CompromisedPasswordCard />],
    ['EmailPreferencesRoot', () => <EmailPreferencesRoot />],
    ['AddSecondaryEmailPrompt', () => <AddSecondaryEmailPrompt />],
    ['InviteNotValidRoot', () => <InviteNotValidRoot />],
    ['SharingUpdatesRoot', () => <SharingUpdatesRoot />],
    ['TemplateGalleryRoot', () => <TemplateGalleryRoot />],
    ['TemplateRoot', () => <TemplateRoot />],
  ]

  it('shows an error message and reload button when translations fail', function () {
    for (const [name, renderPage] of getCases()) {
      const i18nStub = sinon.stub(useWaitForI18nModule, 'default').returns({
        isReady: false,
        error: new Error('ChunkLoadError'),
      })
      const reloadStub = sinon.stub(location, 'reload')
      try {
        const { unmount } = render(renderPage())
        expect(screen.getByRole('alert').textContent, name).to.match(
          /could not load/i
        )
        fireEvent.click(screen.getByRole('button', { name: /reload/i }))
        expect(reloadStub.calledOnce, name).to.equal(true)
        unmount()
      } finally {
        i18nStub.restore()
        reloadStub.restore()
      }
    }
  })
})
