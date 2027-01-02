import Module from 'node:module'
import { Suspense } from 'react'
import { act, cleanup, render, screen } from '@testing-library/react'
import { expect } from 'chai'
import sinon from 'sinon'
import { DetachCompileContext } from '@/shared/context/detach-compile-context'

const flush = () => new Promise<void>(resolve => setImmediate(resolve))

async function tick(clock: sinon.SinonFakeTimers, ms: number) {
  await act(async () => {
    await flush()
    clock.tick(ms)
    await flush()
  })
}

describe('PdfViewer CSS chunk retry', function () {
  afterEach(function () {
    cleanup()
    sinon.restore()
  })

  it('retries loading PdfJsViewer after CSS_CHUNK_LOAD_FAILED errors and keeps showing the fallback while waiting', async function () {
    const clock = sinon.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout'],
    })
    const pdfViewerPath =
      require.resolve('@/features/pdf-preview/components/pdf-viewer')
    delete require.cache[pdfViewerPath]

    const origRequire = Module.prototype.require
    let attempts = 0
    sinon.stub(Module.prototype, 'require').callsFake(function (
      this: NodeModule,
      id: string
    ) {
      if (id === './pdf-js-viewer') {
        attempts++
        if (attempts <= 2) {
          const err = new Error('Loading CSS chunk 2754 failed.') as Error & {
            code: string
          }
          err.code = 'CSS_CHUNK_LOAD_FAILED'
          throw err
        }
        return {
          __esModule: true,
          default: () => <div data-testid="pdf-js-loaded">PDF loaded</div>,
        }
      }
      return origRequire.call(this, id)
    })

    try {
      const PdfViewer = require(pdfViewerPath).default
      render(
        <DetachCompileContext.Provider
          value={
            {
              pdfUrl: '/project/p1/output/output.pdf',
              pdfFile: undefined,
              pdfViewer: 'pdfjs',
            } as any
          }
        >
          <Suspense fallback={<div data-testid="pdf-loading">Loading</div>}>
            <PdfViewer />
          </Suspense>
        </DetachCompileContext.Provider>
      )

      for (let i = 0; i < 5 && attempts === 0; i++) {
        await act(async () => {
          await flush()
        })
      }
      expect(attempts).to.equal(1)
      expect(screen.getByTestId('pdf-loading')).to.exist

      await tick(clock, 1000)
      expect(attempts).to.equal(2)
      expect(screen.getByTestId('pdf-loading')).to.exist

      await tick(clock, 2000)
      for (let i = 0; i < 5 && !screen.queryByTestId('pdf-js-loaded'); i++) {
        await act(async () => {
          await flush()
        })
      }

      expect(attempts).to.equal(3)
      expect(screen.getByTestId('pdf-js-loaded')).to.exist
    } finally {
      cleanup()
      clock.restore()
      delete require.cache[pdfViewerPath]
    }
  })
})
