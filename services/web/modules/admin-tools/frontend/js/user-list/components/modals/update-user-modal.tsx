import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getJSON, postJSON } from '@/infrastructure/fetch-json'
import getMeta from '@/utils/meta'
import UsersActionModal from './users-action-modal'
import Notification from '@/shared/components/notification'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormCheckbox from '@/shared/components/ol/ol-form-checkbox'
import OLFormText from '@/shared/components/ol/ol-form-text'
import OLRow from '@/shared/components/ol/ol-row'
import OLCol from '@/shared/components/ol/ol-col'
import { useRefWithAutoFocus } from '@/shared/hooks/use-ref-with-auto-focus'
import { formatSize } from '../../../../../../storage-quota/frontend/js/storage-status'
import type { User } from '../../../../../types/user/api'

type UpdateUserModalProps = Pick<
  React.ComponentProps<typeof UsersActionModal>,
  'actionHandler' | 'showModal' | 'handleCloseModal'
> & { user: User }
type StorageLimit =
  | { enabled: false }
  | {
      enabled: true
      quotaMB: number | null
      defaultMB: number
      maxMB: number | null
      usedBytes: number
    }

const pickUserFields = ({ firstName, lastName, email, isAdmin }: User) => ({
  firstName,
  lastName,
  email,
  isAdmin,
})

function UpdateUserModal({
  user,
  actionHandler,
  showModal,
  handleCloseModal,
}: UpdateUserModalProps) {
  const { t } = useTranslation()
  const { autoFocusedRef } = useRefWithAutoFocus<HTMLInputElement>()
  const [userData, setUserData] = useState(() => pickUserFields(user))
  const [storage, setStorage] = useState<StorageLimit>()
  const [storageLimit, setStorageLimit] = useState('')
  const [storageFailed, setStorageFailed] = useState(false)
  const isSelf = getMeta('ol-user_id') === user.id
  const { allowUpdateDetails, allowUpdateIsAdmin } = user
  const storageEnabled = getMeta('ol-ExposedSettings')?.storageQuotaEnabled
  const storagePath = `/admin/user/${user.id}/storage`

  useEffect(() => {
    if (showModal) {
      setUserData(pickUserFields(user))
    }
  }, [showModal, user])

  useEffect(() => {
    if (!showModal || !storageEnabled) return
    const controller = new AbortController()
    getJSON<StorageLimit>(storagePath, { signal: controller.signal })
      .then(result => {
        setStorage(result)
        setStorageLimit(result.enabled ? String(result.quotaMB ?? '') : '')
      })
      .catch(() => {
        if (!controller.signal.aborted) setStorageFailed(true)
      })
    return () => controller.abort()
  }, [showModal, storageEnabled, storagePath])

  async function handleUpdate() {
    const value = storageLimit.trim()
    if (storage?.enabled && value !== String(storage.quotaMB ?? '')) {
      const { quotaMB } = await postJSON<{ quotaMB: number | null }>(
        storagePath,
        { body: { quotaMB: value } }
      )
      setStorage({ ...storage, quotaMB })
      setStorageLimit(String(quotaMB ?? ''))
    }
    if (
      userData.email !== user.email ||
      userData.firstName !== user.firstName ||
      userData.lastName !== user.lastName ||
      userData.isAdmin !== user.isAdmin
    ) {
      await actionHandler?.(user, { userData })
    }
  }

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.currentTarget
    setUserData(prev => ({ ...prev, [name]: value }))
  }

  const handleCheckboxChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, checked } = e.currentTarget
    setUserData(prev => ({ ...prev, [name]: checked }))
  }

  return (
    <UsersActionModal
      action="update"
      actionHandler={handleUpdate}
      title={t('update_account_info')}
      showModal={showModal}
      handleCloseModal={handleCloseModal}
      users={[user]}
      actionIsDisabled={storageEnabled && !storage && !storageFailed}
    >
      <OLFormGroup controlId="email-address">
        <OLFormLabel>{t('email_address')}</OLFormLabel>
        <OLFormControl
          ref={autoFocusedRef}
          maxLength={128}
          autoComplete="off"
          type="text"
          name="email"
          onChange={handleTextChange}
          value={userData.email}
        />
      </OLFormGroup>
      <OLFormGroup controlId="first-name">
        <OLFormLabel>{t('first_name')}</OLFormLabel>
        <OLFormControl
          maxLength={128}
          autoComplete="off"
          type="text"
          name="firstName"
          onChange={handleTextChange}
          value={userData.firstName}
          disabled={!allowUpdateDetails}
        />
      </OLFormGroup>
      <OLFormGroup controlId="last-name">
        <OLFormLabel>{t('last_name')}</OLFormLabel>
        <OLFormControl
          maxLength={128}
          autoComplete="off"
          type="text"
          name="lastName"
          onChange={handleTextChange}
          value={userData.lastName}
          disabled={!allowUpdateDetails}
        />
      </OLFormGroup>
      {storage?.enabled && (
        <OLFormGroup controlId="storage-limit">
          <OLFormLabel>{t('storage_limit_mb')}</OLFormLabel>
          <OLFormControl
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={storageLimit}
            placeholder={String(storage.defaultMB)}
            aria-describedby="storage-limit-help"
            onChange={e => setStorageLimit(e.currentTarget.value)}
          />
          <OLFormText id="storage-limit-help">
            {t('storage_limit_help', { used: formatSize(storage.usedBytes) })}
            {storage.maxMB && (
              <div>
                {t('storage_limit_help_flexible', {
                  max: formatSize(storage.maxMB * 1024 * 1024),
                })}
              </div>
            )}
          </OLFormText>
        </OLFormGroup>
      )}
      {storageFailed && (
        <Notification type="error" content={t('storage_limit_load_failed')} />
      )}
      <OLRow>
        <OLCol xs={6}>
          <OLFormGroup controlId="is-admin-checkbox">
            <OLFormCheckbox
              autoComplete="off"
              onChange={handleCheckboxChange}
              name="isAdmin"
              label={t('set_admin_account')}
              checked={userData.isAdmin}
              disabled={isSelf || !allowUpdateIsAdmin}
            />
          </OLFormGroup>
        </OLCol>
      </OLRow>
    </UsersActionModal>
  )
}

export default UpdateUserModal
