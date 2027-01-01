import { captureException } from '@/infrastructure/error-reporter'
import { generatePdfCachingTransportFactory } from './pdf-caching-transport'
import { PDFJS, loadPdfDocumentFromUrl, imageResourcesPath } from './pdf-js'
import { renderPdfPageToPng } from './pdf-page-image'
import {
  PDFViewer,
  EventBus,
  PDFLinkService,
  LinkTarget,
  SpreadMode,
  type PDFFindController,
} from 'pdfjs-dist/web/pdf_viewer.mjs'
import 'pdfjs-dist/web/pdf_viewer.css'
import browser from '@/features/source-editor/extensions/browser'
import { PDFFile } from '@ol-types/compile'
import { isToolOn } from '../../../../../modules/editor-toolbox/frontend/js/tool-switch'
import PdfSearch from './pdf-search'
import type { PDFDocumentProxy } from 'pdfjs-dist/types/src/display/api'
import { debugConsole } from '@/utils/debugging'

const DEFAULT_RANGE_CHUNK_SIZE = 128 * 1024 // 128K chunks

// Without this the worker keeps every PDF of the session in memory, one more
// after each compile
function discard(doc: PDFDocumentProxy | null) {
  doc?.destroy().catch(debugConsole.error)
}

function cancelLoading(task: ReturnType<typeof loadPdfDocumentFromUrl> | null) {
  task?.destroy?.().catch(debugConsole.error)
}

export default class PDFJSWrapper {
  public readonly viewer: PDFViewer
  public readonly eventBus: EventBus
  /** Finds words in the PDF; null when the tool is switched off */
  public readonly search: PdfSearch | null
  private readonly linkService: PDFLinkService
  private readonly pdfCachingTransportFactory: any
  private url?: string
  private loadingTask: ReturnType<typeof loadPdfDocumentFromUrl> | null = null
  private currentDoc: PDFDocumentProxy | null = null
  private destroyed = false

  // eslint-disable-next-line no-useless-constructor
  constructor(public container: HTMLDivElement) {
    // create the event bus
    this.eventBus = new EventBus()

    // create the link service
    this.linkService = new PDFLinkService({
      eventBus: this.eventBus,
      externalLinkTarget: LinkTarget.BLANK,
      externalLinkRel: 'noopener',
    })

    this.search = isToolOn('pdf-search') ? new PdfSearch(this.eventBus) : null

    // create the viewer
    this.viewer = new PDFViewer({
      container: this.container,
      eventBus: this.eventBus,
      imageResourcesPath,
      linkService: this.linkService,
      findController: (this.search ?? undefined) as
        | PDFFindController
        | undefined,
      maxCanvasPixels: browser.safari ? 4096 * 4096 : 8192 * 8192, // default is 4096 * 4096, increased for better resolution at high zoom levels (but not in Safari, which struggles with large canvases)
      annotationMode: PDFJS.AnnotationMode.ENABLE, // enable annotations but not forms
      annotationEditorMode: PDFJS.AnnotationEditorType.DISABLE, // disable annotation editing
    })

    this.linkService.setViewer(this.viewer)
    this.search?.setViewer(this.viewer)

    // PDF.js makes each page a named region. In a long document that is a list
    // of hundreds of landmarks, so keep the name but not the landmark.
    this.eventBus.on('pagesinit', () => {
      for (const page of this.container.querySelectorAll('.page')) {
        page.setAttribute('role', 'group')
      }
    })

    this.pdfCachingTransportFactory = generatePdfCachingTransportFactory()
  }

