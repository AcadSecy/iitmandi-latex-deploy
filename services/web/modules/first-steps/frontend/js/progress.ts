import localStorage from '@/infrastructure/local-storage'
import { Step, STEPS } from './steps'

/** What this browser remembers of the first steps */
export type Progress = {
  /** The step on show; STEPS.length is the last card */
  at: number
  done: Step[]
  /** Where somebody has put the card, from the left and the top */
  place: { x: number; y: number } | null
}

export const KEY = 'first-steps'
export const START: Progress = { at: 0, done: [], place: null }

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

export function readProgress(): Progress {
  const stored = localStorage.getItem(KEY)
  const at = isNumber(stored?.at) ? Math.round(stored.at) : 0
  const place = stored?.place
  return {
    at: Math.min(Math.max(at, 0), STEPS.length),
    done: Array.isArray(stored?.done)
      ? STEPS.filter(step => stored.done.includes(step))
      : [],
    place:
      isNumber(place?.x) && isNumber(place?.y)
        ? { x: place.x, y: place.y }
        : null,
  }
}

export const saveProgress = (progress: Progress) =>
  localStorage.setItem(KEY, progress)
