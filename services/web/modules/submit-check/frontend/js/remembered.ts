// What a student sets in this window: kept in this browser for each project,
// and for each account, as the computers in the laboratories are shared.
import getMeta from '@/utils/meta'
import customLocalStorage from '@/infrastructure/local-storage'
import type { Limits } from './findings'

export type Remembered = {
  fine: string[]
  limits: Limits
  /** how many things were open when the window was last closed */
  last: number | null
}

const MOST = 400

const storageKey = (projectId: string) =>
  `submit-check:${getMeta('ol-user_id') ?? ''}:${projectId}`

/** A whole number from 1 on, or null */
export function toLimit(value: unknown): number | null {
  const number = Math.floor(Number(value))
  return number >= 1 && number <= 99999 ? number : null
}

/** Whatever is in the storage, older or damaged, becomes something usable */
export function tidy(value: unknown): Remembered {
  const from = (value && typeof value === 'object' ? value : {}) as Record<
    string,
    any
  >
  return {
    fine: Array.isArray(from.fine)
      ? from.fine.filter(id => typeof id === 'string').slice(-MOST)
      : [],
    limits: {
      pages: toLimit(from.limits?.pages),
      abstract: toLimit(from.limits?.abstract),
    },
    last: Number.isInteger(from.last) && from.last >= 0 ? from.last : null,
  }
}

export const recall = (projectId: string) =>
  tidy(customLocalStorage.getItem(storageKey(projectId)))

/** Changes it as it is now, since the project may be open in a second tab */
export function remember(
  projectId: string,
  change: (before: Remembered) => Partial<Remembered>
) {
  const before = recall(projectId)
  const after = tidy({ ...before, ...change(before) })
  customLocalStorage.setItem(storageKey(projectId), after)
  return after
}
