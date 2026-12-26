import { EditorView, repositionTooltips, ViewPlugin } from '@codemirror/view'

const REPOSITION_EVENT = 'editor:repositionAllTooltips'
const KEYBOARD_CURSOR_MARGIN_PX = 8
const MIN_KEYBOARD_SHRINK_PX = 40
const PINCH_ZOOM_THRESHOLD = 1.01

type RectBounds = {
  top: number
  bottom: number
}

type ViewportSnapshot = {
  offsetTop: number
  offsetLeft: number
  height: number
  width: number
  scale?: number
}

function getVisualViewport(
  viewport?: ViewportSnapshot | null
): ViewportSnapshot | null {
  const vv =
    viewport !== undefined
      ? viewport
      : typeof window !== 'undefined'
        ? (window.visualViewport ?? null)
        : null
  if (
    !vv ||
    !Number.isFinite(vv.offsetTop) ||
    !Number.isFinite(vv.offsetLeft) ||
    !Number.isFinite(vv.height) ||
    !Number.isFinite(vv.width) ||
    vv.height <= 0 ||
    vv.width <= 0
  ) {
    return null
  }
  return vv
}

/**
 * Clamp CodeMirror's tooltip space to the visual viewport so autocomplete,
 * mentions, command tooltips and math previews stay above a mobile keyboard.
 */
export function clampTooltipSpace(
  scrollRect: RectBounds,
  innerWidth: number,
  viewport?: ViewportSnapshot | null
) {
  const vv = getVisualViewport(viewport)
  if (!vv) {
    return {
      top: scrollRect.top,
      left: 0,
      bottom: scrollRect.bottom,
      right: innerWidth,
    }
  }
  const vvTop = vv.offsetTop
  const vvLeft = vv.offsetLeft
  const vvBottom = vvTop + vv.height
  const vvRight = vvLeft + vv.width
  const top = Math.max(scrollRect.top, vvTop)
  const bottom = Math.max(top, Math.min(scrollRect.bottom, vvBottom))
  const left = Math.max(0, vvLeft)
  const right = Math.max(left, Math.min(innerWidth, vvRight))
  return { top, left, bottom, right }
}

/**
 * Reserve scroll margins for the area of the editor covered by the on-screen
 * keyboard (skipped while pinch-zoomed so zoom scrolling is unaffected).
 */
export function computeViewportScrollMargins(
  scrollRect: RectBounds,
  viewport?: ViewportSnapshot | null
): { top: number; bottom: number } {
  const vv = getVisualViewport(viewport)
  if (!vv || (vv.scale ?? 1) > PINCH_ZOOM_THRESHOLD) {
    return { top: 0, bottom: 0 }
  }
  const height = Math.max(0, scrollRect.bottom - scrollRect.top)
  const vvTop = vv.offsetTop
  const vvBottom = vvTop + vv.height
  const topOverlap = Math.max(0, vvTop - scrollRect.top)
  const bottomOverlap = Math.max(0, scrollRect.bottom - vvBottom)
  return {
    top: topOverlap > 0 ? Math.min(height, topOverlap) : 0,
    bottom:
      bottomOverlap > 0
        ? Math.min(height, bottomOverlap + KEYBOARD_CURSOR_MARGIN_PX)
        : 0,
  }
}

export const tooltipsReposition = () => [
  EditorView.scrollMargins.of(view =>
    computeViewportScrollMargins(view.scrollDOM.getBoundingClientRect())
  ),
  ViewPlugin.define(view => {
    const listener = () => repositionTooltips(view)
    const vv = getVisualViewport()
    let lastHeight =
      vv && (vv.scale ?? 1) <= PINCH_ZOOM_THRESHOLD ? vv.height : null
    let lastTop =
      vv && (vv.scale ?? 1) <= PINCH_ZOOM_THRESHOLD ? vv.offsetTop : null

    const handleViewportScroll = () => {
      repositionTooltips(view)
      const current = getVisualViewport()
      if (current && (current.scale ?? 1) <= PINCH_ZOOM_THRESHOLD) {
        // Keep lastTop current so wasVisible stays accurate if a keyboard opens after scrolling.
        lastTop = current.offsetTop
        view.requestMeasure()
      }
    }

    const handleViewportResize = () => {
      const current = getVisualViewport()
      repositionTooltips(view)
      view.requestMeasure()
      if (!current || (current.scale ?? 1) > PINCH_ZOOM_THRESHOLD) {
        return
      }
      const prevHeight = lastHeight
      const prevTop = lastTop
      lastTop = current.offsetTop
      // Keep the pre-shrink height across small steps so animated keyboards still trigger once.
      if (prevHeight === null || current.height > prevHeight) {
        lastHeight = current.height
        return
      }
      if (prevHeight - current.height < MIN_KEYBOARD_SHRINK_PX) {
        return
      }
      lastHeight = current.height
      if (!view.hasFocus) {
        return
      }
      const head = view.state.selection.main.head
      const coords = view.coordsAtPos(head)
      if (!coords || prevTop === null) {
        return
      }
      const wasVisible =
        coords.bottom > prevTop && coords.top < prevTop + prevHeight
      const nowCovered =
        coords.bottom >
        current.offsetTop + current.height - KEYBOARD_CURSOR_MARGIN_PX
      if (!wasVisible || !nowCovered) {
        return
      }
      view.dispatch({
        effects: EditorView.scrollIntoView(head),
      })
    }

    window.addEventListener(REPOSITION_EVENT, listener)
    window.visualViewport?.addEventListener('resize', handleViewportResize)
    window.visualViewport?.addEventListener('scroll', handleViewportScroll)

    return {
      destroy() {
        window.removeEventListener(REPOSITION_EVENT, listener)
        window.visualViewport?.removeEventListener(
          'resize',
          handleViewportResize
        )
        window.visualViewport?.removeEventListener(
          'scroll',
          handleViewportScroll
        )
      },
    }
  }),
]

export const repositionAllTooltips = () => {
  window.dispatchEvent(new Event(REPOSITION_EVENT))
}
