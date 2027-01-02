import Module from 'node:module'
import { expect } from 'chai'
import sinon from 'sinon'
import { act, screen } from '@testing-library/react'
import FileView from '@/features/file-view/components/file-view'
import { FileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { renderWithEditorContext } from '../../../helpers/render-with-context'
import { BinaryFile } from '@/features/file-view/types/binary-file'

const pdfFile: BinaryFile = {
  _id: 'file-pdf-1',
  id: 'file-pdf-1',
  name: 'paper.pdf',
  type: 'file',
  selected: true,
  hash: 'abc123',
  created: '2026-12-01T00:00:00.000Z',
}

function stubModuleLoad(match: string, handler: () => unknown) {
  const originalLoad = (Module as any)._load
  return sinon.stub(Module as any, '_load').callsFake(function (
    this: unknown,
    ...args: unknown[]
  ) {
    const [request, parent, isMain] = args
    if (typeof request === 'string' && request.includes(match)) {
      return handler()
    }
    return originalLoad.call(this, request, parent, isMain)
  })
}

function renderPdfView() {
  window.metaAttributesCache.set('ol-preventCompileOnLoad', true)
  return renderWithEditorContext(
    <FileTreePathContext.Provider
      value={
        {
          pathInFolder: () => 'paper.pdf',
          previewByPath: () => ({ url: '/project/p1/file/file-pdf-1' }),
        } as any
      }
    >
      <FileView file={pdfFile} />
    </FileTreePathContext.Provider>
  )
}

describe('<FileView /> for a PDF file', function () {
  afterEach(function () {
    sinon.restore()
  })

  it('clears the spinner and asks to refresh when the pdf-js chunk is missing', async function () {
    const clock = sinon.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout'],
    })
    stubModuleLoad('pdf-preview/util/pdf-js', () => {
      const err = new Error('Loading chunk pdf-js failed.')
      err.name = 'ChunkLoadError'
      throw err
    })

    try {
      renderPdfView()

      const flush = () => new Promise<void>(resolve => setImmediate(resolve))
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

      expect(screen.getByText('Please refresh the page to continue.')).to.exist
      expect(screen.getByRole('button', { name: 'Refresh' })).to.exist
      expect(screen.queryByTestId('loading-panel-file-view')).to.equal(null)
    } finally {
      clock.restore()
    }
  })

  it('clears the spinner and shows fallback text when loading the PDF fails', async function () {
    stubModuleLoad('pdf-preview/util/pdf-js', () => ({
      loadPdfDocumentFromUrl: () => ({
        promise: Promise.reject(new Error('network error')),
      }),
    }))

    renderPdfView()

    await screen.findByText('Sorry, no preview is available', { exact: false })
    expect(screen.queryByTestId('loading-panel-file-view')).to.equal(null)
  })
})
