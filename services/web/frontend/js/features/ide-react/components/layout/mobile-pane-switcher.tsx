import { useEffect, useRef, useState } from 'react'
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
    pdfFile,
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

  // The Code tab stays open after a compile, so say when there is a new PDF.
  // It is an old one while the result of the compile has not been read yet.
  const [readyPdf, setReadyPdf] = useState<unknown>(null)
  const seenPdf = useRef(pdfFile)

  useEffect(() => {
    if (pdfFile === seenPdf.current) {
      return
    }
    seenPdf.current = pdfFile
    setReadyPdf(pdfFile && !pdfFile.partial ? pdfFile : null)
  }, [pdfFile])

  useEffect(() => {
    if (compiling || pane === 'pdf') {
      setReadyPdf(null)
    }
  }, [compiling, pane])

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
  // logEntries is empty until the log of this compile has been read
  const showPdfReady =
    pane === 'code' &&
    !compiling &&
    Boolean(readyPdf && logEntries) &&
    !failureKey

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
        {pane === 'code' &&
          (compiling ? (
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
          ))}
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
      {/* always there, so that screen readers notice when it is filled */}
      <div role="status">
        {pane === 'code' && compiling && (
          <span className="visually-hidden">{t('compiling')}</span>
        )}
        {showPdfReady && (
          <div className="mobile-pane-compile-alert mobile-pane-pdf-ready">
            <MaterialIcon type="check_circle" />
            <span className="mobile-pane-compile-alert-text">
              {t('pdf_is_ready')}
            </span>
            <button
              type="button"
              className="mobile-pane-compile-alert-action"
              onClick={() => onSelect('pdf')}
            >
              {t('view_pdf')}
            </button>
            <button
              type="button"
              className="mobile-pane-compile-alert-dismiss"
              aria-label={t('close')}
              onClick={() => setReadyPdf(null)}
            >
              <MaterialIcon type="close" />
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
