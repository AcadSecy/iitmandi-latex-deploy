type PdfLinkAnnotation = {
  id?: string
  url?: string | null
  dest?: string | any[] | null
}

type PdfPageLike = {
  getAnnotations: (params?: { intent?: string }) => Promise<PdfLinkAnnotation[]>
}

type PdfDocumentLike = {
  getDestination: (id: string) => Promise<any[] | null>
  cachedPageNumber: (ref: any) => number | null
  getPageIndex: (ref: any) => Promise<number>
}

function hasAccessibleName(link: HTMLAnchorElement): boolean {
  return Boolean(
    link.getAttribute('aria-label')?.trim() ||
    link.getAttribute('aria-labelledby')?.trim() ||
    link.getAttribute('title')?.trim() ||
    link.textContent?.trim()
  )
}

async function resolveDestPageNumber(
  pdfDocument: PdfDocumentLike,
  dest: string | any[]
): Promise<number | null> {
  if (typeof dest === 'string' && !dest.trim()) {
    return null
  }
  const explicitDest =
    typeof dest === 'string' ? await pdfDocument.getDestination(dest) : dest
  if (!Array.isArray(explicitDest) || explicitDest.length === 0) {
    return null
  }
  const [destRef] = explicitDest
  if (destRef && typeof destRef === 'object') {
    const cached = pdfDocument.cachedPageNumber(destRef)
    if (Number.isInteger(cached) && cached !== null && cached >= 1) {
      return cached
    }
    const index = await pdfDocument.getPageIndex(destRef)
    return Number.isInteger(index) && index >= 0 ? index + 1 : null
  }
  if (Number.isInteger(destRef) && destRef >= 0) {
    return destRef + 1
  }
  return null
}

export async function labelPdfAnnotationLinks({
  container,
  pdfPage,
  pdfDocument,
  formatPageLabel,
  isStale = () => false,
}: {
  container: HTMLElement
  pdfPage: PdfPageLike
  pdfDocument: PdfDocumentLike
  formatPageLabel: (pageNumber: number) => string
  isStale?: () => boolean
}): Promise<void> {
  const unnamedLinks = Array.from(
    container.querySelectorAll<HTMLAnchorElement>('.linkAnnotation a')
  ).filter(link => !hasAccessibleName(link))

  if (unnamedLinks.length === 0) {
    return
  }

  let annotations: PdfLinkAnnotation[]
  try {
    annotations = await pdfPage.getAnnotations({ intent: 'display' })
  } catch {
    return
  }
  if (isStale()) {
    return
  }

  const byId = new Map<string, PdfLinkAnnotation>()
  for (const annotation of annotations) {
    if (typeof annotation?.id === 'string' && annotation.id) {
      byId.set(annotation.id, annotation)
    }
  }

  await Promise.all(
    unnamedLinks.map(async link => {
      const elementId = link.getAttribute('data-element-id')
      const annotation = elementId ? byId.get(elementId) : undefined
      if (!annotation) {
        return
      }

      let label: string | null = null
      if (typeof annotation.url === 'string') {
        const cleanedUrl = annotation.url.replaceAll('\u0000', '').trim()
        if (cleanedUrl) {
          label = cleanedUrl
        }
      }
      if (!label && annotation.dest) {
        try {
          const pageNumber = await resolveDestPageNumber(
            pdfDocument,
            annotation.dest
          )
          if (pageNumber !== null) {
            label = formatPageLabel(pageNumber)
          }
        } catch {
          return
        }
      }

      if (label && !isStale() && link.isConnected && !hasAccessibleName(link)) {
        link.setAttribute('aria-label', label)
      }
    })
  )
}
