// Limits, goals and the daily record. All of it is only in this browser.
import {
  noWords,
  sum,
  WORD_KINDS,
  type KindWords,
  type Part,
  type WordKind,
} from './count-sections'

export type Limit = { kind: 'max' | 'min'; words: number }
/** A limit, and how to find its part again after the text has changed */
export type SavedLimit = Limit & {
  part: string
  /** which of several parts of the same name, from 0 */
  nth: number
  path: string
  /** which of the parts of this level in the file, from 0 */
  place: number
}
export type Goal = { words: number; due: string | null }
/** The first and the last count of a day */
export type Day = { day: string; start: KindWords; end: KindWords }
export type Progress = { limits: SavedLimit[]; goal: Goal | null; days: Day[] }

const SHOWN_DAYS = 14
const KEPT_DAYS = 60
const KEPT_LIMITS = 300
const KEPT_DOCUMENTS = 10
const MAX_WORDS = 9999999

// ------------------------------------------------------------------- dates

const pad = (n: number) => String(n).padStart(2, '0')

/** Today where the reader is, such as 2027-01-31 */
export const dayOf = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

const DAY_MS = 24 * 60 * 60 * 1000

/** Counts days, so that summer time does not matter; null if it is no date */
const dayNumber = (day: unknown) => {
  if (typeof day !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(day)) return null
  const time = Date.parse(`${day}T00:00:00Z`)
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== day) {
    return null
  }
  return Math.round(time / DAY_MS)
}
export const isDay = (day: unknown): day is string => dayNumber(day) !== null

export const addDays = (day: string, days: number) =>
  new Date((dayNumber(day)! + days) * DAY_MS).toISOString().slice(0, 10)

/** For showing it in the reader's language */
export const dateOf = (day: string) => new Date(`${day}T12:00:00`)

// ----------------------------------------------------------------- storage

const isCount = (value: unknown): value is number =>
  typeof value === 'number' &&
  Number.isInteger(value) &&
  value >= 0 &&
  value <= MAX_WORDS
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const list = (value: unknown) => (Array.isArray(value) ? value : [])

function readWords(value: unknown): KindWords | null {
  if (!isObject(value)) return null
  const words = noWords()
  for (const kind of WORD_KINDS) {
    if (!isCount(value[kind])) return null
    words[kind] = value[kind]
  }
  return words
}

