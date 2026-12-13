import { expect } from 'chai'
import sinon from 'sinon'
import type { PDFDocumentProxy } from 'pdfjs-dist/types/src/display/api'
import {
  MAX_PAGE_IMAGE_SIDE,
  pageImageFileName,
  pageImageScale,
  renderPdfPageToPng,
} from '@/features/pdf-preview/util/pdf-page-image'

// page sizes in points
const A4 = { width: 595.276, height: 841.89 }
const A0 = { width: 2383.94, height: 3370.39 }

describe('pageImageScale', function () {
  it('draws an A4 page about 2480 pixels wide at 300 dpi', function () {
    const scale = pageImageScale(A4.width, A4.height, 300)
    expect(scale).to.equal(300 / 72)
    expect(A4.width * scale).to.be.closeTo(2480, 2)
    expect(A4.height * scale).to.be.closeTo(3508, 2)
  })

  it('draws an A4 page about 1240 pixels wide at 150 dpi', function () {
    const scale = pageImageScale(A4.width, A4.height, 150)
    expect(A4.width * scale).to.be.closeTo(1240, 2)
  })

  it('lowers the resolution of a page too big for the pixel limit', function () {
    const maxPixels = 4096 * 4096
    const scale = pageImageScale(A0.width, A0.height, 300, maxPixels)
    expect(scale).to.be.below(300 / 72)
    const pixels = A0.width * scale * A0.height * scale
    expect(pixels).to.be.closeTo(maxPixels, 1)
  })

  it('keeps the longest side of a very long page within the limit', function () {
    const scale = pageImageScale(A4.width, 50000, 300, Infinity)
    expect(50000 * scale).to.be.closeTo(MAX_PAGE_IMAGE_SIDE, 0.001)
  })
})

describe('pageImageFileName', function () {
  it('names the image after the project and the page', function () {
    expect(pageImageFileName('Thesis', 2)).to.equal('Thesis-page-2.png')
  })

  it('turns spaces and punctuation into single hyphens', function () {
    expect(pageImageFileName('Poster: IIT Mandi (2026)', 3)).to.equal(
      'Poster-IIT-Mandi-2026-page-3.png'
    )
    expect(pageImageFileName('notes/week 1\\draft*?', 1)).to.equal(
      'notes-week-1-draft-page-1.png'
    )
  })

  it('keeps letters from other scripts, with their vowel signs', function () {
    expect(pageImageFileName('हिंदी रिपोर्ट', 1)).to.equal(
      'हिंदी-रिपोर्ट-page-1.png'
    )
  })

  it('shortens a very long project name', function () {
    const fileName = pageImageFileName('a'.repeat(300), 12)
    expect(fileName).to.equal(`${'a'.repeat(100)}-page-12.png`)
  })

  it('uses only the page when nothing is left of the project name', function () {
    expect(pageImageFileName('', 4)).to.equal('page-4.png')
    expect(pageImageFileName('***', 4)).to.equal('page-4.png')
  })
})

describe('renderPdfPageToPng', function () {
  let canvases: HTMLCanvasElement[]
  let sizesWhenEncoded: { width: number; height: number }[]
  const context = { fake: true } as unknown as CanvasRenderingContext2D

  beforeEach(function () {
    canvases = []
    sizesWhenEncoded = []
    sinon
      .stub(window.HTMLCanvasElement.prototype, 'getContext')
      .callsFake(function (this: HTMLCanvasElement) {
        canvases.push(this)
        return context
      })
    sinon
      .stub(window.HTMLCanvasElement.prototype, 'toBlob')
      .callsFake(function (
        this: HTMLCanvasElement,
        callback: BlobCallback,
        type?: string
      ) {
        sizesWhenEncoded.push({ width: this.width, height: this.height })
        callback(new Blob(['image'], { type }))
      })
  })

  afterEach(function () {
    sinon.restore()
  })

  function fakeDocument(render: () => Promise<void>) {
    const page = {
      getViewport: sinon.spy(({ scale }: { scale: number }) => ({
        width: A4.width * scale,
        height: A4.height * scale,
      })),
      render: sinon.spy(() => ({ promise: render() })),
      cleanup: sinon.spy(),
    }
    const pdfDocument = {
      getPage: sinon.stub().resolves(page),
    } as unknown as PDFDocumentProxy
    return { page, pdfDocument }
  }

  it('draws the page at the chosen resolution and encodes it as PNG', async function () {
    const { page, pdfDocument } = fakeDocument(() => Promise.resolve())

    const blob = await renderPdfPageToPng(pdfDocument, 2, 300)

    expect(pdfDocument.getPage).to.have.been.calledWith(2)
    expect(page.getViewport).to.have.been.calledWith({ scale: 300 / 72 })
    expect(page.render).to.have.been.calledOnceWith(
      sinon.match({ canvasContext: context })
    )
    expect(sizesWhenEncoded).to.deep.equal([{ width: 2480, height: 3508 }])
    expect(blob.type).to.equal('image/png')
  })

  it('releases the canvas and the page afterwards', async function () {
    const { page, pdfDocument } = fakeDocument(() => Promise.resolve())

    await renderPdfPageToPng(pdfDocument, 1, 150)

    expect(canvases).to.have.length(1)
    expect(canvases[0].width).to.equal(0)
    expect(canvases[0].height).to.equal(0)
    expect(page.cleanup).to.have.been.calledOnce
  })

  it('releases the canvas and the page when drawing fails', async function () {
    const { page, pdfDocument } = fakeDocument(() =>
      Promise.reject(new Error('drawing failed'))
    )

    await expect(renderPdfPageToPng(pdfDocument, 1, 300)).to.be.rejectedWith(
      'drawing failed'
    )

    expect(canvases[0].width).to.equal(0)
    expect(page.cleanup).to.have.been.calledOnce
  })
})
