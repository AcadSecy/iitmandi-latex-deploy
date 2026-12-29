import Module from 'node:module'
import { expect } from 'chai'
import sinon from 'sinon'
import { act, cleanup, render, screen } from '@testing-library/react'
import { ErrorBoundary } from 'react-error-boundary'
import { LayoutContext } from '@/shared/context/layout-context'

function chunkLoadError(chunk: string) {
  const err = new Error(`Loading chunk ${chunk} failed.`)
  err.name = 'ChunkLoadError'
  return err
}

function stubModuleLoadError(match: string, error: Error) {
  const originalLoad = (Module as any)._load
  return sinon.stub(Module as any, '_load').callsFake(function (
    this: unknown,
    ...args: unknown[]
  ) {
    const [request, parent, isMain] = args
    if (typeof request === 'string' && request.includes(match)) {
      throw error
    }
    return originalLoad.call(this, request, parent, isMain)
  })
}

function loadFresh(specifier: string) {
  const resolved = require.resolve(specifier)
  const previous = require.cache[resolved]
  delete require.cache[resolved]
  return {
    exports: require(resolved),
    restore() {
      if (previous) {
        require.cache[resolved] = previous
      } else {
        delete require.cache[resolved]
      }
    },
  }
}

describe('<HistoryContainer />', function () {
  afterEach(function () {
    cleanup()
    sinon.restore()
  })

  it('keeps the editor alive and asks to refresh when the history chunk is missing', async function () {
    const consoleError = sinon.stub(console, 'error')
    stubModuleLoadError('history-root', chunkLoadError('history-root'))
    const fresh = loadFresh(
      '../../../../../frontend/js/features/ide-react/components/history-container'
    )
    const HistoryContainer = fresh.exports.default

    const renderWithView = (view: 'history' | 'editor') => (
      <ErrorBoundary
        fallback={<div data-testid="ide-crashed">IDE crashed</div>}
      >
        <LayoutContext.Provider value={{ view } as any}>
          <HistoryContainer />
          <div data-testid="editor-alive">Editor alive</div>
        </LayoutContext.Provider>
      </ErrorBoundary>
    )

    try {
      const { rerender } = render(renderWithView('history'))

      // after the second try
      await screen.findByText(
        'Please refresh the page to continue.',
        {},
        { timeout: 3000 }
      )
      expect(screen.getByRole('button', { name: 'Refresh' })).to.exist
      expect(screen.queryByTestId('ide-crashed')).to.equal(null)
      expect(screen.getByTestId('editor-alive')).to.exist

      act(() => {
        rerender(renderWithView('editor'))
      })
      expect(screen.queryByRole('button', { name: 'Refresh' })).to.equal(null)
      expect(screen.getByTestId('editor-alive')).to.exist
    } finally {
      cleanup()
      fresh.restore()
      consoleError.restore()
    }
  })
})
