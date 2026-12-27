import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { deleteJSON, postJSON } from '@/infrastructure/fetch-json'
import { useUserContext } from '@/shared/context/user-context'
import OLButton from '@/shared/components/ol/ol-button'
import Notification from '@/shared/components/notification'
import getMeta from '@/utils/meta'
import { formatDate } from '@/utils/dates'
import firstCharacter from '@/shared/utils/first-character'
import {
  encodeBlobToBase64,
  readUploadBytes,
} from '@/shared/utils/upload-transport'
import { scalePhoto } from '../util/scale-photo'

const PHOTO_URL = '/user/photo'
const HINDI_INITIAL =
  /^\p{Script=Devanagari}(?:\u094d\u200d?\p{Script=Devanagari}|\p{M})*/u

async function uploadPhoto(file: File) {
  const encoded = await encodeBlobToBase64(await scalePhoto(file))
  const photo = new TextDecoder().decode(await readUploadBytes(encoded))
  await postJSON(PHOTO_URL, { body: { photo } })
}

function ProfileHeader() {
  const { t } = useTranslation()
  const { profilePhotoEnabled } = getMeta('ol-ExposedSettings')
  const { first_name, last_name, email, signUpDate } = useUserContext()
  const input = useRef<HTMLInputElement>(null)
  const [version, setVersion] = useState(0)
  const [hasPhoto, setHasPhoto] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const names = [first_name?.trim() ?? '', last_name?.trim() ?? '']
  const name = names.join(' ').trim()
  const initials = names
    .map(part => part.match(HINDI_INITIAL)?.[0] ?? firstCharacter(part))
    .join('')
  const fallback = initials || firstCharacter(email ?? '')
  const joined = signUpDate && formatDate(signUpDate, 'MMMM YYYY')

  const save = async (change: () => Promise<unknown>, message: string) => {
    setSaving(true)
    setError(null)
    try {
      await change()
      setHasPhoto(false)
      setVersion(current => current + 1)
    } catch {
      setError(message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="d-flex flex-wrap align-items-center gap-3 mb-3">
      <div className="profile-photo d-flex flex-shrink-0 align-items-center justify-content-center rounded-circle overflow-hidden text-uppercase">
        {!hasPhoto && <span aria-hidden="true">{fallback}</span>}
        {profilePhotoEnabled && (
          <img
            className="w-100 h-100 object-fit-cover"
            key={version}
            src={`${PHOTO_URL}?v=${version}`}
            alt={t('your_photo')}
            hidden={!hasPhoto}
            onLoad={() => setHasPhoto(true)}
          />
        )}
      </div>
      <div className="profile-header-text">
        <div className="fw-bold" translate="no">
          {name || email}
        </div>
        {name && <div translate="no">{email}</div>}
        {joined && <div>{t('member_since_date', { date: joined })}</div>}
      </div>
      {profilePhotoEnabled && (
        <div className="d-flex gap-2">
          <input
            ref={input}
            type="file"
            accept="image/jpeg,image/png"
            hidden
            aria-label={t('your_photo')}
            onChange={event => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file)
                save(() => uploadPhoto(file), t('photo_could_not_be_saved'))
            }}
          />
          <OLButton
            variant="secondary"
            size="sm"
            disabled={saving}
            onClick={() => input.current?.click()}
          >
            {hasPhoto ? t('change_photo') : t('add_photo')}
          </OLButton>
          {hasPhoto && (
            <OLButton
              variant="ghost"
              size="sm"
              disabled={saving}
              onClick={() =>
                save(
                  () => deleteJSON(PHOTO_URL),
                  t('photo_could_not_be_removed')
                )
              }
            >
              {t('remove_photo')}
            </OLButton>
          )}
        </div>
      )}
      {error && (
        <Notification
          className="w-100"
          type="error"
          content={error}
          ariaLive="polite"
        />
      )}
    </div>
  )
}

export default ProfileHeader
