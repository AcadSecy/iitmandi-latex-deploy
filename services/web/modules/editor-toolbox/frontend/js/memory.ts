import { useSyncExternalStore } from 'react'
import localStorage from '@/infrastructure/local-storage'

/** What this browser remembers about somebody's use of the toolbox */
export type ToolboxMemory = {
  /** Ids of tools with a star, the latest last */
  favourites: string[]
  /** Ids of new tools that have been opened from here */
  used: string[]
  /** Whether the toolbox has been opened */
  opened: boolean
  /** Whether the pointer to it has been shown */
  pointed: boolean
}

const KEY = 'editor-toolbox'
const listeners = new Set<() => void>()

const list = (value: unknown) =>
  Array.isArray(value)
    ? value.filter((id): id is string => typeof id === 'string')
    : []

function read(): ToolboxMemory {
  const stored = localStorage.getItem(KEY)
  return {
    favourites: list(stored?.favourites),
    used: list(stored?.used),
    opened: stored?.opened === true,
    pointed: stored?.pointed === true,
  }
}

let memory: ToolboxMemory | null = null

export function getMemory() {
  memory ??= read()
  return memory
}

function changed() {
  for (const listener of listeners) listener()
}

export function remember(change: Partial<ToolboxMemory>) {
  memory = { ...getMemory(), ...change }
  localStorage.setItem(KEY, memory)
  changed()
}

export function forgetCache() {
  memory = null
  changed()
}

function onStorage(event: StorageEvent) {
  if (event.key === KEY || event.key === null) forgetCache()
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) window.addEventListener('storage', onStorage)
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) window.removeEventListener('storage', onStorage)
  }
}

export function useToolboxMemory() {
  return useSyncExternalStore(subscribe, getMemory)
}

export function toggleFavourite(id: string) {
  const { favourites } = getMemory()
  remember({
    favourites: favourites.includes(id)
      ? favourites.filter(other => other !== id)
      : [...favourites, id],
  })
}

export function markUsed(id: string) {
  const { used } = getMemory()
  if (!used.includes(id)) remember({ used: [...used, id] })
}
