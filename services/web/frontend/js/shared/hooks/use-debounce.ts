import { useEffect, useRef, useState } from 'react'

/**
 * Returns the value once it has not changed for `delay` ms. A value that keeps
 * changing is never returned, unless `maxWait` is given: then the latest value
 * is returned at least every `maxWait` ms.
 */
export default function useDebounce<T>(
  value: T,
  delay = 0,
  maxWait = Infinity
): T {
  const [debouncedValue, setDebouncedValue] = useState(value)
  const waitingSinceRef = useRef<number | null>(null)

  useEffect(() => {
    const now = Date.now()
    waitingSinceRef.current ??= now
    const remaining = Math.max(0, waitingSinceRef.current + maxWait - now)

    const timer = window.setTimeout(
      () => {
        waitingSinceRef.current = null
        setDebouncedValue(value)
      },
      Math.min(delay, remaining)
    )

    return () => {
      window.clearTimeout(timer)
    }
  }, [value, delay, maxWait])

  return debouncedValue
}