  // load a document from a URL
  async loadDocument({
    url,
    pdfFile,
    abortController,
    handleFetchError,
  }: {
    url: string
    pdfFile: PDFFile
    abortController: AbortController
    handleFetchError: (error: any) => void
  }) {
    this.url = url
    const previousTask = this.loadingTask
    this.loadingTask = null
    cancelLoading(previousTask)

    const rangeTransport = this.pdfCachingTransportFactory({
      url,
      pdfFile,
      abortController,
      handleFetchError,
    })
    let rangeChunkSize = DEFAULT_RANGE_CHUNK_SIZE
    if (rangeTransport && pdfFile.size < 2 * DEFAULT_RANGE_CHUNK_SIZE) {
      // pdf.js disables the "bulk" download optimization when providing a
      //  custom range transport. Restore it by bumping the chunk size.
      rangeChunkSize = pdfFile.size
    }

    const loadingTask = loadPdfDocumentFromUrl(url, {
      rangeChunkSize,
      range: rangeTransport,
    })
    this.loadingTask = loadingTask

    try {
      const doc = await loadingTask.promise
      if (this.loadingTask === loadingTask) {
        this.loadingTask = null
      }

      // check that this is still the current URL
      if (this.destroyed || url !== this.url) {
        discard(doc)
        return
      }

      const setDocument = () => {
        // a view transition calls this a moment later
        if (this.destroyed || url !== this.url) {
          discard(doc)
          return
        }
        // Hold the .pdfViewer element's height steady across the synchronous page-clear
        // that setDocument() triggers, so the viewer doesn't visually collapse while the
        // new pages are being initialised. The min-height is released on pagesinit.
        const viewerEl = this.container.querySelector(
          '.pdfViewer'
        ) as HTMLElement
        const currentHeight = viewerEl.getBoundingClientRect().height
        if (currentHeight > 0) {
          viewerEl.style.minHeight = `${currentHeight}px`
          const clearMinHeight = () => {
            viewerEl.style.minHeight = ''
            this.eventBus.off('pagesinit', clearMinHeight)
          }
          this.eventBus.on('pagesinit', clearMinHeight)
        }
        const previousDoc = this.currentDoc
        this.currentDoc = doc
        this.viewer.setDocument(doc)
        this.linkService.setDocument(doc)
        discard(previousDoc)
      }

      const container = this.container as typeof this.container & {
        // supported since Chrome 147
        startViewTransition?: (cb: () => void | Promise<void>) => {
          ready: Promise<void>
        }
      }

      if (
        typeof container.startViewTransition === 'function' &&
        document.visibilityState !== 'hidden'
      ) {
        const transition = container.startViewTransition(setDocument)

        transition.ready.catch(err => {
          const ignored = [
            'InvalidStateError', // the document was hidden, or the viewport was resized
            'AbortError', // another transition started
            'TimeoutError', // setDocument blocked for too long
          ]

          if (!ignored.includes(err?.name)) {
            captureException(err, {
              tags: { handler: 'pdf-preview' },
            })
          }
        })
      } else {
        setDocument()
      }

      return doc
    } catch (error: any) {
      if (this.loadingTask === loadingTask) {
        this.loadingTask = null
      }
      if (this.destroyed || url !== this.url) {
        return
      }
      if (
        !error ||
        !(error instanceof PDFJS.ResponseException && error.missing === true)
      ) {
        captureException(error, {
          tags: { handler: 'pdf-preview' },
        })
      }

      throw error
    }
  }

  destroy() {
    this.destroyed = true
    const pendingTask = this.loadingTask
    this.loadingTask = null
    cancelLoading(pendingTask)
    this.viewer.setDocument(null as unknown as PDFDocumentProxy)
    this.linkService.setDocument(null)
    discard(this.currentDoc)
    this.currentDoc = null
  }

  async fetchAllData() {
    await this.viewer.pdfDocument?.getData()
  }

  // draw the current page as a PNG image at the given resolution
  async currentPageAsPng(dpi: number) {
    const pdfDocument = this.viewer.pdfDocument
    if (!pdfDocument) {
      return null
    }

    const pageNumber = this.viewer.currentPageNumber
    const blob = await renderPdfPageToPng(pdfDocument, pageNumber, dpi)

    return { blob, pageNumber }
  }

