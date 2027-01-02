import { lazy, Suspense } from 'react'
import withErrorBoundary from '@/infrastructure/error-boundary'
import { ChunkLoadErrorFallback } from '@/shared/components/generic-error-boundary-fallback'
import { retryImport } from '@/utils/retry-import'

const CommandPaletteRoot = lazy(() =>
  retryImport(() => import('./command-palette-root'))
)

function CommandPalette() {
  return (
    <Suspense fallback={null}>
      <CommandPaletteRoot />
    </Suspense>
  )
}

export default withErrorBoundary(CommandPalette, ChunkLoadErrorFallback)
