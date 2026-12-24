/**
 * Runs a modal focus test with layout rects and spec-ordered querySelectorAll.
 * jsdom gives elements zero rects (so tabbable skips every node) and its
 * selector engine can return comma-separated matches out of DOM order, placing
 * <input> ahead of an earlier <button class="btn-close">.
 */
export async function withModalFocusTestEnv(
  run: () => void | Promise<void>
): Promise<void> {
  const originalGetClientRects = HTMLElement.prototype.getClientRects
  const originalQuerySelectorAll = Element.prototype.querySelectorAll

  HTMLElement.prototype.getClientRects = () =>
    [{ width: 100, height: 20 }] as unknown as DOMRectList
  Element.prototype.querySelectorAll = function (
    this: Element,
    selector: string
  ) {
    const nodes = Array.from(originalQuerySelectorAll.call(this, selector))
    if (selector.includes(',') && nodes.length > 1) {
      nodes.sort((a, b) => {
        if (a === b) return 0
        return a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING
          ? -1
          : 1
      })
    }
    return nodes as unknown as NodeListOf<Element>
  }

  try {
    await run()
  } finally {
    HTMLElement.prototype.getClientRects = originalGetClientRects
    Element.prototype.querySelectorAll = originalQuerySelectorAll
  }
}
