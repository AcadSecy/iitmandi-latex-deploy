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

const flush = () => new Promise<void>(resolve => setImmediate(resolve))

async function exhaustChunkRetries(clock: sinon.SinonFakeTimers) {
  for (const ms of [1000, 2000, 4000, 8000, 8000, 8000]) {
    await act(async () => {
      await flush()
      clock.tick(ms)
      await flush()
    })
  }
  for (let i = 0; i < 5; i++) {
    await act(async () => {
      await flush()
    })
  }
}

describe('<HistoryContainer />', function () {
  afterEach(function () {
    cleanup()
    sinon.restore()
  })

  it('keeps the editor alive and asks to refresh when the history chunk is missing', async function () {
    const clock = sinon.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout'],
    })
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

      await exhaustChunkRetries(clock)
      expect(screen.getByText('Please refresh the page to continue.')).to.exist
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
      clock.restore()
      fresh.restore()
      consoleError.restore()
    }
  })
})
