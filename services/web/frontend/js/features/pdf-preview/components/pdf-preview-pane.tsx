import { ElementType, memo, Suspense } from 'react'
import classNames from 'classnames'
import PdfViewer from './pdf-viewer'
import { FullSizeLoadingSpinner } from '../../../shared/components/loading-spinner'
import { useDetachCompileContext as useCompileContext } from '../../../shared/context/detach-compile-context'
import { PdfPreviewMessages } from './pdf-preview-messages'
import CompileTimeWarningUpgradePrompt from './compile-time-warning-upgrade-prompt'
import { PdfPreviewProvider } from './pdf-preview-provider'
import PdfPreviewHybridToolbar from '@/features/pdf-preview/components/pdf-preview-hybrid-toolbar'
import importOverleafModules from '../../../../macros/import-overleaf-module.macro'
import PdfCodeCheckFailedBanner from '@/features/pdf-preview/components/pdf-code-check-failed-banner'
import PdfPartialBanner from '@/features/pdf-preview/components/pdf-partial-banner'
import PdfFailedCompileBanner from '@/features/pdf-preview/components/pdf-failed-compile-banner'
import getMeta from '@/utils/meta'
import PdfLogsViewer from '@/features/pdf-preview/components/pdf-logs-viewer'
import PdfRecompilePrompt from '@/features/pdf-preview/components/pdf-recompile-prompt'

function PdfPreviewPane() {
  const {
    pdfUrl,
    pdfViewer,
    darkModePdf: darkModeSetting,
    activeOverallTheme,
  } = useCompileContext()
  const { compileTimeout } = getMeta('ol-compileSettings')
  const darkModePdf =
    pdfViewer === 'pdfjs' && activeOverallTheme === 'dark' && darkModeSetting

  const classes = classNames('pdf', 'full-size', {
    'pdf-empty': !pdfUrl,
    'pdf-dark-mode': darkModePdf,
  })

  const pdfPromotions = importOverleafModules('pdfPreviewPromotions') as {
    import: { default: ElementType }
    path: string
  }[]

  return (
    <div className={classes}>
      <PdfPreviewProvider>
        <PdfPreviewHybridToolbar />
        <PdfCodeCheckFailedBanner />
        <PdfPartialBanner />
        <PdfFailedCompileBanner />
        <PdfPreviewMessages>
          {compileTimeout < 60 && <CompileTimeWarningUpgradePrompt />}
          <PdfRecompilePrompt />
        </PdfPreviewMessages>
        <Suspense fallback={<FullSizeLoadingSpinner delay={500} />}>
          <div className="pdf-viewer" data-testid="pdf-viewer">
            <PdfViewer />
          </div>
        </Suspense>
        <PdfLogsViewer />
        {pdfPromotions.map(({ import: { default: Component }, path }) => (
          <Component key={path} />
        ))}
      </PdfPreviewProvider>
    </div>
  )
}

export default memo(PdfPreviewPane)
