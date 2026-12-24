import { useTranslation } from 'react-i18next'
import { formatSize, usedShare, useStorageStatus } from '../storage-status'
import StorageBar from './storage-bar'

// Storage in use, at the bottom of the project list sidebar. Links to the
// storage section of the account settings, which lists the largest projects.
function StorageMeter() {
  const { t } = useTranslation()
  const { status } = useStorageStatus()

  if (!status?.enabled) return null
  const share = usedShare(status)

  return (
    <a
      href="/user/settings#storage"
      className="d-block px-3 py-2 text-reset text-decoration-none small"
    >
      <div className="d-flex flex-wrap justify-content-between column-gap-2 mb-1">
        <span>{t('storage')}</span>
        <span className="text-nowrap">
          {status.limitBytes == null
            ? formatSize(status.usedBytes)
            : t('storage_meter_used_of', {
                used: formatSize(status.usedBytes),
                limit: formatSize(status.limitBytes),
              })}
        </span>
      </div>
      {share != null && (
        // the numbers above say the same in words
        <div aria-hidden="true">
          <StorageBar share={share} label={t('storage')} />
        </div>
      )}
    </a>
  )
}

export default StorageMeter
