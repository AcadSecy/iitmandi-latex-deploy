import React, { FC, lazy, Suspense } from 'react'
import withErrorBoundary from '@/infrastructure/error-boundary'
import { ErrorBoundaryFallback } from '@/shared/components/error-boundary-fallback'
import { retryImport } from '@/utils/retry-import'

const FullProjectSearchUI = lazy(() =>
  retryImport(() => import('./full-project-search-ui'))
)

const FullProjectSearch: FC = () => {
  return (
    <Suspense fallback={null}>
      <FullProjectSearchUI />
    </Suspense>
  )
}

export default withErrorBoundary(FullProjectSearch, () => (
  <ErrorBoundaryFallback />
))
