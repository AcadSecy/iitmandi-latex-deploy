import { expect } from 'chai'
import sinon from 'sinon'
import {
  OPEN_PRESENTER_VIEW_EVENT,
  formatElapsedTime,
  nextSlideNumber,
  openPresenterWindow,
  presenterActionForKey,
  renderSlideImage,
  requestPresenterView,
} from '@/features/pdf-preview/util/presenter-view'
import {
  MAX_PAGE_IMAGE_PIXELS,
  MAX_PAGE_IMAGE_SIDE,
} from '@/features/pdf-preview/util/pdf-page-image'
import type { PDFDocumentProxy } from 'pdfjs-dist/types/src/display/api'

type Modifiers = {
  shiftKey?: boolean
  altKey?: boolean
  ctrlKey?: boolean
  metaKey?: boolean
}

const keyPress = (key: string, modifiers: Modifiers = {}) => ({
  key,
  shiftKey: false,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  ...modifiers,
})

describe('presenter view helpers', function () {
  describe('formatElapsedTime', function () {
    it('shows minutes and seconds', function () {
      expect(formatElapsedTime(0)).to.equal('00:00')
      expect(formatElapsedTime(999)).to.equal('00:00')
      expect(formatElapsedTime(2000)).to.equal('00:02')
      expect(formatElapsedTime(61500)).to.equal('01:01')
      expect(formatElapsedTime(59 * 60 * 1000 + 59 * 1000)).to.equal('59:59')
    })

    it('adds hours after an hour', function () {
      expect(formatElapsedTime(60 * 60 * 1000)).to.equal('1:00:00')
      expect(formatElapsedTime(2 * 60 * 60 * 1000 + 62 * 1000)).to.equal(
        '2:01:02'
      )
    })

    it('never shows a negative time', function () {
      expect(formatElapsedTime(-5000)).to.equal('00:00')
    })
  })

  describe('presenterActionForKey', function () {
    it('moves forward with the keys of presentation mode', function () {
      for (const name of ['ArrowRight', 'ArrowDown', 'PageDown', ' ']) {
        expect(presenterActionForKey(keyPress(name))).to.equal('next')
      }
    })

    it('moves back with the keys of presentation mode', function () {
      for (const name of ['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace']) {
        expect(presenterActionForKey(keyPress(name))).to.equal('previous')
      }
      expect(presenterActionForKey(keyPress(' ', { shiftKey: true }))).to.equal(
        'previous'
      )
    })

    it('toggles the blank screen with B or a full stop', function () {
      expect(presenterActionForKey(keyPress('b'))).to.equal('toggle-blank')
      expect(presenterActionForKey(keyPress('B', { shiftKey: true }))).to.equal(
        'toggle-blank'
      )
      expect(presenterActionForKey(keyPress('.'))).to.equal('toggle-blank')
    })

    it('opens the presenter view with P', function () {
      expect(presenterActionForKey(keyPress('p'))).to.equal('open')
      expect(presenterActionForKey(keyPress('P', { shiftKey: true }))).to.equal(
        'open'
      )
    })

    it('ignores other keys and browser shortcuts', function () {
      expect(presenterActionForKey(keyPress('x'))).to.equal(null)
      expect(presenterActionForKey(keyPress('Escape'))).to.equal(null)
      expect(presenterActionForKey(keyPress('b', { ctrlKey: true }))).to.equal(
        null
      )
      expect(presenterActionForKey(keyPress('p', { metaKey: true }))).to.equal(
        null
      )
      expect(
        presenterActionForKey(keyPress('ArrowLeft', { altKey: true }))
      ).to.equal(null)
    })
  })

  describe('nextSlideNumber', function () {
    it('is the following page', function () {
      expect(nextSlideNumber(1, 5)).to.equal(2)
      expect(nextSlideNumber(4, 5)).to.equal(5)
    })

    it('is null at the last page or before the PDF has loaded', function () {
      expect(nextSlideNumber(5, 5)).to.equal(null)
      expect(nextSlideNumber(null, 5)).to.equal(null)
      expect(nextSlideNumber(1, null)).to.equal(null)
    })
  })

  describe('openPresenterWindow', function () {
    afterEach(function () {
      sinon.restore()
      document.head
        .querySelectorAll('[data-presenter-view-test]')
        .forEach(element => element.remove())
    })

    it('returns null when the browser blocks the window', function () {
      sinon.stub(window, 'open').returns(null)
      expect(openPresenterWindow('Presenter view')).to.equal(null)
    })

    it('prepares the new window for a portal, with the page styles', function () {
      const style = document.createElement('style')
      style.dataset.presenterViewTest = 'true'
      style.textContent = '.presenter-view-test { color: red; }'
      document.head.append(style)

      const popupDocument = document.implementation.createHTMLDocument('')
      const popup = { document: popupDocument } as unknown as Window
      const open = sinon.stub(window, 'open').returns(popup)

      const opened = openPresenterWindow('Presenter view')

      expect(open).to.have.been.calledOnce
      expect(open).to.have.been.calledWith('', '_blank')
      expect(opened?.popup).to.equal(popup)
      expect(popupDocument.title).to.equal('Presenter view')
      expect(popupDocument.head.textContent).to.contain('.presenter-view-test')
      expect(opened?.container.ownerDocument).to.equal(popupDocument)
      expect(opened?.container.parentElement).to.equal(popupDocument.body)
    })
  })

  describe('requestPresenterView', function () {
    it('asks the PDF viewer to open the presenter view', function () {
      const listener = sinon.stub()
      window.addEventListener(OPEN_PRESENTER_VIEW_EVENT, listener)
      requestPresenterView()
      window.removeEventListener(OPEN_PRESENTER_VIEW_EVENT, listener)
      expect(listener).to.have.been.calledOnce
    })
  })

  describe('renderSlideImage', function () {
    afterEach(function () {
      sinon.restore()
    })

    function stubCanvas() {
      const created: HTMLCanvasElement[] = []
      const origCreateElement = document.createElement.bind(document)
      sinon.stub(document, 'createElement').callsFake((tag: string) => {
        const el = origCreateElement(tag)
        if (tag === 'canvas') {
          const canvas = el as HTMLCanvasElement
          sinon
            .stub(canvas, 'getContext')
            .returns({} as unknown as CanvasRenderingContext2D)
          sinon.stub(canvas, 'toDataURL').returns('data:image/png;base64,fake')
          created.push(canvas)
        }
        return el
      })
      return created
    }

    it('cleans up the page and clamps tall canvases', async function () {
      const created = stubCanvas()
      const page = {
        getViewport: ({ scale }: { scale: number }) => ({
          width: 100 * scale,
          height: 2000 * scale,
        }),
        render: () => ({ promise: Promise.resolve() }),
        cleanup: sinon.stub(),
      }
      const pdfDocument = {
        getPage: sinon.stub().resolves(page),
      } as unknown as PDFDocumentProxy

      const url = await renderSlideImage(pdfDocument, 1)

      expect(url).to.equal('data:image/png;base64,fake')
      expect(page.cleanup).to.have.been.calledOnce
      expect(created[0].width).to.equal(0)
      expect(created[0].height).to.equal(0)

      // Check the dimensions assigned before the canvas was cleared
      const viewports: { width: number; height: number }[] = []
      ;(page as any).render = ({ viewport }: any) => {
        viewports.push(viewport)
        return { promise: Promise.resolve() }
      }
      await renderSlideImage(pdfDocument, 1)
      expect(Math.max(viewports[0].width, viewports[0].height)).to.be.at.most(
        MAX_PAGE_IMAGE_SIDE
      )
      expect(viewports[0].width * viewports[0].height).to.be.at.most(
        MAX_PAGE_IMAGE_PIXELS
      )
      expect(page.cleanup).to.have.been.calledTwice
    })

    it('cleans up the page even when rendering rejects', async function () {
      stubCanvas()
      const page = {
        getViewport: ({ scale }: { scale: number }) => ({
          width: 800 * scale,
          height: 600 * scale,
        }),
        render: () => ({ promise: Promise.reject(new Error('render failed')) }),
        cleanup: sinon.stub(),
      }
      const pdfDocument = {
        getPage: sinon.stub().resolves(page),
      } as unknown as PDFDocumentProxy

      let caught: unknown
      try {
        await renderSlideImage(pdfDocument, 1)
      } catch (err) {
        caught = err
      }

      expect(caught).to.be.instanceOf(Error)
      expect(page.cleanup).to.have.been.calledOnce
    })
  })
})
