import customLocalStorage from '@/infrastructure/local-storage'
import { Kind, KINDS } from './hints'

const KEY = 'writing-hints-off'

/** The kinds of hints that somebody does not want, in this browser */
export function readOff(): Set<Kind> {
  const stored: unknown = customLocalStorage.getItem(KEY)
  return new Set(
    Array.isArray(stored) ? KINDS.filter(kind => stored.includes(kind)) : []
  )
}

export function writeOff(off: ReadonlySet<Kind>) {
  if (off.size > 0) customLocalStorage.setItem(KEY, [...off])
  else customLocalStorage.removeItem(KEY)
}
