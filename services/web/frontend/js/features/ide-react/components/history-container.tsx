import { useLayoutContext } from '../../../shared/context/layout-context'
import { FullSizeLoadingSpinner } from '../../../shared/components/loading-spinner'
import { GenericErrorBoundaryFallback } from '@/shared/components/generic-error-boundary-fallback'
import withErrorBoundary from '@/infrastructure/error-boundary'
import { lazy, Suspense } from 'react'
import { retryImport } from '../../../utils/retry-import'

const HistoryRoot = lazy(() =>
  retryImport(() => import('@/features/ide-react/components/history-root'))
)

const HistoryRootWithErrorBoundary = withErrorBoundary(
  () => (
    <Suspense fallback={<FullSizeLoadingSpinner delay={500} />}>
      <HistoryRoot />
    </Suspense>
  ),
  () => <GenericErrorBoundaryFallback />
)

function HistoryContainer() {
  const { view } = useLayoutContext()

  if (view !== 'history') {
    return null
  }

  return <HistoryRootWithErrorBoundary />
}

export default HistoryContainer
