import { useEffect, useState } from 'react'
import classNames from 'classnames'
import { useTranslation } from 'react-i18next'
import MaterialIcon from '@/shared/components/material-icon'
import OLButton from '@/shared/components/ol/ol-button'
import OLSpinner from '@/shared/components/ol/ol-spinner'
import { useDetachCompileContext } from '@/shared/context/detach-compile-context'
import ChatIndicator from '@/features/chat/components/chat-indicator'
import { MobilePane } from '../../hooks/use-mobile-editor-layout'

export default function MobilePaneSwitcher({
  pane,
  onSelect,
  showChat = false,
}: {
  pane: MobilePane
  onSelect: (pane: MobilePane) => void
  showChat?: boolean
}) {
  const { t } = useTranslation()
  const {
    compiling,
    error,
    hasChanges,
    isNetworkStalled,
    logEntries,
    setShowLogs,
    startCompile,
    stopCompile,
    stoppedOnFirstError,
  } = useDetachCompileContext()
  const [dismissedKey, setDismissedKey] = useState<string | null>(null)

  useEffect(() => {
    if (compiling) {
      setDismissedKey(null)
    }
  }, [compiling])

  const errorCount = logEntries?.errors?.length ?? 0
  const compileFailed = Boolean(
    (error && error !== 'terminated') || stoppedOnFirstError
  )
  const failureKey =
    error !== 'terminated' && (compileFailed || errorCount > 0)
      ? `${error ?? ''}:${stoppedOnFirstError}:${errorCount}`
      : ''
  const showFailureAlert =
    pane === 'code' &&
    !compiling &&
    Boolean(failureKey) &&
    dismissedKey !== failureKey

  const handleViewLogs = () => {
    setShowLogs(true)
    setDismissedKey(failureKey)
    onSelect('pdf')
  }

  return (
    <div className="mobile-pane-switcher">
      <div className="mobile-pane-switcher-row">
        <div
          className="mobile-pane-tabs"
          role="group"
          aria-label={t('layout_options')}
        >
          {(['files', 'code', 'pdf'] as const).map(value => (
            <button
              key={value}
              type="button"
              aria-pressed={pane === value}
              onClick={() => onSelect(value)}
            >
              {value === 'files' ? t('files', 'Files') : t(value)}
            </button>
          ))}
          {showChat && (
            <button
              type="button"
              aria-pressed={pane === 'chat'}
              onClick={() => onSelect('chat')}
            >
              {t('chat')} <ChatIndicator />
            </button>
          )}
        </div>
        {pane === 'code' && (
          <>
            {compiling && (
              <span
                className="visually-hidden"
                role="status"
                aria-live="polite"
              >
                {t('compiling')}
              </span>
            )}
            {compiling ? (
              <OLButton
                variant="secondary"
                className="mobile-pane-compile-button mobile-pane-stop-button"
                aria-label={t('stop_compile')}
                onClick={() => stopCompile()}
              >
                <OLSpinner size="sm" />
                <span>{t('stop')}</span>
              </OLButton>
            ) : (
              <OLButton
                variant="primary"
                className={classNames('mobile-pane-compile-button', {
                  'btn-striped-animated': hasChanges,
                  'compile-button-network-stalled': isNetworkStalled,
                })}
                disabled={isNetworkStalled}
                aria-label={t('recompile')}
                onClick={() => startCompile()}
              >
                {t('recompile')}
              </OLButton>
            )}
          </>
        )}
      </div>
      {showFailureAlert && (
        <div className="mobile-pane-compile-alert" role="alert">
          <MaterialIcon type="error_outline" />
          <span className="mobile-pane-compile-alert-text">
            {errorCount > 0
              ? t('compile_error_count', { count: errorCount })
              : t('compile_failed')}
          </span>
          <button
            type="button"
            className="mobile-pane-compile-alert-action"
            onClick={handleViewLogs}
          >
            {t('view_logs')}
          </button>
          <button
            type="button"
            className="mobile-pane-compile-alert-dismiss"
            aria-label={t('close')}
            onClick={() => setDismissedKey(failureKey)}
          >
            <MaterialIcon type="close" />
          </button>
        </div>
      )}
    </div>
  )
}
