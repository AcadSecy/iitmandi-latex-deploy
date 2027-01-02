import { useCallback, useState } from 'react'

const waiting = new WeakMap<Element, () => void>()
let observer: IntersectionObserver | null = null

function watch(element: Element, seen: () => void) {
  if (!window.IntersectionObserver) {
    seen()
    return
  }
  observer ??= new window.IntersectionObserver(entries => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue
      observer?.unobserve(target)
      waiting.get(target)?.()
      waiting.delete(target)
    }
  })
  waiting.set(element, seen)
  observer.observe(element)
}

/** Whether an element was on the screen at least once, and its ref */
export function useSeen() {
  const [isSeen, setSeen] = useState(false)
  const ref = useCallback((element: Element | null) => {
    if (element) watch(element, () => setSeen(true))
  }, [])
  return { isSeen, ref }
}
