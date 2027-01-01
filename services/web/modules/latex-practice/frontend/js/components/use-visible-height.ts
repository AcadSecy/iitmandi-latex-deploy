import { useEffect } from 'react'

/**
 * Keeps the dialog as tall as the part of the page that is above the phone's
 * keyboard. The style sheet uses it on narrow screens.
 */
export function useVisibleHeight(element: HTMLElement | null) {
  useEffect(() => {
    const viewport = window.visualViewport
    const modal = element?.closest<HTMLElement>('.modal')
    if (!viewport || !modal) return
    const update = () => {
      modal.style.setProperty(
        '--latex-practice-height',
        `${Math.round(viewport.height)}px`
      )
      modal.style.setProperty(
        '--latex-practice-top',
        `${Math.round(viewport.offsetTop)}px`
      )
    }
    update()
    viewport.addEventListener('resize', update)
    viewport.addEventListener('scroll', update)
    return () => {
      viewport.removeEventListener('resize', update)
      viewport.removeEventListener('scroll', update)
    }
  }, [element])
}
