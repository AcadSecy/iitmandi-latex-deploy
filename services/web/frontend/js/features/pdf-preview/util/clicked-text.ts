// The word that a double click selects in the PDF, with the text around it, so
// that the editor can find the same word in the source.
export type ClickedText = {
  text: string
  before: string
  after: string
}

// Enough for a few words on each side
const CONTEXT_LENGTH = 80

export function getClickedText(
  textLayer: HTMLElement,
  selection: Selection | null
): ClickedText | undefined {
  const text = selection?.toString().trim()
  if (!selection || !text || selection.rangeCount === 0) {
    return undefined
  }

  const range = selection.getRangeAt(0)
  if (
    !textLayer.contains(range.startContainer) ||
    !textLayer.contains(range.endContainer)
  ) {
    return undefined
  }
  let before = ''
  let after = ''

  // The text layer has an element for each piece of a line, and a <br> between
  // two lines
  const walker = textLayer.ownerDocument.createTreeWalker(
    textLayer,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT
  )
  while (walker.nextNode()) {
    const node = walker.currentNode
    const isBreak = node.nodeName === 'BR'
    if (node.nodeType !== Node.TEXT_NODE && !isBreak) {
      continue
    }
    const content = isBreak ? '\n' : (node.nodeValue ?? '')

    if (range.comparePoint(node, 0) < 0) {
      const end = node === range.startContainer ? range.startOffset : undefined
      before = (before + content.slice(0, end)).slice(-CONTEXT_LENGTH)
    }
    if (range.comparePoint(node, isBreak ? 0 : content.length) > 0) {
      const start = node === range.endContainer ? range.endOffset : 0
      after += content.slice(start)
      if (after.length >= CONTEXT_LENGTH) {
        break
      }
    }
  }

  return { text, before, after: after.slice(0, CONTEXT_LENGTH) }
}
