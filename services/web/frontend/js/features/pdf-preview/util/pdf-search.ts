import {
  EventBus,
  FindState,
  PDFFindController,
  type PDFViewer,
} from 'pdfjs-dist/web/pdf_viewer.mjs'
import type { PDFDocumentProxy } from 'pdfjs-dist/types/src/display/api'
import { findIndicText, hasIndicText } from './pdf-search-text'

export type PdfSearchOptions = {
  query: string
  matchCase: boolean
  wholeWords: boolean
}

export type PdfSearchResult = {
  state: 'idle' | 'searching' | 'found' | 'none'
  /** The number of the marked match, from 1, or 0 */
  current: number
  total: number
  /** The page of the marked match, or null */
  page: number | null
}

export const NO_RESULT: PdfSearchResult = {
  state: 'idle',
  current: 0,
  total: 0,
  page: null,
}

const MARGIN = 16

// PDF.js ignores all accents. In Hindi and other Indian scripts the vowel signs
// are such accents, and a word without them is another word.
class FindController extends PDFFindController {
  match(query: string | string[], pageContent: string, pageIndex: number) {
    if (typeof query === 'string' && hasIndicText(query)) {
      const state = this.state as unknown as {
        caseSensitive: boolean
        entireWord: boolean
      } | null
      return findIndicText(query, pageContent, {
        matchCase: Boolean(state?.caseSensitive),
        wholeWords: Boolean(state?.entireWord),
      })
    }
    return super.match(query, pageContent, pageIndex)
  }
}

/**
 * Searches the PDF on show. PDF.js is given this object as its find controller;
 * the real one is made at the first search and a new one for every PDF, because
 * one that is used again counts the pages of the old PDF with the new ones.
 */
export default class PdfSearch {
  /** Set by PDF.js */
  onIsPageVisible: ((pageNumber: number) => boolean) | null = null

  options: PdfSearchOptions = { query: '', matchCase: false, wholeWords: false }
  result = NO_RESULT

  private viewer: PDFViewer | null = null
  private pdfDocument: PDFDocumentProxy | null = null
  private controller: FindController | null = null
  private bus: EventBus | null = null
  private forget = () => {}
  private wakeReading: (() => void)[] = []
  private active = false
  // the matches are marked, but the PDF stays where it is
  private still = false
  private listeners = new Set<(result: PdfSearchResult) => void>()

  // eslint-disable-next-line no-useless-constructor
  constructor(private readonly viewerBus: EventBus) {}

  setViewer(viewer: PDFViewer) {
    this.viewer = viewer
  }

  get container() {
    return this.viewer?.container ?? null
  }

