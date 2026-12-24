import { forwardRef, memo, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import MaterialIcon from '@/shared/components/material-icon'
import { useDetachCompileContext as useCompileContext } from '@/shared/context/detach-compile-context'
import * as eventTracking from '@/infrastructure/event-tracking'
import OLTooltip from '@/shared/components/ol/ol-tooltip'
import OLButton from '@/shared/components/ol/ol-button'
import OLBadge from '@/shared/components/ol/ol-badge'

type PdfHybridLogsButtonProps = {
  compact?: boolean
}

const PdfHybridLogsButton = forwardRef<
  HTMLButtonElement,
  PdfHybridLogsButtonProps
>(({ compact = false }, ref) => {
  const {
    error,
    logEntries,
    toggleLogs,
    showLogs,
    stoppedOnFirstError,
    pdfFile,
  } = useCompileContext()

  const { t } = useTranslation()

  const handleClick = useCallback(() => {
    // only send analytics on open
    if (!showLogs) {
      eventTracking.sendMB('logs-click')
    }
    toggleLogs()
  }, [toggleLogs, showLogs])

  const errorCount = logEntries?.errors?.length ?? 0
  const warningCount = logEntries?.warnings?.length ?? 0
  const totalCount = errorCount + warningCount

  // After a failed or stopped compile the last good PDF stays viewable, as does
  // a partial PDF from the current stopped or timed-out compile. Otherwise
  // there is only the logs to show.
  const canShowPreviousPdf =
    error === 'failure' || error === 'terminated' || stoppedOnFirstError
  // PdfJsViewer clears `error` once it starts loading a partial PDF, so an
  // empty `error` must not disable returning to that partial PDF.
  const hasUsablePdf = Boolean(
    pdfFile?.pdfUrl && (!pdfFile.partial || !error || pdfFile.partial === error)
  )
  const onlyLogs = canShowPreviousPdf
    ? !hasUsablePdf
    : Boolean(error && pdfFile?.partial !== error)
  const disableBackToPdf = onlyLogs || !hasUsablePdf

  if (showLogs) {
    if (compact) {
      return (
        <OLTooltip
          id="back-to-pdf-tooltip"
          description={t('back_to_pdf')}
          overlayProps={{ placement: 'bottom' }}
        >
          <OLButton
            ref={ref}
            variant="secondary"
            size="sm"
            className="pdf-toolbar-btn pdf-back-to-pdf-btn"
            disabled={disableBackToPdf}
            onClick={handleClick}
            aria-label={t('back_to_pdf')}
          >
            <MaterialIcon type="arrow_back" />
          </OLButton>
        </OLTooltip>
      )
    }
    return (
      <OLButton
        ref={ref}
        variant="secondary"
        size="sm"
        className="pdf-back-to-pdf-btn"
        disabled={disableBackToPdf}
        onClick={handleClick}
      >
        {t('back_to_pdf')}
      </OLButton>
    )
  }

  return (
    <OLTooltip
      id="logs-toggle"
      description={t('logs_and_output_files')}
      overlayProps={{ placement: 'bottom' }}
    >
      <OLButton
        ref={ref}
        variant="link"
        disabled={onlyLogs}
        className="pdf-toolbar-btn toolbar-item log-btn"
        onClick={handleClick}
        style={{ position: 'relative' }}
        aria-label={t('view_logs')}
      >
        <MaterialIcon type="description" />

        {totalCount > 0 && (
          <OLBadge bg={errorCount === 0 ? 'warning' : 'danger'}>
            {totalCount}
          </OLBadge>
        )}
      </OLButton>
    </OLTooltip>
  )
})

PdfHybridLogsButton.displayName = 'PdfHybridLogsButton'

export default memo(PdfHybridLogsButton)
