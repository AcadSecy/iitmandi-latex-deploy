import { type PointerEvent, useMemo, useRef } from 'react'

// Follows one pointer at a time. The hand that holds a pen touches the screen
// as well: a touch does not take over from the pointer that is drawing, but a
// pen takes over from a touch.
export function useOnePointer() {
  const active = useRef<{ id: number; type: string } | null>(null)
  return useMemo(
    () => ({
      // Whether the pointer that was just put down is the one to follow
      start({ button, currentTarget, pointerId, pointerType }: PointerEvent) {
        if (button !== 0) return false
        const prev = active.current
        // the browser lets go of a pointer that is no longer there
        const held = prev !== null && currentTarget.hasPointerCapture(prev.id)
        if (held && prev.id === pointerId) return false
        const takeover = held && pointerType === 'pen' && prev.type === 'touch'
        if (held && !takeover) return false
        currentTarget.setPointerCapture(pointerId)
        active.current = { id: pointerId, type: pointerType }
        if (takeover && currentTarget.hasPointerCapture(prev.id)) {
          currentTarget.releasePointerCapture?.(prev.id)
        }
        return true
      },
      isActive({ pointerId }: PointerEvent) {
        return active.current !== null && pointerId === active.current.id
      },
      end({ currentTarget, pointerId }: PointerEvent) {
        if (active.current === null || pointerId !== active.current.id) return
        active.current = null
        if (currentTarget.hasPointerCapture(pointerId)) {
          currentTarget.releasePointerCapture?.(pointerId)
        }
      },
    }),
    []
  )
}
