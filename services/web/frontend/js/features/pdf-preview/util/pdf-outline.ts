// The outline (bookmarks) that pdf.js reads from a PDF, made ready for the
// bookmarks panel: titles are tidied and every entry gets a stable id.

// The fields of a pdf.js outline item that the panel uses
export type PdfOutlineItem = {
  title: string
  dest: string | any[] | null
  items?: PdfOutlineItem[] | null
}

export type PdfBookmark = {
  id: string
  title: string
  // null for an entry that only links outside the PDF
  dest: string | any[] | null
  children: PdfBookmark[]
}

// pdf.js already stops at cycles, but a very deep outline is not useful
const MAX_DEPTH = 16

export function cleanBookmarkTitle(title: string | null | undefined) {
  return (title ?? '').replaceAll('\u0000', '').replace(/\s+/g, ' ').trim()
}

export function buildBookmarks(
  items: PdfOutlineItem[] | null | undefined,
  parentId = '',
  depth = 0
): PdfBookmark[] {
  if (!items || depth >= MAX_DEPTH) {
    return []
  }

  const bookmarks: PdfBookmark[] = []

  items.forEach((item, index) => {
    const id = parentId ? `${parentId}.${index}` : `${index}`
    const children = buildBookmarks(item.items, id, depth + 1)
    const title = cleanBookmarkTitle(item.title)

    if (title) {
      bookmarks.push({ id, title, dest: item.dest ?? null, children })
    } else {
      // an entry with no title cannot be shown, so show its children instead
      bookmarks.push(...children)
    }
  })

  return bookmarks
}
