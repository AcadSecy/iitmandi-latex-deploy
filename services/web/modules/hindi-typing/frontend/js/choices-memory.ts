import localStorage from '@/infrastructure/local-storage'

/** What this person chose before, by what was typed. Kept in this browser. */
export type Chosen = Record<string, string>
export type Kept = { chosen: Chosen; digits: boolean; danda: boolean }

const KEY = 'hindi-typing'
const MOST = 500

export function readKept(): Kept {
  const stored = localStorage.getItem(KEY)
  const chosen: Chosen = Object.create(null)
  if (stored?.chosen && typeof stored.chosen === 'object') {
    for (const [typed, word] of Object.entries(stored.chosen)) {
      if (/^[A-Za-z~^]{1,60}$/.test(typed) && typeof word === 'string') {
        chosen[typed] = word.slice(0, 80)
      }
    }
  }
  return {
    chosen,
    digits: stored?.digits === true,
    danda: stored?.danda !== false,
  }
}

export function writeKept({ chosen, digits, danda }: Kept) {
  localStorage.setItem(KEY, {
    // the ones chosen last
    chosen: Object.fromEntries(Object.entries(chosen).slice(-MOST)),
    digits,
    danda,
  })
}

export function withChoice(
  chosen: Chosen,
  typed: string,
  word: string
): Chosen {
  const next: Chosen = Object.assign(Object.create(null), chosen)
  delete next[typed]
  next[typed] = word
  return next
}
