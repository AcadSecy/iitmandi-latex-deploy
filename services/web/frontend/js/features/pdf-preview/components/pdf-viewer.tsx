import { lazy, memo } from 'react'
import { useDetachCompileContext as useCompileContext } from '../../../shared/context/detach-compile-context'
import withErrorBoundary from '../../../infrastructure/error-boundary'
import { isChunkLoadError, retryImport } from '../../../utils/retry-import'
import PdfPreviewErrorBoundaryFallback from './pdf-preview-error-boundary-fallback'

const PdfJsViewer = withErrorBoundary(
  lazy(() =>
    retryImport(
      () => import(/* webpackChunkName: "pdf-js-viewer" */ './pdf-js-viewer')
    )
  ),
  ({ error }) => {
    if (!isChunkLoadError(error)) throw error
    return <PdfPreviewErrorBoundaryFallback type="preview" refresh />
  }
)

function PdfViewer() {
  const { pdfUrl, pdfFile, pdfViewer } = useCompileContext()

  if (!pdfUrl) {
    return null
  }

  switch (pdfViewer) {
    case 'native':
      return <iframe title="PDF Preview" src={pdfUrl} />

    case 'pdfjs':
    default:
      return <PdfJsViewer url={pdfUrl} pdfFile={pdfFile} />
  }
}

export default memo(PdfViewer)
