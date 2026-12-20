import { useSyncExternalStore } from 'react'

// Some dialogs are drawn by another site's script on top of ours, such as the
// Google Picker, which lives in an iframe. While one is open, our modals must
// stop pulling focus back into themselves, or the user cannot type in it.
// OLModal reads this and pauses its focus traps.

let openCount = 0
const listeners = new Set<() => void>()

function notify() {
  for (const listener of listeners) {
    listener()
  }
}

// Marks an outside dialog as open; call the returned function (any number of
// times) when it has closed.
export function holdOutsideDialog(): () => void {
  openCount += 1
  notify()
  let released = false
  return () => {
    if (!released) {
      released = true
      openCount -= 1
      notify()
    }
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function isOpen() {
  return openCount > 0
}

export function useOutsideDialogOpen(): boolean {
  return useSyncExternalStore(subscribe, isOpen, isOpen)
}
