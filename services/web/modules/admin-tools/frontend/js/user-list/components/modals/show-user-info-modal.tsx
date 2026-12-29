import React, { useEffect, useState } from 'react'
import { Card } from 'react-bootstrap'
import { useTranslation } from 'react-i18next'
import OLRow from '@/shared/components/ol/ol-row'
import OLCol from '@/shared/components/ol/ol-col'
import OLCard from '@/shared/components/ol/ol-card'
import OLBadge from '@/shared/components/ol/ol-badge'
import { formatDate } from '@/utils/dates'
import UsersActionModal from './users-action-modal'
import { getAdditionalUserInfo } from '../../util/api'

type ShowUserInfoModalProps = Pick<
  React.ComponentProps<typeof UsersActionModal>,
  'users' | 'showModal' | 'handleCloseModal'
>

function InfoRow({
  label,
  value,
}: {
  label: string
  value: React.ReactNode
}) {
  return (
    <OLRow className="mb-2">
      <OLCol xs={4} className="fw-semibold text-muted">
        {label}
      </OLCol>
      <OLCol xs={8}>{value}</OLCol>
    </OLRow>
  )
}

function ShowUserInfoModal({
  users,
  showModal,
  handleCloseModal,
}: ShowUserInfoModalProps) {
  const { t } = useTranslation()

  const user = users.length === 1 ? users[0] : null
  const userId = user?.id

  const [activationLink, setActivationLink] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState(false)
  const [copiedActivationLink, setCopiedActivationLink] = useState(false)

  useEffect(() => {
    setActivationLink(null)
    if (!showModal || !userId) return
    let cancelled = false

    getAdditionalUserInfo(userId)
      .then(({ activationLink }) => {
        if (!cancelled) setActivationLink(activationLink)
      })
      .catch(() => {
        if (!cancelled) setActivationLink(null)
      })

    return () => {
      cancelled = true
    }
  }, [showModal, userId])

  if (!user) return null

  const markCopied = (setter: React.Dispatch<React.SetStateAction<boolean>>) => {
    setter(true)
    setTimeout(() => setter(false), 1500)
  }

  const handleCopy = (text: string, setter: React.Dispatch<React.SetStateAction<boolean>>) => {
    if (!text) return

    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(() => markCopied(setter))
      return
    }

    // fallback for older browsers
    const tempInput = document.createElement('input')
    tempInput.value = text
    tempInput.style.position = 'fixed'
    tempInput.style.opacity = '0'
    document.body.appendChild(tempInput)
    tempInput.select()
    document.execCommand('copy')
    document.body.removeChild(tempInput)

    markCopied(setter)
  }

  return (
    <UsersActionModal
      action="info"
      title={t('account_information')}
      showModal={showModal}
      handleCloseModal={handleCloseModal}
      users={users}
    >
      <OLCard className="mb-3">
        {(Body) => (
          <>
            <Card.Header>{t('Account')}</Card.Header>
            <Body>
              <InfoRow
                label={'ID'}
                value={
                  <span
                    style={{ cursor: 'pointer', textDecoration: 'underline' }}
                    onClick={() => handleCopy(user.id, setCopiedId)}
                  >
                    {user.id}
                    {copiedId && (
                      <span className="ms-2 text-success">
                        ({t('copied')})
                      </span>
                    )}
                  </span>
                }
              />
              <InfoRow label={t('email_address')} value={user.email} />
              {user.emails?.length ? (
                <InfoRow label="Other emails" value={user.emails.join(', ')} />
              ) : null}
              <InfoRow label={t('first_name')} value={user.firstName || '—'} />
              <InfoRow label={t('last_name')} value={user.lastName || '—'} />
              <InfoRow
                label={t('status')}
                value={
                  user.suspended ? (
                    <OLBadge bg="warning">Suspended</OLBadge>
                  ) : (
                    t('active')
                  )
                }
              />
              <InfoRow
                label="Sign-in"
                value={
                  user.authMethods?.length ? user.authMethods.join(', ') : '—'
                }
              />

              {user.isAdmin && (
                <InfoRow
                  label={t('role')}
                  value={
                    <OLBadge bg="danger">
                      {t('user_category_admin')}
                    </OLBadge>
                  }
                />
              )}
              {activationLink && (
                <InfoRow
                  label={t('activation_link')}
                  value={
                    <span
                      style={{ cursor: 'pointer', textDecoration: 'underline' }}
                      onClick={() => handleCopy(activationLink, setCopiedActivationLink)}
                    >
                      {activationLink}
                      {copiedActivationLink && (
                        <span className="ms-2 text-success">
                          ({t('copied')})
                        </span>
                      )}
                    </span>
                  }
                />
              )}
            </Body>
          </>
        )}
      </OLCard>

      <OLCard>
        {(Body) => (
          <>
            <Card.Header>{t('user_activity')}</Card.Header>
            <Body>
              <InfoRow
                label={t('signed_up')}
                value={formatDate(user.signUpDate)}
              />
              <InfoRow
                label={t('last_logged_in')}
                value={
                  user.lastLoggedIn
                    ? formatDate(user.lastLoggedIn)
                    : t('never')
                }
              />
              <InfoRow
                label={t('last_active')}
                value={
                  user.lastActive
                    ? formatDate(user.lastActive)
                    : t('never')
                }
              />
              <InfoRow
                label={t('login_count')}
                value={user.loginCount}
              />
            </Body>
          </>
        )}
      </OLCard>
    </UsersActionModal>
  )
}

export default ShowUserInfoModal
