import { Trans, useTranslation } from 'react-i18next'
import { ErrorBoundaryFallback } from '../../../shared/components/error-boundary-fallback'
import { GenericErrorBoundaryFallback } from '../../../shared/components/generic-error-boundary-fallback'

function PdfPreviewErrorBoundaryFallback({
  type,
  refresh = false,
}: {
  type: 'preview' | 'pdf' | 'logs'
  refresh?: boolean
}) {
  const { t } = useTranslation()

  if (refresh) {
    return (
      <GenericErrorBoundaryFallback>
        <div className="error-message">
          <p>{t('pdf_preview_error')}</p>
          <p>{t('please_refresh')}</p>
        </div>
      </GenericErrorBoundaryFallback>
    )
  }

  const showInfoLink = (
    <Trans
      i18nKey="try_recompile_project_or_troubleshoot"
      components={[
        // eslint-disable-next-line jsx-a11y/anchor-has-content
        <a
          href="/learn#compile-errors"
          target="_blank"
          rel="noopener noreferrer"
          key="troubleshooting-link"
        />,
      ]}
    />
  )

  switch (type) {
    case 'pdf':
      return (
        <ErrorBoundaryFallback>
          <p>{t('pdf_viewer_error')}</p>
          <p>{showInfoLink}</p>
        </ErrorBoundaryFallback>
      )

    case 'logs':
      return (
        <ErrorBoundaryFallback>
          <p>{t('log_viewer_error')}</p>
          <p>{showInfoLink}</p>
        </ErrorBoundaryFallback>
      )

    case 'preview':
    default:
      return (
        <ErrorBoundaryFallback>
          <p>{t('pdf_preview_error')}</p>
          <p>{showInfoLink}</p>
        </ErrorBoundaryFallback>
      )
  }
}

export default PdfPreviewErrorBoundaryFallback
