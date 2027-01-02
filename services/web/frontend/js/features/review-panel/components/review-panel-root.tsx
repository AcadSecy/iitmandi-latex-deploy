import React, { FC, lazy, Suspense } from 'react'
import LoadingSpinner from '@/shared/components/loading-spinner'
import withErrorBoundary from '@/infrastructure/error-boundary'
import { ChunkLoadErrorFallback } from '@/shared/components/generic-error-boundary-fallback'
import { retryImport } from '@/utils/retry-import'

const ReviewPanelContainer = lazy(() =>
  retryImport(() => import('./review-panel-container'))
)

export const ReviewPanelRoot: FC = withErrorBoundary(
  () => (
    <Suspense fallback={<LoadingSpinner delay={500} />}>
      <ReviewPanelContainer />
    </Suspense>
  ),
  ChunkLoadErrorFallback
)
