import Module from 'node:module'
import { Suspense } from 'react'
import { expect } from 'chai'
import sinon from 'sinon'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ErrorBoundary } from 'react-error-boundary'
import { DetachCompileContext } from '@/shared/context/detach-compile-context'
import { FileTreeActionableContext } from '@/features/file-tree/contexts/file-tree-actionable'
import { FileTreeDataContext } from '@/shared/context/file-tree-data-context'
import { EditorPropertiesContext } from '@/features/ide-react/context/editor-properties-context'
import PdfPreviewErrorBoundaryFallback from '@/features/pdf-preview/components/pdf-preview-error-boundary-fallback'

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

function chunkLoadError(chunk: string) {
  const err = new Error(`Loading chunk ${chunk} failed.`)
  err.name = 'ChunkLoadError'
  return err
}

function stubModuleLoadError(match: string | RegExp, error: Error) {
  const originalLoad = (Module as any)._load
  return sinon.stub(Module as any, '_load').callsFake(function (
    this: unknown,
    ...args: unknown[]
  ) {
    const [request, parent, isMain] = args
    if (
      typeof request === 'string' &&
      (typeof match === 'string'
        ? request.includes(match)
        : match.test(request))
    ) {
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

function setMeta(name: string, content: unknown) {
  const cache = (window as any).metaAttributesCache as Map<string, unknown>
  const hadCached = cache.has(name)
  const previousCached = cache.get(name)
  cache.set(name, content)
  return () => {
    if (hadCached) {
      cache.set(name, previousCached)
    } else {
      cache.delete(name)
    }
  }
}

describe('lazy chunk error containment', function () {
  afterEach(function () {
    cleanup()
    sinon.restore()
  })

  for (const { path, chunk, exportName } of [
    {
      path: 'command-palette/components/command-palette',
      chunk: 'command-palette-root',
      exportName: 'default',
    },
    {
      path: 'review-panel/components/review-panel-root',
      chunk: 'review-panel-container',
      exportName: 'ReviewPanelRoot',
    },
  ]) {
    it(`shows the parent error when ${chunk} fails during evaluation`, async function () {
      sinon.stub(console, 'error')
      stubModuleLoadError(chunk, new Error('Module evaluation failed'))
      const fresh = loadFresh(`../../../frontend/js/features/${path}`)
      const Component = fresh.exports[exportName]
      try {
        render(
          <ErrorBoundary fallback={<div>Editor error</div>}>
            <Component />
          </ErrorBoundary>
        )
        expect(await screen.findByText('Editor error')).to.exist
      } finally {
        cleanup()
        fresh.restore()
      }
    })
  }

  it('keeps the IDE alive when the command-palette-root chunk fails', async function () {
    const clock = sinon.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout'],
    })
    const consoleError = sinon.stub(console, 'error')
    stubModuleLoadError(
      'command-palette-root',
      chunkLoadError('command-palette-root')
    )
    const fresh = loadFresh(
      '../../../frontend/js/features/command-palette/components/command-palette'
    )
    const CommandPalette = fresh.exports.default

    try {
      render(
        <ErrorBoundary
          fallback={<div data-testid="ide-crashed">IDE crashed</div>}
        >
          <CommandPalette />
          <div data-testid="editor-alive">Editor alive</div>
        </ErrorBoundary>
      )

      await exhaustChunkRetries(clock)
      expect(screen.queryByTestId('ide-crashed')).to.equal(null)
      expect(screen.getByTestId('editor-alive')).to.exist
      expect(screen.getByRole('button', { name: 'Refresh' })).to.exist
    } finally {
      cleanup()
      clock.restore()
      fresh.restore()
      consoleError.restore()
    }
  })

  it('keeps the source editor alive when the review-panel-container chunk fails', async function () {
    const clock = sinon.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout'],
    })
    const consoleError = sinon.stub(console, 'error')
    stubModuleLoadError(
      'review-panel-container',
      chunkLoadError('review-panel-container')
    )
    const fresh = loadFresh(
      '../../../frontend/js/features/review-panel/components/review-panel-root'
    )
    const { ReviewPanelRoot } = fresh.exports

    try {
      render(
        <ErrorBoundary
          fallback={<div data-testid="editor-crashed">Editor crashed</div>}
        >
          <ReviewPanelRoot />
          <div data-testid="editor-alive">Editor alive</div>
        </ErrorBoundary>
      )

      await exhaustChunkRetries(clock)
      expect(screen.queryByTestId('editor-crashed')).to.equal(null)
      expect(screen.getByTestId('editor-alive')).to.exist
      expect(screen.getByRole('button', { name: 'Refresh' })).to.exist
    } finally {
      cleanup()
      clock.restore()
      fresh.restore()
      consoleError.restore()
    }
  })

  it('shows the previous PDF preview error if evaluating the module fails', async function () {
    const consoleError = sinon.stub(console, 'error')
    stubModuleLoadError(
      /\/pdf-js-viewer$/,
      new TypeError("Cannot read properties of undefined (reading 'module')")
    )
    const fresh = loadFresh(
      '../../../frontend/js/features/pdf-preview/components/pdf-viewer'
    )
    const PdfViewer = fresh.exports.default

    try {
      render(
        <ErrorBoundary
          fallback={<PdfPreviewErrorBoundaryFallback type="preview" />}
        >
          <DetachCompileContext.Provider
            value={{ pdfUrl: '/output.pdf', pdfViewer: 'pdfjs' } as any}
          >
            <Suspense fallback={null}>
              <PdfViewer />
            </Suspense>
          </DetachCompileContext.Provider>
        </ErrorBoundary>
      )

      expect(
        await screen.findByText(
          'There was a problem displaying the compilation results for this project.'
        )
      ).to.exist
      expect(screen.getByRole('link', { name: 'troubleshooting guide' })).to
        .exist
    } finally {
      cleanup()
      fresh.restore()
      consoleError.restore()
    }
  })

  it('opens the review panel when the second import succeeds', async function () {
    const clock = sinon.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout'],
    })
    const originalLoad = (Module as any)._load
    let attempts = 0
    sinon.stub(Module as any, '_load').callsFake(function (
      this: unknown,
      ...args: unknown[]
    ) {
      const request = args[0] as string
      if (!request.endsWith('/review-panel-container')) {
        return originalLoad.apply(this, args)
      }
      attempts++
      if (attempts === 1) throw chunkLoadError('review-panel-container')
      return {
        default: () => <div>Review panel loaded</div>,
        __esModule: true,
      }
    })
    const fresh = loadFresh(
      '../../../frontend/js/features/review-panel/components/review-panel-root'
    )
    const { ReviewPanelRoot } = fresh.exports

    try {
      render(<ReviewPanelRoot />)
      await act(flush)
      expect(attempts).to.equal(1)
      await act(async () => {
        clock.tick(1000)
        await flush()
      })
      expect(attempts).to.equal(2)
      expect(screen.getByText('Review panel loaded')).to.exist
    } finally {
      cleanup()
      clock.restore()
      fresh.restore()
    }
  })

  it('keeps the source editor alive and asks to refresh when the bib-editor-panel chunk fails', async function () {
    const clock = sinon.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout'],
    })
    const consoleError = sinon.stub(console, 'error')
    const restoreMeta = setMeta('ol-ExposedSettings', { enableBibEditor: true })
    stubModuleLoadError('bib-editor-panel', chunkLoadError('bib-editor-panel'))
    const fresh = loadFresh(
      '../../../modules/bib-editor/frontend/js/bib-editor-visual-provider'
    )
    const BibEditorVisual = fresh.exports.getVisualEditorComponent('refs.bib')

    try {
      expect(BibEditorVisual).to.be.ok
      render(
        <ErrorBoundary
          fallback={<div data-testid="editor-crashed">Editor crashed</div>}
        >
          <Suspense fallback={null}>
            <BibEditorVisual />
          </Suspense>
          <div data-testid="editor-alive">Editor alive</div>
        </ErrorBoundary>
      )

      await exhaustChunkRetries(clock)
      expect(screen.queryByTestId('editor-crashed')).to.equal(null)
      expect(screen.getByTestId('editor-alive')).to.exist
      expect(screen.getByText('Please refresh the page to continue.')).to.exist
      expect(screen.getByRole('button', { name: 'Refresh' })).to.exist
    } finally {
      cleanup()
      clock.restore()
      fresh.restore()
      restoreMeta()
      consoleError.restore()
    }
  })

  it('keeps the IDE and symbol palette alive when the symbol-palette-draw chunk fails', async function () {
    const clock = sinon.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout'],
    })
    const consoleError = sinon.stub(console, 'error')
    const restoreMeta = setMeta('ol-ExposedSettings', {
      enableSymbolRecognition: true,
    })
    const originalOffscreenCanvas = (globalThis as any).OffscreenCanvas
    ;(globalThis as any).OffscreenCanvas = class {
      getContext() {
        return {}
      }
    }
    stubModuleLoadError(
      /symbol-palette-draw$/,
      chunkLoadError('symbol-palette-draw')
    )
    const fresh = loadFresh(
      '../../../modules/symbol-palette/frontend/components/symbol-palette-content'
    )
    const SymbolPaletteContent = fresh.exports.default

    try {
      render(
        <ErrorBoundary
          fallback={<div data-testid="ide-crashed">IDE crashed</div>}
        >
          <EditorPropertiesContext.Provider
            value={{ toggleSymbolPalette: () => {} } as any}
          >
            <SymbolPaletteContent handleSelect={() => {}} />
          </EditorPropertiesContext.Provider>
          <div data-testid="editor-alive">Editor alive</div>
        </ErrorBoundary>
      )

      const drawToggle = screen.getByRole('button', {
        name: /draw/i,
      })
      fireEvent.click(drawToggle)

      await exhaustChunkRetries(clock)
      expect(screen.queryByTestId('ide-crashed')).to.equal(null)
      expect(screen.getByTestId('editor-alive')).to.exist
      expect(screen.getByText('Please refresh the page to continue.')).to.exist
      expect(screen.getByRole('button', { name: 'Refresh' })).to.exist
    } finally {
      cleanup()
      clock.restore()
      fresh.restore()
      if (originalOffscreenCanvas === undefined) {
        delete (globalThis as any).OffscreenCanvas
      } else {
        ;(globalThis as any).OffscreenCanvas = originalOffscreenCanvas
      }
      restoreMeta()
      consoleError.restore()
    }
  })

  it('keeps the file tree and create-file modal alive when the file-tree-upload-doc chunk fails', async function () {
    const clock = sinon.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout'],
    })
    const consoleError = sinon.stub(console, 'error')
    const restoreMeta = setMeta('ol-ExposedSettings', {})
    stubModuleLoadError(
      'file-tree-upload-doc',
      chunkLoadError('file-tree-upload-doc')
    )
    const fresh = loadFresh(
      '../../../frontend/js/features/file-tree/components/file-tree-create/file-tree-modal-create-file-body'
    )
    const FileTreeModalCreateFileBody = fresh.exports.default

    try {
      render(
        <ErrorBoundary
          fallback={
            <div data-testid="file-tree-crashed">File tree crashed</div>
          }
        >
          <FileTreeActionableContext.Provider
            value={
              {
                newFileCreateMode: 'upload',
                setNewFileCreateMode: () => {},
              } as any
            }
          >
            <FileTreeDataContext.Provider value={{ fileCount: 1 } as any}>
              <FileTreeModalCreateFileBody />
            </FileTreeDataContext.Provider>
          </FileTreeActionableContext.Provider>
          <div data-testid="file-tree-alive">File tree alive</div>
        </ErrorBoundary>
      )

      await exhaustChunkRetries(clock)
      expect(screen.queryByTestId('file-tree-crashed')).to.equal(null)
      expect(screen.getByTestId('file-tree-alive')).to.exist
      expect(screen.getByText('Please refresh the page to continue.')).to.exist
      expect(screen.getByRole('button', { name: 'Refresh' })).to.exist
    } finally {
      cleanup()
      clock.restore()
      fresh.restore()
      restoreMeta()
      consoleError.restore()
    }
  })

  it('keeps the PDF error message and asks to refresh when the chunk fails', async function () {
    const clock = sinon.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout'],
    })
    const consoleError = sinon.stub(console, 'error')
    stubModuleLoadError('pdf-js-viewer', chunkLoadError('pdf-js-viewer'))
    const fresh = loadFresh(
      '../../../frontend/js/features/pdf-preview/components/pdf-viewer'
    )
    const PdfViewer = fresh.exports.default

    try {
      render(
        <ErrorBoundary
          fallback={<PdfPreviewErrorBoundaryFallback type="preview" />}
        >
          <DetachCompileContext.Provider
            value={
              {
                pdfUrl: '/project/p1/output/output.pdf',
                pdfFile: undefined,
                pdfViewer: 'pdfjs',
              } as any
            }
          >
            <Suspense fallback={null}>
              <PdfViewer />
            </Suspense>
          </DetachCompileContext.Provider>
        </ErrorBoundary>
      )

      await exhaustChunkRetries(clock)
      expect(
        screen.getByText(
          'There was a problem displaying the compilation results for this project.'
        )
      ).to.exist
      expect(screen.getByText('Please refresh the page to continue.')).to.exist
      expect(screen.getByRole('button', { name: 'Refresh' })).to.exist
    } finally {
      cleanup()
      clock.restore()
      fresh.restore()
      consoleError.restore()
    }
  })
})
