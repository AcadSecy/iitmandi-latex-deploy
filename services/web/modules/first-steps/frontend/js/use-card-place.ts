import {
  CSSProperties,
  KeyboardEvent,
  PointerEvent,
  RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { useLayoutContext } from '@/shared/context/layout-context'
import type { Progress } from './progress'

type Place = NonNullable<Progress['place']>

const PDF_PANE = 'ide-redesign-pdf-panel'
/** A PDF pane smaller than this has no corner to spare */
const SMALLEST_PANE = { width: 380, height: 460 }
const GAP = 20
const STEP = 24

/** Where the card stands by itself: in the lower corner of the PDF pane */
function pdfCorner(): CSSProperties | null {
  const pane = document.getElementById(PDF_PANE)
  if (!pane?.offsetParent) return null
  const { right, bottom, width, height } = pane.getBoundingClientRect()
  return width >= SMALLEST_PANE.width && height >= SMALLEST_PANE.height
    ? {
        right: Math.max(0, window.innerWidth - right) + GAP,
        bottom: Math.max(0, window.innerHeight - bottom) + GAP,
      }
    : null
}

function within({ x, y }: Place, card: HTMLElement | null): Place {
  const width = card?.offsetWidth ?? 0
  const height = card?.offsetHeight ?? 0
  return {
    x: Math.max(0, Math.min(x, window.innerWidth - width)),
    y: Math.max(0, Math.min(y, window.innerHeight - height)),
  }
}

/**
 * The place of the card. Without a PDF pane, and on a phone, it is a strip
 * below the editor, which gets smaller, so that the card never covers text.
 */
export function useCardPlace(
  card: RefObject<HTMLElement>,
  saved: Place | null,
  onMoved: (place: Place) => void
) {
  const { mobilePane } = useLayoutContext()
  const isPhone = mobilePane !== null
  const [corner, setCorner] = useState<CSSProperties | null>(pdfCorner)
  const [place, setPlace] = useState(saved)
  const drag = useRef<{ dx: number; dy: number } | null>(null)
  const own = isPhone ? null : place
  const isDocked = !own && (isPhone || !corner)

  useEffect(() => {
    const look = () => {
      setCorner(now => {
        const next = pdfCorner()
        return now?.right === next?.right && now?.bottom === next?.bottom
          ? now
          : next
      })
      setPlace(place => place && within(place, card.current))
    }
    look()
    window.addEventListener('resize', look)
    const pane = document.getElementById(PDF_PANE)
    const observer =
      pane && 'ResizeObserver' in window ? new ResizeObserver(look) : null
    if (pane) observer?.observe(pane)
    return () => {
      window.removeEventListener('resize', look)
      observer?.disconnect()
    }
  }, [card, mobilePane])

  useLayoutEffect(() => {
    const element = card.current
    if (!isDocked || !element) return
    const root = document.documentElement
    const measure = () =>
      root.style.setProperty(
        '--first-steps-height',
        `${element.offsetHeight}px`
      )
    measure()
    root.dataset.firstSteps = 'docked'
    const observer =
      'ResizeObserver' in window ? new ResizeObserver(measure) : null
    observer?.observe(element)
    return () => {
      observer?.disconnect()
      delete root.dataset.firstSteps
      root.style.removeProperty('--first-steps-height')
    }
  }, [card, isDocked])

  const moveTo = (next: Place) => {
    const inside = within(next, card.current)
    setPlace(inside)
    return inside
  }

  const handle = {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      const box = card.current?.getBoundingClientRect()
      if (!box || event.button !== 0) return
      event.currentTarget.setPointerCapture?.(event.pointerId)
      drag.current = { dx: event.clientX - box.x, dy: event.clientY - box.y }
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      if (!drag.current) return
      const { dx, dy } = drag.current
      moveTo({ x: event.clientX - dx, y: event.clientY - dy })
    },
    onPointerUp: () => {
      if (drag.current && place) onMoved(place)
      drag.current = null
    },
    onPointerCancel: () => {
      drag.current = null
    },
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      const by = {
        ArrowLeft: [-STEP, 0],
        ArrowRight: [STEP, 0],
        ArrowUp: [0, -STEP],
        ArrowDown: [0, STEP],
      }[event.key]
      const box = card.current?.getBoundingClientRect()
      if (!by || !box) return
      event.preventDefault()
      onMoved(moveTo({ x: box.x + by[0], y: box.y + by[1] }))
    },
  }

  const style: CSSProperties = own
    ? { left: own.x, top: own.y }
    : isDocked
      ? {}
      : (corner ?? {})
  return { isPhone, isDocked, style, handle }
}
