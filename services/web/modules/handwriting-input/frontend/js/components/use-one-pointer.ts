import { type PointerEvent, useMemo, useRef } from 'react'

// Follows one pointer at a time. The hand that holds a pen touches the screen
// as well: a touch does not take over from the pointer that is drawing, but a
// pen takes over from a touch.
export function useOnePointer() {
  const active = useRef<number | null>(null)
  return useMemo(
    () => ({
      // Whether the pointer that was just put down is the one to follow
      start({ currentTarget, pointerId, pointerType }: PointerEvent) {
        if (
          active.current !== null &&
          active.current !== pointerId &&
          pointerType !== 'pen' &&
          // the browser lets go of a pointer that is no longer there
          currentTarget.hasPointerCapture(active.current)
        ) {
          return false
        }
        currentTarget.setPointerCapture(pointerId)
        active.current = pointerId
        return true
      },
      isActive({ pointerId }: PointerEvent) {
        return pointerId === active.current
      },
    }),
    []
  )
}
