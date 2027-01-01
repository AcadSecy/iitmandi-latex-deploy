import { useCallback, useState } from 'react'

type History<T> = {
  past: T[]
  present: T
  future: T[]
  /** Changes with the same key, such as one drag, are one step */
  key: string | null
}

const MAX_STEPS = 100

export function useHistory<T>(initial: T) {
  const [history, setHistory] = useState<History<T>>({
    past: [],
    present: initial,
    future: [],
    key: null,
  })

  const change = useCallback(
    (next: T | ((present: T) => T), key: string | null = null) =>
      setHistory(history => {
        const present = next instanceof Function ? next(history.present) : next
        if (present === history.present) return history
        if (key !== null && key === history.key) {
          return { ...history, present, future: [] }
        }
        return {
          past: [...history.past, history.present].slice(-MAX_STEPS),
          present,
          future: [],
          key,
        }
      }),
    []
  )
  const undo = useCallback(
    () =>
      setHistory(history =>
        history.past.length === 0
          ? history
          : {
              past: history.past.slice(0, -1),
              present: history.past[history.past.length - 1],
              future: [history.present, ...history.future],
              key: null,
            }
      ),
    []
  )
  const redo = useCallback(
    () =>
      setHistory(history =>
        history.future.length === 0
          ? history
          : {
              past: [...history.past, history.present],
              present: history.future[0],
              future: history.future.slice(1),
              key: null,
            }
      ),
    []
  )
  return {
    present: history.present,
    change,
    undo,
    redo,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
  }
}
