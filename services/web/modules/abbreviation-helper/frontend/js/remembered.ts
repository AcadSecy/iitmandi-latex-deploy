// What somebody typed for the lists of a project, kept in this browser
import customLocalStorage from '@/infrastructure/local-storage'

export type Typed = {
  /** ABC -> its words */
  abbreviations: Record<string, string>
  /** LaTeX of the symbol -> meaning and unit */
  symbols: Record<string, { meaning?: string; unit?: string }>
  /** rows that stay out of the lists */
  out: string[]
}

const key = (projectId: string) => `abbreviation-helper.${projectId}`
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function loadTyped(projectId: string): Typed {
  const saved: unknown = customLocalStorage.getItem(key(projectId))
  const typed: Typed = { abbreviations: {}, symbols: {}, out: [] }
  if (!isRecord(saved)) return typed
  if (isRecord(saved.abbreviations)) {
    for (const [short, long] of Object.entries(saved.abbreviations)) {
      if (typeof long === 'string') typed.abbreviations[short] = long
    }
  }
  if (isRecord(saved.symbols)) {
    for (const [tex, value] of Object.entries(saved.symbols)) {
      if (!isRecord(value)) continue
      const { meaning, unit } = value
      typed.symbols[tex] = {
        ...(typeof meaning === 'string' ? { meaning } : {}),
        ...(typeof unit === 'string' ? { unit } : {}),
      }
    }
  }
  if (Array.isArray(saved.out)) {
    typed.out = saved.out.filter(item => typeof item === 'string')
  }
  return typed
}

export function saveTyped(projectId: string, typed: Typed) {
  customLocalStorage.setItem(key(projectId), typed)
}
