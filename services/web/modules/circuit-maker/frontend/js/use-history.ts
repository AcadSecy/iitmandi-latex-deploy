import { useCallback, useState } from 'react'

type History<T> = {
  past: T[]
  now: T
  future: T[]
  /** What the last change was; the same again makes one step with it */
  tag: string | null
}

const LONGEST = 200

/** A value with undo and redo */
export function useHistory<T>(first: () => T) {
  const [history, setHistory] = useState<History<T>>(() => ({
    past: [],
    now: first(),
    future: [],
    tag: null,
  }))

  /** Changes with the same `tag` in a row, such as typed letters, are one */
  const change = useCallback(
    (update: (now: T) => T, tag: string | null = null) =>
      setHistory(history => {
        const now = update(history.now)
        if (now === history.now) return history
        const joined = tag !== null && tag === history.tag
        return {
          past: joined
            ? history.past
            : [...history.past, history.now].slice(-LONGEST),
          now,
          future: [],
          tag,
        }
      }),
    []
  )

  const undo = useCallback(
    () =>
      setHistory(({ past, now, future, tag }) =>
        past.length === 0
          ? { past, now, future, tag }
          : {
              past: past.slice(0, -1),
              now: past[past.length - 1],
              future: [now, ...future],
              tag: null,
            }
      ),
    []
  )

  const redo = useCallback(
    () =>
      setHistory(({ past, now, future, tag }) =>
        future.length === 0
          ? { past, now, future, tag }
          : {
              past: [...past, now],
              now: future[0],
              future: future.slice(1),
              tag: null,
            }
      ),
    []
  )

  return {
    now: history.now,
    change,
    undo,
    redo,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
  }
}