  onResult(listener: (result: PdfSearchResult) => void) {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** Marks all matches and goes to the first one from the current page on */
  search(options: PdfSearchOptions, { still = false } = {}) {
    this.options = options
    this.still = still
    if (!options.query.trim()) {
      this.stop()
      return
    }
    this.active = true
    this.wake()
    this.publish({ ...this.result, state: 'searching' })
    if (this.pdfDocument) {
      this.controller ??= this.createController(this.pdfDocument)
      this.find('')
    }
  }

  /** Goes to the next or the previous match */
  step(previous = false) {
    const { controller } = this
    // while pages before the next match are still being read, wait for them
    if (!this.active || !controller || controller._resumePageIdx !== null) {
      return
    }
    const wasStill = this.still
    this.still = false
    const { pageIdx } = controller.selected!
    if (
      wasStill &&
      pageIdx !== -1 &&
      this.onIsPageVisible?.(pageIdx + 1) &&
      !this.isMatchInView()
    ) {
      // the marked match has not been seen yet: go there first
      controller._scrollMatches = true
      this.redraw(pageIdx)
      return
    }
    this.find('again', previous)
  }

  /** Takes the marks away. The text that was read is kept for the next search. */
  stop() {
    this.active = false
    this.still = true
    // cancels a pending search timer so closing the bar stops work promptly
    this.bus?.dispatch('findbarclose', { source: this })
    this.publish(NO_RESULT)
    this.container?.style.removeProperty('padding-top')
    if (this.controller) {
      this.redraw(-1)
    }
  }

  // What PDF.js asks of its find controller

  setDocument(pdfDocument: PDFDocumentProxy | null) {
    this.forget()
    this.controller = null
    this.bus = null
    this.pdfDocument = pdfDocument
    if (this.active) {
      this.result = NO_RESULT
      // a new PDF: mark the matches again, without leaving the place
      this.search(this.options, { still: true })
    }
  }

  get highlightMatches() {
    return this.active && Boolean(this.controller?.highlightMatches)
  }

  get pageMatches() {
    return this.controller?.pageMatches ?? []
  }

  get pageMatchesLength() {
    return this.controller?.pageMatchesLength ?? []
  }

  get selected() {
    return this.controller?.selected ?? { pageIdx: -1, matchIdx: -1 }
  }

  get state() {
    return this.controller?.state ?? null
  }

  scrollMatchIntoView({
    element = null,
    pageIndex = -1,
    matchIndex = -1,
  }: {
    element?: HTMLElement | null
    pageIndex?: number
    matchIndex?: number
  }) {
    const { controller, selected } = this
    if (
      !controller?._scrollMatches ||
      !element ||
      pageIndex !== selected.pageIdx ||
      matchIndex !== selected.matchIdx
    ) {
      return
    }
    controller._scrollMatches = false
    if (!this.active || this.still || !this.viewer) {
      return
    }
    const match = element.querySelector('.highlight.selected') ?? element
    scrollToMatch(this.viewer.container, match)
  }

  private createController(pdfDocument: PDFDocumentProxy) {
    let current = true
    this.forget = () => {
      current = false
      this.wakeReading.length = 0
    }
    const waitWhileStopped = () =>
      !current || this.active
        ? Promise.resolve()
        : new Promise<void>(resolve => {
            this.wakeReading.push(resolve)
          })
    // A PDF that is no longer on show gives no more answers, so that the old
    // search ends without errors
    const whileCurrent = <T>(promise: Promise<T>) =>
      new Promise<T>((resolve, reject) => {
        promise.then(
          value => current && resolve(value),
          error => current && reject(error)
        )
      })

    const { viewer } = this
    const goToPage = (pageNumber: number) => {
      if (
        viewer &&
        this.active &&
        !this.still &&
        !this.onIsPageVisible?.(pageNumber)
      ) {
        viewer.currentPageNumber = pageNumber
      }
    }
    const linkService = {
      get pagesCount() {
        return pdfDocument.numPages
      },
      get page() {
        return Math.max(
          1,
          Math.min(viewer?.currentPageNumber ?? 1, pdfDocument.numPages)
        )
      },
      set page(pageNumber: number) {
        goToPage(pageNumber)
      },
    }

    const bus = new EventBus()
    const controller = new FindController({
      eventBus: bus,
      linkService: linkService as any,
    })
    controller.onIsPageVisible = (pageNumber: number) =>
      this.onIsPageVisible?.(pageNumber) ?? true

    let pendingCloses = 0
    bus.on('findbarclose', () => {
      // PDF.js reports the old match in a microtask, even if the bar reopened.
      pendingCloses++
      queueMicrotask(() => {
        pendingCloses--
      })
    })
    bus.on('updatetextlayermatches', ({ pageIndex }: { pageIndex: number }) => {
      if (current && this.active && pendingCloses === 0) {
        this.redraw(pageIndex)
      }
    })
    const handleResult = (event: {
      state?: number
      matchesCount: { current: number; total: number }
    }) => {
      if (!current || !this.active || pendingCloses > 0) {
        return
      }
      const { pageIdx } = controller.selected!
      this.publish({
        state:
          event.state === undefined
            ? this.result.state
            : event.state === FindState.PENDING
              ? 'searching'
              : event.state === FindState.NOT_FOUND
                ? 'none'
                : 'found',
        ...event.matchesCount,
        page: pageIdx === -1 ? null : pageIdx + 1,
      })
    }
    bus.on('updatefindcontrolstate', handleResult)
    bus.on('updatefindmatchescount', handleResult)

    controller.setDocument({
      getPage: async (pageNumber: number) => {
        await waitWhileStopped()
        if (!current) return new Promise<never>(() => {})
        const page = await whileCurrent(pdfDocument.getPage(pageNumber))
        return {
          getTextContent: async (options: object) => {
            await waitWhileStopped()
            if (!current) return new Promise<never>(() => {})
            return whileCurrent(page.getTextContent(options))
          },
        }
      },
    } as unknown as PDFDocumentProxy)

    this.bus = bus
    return controller
  }

  private wake() {
    const waiters = this.wakeReading.splice(0)
    for (const resolve of waiters) {
      resolve()
    }
  }

  private find(type: '' | 'again', previous = false) {
    const { query, matchCase, wholeWords } = this.options
    this.bus?.dispatch('find', {
      source: this,
      type,
      query,
      caseSensitive: matchCase,
      entireWord: wholeWords,
      highlightAll: true,
      findPrevious: previous,
      matchDiacritics: false,
    })
  }

  private redraw(pageIndex: number) {
    this.viewerBus.dispatch('updatetextlayermatches', {
      source: this,
      pageIndex,
    })
  }

  private publish(result: PdfSearchResult) {
    this.result = result
    for (const listener of this.listeners) {
      listener(result)
    }
  }

  private isMatchInView() {
    const container = this.viewer?.container
    const match = container?.querySelector('.textLayer .highlight.selected')
    return Boolean(container && match && isInView(container, match))
  }
}

/** The part of the PDF that the search bar does not cover starts here */
function freeTop(container: HTMLElement) {
  const bar = container.parentElement?.querySelector('.pdf-search-bar')
  return (bar ?? container).getBoundingClientRect()[bar ? 'bottom' : 'top']
}

export function isInView(container: HTMLElement, element: Element) {
  const outer = container.getBoundingClientRect()
  const inner = element.getBoundingClientRect()
  return (
    inner.top >= freeTop(container) + MARGIN / 2 &&
    inner.bottom <= outer.bottom - MARGIN &&
    inner.left >= outer.left &&
    inner.right <= outer.right
  )
}

/** Moves the PDF only as far as needed to read the match and what is around it */
export function scrollToMatch(container: HTMLElement, element: Element) {
  if (isInView(container, element)) {
    return
  }
  const outer = container.getBoundingClientRect()
  const inner = element.getBoundingClientRect()
  if (
    inner.top < freeTop(container) + MARGIN / 2 ||
    inner.bottom > outer.bottom - MARGIN
  ) {
    container.scrollTop += inner.top - outer.top - outer.height / 3
    // at the very top of the PDF there is nothing to scroll: make room instead
    const covered =
      freeTop(container) + MARGIN / 2 - element.getBoundingClientRect().top
    if (covered > 0) {
      container.style.paddingTop = `${Math.ceil(covered)}px`
    }
  }
  if (inner.left < outer.left || inner.right > outer.right) {
    container.scrollLeft += inner.left - outer.left - outer.width / 3
  }
}
