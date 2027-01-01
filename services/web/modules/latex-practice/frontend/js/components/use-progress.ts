import { useCallback, useState } from 'react'
import getMeta from '@/utils/meta'
import customLocalStorage from '@/infrastructure/local-storage'
import { newBadges, Progress, readProgress } from '../progress'

// Each account has its own, for the computers in the laboratories
const storageKey = () => `latex-practice:${getMeta('ol-user_id') ?? ''}`

const stored = () => readProgress(customLocalStorage.getItem(storageKey()))

/** The progress in this browser, and how to add to it */
export function useProgress() {
  const [progress, setProgress] = useState<Progress>(stored)
  const [won, setWon] = useState<string[]>([])

  const add = useCallback((change: (progress: Progress) => Progress) => {
    // from the storage, as the game may be open in another tab too
    const before = stored()
    const after = change(before)
    customLocalStorage.setItem(storageKey(), after)
    setProgress(after)
    const badges = newBadges(before, after)
    if (badges.length) setWon(won => [...won, ...badges])
  }, [])

  const forgetWon = useCallback(() => setWon([]), [])

  return { progress, add, won, forgetWon }
}
