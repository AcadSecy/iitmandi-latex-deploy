import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { deleteJSON } from '@/infrastructure/fetch-json'
import { useUserContext } from '@/shared/context/user-context'
import OLButton from '@/shared/components/ol/ol-button'
import Notification from '@/shared/components/notification'
import getMeta from '@/utils/meta'
import { formatDate } from '@/utils/dates'
import { scalePhoto } from '../util/scale-photo'

const PHOTO_URL = '/user/photo'

async function uploadPhoto(file: File) {
  const response = await fetch(PHOTO_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'image/jpeg',
      'X-Csrf-Token': getMeta('ol-csrfToken'),
    },
    body: await scalePhoto(file),
  })
  if (!response.ok) throw new Error(`photo upload: ${response.status}`)
}

// Who is signed in: their photo, or their initials without one, name and email
function ProfileHeader() {
  const { t } = useTranslation()
  const {
    first_name: first,
    last_name: last,
    email,
    signUpDate,
  } = useUserContext()
  const input = useRef<HTMLInputElement>(null)
  // A new address makes the browser load the photo again after a change
  const [version, setVersion] = useState(0)
  const [hasPhoto, setHasPhoto] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const name = [first, last].filter(Boolean).join(' ')
  const initials = ([first, last].filter(Boolean) as string[])
    .map(part => Array.from(part)[0])
    .join('')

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
    <div className="profile-header">
      <div className="profile-photo">
        {hasPhoto ? null : (
          <span aria-hidden="true">{initials || Array.from(email)[0]}</span>
        )}
        <img
          key={version}
          src={`${PHOTO_URL}?v=${version}`}
          alt={t('your_photo')}
          hidden={!hasPhoto}
          onLoad={() => setHasPhoto(true)}
          onError={() => setHasPhoto(false)}
        />
      </div>
      <div className="profile-header-text">
        <div className="profile-header-name" translate="no">
          {name || email}
        </div>
        {name ? <div translate="no">{email}</div> : null}
        {signUpDate ? (
          <div>
            {t('member_since_date', {
              date: formatDate(signUpDate, 'MMMM YYYY'),
            })}
          </div>
        ) : null}
      </div>
      <div className="profile-header-actions">
        <input
          ref={input}
          type="file"
          accept="image/*"
          hidden
          aria-label={t('your_photo')}
          onChange={event => {
            const file = event.target.files?.[0]
            // Lets the same file be chosen again after an error
            event.target.value = ''
            if (file) {
              save(() => uploadPhoto(file), t('photo_could_not_be_saved'))
            }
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
        {hasPhoto ? (
          <OLButton
            variant="ghost"
            size="sm"
            disabled={saving}
            onClick={() =>
              save(() => deleteJSON(PHOTO_URL), t('photo_could_not_be_removed'))
            }
          >
            {t('remove_photo')}
          </OLButton>
        ) : null}
      </div>
      {error ? (
        <div className="profile-header-error">
          <Notification type="error" content={error} ariaLive="polite" />
        </div>
      ) : null}
    </div>
  )
}

export default ProfileHeader
