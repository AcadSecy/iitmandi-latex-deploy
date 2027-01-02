import { FC } from 'react'
import { ConnectionError } from '@/features/ide-react/connection/types/connection-state'
import { location } from '@/shared/components/location'
import getMeta from '@/utils/meta'
import { hasOfflineBackupForProject } from '@/infrastructure/offline-backup-storage'

const errorMessages = {
  'io-not-loaded': 'ol-translationIoNotLoaded',
  'unable-to-connect': 'ol-translationUnableToConnect',
  'unable-to-join': 'ol-translationUnableToJoin',
  'rate-limited': 'ol-translationRateLimited',
  'not-logged-in': 'ol-translationNotLoggedIn',
  'project-deleted': 'ol-translationProjectDeleted',
  maintenance: 'ol-translationMaintenance',
  'protocol-changed': 'ol-translationProtocolChanged',
  'i18n-error': 'ol-translationLoadErrorMessage',
} as const

type HandledLoadingError = keyof typeof errorMessages

const fallbackMessages: Record<HandledLoadingError, string> = {
  'io-not-loaded': 'Could not connect to WebSocket server',
  'unable-to-connect':
    'Could not open the live connection. Your network or browser may be blocking it.',
  'unable-to-join': 'Could not connect to collaboration server',
  'rate-limited':
    'Too many requests were received in a short space of time. Please wait for a few moments and try again.',
  'not-logged-in': 'Your session in this editor has ended',
  'project-deleted':
    'This project could not be found. It may have been deleted.',
  maintenance:
    'The editor is being updated. Please wait a moment and try again.',
  'protocol-changed':
    'The editor has been updated. Reload the page to continue.',
  'i18n-error': 'Could not load translations',
}

const retryableErrors = new Set<HandledLoadingError>([
  'io-not-loaded',
  'unable-to-connect',
  'unable-to-join',
  'not-logged-in',
  'maintenance',
  'protocol-changed',
  'i18n-error',
])

export const isHandledLoadingError = (
  key: string
): key is HandledLoadingError => key in errorMessages

export type LoadingErrorProps = {
  errorCode: ConnectionError | 'i18n-error' | ''
  onRetry?: () => void
}

const reloadPage = () => location.reload()

// NOTE: i18n translations might not be loaded in the client at this point,
// so these translations have to be loaded from meta tags
export const LoadingError: FC<LoadingErrorProps> = ({
  errorCode,
  onRetry = reloadPage,
}) => {
  if (!isHandledLoadingError(errorCode)) {
    return null
  }

  const message =
    getMeta(errorMessages[errorCode]) || fallbackMessages[errorCode]
  const hasUnsentBackup =
    errorCode === 'project-deleted' &&
    hasOfflineBackupForProject(getMeta('ol-project_id'))

  return (
    <>
      <p className="loading-screen-error text-center px-3" role="alert">
        {message}
        {hasUnsentBackup && (
          <>
            {' '}
            Changes in this tab that were still waiting to sync have not been
            saved.
          </>
        )}
      </p>
      {retryableErrors.has(errorCode) && (
        <button
          type="button"
          className="btn btn-primary btn-sm mt-3"
          onClick={onRetry}
        >
          {getMeta('ol-translationTryAgain') || 'Try again'}
        </button>
      )}
    </>
  )
}