  // show facing pages side by side, as in a printed book (page 1 alone, then
  // pages 2 and 3, 4 and 5, ...), or one page after another
  setTwoPageSpreads(twoPages: boolean) {
    this.viewer.spreadMode = twoPages ? SpreadMode.EVEN : SpreadMode.NONE
  }

  // read the outline (bookmarks) of the current document: null if it has none
  async getOutline() {
    return (await this.viewer.pdfDocument?.getOutline()) ?? null
  }

  // scroll to a destination from the outline, as a link in the PDF would
  async goToDestination(dest: string | any[]) {
    await this.linkService.goToDestination(dest)
  }

  // update the current scale value if the container size changes
  updateOnResize() {
    if (!this.isVisible()) {
      return
    }

    // Use requestAnimationFrame to prevent errors like "ResizeObserver loop
    // completed with undelivered notifications" that can occur if updating the
    // viewer causes another repaint. The cost of this is that the viewer update
    // lags one frame behind, but it's unlikely to matter.
    // Further reading: https://github.com/WICG/resize-observer/issues/38
    window.requestAnimationFrame(() => {
      const currentScaleValue = this.viewer.currentScaleValue

      if (
        currentScaleValue === 'auto' ||
        currentScaleValue === 'page-fit' ||
        currentScaleValue === 'page-height' ||
        currentScaleValue === 'page-width'
      ) {
        this.viewer.currentScaleValue = currentScaleValue
      }

      this.viewer.update()
    })
  }

  // get the page and offset of a click event
  clickPosition(event: MouseEvent, canvas: HTMLCanvasElement, page: number) {
    if (!canvas) {
      return
    }

    const { viewport } = this.viewer.getPageView(page)

    const pageRect = canvas.getBoundingClientRect()

    const dx = event.clientX - pageRect.left
    const dy = event.clientY - pageRect.top

    const [left, top] = viewport.convertToPdfPoint(dx, dy)

    return {
      page,
      offset: {
        left,
        top: viewport.viewBox[3] - top,
      },
    }
  }

  // get the current page, offset and page size
  get currentPosition() {
    const containerRect = this.container.getBoundingClientRect()

    let pageIndex = this.viewer.currentPageNumber - 1
    for (let i = pageIndex; i >= 0; i--) {
      const pageView = this.viewer.getPageView(i)
      if (!pageView?.div) continue
      const pageRect = pageView.div.getBoundingClientRect()
      if (pageRect.bottom < containerRect.top) {
        pageIndex = i + 1
        break
      }
      pageIndex = i
    }

    const pageView = this.viewer.getPageView(pageIndex)
    const pageRect = pageView.div.getBoundingClientRect()

    const dy = containerRect.top - pageRect.top
    const dx = containerRect.left - pageRect.left
    const [left, top] = pageView.viewport.convertToPdfPoint(dx, dy)
    const [, , width, height] = pageView.viewport.viewBox

    return {
      page: pageIndex,
      offset: { top, left },
      pageSize: { height, width },
    }
  }

  scrollToPosition(position: Record<string, any>, scale = null) {
    const destArray = [
      null,
      {
        name: 'XYZ', // 'XYZ' = scroll to the given coordinates
      },
      position.offset.left,
      position.offset.top,
      scale,
    ]

    this.viewer.scrollPageIntoView({
      pageNumber: position.page + 1,
      destArray,
    })

    // scrollPageIntoView aligns PDF content to the container top, ignoring the page margin.
    // For a top-of-document position this leaves scrollTop = marginTop (margin hidden).
    // Snap back to 0 so the margin is visible, but only when we are in that margin band —
    // for any real mid-document scrollTop this condition is false and we leave it untouched.
    const pageIndex = this.viewer.currentPageNumber - 1
    const pageView = this.viewer.getPageView(pageIndex)
    if (pageView) {
      const marginTop = parseFloat(getComputedStyle(pageView.div).marginTop)
      if (this.viewer.container.scrollTop <= marginTop) {
        this.viewer.container.scrollTop = 0
      }
    }
  }

  isVisible() {
    return this.viewer.container.offsetParent !== null
  }
}
