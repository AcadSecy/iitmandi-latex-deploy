import type { PDFDocumentProxy } from 'pdfjs-dist/types/src/display/api'
import browser from '@/features/source-editor/extensions/browser'

// The resolutions offered by "Save page as image", in dots per inch
export const PAGE_IMAGE_DPI_OPTIONS = [150, 300]

// PDF page sizes are measured in points, 72 to the inch
const POINTS_PER_INCH = 72

// The largest image drawn, in pixels: the same limit as the PDF viewer's own
// canvases. A bigger page (a poster at 300 dpi, say) is drawn at a lower
// resolution instead of running the tab out of memory.
export const MAX_PAGE_IMAGE_PIXELS = browser.safari ? 4096 * 4096 : 8192 * 8192

// Browsers refuse canvases with a longer side than this
export const MAX_PAGE_IMAGE_SIDE = 16384

// The scale that draws a page of the given size (in points) at the given
// resolution, reduced when needed to keep the image within the limits above
export function pageImageScale(
  width: number,
  height: number,
  dpi: number,
  maxPixels = MAX_PAGE_IMAGE_PIXELS
) {
  let scale = dpi / POINTS_PER_INCH

  const pixels = width * height * scale * scale
  if (pixels > maxPixels) {
    scale *= Math.sqrt(maxPixels / pixels)
  }

  const longestSide = Math.max(width, height) * scale
  if (longestSide > MAX_PAGE_IMAGE_SIDE) {
    scale *= MAX_PAGE_IMAGE_SIDE / longestSide
  }

  return scale
}

// A file name made of the project name and the page number. Letters and digits
// in any script are kept and every other run of characters becomes a hyphen,
// so "Lab report (v2)" gives "Lab-report-v2-page-3.png".
export function pageImageFileName(projectName: string, pageNumber: number) {
  const name = Array.from(projectName.replace(/[^\p{L}\p{M}\p{Nd}]+/gu, '-'))
    .slice(0, 100)
    .join('')
    .replace(/^-+|-+$/g, '')

  return name ? `${name}-page-${pageNumber}.png` : `page-${pageNumber}.png`
}

// Draw one page into a canvas that is never added to the document, and encode
// it as a PNG. All of this happens in the browser. The canvas and the page's
// drawing resources are released afterwards.
export async function renderPdfPageToPng(
  pdfDocument: PDFDocumentProxy,
  pageNumber: number,
  dpi: number
): Promise<Blob> {
  const page = await pdfDocument.getPage(pageNumber)
  const canvas = document.createElement('canvas')

  try {
    const { width, height } = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({
      scale: pageImageScale(width, height, dpi),
    })

    canvas.width = Math.max(1, Math.round(viewport.width))
    canvas.height = Math.max(1, Math.round(viewport.height))

    const canvasContext = canvas.getContext('2d')
    if (!canvasContext) {
      throw new Error('Unable to draw the page image')
    }

    await page.render({ canvasContext, viewport }).promise

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(blob => {
        if (blob) {
          resolve(blob)
        } else {
          reject(new Error('Unable to encode the page image'))
        }
      }, 'image/png')
    })
  } finally {
    // free the canvas memory now instead of waiting for garbage collection
    canvas.width = 0
    canvas.height = 0
    page.cleanup()
  }
}
