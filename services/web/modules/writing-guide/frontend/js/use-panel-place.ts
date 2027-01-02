import {
  CSSProperties,
  RefObject,
  useEffect,
  useLayoutEffect,
  useState,
} from 'react'
import { useLayoutContext } from '@/shared/context/layout-context'

const PDF_PANE = 'ide-redesign-pdf-panel'
const MAIN = '.ide-redesign-main'
const WIDTH = 400
/** With less room beside it the text gets too narrow */
const NARROWEST_MAIN = 900

type Place =
  /** over the PDF, next to the text */
  | { kind: 'pdf'; style: CSSProperties }
  /** at the right edge; the text gets narrower */
  | { kind: 'side'; style: CSSProperties }
  /** below the text, which gets shorter */
  | { kind: 'bottom'; style: CSSProperties }

function findPlace(isPhone: boolean): Place {
  const bottom: Place = { kind: 'bottom', style: {} }
  if (isPhone) return bottom
  const pane = document.getElementById(PDF_PANE)
  if (pane?.offsetParent) {
    const { left, top, width, height } = pane.getBoundingClientRect()
    if (width >= 320 && height >= 360) {
      return {
        kind: 'pdf',
        style: { left, top, height, width: Math.min(width, WIDTH) },
      }
    }
  }
  const main = document.querySelector(MAIN)?.getBoundingClientRect()
  if (!main || main.width < NARROWEST_MAIN) return bottom
  return {
    kind: 'side',
    style: {
      right: Math.max(0, window.innerWidth - main.right),
      top: main.top,
      height: main.height,
      width: WIDTH,
    },
  }
}

const isSame = (a: Place, b: Place) =>
  a.kind === b.kind && JSON.stringify(a.style) === JSON.stringify(b.style)

/** Keeps the panel beside the text, and the text free of it */
export function usePanelPlace(panel: RefObject<HTMLElement>): Place {
  const { mobilePane, pdfLayout, view } = useLayoutContext()
  const isPhone = mobilePane !== null
  const [place, setPlace] = useState(() => findPlace(isPhone))

  useEffect(() => {
    const look = () =>
      setPlace(now => {
        const next = findPlace(isPhone)
        return isSame(now, next) ? now : next
      })
    look()
    window.addEventListener('resize', look)
    const observer =
      'ResizeObserver' in window ? new ResizeObserver(look) : null
    for (const element of [
      document.getElementById(PDF_PANE),
      document.querySelector(MAIN),
    ]) {
      if (element) observer?.observe(element)
    }
    return () => {
      window.removeEventListener('resize', look)
      observer?.disconnect()
    }
  }, [isPhone, pdfLayout, view])

  useLayoutEffect(() => {
    const element = panel.current
    if (place.kind === 'pdf' || !element) return
    const root = document.documentElement
    const measure = () =>
      root.style.setProperty(
        '--writing-guide-size',
        `${place.kind === 'side' ? element.offsetWidth : element.offsetHeight}px`
      )
    measure()
    root.dataset.writingGuide = place.kind
    const observer =
      'ResizeObserver' in window ? new ResizeObserver(measure) : null
    observer?.observe(element)
    return () => {
      observer?.disconnect()
      delete root.dataset.writingGuide
      root.style.removeProperty('--writing-guide-size')
    }
  }, [panel, place.kind])

  return place
}