export function parseWords(text: string): number | null {
  const words = Number(text.replace(/[\s,.'’\u00a0\u202f]/g, ''))
  return Number.isInteger(words) && words > 0 && words <= MAX_WORDS
    ? words
    : null
}

/** Keeps what is sound in what was stored, whatever that is */
export function readProgress(value: unknown): Progress {
  const stored = isObject(value) ? value : {}
  const limits: SavedLimit[] = []
  for (const item of list(stored.limits)) {
    if (
      isObject(item) &&
      (item.kind === 'max' || item.kind === 'min') &&
      isCount(item.words) &&
      item.words > 0 &&
      typeof item.part === 'string' &&
      typeof item.path === 'string' &&
      isCount(item.nth) &&
      isCount(item.place)
    ) {
      const { kind, words, part, nth, path, place } = item
      limits.push({ kind, words, part, nth, path, place })
    }
  }
  const goal =
    isObject(stored.goal) && isCount(stored.goal.words) && stored.goal.words > 0
      ? {
          words: stored.goal.words,
          due: isDay(stored.goal.due) ? stored.goal.due : null,
        }
      : null
  const days: Day[] = []
  for (const item of list(stored.days)) {
    if (!isObject(item) || !isDay(item.day)) continue
    const start = readWords(item.start)
    const end = readWords(item.end)
    if (start && end && (!days.length || days.at(-1)!.day < item.day)) {
      days.push({ day: item.day, start, end })
    }
  }
  return {
    limits: limits.slice(-KEPT_LIMITS),
    goal,
    days: days.slice(-KEPT_DAYS),
  }
}

const storageKey = (projectId: string) => `section-words:${projectId}`

function loadAll(projectId: string): Record<string, unknown> {
  try {
    const stored: unknown = JSON.parse(
      window.localStorage.getItem(storageKey(projectId)) ?? 'null'
    )
    return isObject(stored) ? stored : {}
  } catch {
    return {}
  }
}

/** A project can hold several documents, so each main file has its own */
export const loadProgress = (projectId: string, rootPath: string) => {
  const all = loadAll(projectId)
  return readProgress(Object.hasOwn(all, rootPath) ? all[rootPath] : null)
}

/** False when the browser keeps nothing: the storage is full or switched off */
export function saveProgress(
  projectId: string,
  rootPath: string,
  progress: Progress
) {
  const { [rootPath]: _, ...others } = loadAll(projectId)
  const all = Object.fromEntries([
    ...Object.entries(others).slice(1 - KEPT_DOCUMENTS),
    [rootPath, progress],
  ])
  try {
    window.localStorage.setItem(storageKey(projectId), JSON.stringify(all))
    return true
  } catch {
    return false
  }
}

/** The kinds that the "Word count" window adds up, which it stores itself */
export const KINDS_KEY = 'word-count-total'
export function readKinds(value: unknown): WordKind[] {
  if (!Array.isArray(value)) return ['text']
  return WORD_KINDS.filter(kind => value.includes(kind))
}

// ------------------------------------------------------------------ record

/** Notes a count; what was added since the last one belongs to today */
export function record(days: Day[], today: string, words: KindWords): Day[] {
  const before = days.filter(item => item.day < today)
  const start =
    days.find(item => item.day === today)?.start ?? before.at(-1)?.end ?? words
  return [...before, { day: today, start, end: words }].slice(-KEPT_DAYS)
}

/** Words added on each of the last days, the oldest first; null if not known */
export function lastDays(
  days: Day[],
  today: string,
  kinds: readonly WordKind[],
  count = SHOWN_DAYS
): { day: string; added: number | null }[] {
  return Array.from({ length: count }, (_, i) => {
    const day = addDays(today, i - count + 1)
    const found = days.find(item => item.day === day)
    return {
      day,
      added: found ? sum(found.end, kinds) - sum(found.start, kinds) : null,
    }
  })
}

// ------------------------------------------------------------------- goals

export type GoalState = {
  done: boolean
  left: number
  /** 0 to 1 */
  share: number
  /** days until the due date, today included; 0 when it has passed */
  days: number | null
  /** words a day until then, as seen at the start of today */
  perDay: number | null
}

export function goalState(
  goal: Goal,
  words: number,
  wordsThisMorning: number,
  today: string
): GoalState {
  const left = Math.max(0, goal.words - words)
  const days = goal.due
    ? Math.max(0, dayNumber(goal.due)! - dayNumber(today)! + 1)
    : null
  // Writing must not make today's share smaller, deleting must not hide any
  const open = Math.max(left, goal.words - wordsThisMorning)
  return {
    done: left === 0,
    left,
    share: Math.min(1, words / goal.words),
    days,
    perDay: days && left ? Math.ceil(open / days) : null,
  }
}

type LimitState = {
  /** kept: nothing to do; over: too many; open: some still to write */
  state: 'kept' | 'over' | 'open'
  /** how many too many, still to write, or still allowed */
  difference: number
}

export function limitState(limit: Limit, words: number): LimitState {
  const difference = Math.abs(limit.words - words)
  if (limit.kind === 'max') {
    return { state: words > limit.words ? 'over' : 'kept', difference }
  }
  return { state: words < limit.words ? 'open' : 'kept', difference }
}

// -------------------------------------------------------------------- rows

export type Row = {
  part: Part
  /** how many headings it stands below */
  depth: number
  /** the words of this part with all that is below it */
  words: number
  /** the abstract can be left out of the total */
  inTotal: boolean
}

/** Only headings have other parts below them */
const standsAlone = (part: Part) => part.type !== 'heading'

export function makeRows(parts: Part[], kinds: readonly WordKind[]): Row[] {
  const rows: Row[] = []
  const above: Row[] = []
  for (const part of parts) {
    if (standsAlone(part)) {
      const isAbstract = part.type === 'abstract'
      const own = isAbstract
        ? WORD_KINDS.filter(kind => kind === 'abstract' || kinds.includes(kind))
        : kinds
      rows.push({
        part,
        depth: 0,
        words: sum(part.own, own),
        inTotal: !isAbstract || kinds.includes('abstract'),
      })
      continue
    }
    while (above.length && above.at(-1)!.part.level >= part.level) above.pop()
    const words = sum(part.own, kinds)
    for (const row of above) row.words += words
    const row = { part, depth: above.length, words, inTotal: true }
    above.push(row)
    rows.push(row)
  }
  return rows
}

/** What is not a heading needs no row without words */
export const isShown = ({ part, words }: Row) =>
  words > 0 || (part.type !== 'front' && part.type !== 'rest')

const nameOf = (part: Part) => `${part.type}/${part.level}/${part.title}`

function describe(parts: Part[]) {
  const names = new Map<string, number>()
  const places = new Map<string, number>()
  const next = (counts: Map<string, number>, key: string) => {
    const n = counts.get(key) ?? 0
    counts.set(key, n + 1)
    return n
  }
  return parts.map(part => ({
    part: nameOf(part),
    nth: next(names, nameOf(part)),
    path: part.path,
    place: next(places, `${part.path}\n${part.type}/${part.level}`),
  }))
}

/**
 * Which part each limit belongs to, as indexes. A part that got a new title
 * keeps its limit if it is still at the same place in its file.
 */
export function matchLimits(parts: Part[], limits: SavedLimit[]) {
  const found = new Map<number, SavedLimit>()
  const described = describe(parts)
  const lost: SavedLimit[] = []
  for (const limit of limits) {
    const index = described.findIndex(
      item => item.part === limit.part && item.nth === limit.nth
    )
    if (index >= 0 && !found.has(index)) found.set(index, limit)
    else lost.push(limit)
  }
  const known = new Set(limits.map(limit => `${limit.part}\n${limit.nth}`))
  for (const limit of lost) {
    const kind = limit.part.split('/', 2).join('/')
    const index = described.findIndex(
      (item, i) =>
        !found.has(i) &&
        item.path === limit.path &&
        item.place === limit.place &&
        item.part.startsWith(`${kind}/`) &&
        !known.has(`${item.part}\n${item.nth}`)
    )
    if (index >= 0) found.set(index, limit)
  }
  return found
}

/** Sets the limit of one part, or takes it away */
export function changeLimit(
  parts: Part[],
  limits: SavedLimit[],
  index: number,
  limit: Limit | null
): SavedLimit[] {
  const described = describe(parts)
  const matched = matchLimits(parts, limits)
  const before = matched.get(index)
  // The others are noted under the names that they have now
  const names = new Map<SavedLimit, number>()
  for (const [i, item] of matched) names.set(item, i)
  const kept = limits
    .filter(item => item !== before)
    .map(item => {
      const i = names.get(item)
      return i === undefined ? item : { ...item, ...described[i] }
    })
  if (!limit) return kept
  return [...kept, { ...limit, ...described[index] }].slice(-KEPT_LIMITS)
}
