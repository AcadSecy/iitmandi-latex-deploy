import localStorage from '@/infrastructure/local-storage'

const KEY = 'formula-library-favourites'

/** The ids of the formulas that were starred in this browser */
export function readFavourites(): string[] {
  const stored = localStorage.getItem(KEY)
  return Array.isArray(stored)
    ? [...new Set(stored.filter(id => typeof id === 'string'))]
    : []
}

export function writeFavourites(ids: string[]) {
  localStorage.setItem(KEY, ids)
}
